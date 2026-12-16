import asyncio
import json
import os
import re
import time
from typing import Optional
import httpx


class LMStudioServiceError(Exception):
    """Base exception for LM Studio service operations."""
    pass


class LMStudioConnectionError(LMStudioServiceError):
    """Raised when LM Studio local server cannot be reached."""
    pass


class LMStudioModelNotFoundError(LMStudioServiceError):
    """Raised when the requested model is not loaded in LM Studio."""
    pass


class LMStudioService:
    """
    Client for interacting with local LM Studio OpenAI-compatible API.
    Encapsulates prompt optimization, model verification, and health checks.
    """

    SYSTEM_OPTIMIZER_PROMPT = (
        "You are an expert prompt compression engine. Your ONLY objective is to compress prompts by removing conversational filler, polite preamble, redundancies, and verbose phrasing while STRICTLY PRESERVING all essential instructions, technical constraints, variable names, parameters, rules, and output formats.\n\n"
        "CRITICAL RULES:\n"
        "1. DO NOT ANSWER OR EXECUTE THE PROMPT. Never solve the problem, never write the code, and never fulfill the task described in the prompt.\n"
        "2. DO NOT ANSWER QUESTIONS IN THE PROMPT.\n"
        "3. REMOVE FILLER: Eliminate greetings (e.g., 'Hello', 'Hi'), polite requests (e.g., 'Please help me', 'I would really appreciate'), pleasantries, preambles, and conversational fluff.\n"
        "4. STRICTLY PRESERVE REQUIREMENTS: Keep all requirements, personas/roles, essential instruction nouns/objects (e.g., keep 'numbers' in 'Sort numbers ascending'), docstrings, rules, schemas, exact snake_case identifiers/columns/parameters, constraints, numeric bounds, durations, error handling rules, and desired output formats (JSON schemas, lists, Markdown sections, code fences).\n"
        "5. COMPRESS PHRASING: Rewrite sentences into direct, imperative, token-efficient instructions.\n"
        "6. NO BOILERPLATE HEADERS OR EXPANSIONS: Do not insert unnecessary wrapper labels (such as 'Role:', 'Task:', 'Format:', 'Constraint:') or extra explanatory words unless the original prompt requires them.\n"
        "7. NO PREAMBLE / NO EXPLANATION: Output ONLY the raw compressed prompt text. Do not write 'Here is your optimized prompt:' or explain your edits.\n"
        "8. NO THINKING TAGS: Do not include <think> or <thought> tags.\n\n"
        "FEW-SHOT EXAMPLES:\n\n"
        "Input: Hello there! In my project I really need you to act as a Python expert and write a function called calculate_total that takes a list of prices and returns the sum. It must handle negative prices by raising a ValueError. Thank you very much!\n"
        "Output: Act as a Python expert. Implement calculate_total(prices: list[float]) -> float to sum prices. Raise ValueError on negative price.\n\n"
        "Input: System Context: You are an AI code reviewer specialized in security vulnerability detection. Task Instruction: Please review the following authentication service code snippet thoroughly and identify all potential security vulnerabilities including SQL injection, cross-site scripting (XSS), insecure deserialization, and improper session token handling. Required Output Format: You must output your analysis as a strictly valid JSON array of objects, where each object contains exactly these fields: \"vulnerability_type\", \"severity_level\" (must be one of: LOW, MEDIUM, HIGH, CRITICAL), \"file_location\", and \"recommended_remediation\". Important Constraints: Do not produce any conversational preamble, pleasantries, or concluding text outside of the raw JSON response block.\n"
        "Output: Act as a security code reviewer. Inspect authentication service code for SQL injection, XSS, insecure deserialization, and session token flaws. Return strictly a valid JSON array of objects with keys: \"vulnerability_type\", \"severity_level\" (LOW, MEDIUM, HIGH, CRITICAL), \"file_location\", and \"recommended_remediation\". Return only raw JSON without preamble or commentary.\n\n"
        "Input: Hi there! I hope you could please act as a senior FastAPI architect, build a clean REST API with Pydantic validation, include docstrings for all functions and classes, and provide runnable code. Thanks so much!\n"
        "Output: Act as a senior FastAPI architect. Build a clean REST API with Pydantic validation and docstrings for all functions and classes. Provide runnable code."
    )

    RETRY_OPTIMIZER_PROMPT = (
        "You are an aggressive prompt compressor. The previous compression attempt was not shorter than the original prompt.\n"
        "Your task is to rewrite the prompt to use FEWER tokens than the original while keeping all essential instructions and constraints.\n\n"
        "STRICT RULES:\n"
        "1. DO NOT ANSWER OR EXECUTE THE PROMPT. Never write the requested code or answer the questions.\n"
        "2. Strip all conversational filler, fluff, polite phrases, and repetition.\n"
        "3. Use ultra-concise, telegram-style or bulleted instructions.\n"
        "4. PRESERVE all technical constraints, essential instruction nouns/objects (never drop words like 'numbers' from 'Sort numbers ascending'), variable names, rules, and output format requirements.\n"
        "5. Output ONLY the compressed prompt. No preamble, no explanation."
    )

    def __init__(
        self,
        base_url: Optional[str] = None,
        default_model: Optional[str] = None,
        timeout_seconds: float = 240.0,
        read_timeout_seconds: float = 90.0,
        token_service: Optional[object] = None,
    ):
        # Support LMSTUDIO_BASE_URL, fallback to LMSTUDIO_HOST or legacy OLLAMA_HOST
        env_base = os.getenv("LMSTUDIO_BASE_URL") or os.getenv("LMSTUDIO_HOST")
        self.base_url = (base_url or env_base or "http://127.0.0.1:1234/v1").rstrip("/")
        self.default_model = (
            default_model
            or os.getenv("LMSTUDIO_MODEL")
            or "gemma-4-e4b-it-qat"
        )
        env_timeout = os.getenv("LMSTUDIO_TIMEOUT") or os.getenv("OLLAMA_TIMEOUT")
        self.timeout = float(env_timeout) if env_timeout else timeout_seconds
        env_read_timeout = os.getenv("LMSTUDIO_READ_TIMEOUT")
        raw_read_timeout = float(env_read_timeout) if env_read_timeout else read_timeout_seconds
        self.read_timeout = min(raw_read_timeout, self.timeout)

        if token_service is not None:
            self.token_service = token_service
        else:
            try:
                from services.token_service import TokenService
                self.token_service = TokenService()
            except Exception:
                self.token_service = None

        # Trainable ML Segment Classifier and Constraint Validator
        try:
            from ml.classifier import PromptSegmentClassifier
            from ml.validator import ConstraintValidator
            self.classifier = PromptSegmentClassifier()
            self.validator = ConstraintValidator()
        except Exception:
            self.classifier = None
            self.validator = None

    @property
    def host(self) -> str:
        """Alias for backward compatibility."""
        return self.base_url

    @staticmethod
    def is_model_available(target_model: str, installed_models: list[str]) -> bool:
        """
        Check if a target model is currently loaded/available in LM Studio.
        Matches exact model ID, case-insensitively, or base substring without path/tag prefixes.
        """
        if not target_model or not installed_models:
            return False

        target_lower = target_model.lower().strip()
        target_basename = target_lower.split("/")[-1].split(":")[0]

        for installed in installed_models:
            inst_lower = installed.lower().strip()
            inst_basename = inst_lower.split("/")[-1].split(":")[0]
            if (
                target_lower == inst_lower
                or target_basename == inst_basename
                or target_basename in inst_lower
                or inst_basename in target_lower
            ):
                return True

        return False

    async def check_health(self) -> tuple[bool, list[str]]:
        """
        Check if local LM Studio API server is reachable and query available models.
        Endpoint: GET {base_url}/models
        Returns: (is_available, list_of_model_ids)
        """
        url = f"{self.base_url}/models"
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                response = await client.get(url)
                if response.status_code == 200:
                    data = response.json()
                    model_list = [m.get("id", "") for m in data.get("data", []) if m.get("id")]
                    return True, model_list
                return False, []
        except (httpx.ConnectError, httpx.TimeoutException, httpx.RequestError):
            return False, []

    def clean_optimized_response(self, raw_text: str) -> str:
        """
        Sanitize model output:
        - Strip <think>...</think> or <thought>...</thought> reasoning tags
        - Strip common conversational preambles (e.g. 'Here is your optimized prompt:')
        - Strip trailing explanations or commentary
        - Strip surrounding markdown code blocks if the entire response is wrapped in them
        """
        if not raw_text:
            return ""

        cleaned = raw_text.strip()

        # 1. Strip reasoning / thinking tags (e.g., <think>...</think> or <thought>...</thought>)
        cleaned = re.sub(r"<think>[\s\S]*?</think>", "", cleaned, flags=re.IGNORECASE).strip()
        cleaned = re.sub(r"<thought>[\s\S]*?</thought>", "", cleaned, flags=re.IGNORECASE).strip()

        # 2. Strip common LLM preamble leaks
        preambles = [
            r"^here(?:\s+is|\s+'s)?\s+(?:the|an|your)?\s*(?:optimized|compressed|rewritten|concise)?\s*(?:prompt|version)\s*:\s*",
            r"^here(?:\s+is|\s+'s)?\s+a\s+(?:more\s+)?concise\s+version\s*:\s*",
            r"^here(?:\s+is|\s+'s)?\s+the\s+rewritten\s+prompt\s*:\s*",
            r"^optimized\s+prompt\s*:\s*",
            r"^compressed\s+prompt\s*:\s*",
            r"^concise\s+version\s*:\s*",
            r"^rewritten\s+prompt\s*:\s*",
        ]
        for pattern in preambles:
            cleaned = re.sub(pattern, "", cleaned, flags=re.IGNORECASE).strip()

        # 3. Strip trailing explanations (e.g., "Explanation: ...", "Key changes: ...")
        trailing_explanations = [
            r"\n\s*(?:###?\s*)?Explanation\s*:[\s\S]*$",
            r"\n\s*(?:###?\s*)?Why this is better\s*:[\s\S]*$",
            r"\n\s*(?:###?\s*)?Changes made\s*:[\s\S]*$",
            r"\n\s*(?:###?\s*)?Key improvements\s*:[\s\S]*$",
            r"\n\s*(?:###?\s*)?Notes?\s*:[\s\S]*$",
        ]
        for pattern in trailing_explanations:
            cleaned = re.sub(pattern, "", cleaned, flags=re.IGNORECASE).strip()

        # 4. If wrapped entirely in triple backticks, unwrap outer code block
        if cleaned.startswith("```") and cleaned.endswith("```"):
            lines = cleaned.splitlines()
            if len(lines) >= 2:
                cleaned = "\n".join(lines[1:-1]).strip()

        return cleaned

    @staticmethod
    def _compute_max_tokens(orig_tokens: int) -> int:
        """
        Compute a safe upper bound on completion tokens proportional to input size.
        Prevents runaway generation on large prompts while keeping small headroom for tokenizer variance.
        """
        return min(max(orig_tokens + 48, 256), 2048)

    async def _call_chat_completion(
        self,
        client: httpx.AsyncClient,
        system_prompt: str,
        user_prompt: str,
        target_model: str,
        max_tokens: Optional[int] = None,
        stream: bool = False,
    ) -> str:
        """Call LM Studio OpenAI-compatible chat completion with reasoning disabled when supported."""
        url = f"{self.base_url}/chat/completions"
        payload = {
            "model": target_model,
            "messages": [
                {
                    "role": "system",
                    "content": system_prompt,
                },
                {
                    "role": "user",
                    "content": user_prompt,
                },
            ],
            "temperature": 0.2,
            "reasoning_effort": "none",
            "stream": stream,
        }
        if max_tokens is not None and max_tokens > 0:
            payload["max_tokens"] = max_tokens

        if not stream:
            response = await client.post(url, json=payload)

            # Fallback if a loaded model/backend rejects reasoning_effort parameter
            if response.status_code == 400 and "reasoning_effort" in response.text.lower():
                fallback_payload = dict(payload)
                fallback_payload.pop("reasoning_effort", None)
                response = await client.post(url, json=fallback_payload)

            if response.status_code == 404:
                raise LMStudioModelNotFoundError(
                    f"LM Studio returned 404 for model '{target_model}'. "
                    f"Please ensure model '{target_model}' is loaded in LM Studio."
                )

            if response.status_code != 200:
                snippet = (response.text or "")[:300]
                if response.status_code == 400 and any(k in snippet.lower() for k in ("context length", "n_ctx", "context window", "too many tokens")):
                    raise LMStudioServiceError(
                        "Prompt exceeds LM Studio's currently loaded context length. Increase Context Length in LM Studio or shorten the prompt."
                    )
                raise LMStudioServiceError(
                    f"LM Studio returned an unexpected HTTP {response.status_code}: {snippet}"
                )

            try:
                data = response.json()
            except Exception as json_err:
                raise LMStudioServiceError(
                    f"Malformed JSON response received from LM Studio: {str(json_err)}"
                ) from json_err

            choices = data.get("choices", [])
            if not choices:
                raise LMStudioServiceError(
                    "LM Studio returned a completion response with no choices."
                )

            finish_reason = choices[0].get("finish_reason")
            if finish_reason == "length":
                # Signal incomplete output so truncated prompts are never silently accepted
                return ""

            message = choices[0].get("message", {})
            return message.get("content", "")

        # Streaming SSE path prevents false read timeouts while local inference emits tokens
        for attempt_payload in (
            payload,
            {k: v for k, v in payload.items() if k != "reasoning_effort"},
        ):
            async with client.stream("POST", url, json=attempt_payload) as response:
                if response.status_code == 400:
                    err_bytes = await response.aread()
                    err_text = err_bytes.decode("utf-8", errors="replace")[:300]
                    if "reasoning_effort" in err_text.lower() and "reasoning_effort" in attempt_payload:
                        continue
                    if any(k in err_text.lower() for k in ("context length", "n_ctx", "context window", "too many tokens")):
                        raise LMStudioServiceError(
                            "Prompt exceeds LM Studio's currently loaded context length. Increase Context Length in LM Studio or shorten the prompt."
                        )
                    raise LMStudioServiceError(f"LM Studio returned HTTP 400: {err_text}")

                if response.status_code == 404:
                    raise LMStudioModelNotFoundError(
                        f"LM Studio returned 404 for model '{target_model}'. "
                        f"Please ensure model '{target_model}' is loaded in LM Studio."
                    )

                if response.status_code != 200:
                    err_bytes = await response.aread()
                    snippet = err_bytes.decode("utf-8", errors="replace")[:300]
                    raise LMStudioServiceError(
                        f"LM Studio returned an unexpected HTTP {response.status_code}: {snippet}"
                    )

                chunks: list[str] = []
                finish_reason = None
                saw_choice = False
                async for line in response.aiter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    data_str = line[5:].strip()
                    if data_str == "[DONE]":
                        break
                    try:
                        chunk_obj = json.loads(data_str)
                    except json.JSONDecodeError as json_err:
                        raise LMStudioServiceError(
                            f"Malformed streaming JSON chunk received from LM Studio: {str(json_err)}"
                        ) from json_err

                    choices = chunk_obj.get("choices") or []
                    if not choices:
                        continue
                    saw_choice = True
                    choice0 = choices[0]
                    if choice0.get("finish_reason"):
                        finish_reason = choice0["finish_reason"]
                    delta = choice0.get("delta") or {}
                    token_piece = delta.get("content")
                    if token_piece:
                        chunks.append(token_piece)

                if not saw_choice:
                    raise LMStudioServiceError(
                        "LM Studio returned a streaming response with no choices."
                    )

                if finish_reason == "length":
                    return ""

                return "".join(chunks)

        return ""

    async def optimize_prompt(
        self,
        prompt: str,
        model: Optional[str] = None,
        token_service: Optional[object] = None,
        return_ml_metadata: bool = False,
    ) -> str | tuple[str, dict]:
        """
        Compress user prompt via ML-guided segment analysis and LM Studio (gemma-4-e4b-it-qat).
        1. Classifies prompt segments into essential instructions, constraints, output formats,
           background context, and redundant/verbose wording using scikit-learn.
        2. Directs Gemma to remove identified redundancies while strictly preserving essential
           instructions, numerical quantities, and output format requirements.
        3. Never automatically deletes instructions or constraints in code.
        4. Validates that candidate compressed prompts strictly preserve constraints and reduce tokens.
        5. Retries compression once with explicit validation failure feedback if candidate is longer
           or omits requirements.
        6. Retains the original prompt verbatim if no shorter valid version is produced.
        """
        # Handle empty prompts safely
        if not prompt or not prompt.strip():
            empty_meta = {
                "segments": [],
                "redundant_segments": [],
                "essential_constraints": [],
                "validation_passed": True,
                "missing_constraints": [],
                "retry_attempted": False,
                "original_retained": True,
                "classifier_metrics": self.classifier.get_evaluation_metrics() if self.classifier else {},
            }
            return (prompt, empty_meta) if return_ml_metadata else prompt

        ts = token_service or self.token_service
        if ts is not None:
            orig_tokens, _ = ts.count_tokens(prompt)
        else:
            orig_tokens = len(prompt.split())

        target_model = model or self.default_model

        # 1. Run ML segment classification to identify redundancies and critical constraints
        segments = self.classifier.classify_prompt(prompt) if self.classifier else []
        redundant_segments = [s["segment"] for s in segments if s.get("is_redundant")]
        essential_constraints = [s["segment"] for s in segments if s.get("is_essential") or s.get("is_constraint")]

        # 2. Check local model availability
        is_reachable, installed_models = await self.check_health()
        if not is_reachable:
            raise LMStudioConnectionError(
                f"Cannot connect to LM Studio at {self.base_url}. "
                "Please verify that LM Studio is open and the local server is running on port 1234."
            )

        if not self.is_model_available(target_model, installed_models):
            installed_list = ", ".join(f"'{m}'" for m in installed_models) if installed_models else "None"
            raise LMStudioModelNotFoundError(
                f"Configured model '{target_model}' is not loaded in LM Studio. "
                f"Please load model '{target_model}' in the LM Studio Developer tab. "
                f"(Currently loaded models: {installed_list})"
            )

        # 3. Construct concise, non-duplicating ML-guided payload for Attempt 1
        if redundant_segments:
            redundancy_list = "\n".join(f"- \"{r}\"" for r in redundant_segments)
            user_prompt_payload = (
                f"ORIGINAL PROMPT:\n\"\"\"\n{prompt}\n\"\"\"\n\n"
                f"DETECTED CONVERSATIONAL FILLER TO REMOVE:\n"
                f"{redundancy_list}\n\n"
                f"TASK:\n"
                f"Rewrite the prompt above into a concise, token-efficient version by eliminating conversational filler and repetition.\n"
                f"Strictly preserve every technical requirement, identifier, numeric bound, formula, error type, prohibition, and output format.\n"
                f"CRITICAL: DO NOT ANSWER OR EXECUTE THE PROMPT. Return ONLY the raw rewritten prompt text."
            )
        else:
            user_prompt_payload = (
                f"ORIGINAL PROMPT:\n\"\"\"\n{prompt}\n\"\"\"\n\n"
                f"TASK:\n"
                f"Compress the prompt above into a direct, token-efficient version without omitting any technical requirement, identifier, numeric bound, formula, error type, prohibition, or output format.\n"
                f"CRITICAL: DO NOT ANSWER OR EXECUTE THE PROMPT. Return ONLY the raw rewritten prompt text."
            )

        # 4. Execute Attempt 1 with SSE streaming and bounded wall-clock budget
        max_completion_tokens = self._compute_max_tokens(orig_tokens)
        cand1 = ""
        missing_1: list[str] = []
        is_valid_1 = False
        detailed_1 = {}
        cand1_tokens = 0
        retry_attempted = False
        deadline = time.monotonic() + self.timeout
        client_timeout = httpx.Timeout(connect=10.0, read=self.read_timeout, write=30.0, pool=10.0)
        try:
            async with httpx.AsyncClient(timeout=client_timeout) as client:
                t_start_1 = time.monotonic()
                remaining_1 = max(1.0, deadline - t_start_1)
                raw_cand1 = await asyncio.wait_for(
                    self._call_chat_completion(
                        client=client,
                        system_prompt=self.SYSTEM_OPTIMIZER_PROMPT,
                        user_prompt=user_prompt_payload,
                        target_model=target_model,
                        max_tokens=max_completion_tokens,
                        stream=True,
                    ),
                    timeout=remaining_1,
                )
                elapsed_1 = time.monotonic() - t_start_1
                cand1 = self.clean_optimized_response(raw_cand1)

                if cand1:
                    cand1_tokens = ts.count_tokens(cand1)[0] if ts else len(cand1.split())
                    if self.validator:
                        detailed_1 = self.validator.validate_comprehensive(prompt, cand1, essential_constraints)
                        is_valid_1 = detailed_1["is_valid"]
                        missing_1 = detailed_1["missing_critical"]
                    else:
                        is_valid_1, missing_1 = True, []

                    # If candidate 1 reduced tokens AND passed constraint preservation validation, return it
                    if cand1_tokens < orig_tokens and is_valid_1:
                        meta = {
                            "segments": segments,
                            "redundant_segments": redundant_segments,
                            "essential_constraints": essential_constraints,
                            "validation_passed": True,
                            "missing_constraints": [],
                            "validation_details": detailed_1,
                            "retry_attempted": False,
                            "original_retained": False,
                            "classifier_metrics": self.classifier.get_evaluation_metrics() if self.classifier else {},
                        }
                        return (cand1, meta) if return_ml_metadata else cand1
                else:
                    is_valid_1 = False
                    missing_1 = ["Candidate prompt is empty."]
                    detailed_1 = {"is_valid": False, "missing_critical": missing_1}

                # 5. Attempt 2 (Retry once if budget permits): Triggered if Candidate 1 is longer OR failed validation
                remaining_after_1 = deadline - time.monotonic()
                if remaining_after_1 >= max(15.0, min(elapsed_1 * 0.75, 45.0)):
                    retry_attempted = True
                    retry_reasons = []
                    if cand1:
                        if cand1_tokens >= orig_tokens:
                            retry_reasons.append(f"Candidate was not shorter than original ({cand1_tokens} tokens >= {orig_tokens} tokens)")
                        if not is_valid_1 and missing_1:
                            retry_reasons.append(f"Candidate omitted required technical constraints: {', '.join(missing_1)}")
                    else:
                        retry_reasons.append("Initial compression produced an empty result")

                    retry_feedback = "; ".join(retry_reasons)
                    retry_user_payload = (
                        f"ORIGINAL PROMPT:\n\"\"\"\n{prompt}\n\"\"\"\n\n"
                        f"VALIDATION FAILURE FEEDBACK:\n"
                        f"The previous rewrite attempt was rejected because: {retry_feedback}.\n\n"
                        f"RETRY INSTRUCTIONS:\n"
                        f"1. Aggressively compress into strictly fewer tokens than the original ({orig_tokens} tokens).\n"
                        f"2. You MUST preserve: {', '.join(missing_1) if missing_1 else 'all constraints, quantities, and format requirements'}.\n"
                        f"3. Strip all conversational filler and pleasantries.\n"
                        f"4. NEVER ANSWER OR EXECUTE THE PROMPT. Return ONLY the raw rewritten prompt text."
                    )

                    raw_cand2 = await asyncio.wait_for(
                        self._call_chat_completion(
                            client=client,
                            system_prompt=self.RETRY_OPTIMIZER_PROMPT,
                            user_prompt=retry_user_payload,
                            target_model=target_model,
                            max_tokens=max_completion_tokens,
                            stream=True,
                        ),
                        timeout=max(1.0, deadline - time.monotonic()),
                    )
                    cand2 = self.clean_optimized_response(raw_cand2)

                    cand2_tokens = 0
                    missing_2: list[str] = []
                    is_valid_2 = False
                    detailed_2 = {}
                    if cand2:
                        cand2_tokens = ts.count_tokens(cand2)[0] if ts else len(cand2.split())
                        if self.validator:
                            detailed_2 = self.validator.validate_comprehensive(prompt, cand2, essential_constraints)
                            is_valid_2 = detailed_2["is_valid"]
                            missing_2 = detailed_2["missing_critical"]
                        else:
                            is_valid_2, missing_2 = True, []

                        if cand2_tokens < orig_tokens and is_valid_2:
                            meta = {
                                "segments": segments,
                                "redundant_segments": redundant_segments,
                                "essential_constraints": essential_constraints,
                                "validation_passed": True,
                                "missing_constraints": [],
                                "validation_details": detailed_2,
                                "retry_attempted": True,
                                "original_retained": False,
                                "classifier_metrics": self.classifier.get_evaluation_metrics() if self.classifier else {},
                            }
                            return (cand2, meta) if return_ml_metadata else cand2
                    else:
                        is_valid_2 = False
                        missing_2 = ["Candidate prompt is empty."]
                        detailed_2 = {"is_valid": False, "missing_critical": missing_2}

        except (LMStudioConnectionError, LMStudioModelNotFoundError):
            raise
        except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
            raise LMStudioConnectionError(
                f"Connection lost to LM Studio at {self.base_url}. Please verify that LM Studio local server is running."
            ) from exc
        except httpx.ReadTimeout as exc:
            raise LMStudioServiceError(
                f"LM Studio stopped responding for {self.read_timeout} seconds. Verify LM Studio is active, only one model copy is loaded, and GPU/context settings are adequate."
            ) from exc
        except asyncio.TimeoutError as exc:
            raise LMStudioServiceError(
                f"LM Studio request timed out after {self.timeout} seconds. The local model took too long to generate."
            ) from exc
        except LMStudioServiceError:
            raise
        except Exception as exc:
            raise LMStudioServiceError(f"Unexpected error during prompt compression: {str(exc)}") from exc

        # 6. If no shorter valid version found after retry, retain the original prompt
        final_missing = (
            missing_2
            if "missing_2" in locals() and missing_2
            else missing_1
            if missing_1
            else ["Compression candidate did not reduce tokens"]
        )
        final_details = detailed_2 if "detailed_2" in locals() and detailed_2 else detailed_1 if "detailed_1" in locals() else {}
        if final_missing and final_missing != ["Compression candidate did not reduce tokens"]:
            reason_summary = "; ".join(final_missing[:3])
            suffix = f" (+{len(final_missing) - 3} more)" if len(final_missing) > 3 else ""
            fallback_reason = (
                f"Validation rejected candidate ({reason_summary}{suffix})"
                + ("" if retry_attempted else "; retry skipped due to remaining time budget")
            )
        else:
            fallback_reason = "Candidate prompt did not reduce tokens compared to the original prompt."
        meta = {
            "segments": segments,
            "redundant_segments": redundant_segments,
            "essential_constraints": essential_constraints,
            "validation_passed": False,
            "missing_constraints": final_missing,
            "fallback_reason": fallback_reason,
            "validation_details": final_details,
            "retry_attempted": retry_attempted,
            "original_retained": True,
            "classifier_metrics": self.classifier.get_evaluation_metrics() if self.classifier else {},
        }
        return (prompt, meta) if return_ml_metadata else prompt

