"""
Comprehensive test suite for AI Context Window Manager — Prompt Optimizer API.
Tests include:
- Health check with offline and online (mocked) LM Studio
- Input validation (empty, whitespace, excessive inputs)
- Fair token counting and context budget calculations
- LM Studio optimization with mocked responses (preserving intent, constraints, formatting)
- Handling of model-not-loaded (404 with instructions)
- Handling of LM Studio offline (503 truthful failure)
- Handling of timeouts, empty AI responses, thinking tags, and conversational preamble cleaning
- Honest reporting of negative savings (token expansion)
"""
import unittest
from unittest.mock import AsyncMock, patch
from fastapi.testclient import TestClient

from main import app, lmstudio_service
from services.lmstudio_service import (
    LMStudioConnectionError,
    LMStudioModelNotFoundError,
    LMStudioService,
    LMStudioServiceError,
)
from services.token_service import TokenService


class TestPromptOptimizerAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.token_service = TokenService()

    # --- Health Check Tests ---

    def test_health_endpoint_offline(self):
        """GET /api/health when LM Studio is offline returns 200 with honest offline status."""
        with patch.object(lmstudio_service, "check_health", new_callable=AsyncMock) as mock_health:
            mock_health.return_value = (False, [])
            response = self.client.get("/api/health")

            self.assertEqual(response.status_code, 200)
            data = response.json()
            self.assertEqual(data["status"], "healthy")
            self.assertEqual(data["backend"], "online")
            self.assertFalse(data["lmstudio_available"])
            self.assertFalse(data["ollama_available"])  # Backwards compatibility
            self.assertIn("offline", data["message"].lower())
            print("[PASS] test_health_endpoint_offline")

    def test_health_endpoint_online_mocked(self):
        """GET /api/health when LM Studio is running returns 200 with online status and loaded models."""
        with patch.object(lmstudio_service, "check_health", new_callable=AsyncMock) as mock_health:
            mock_health.return_value = (True, ["gemma-4-e4b-it-qat", "text-embedding-nomic-embed-text-v1.5"])
            response = self.client.get("/api/health")

            self.assertEqual(response.status_code, 200)
            data = response.json()
            self.assertEqual(data["status"], "healthy")
            self.assertTrue(data["lmstudio_available"])
            self.assertTrue(data["ollama_available"])  # Backwards compatibility
            self.assertEqual(data["configured_model"], "gemma-4-e4b-it-qat")
            self.assertIn("ready", data["message"].lower())
            print("[PASS] test_health_endpoint_online_mocked")

    # --- Prompt Analysis Tests ---

    def test_analyze_valid_prompt(self):
        """POST /api/analyze with valid prompt returns exact or estimated metrics."""
        prompt_text = "This is a clean, academic prompt test for context window analysis."
        response = self.client.post(
            "/api/analyze",
            json={"prompt": prompt_text, "context_budget": 4096},
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["character_count"], len(prompt_text))
        self.assertEqual(data["word_count"], 11)
        self.assertGreater(data["token_count"], 0)
        self.assertEqual(data["context_budget"], 4096)
        self.assertIn("tokenizer_name", data)
        self.assertIn("estimation_method", data)
        print(f"[PASS] test_analyze_valid_prompt (Tokens: {data['token_count']})")

    def test_analyze_empty_and_whitespace_prompts(self):
        """POST /api/analyze rejects empty and whitespace-only prompts with 422."""
        # Empty string
        res1 = self.client.post("/api/analyze", json={"prompt": "", "context_budget": 4096})
        self.assertEqual(res1.status_code, 422)

        # Whitespace only
        res2 = self.client.post("/api/analyze", json={"prompt": "   \n\t   ", "context_budget": 4096})
        self.assertEqual(res2.status_code, 422)
        print("[PASS] test_analyze_empty_and_whitespace_prompts (422 handled)")

    def test_analyze_custom_budget(self):
        """POST /api/analyze correctly computes budget utilization for custom limits."""
        prompt_text = "Testing budget gauge calculation."
        budget = 1000
        response = self.client.post(
            "/api/analyze",
            json={"prompt": prompt_text, "context_budget": budget},
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        expected_pct = round((data["token_count"] / budget) * 100, 2)
        self.assertEqual(data["budget_utilization_pct"], expected_pct)
        print("[PASS] test_analyze_custom_budget")

    # --- LM Studio Optimization Tests (with Mocking) ---

    def test_optimize_when_lmstudio_offline_returns_503(self):
        """POST /api/optimize returns truthful 503 without fabricating fake results when LM Studio is offline."""
        with patch.object(lmstudio_service, "optimize_prompt", new_callable=AsyncMock) as mock_opt:
            mock_opt.side_effect = LMStudioConnectionError(
                "Cannot connect to LM Studio at http://127.0.0.1:1234/v1. "
                "Please verify that LM Studio is open and the local server is running on port 1234."
            )
            response = self.client.post(
                "/api/optimize",
                json={
                    "prompt": "Hello please write me a python function to add numbers. Thank you!",
                    "context_budget": 4096,
                },
            )
            self.assertEqual(response.status_code, 503)
            data = response.json()
            self.assertEqual(data["error"], "LM Studio Unavailable")
            self.assertIn("1234", data["recommendation"])
            print("[PASS] test_optimize_when_lmstudio_offline_returns_503")

    def test_optimize_model_not_installed_returns_404(self):
        """POST /api/optimize returns 404 with instructions if model is missing."""
        with patch.object(lmstudio_service, "optimize_prompt", new_callable=AsyncMock) as mock_opt:
            mock_opt.side_effect = LMStudioModelNotFoundError(
                "Configured model 'gemma-4-e4b-it-qat' is not loaded in LM Studio."
            )
            response = self.client.post(
                "/api/optimize",
                json={
                    "prompt": "Optimize this prompt.",
                    "model": "gemma-4-e4b-it-qat",
                },
            )
            self.assertEqual(response.status_code, 404)
            data = response.json()
            self.assertEqual(data["error"], "Model Not Loaded")
            self.assertIn("LM Studio", data["recommendation"])
            print("[PASS] test_optimize_model_not_installed_returns_404")

    def test_optimize_successful_with_mock(self):
        """POST /api/optimize succeeds with mock LM Studio, preserving original and calculating savings."""
        orig_prompt = (
            "Hello there! In my project I really need you to act as a Python expert and write a "
            "function called calculate_total that takes a list of prices and returns the sum. "
            "It must handle negative prices by raising a ValueError. Thank you very much!"
        )
        mocked_optimized = (
            "Act as a Python expert. Implement calculate_total(prices: list[float]) -> float. "
            "Sum the items and raise a ValueError if any price is negative."
        )

        with patch.object(lmstudio_service, "optimize_prompt", new_callable=AsyncMock) as mock_opt:
            mock_opt.return_value = mocked_optimized

            response = self.client.post(
                "/api/optimize",
                json={"prompt": orig_prompt, "context_budget": 4096},
            )

            self.assertEqual(response.status_code, 200)
            data = response.json()

            # Verify original prompt is preserved untouched
            self.assertEqual(data["original_prompt"], orig_prompt)
            self.assertEqual(data["optimized_prompt"], mocked_optimized)

            # Verify mathematical reduction
            orig_tokens = data["original_metrics"]["token_count"]
            opt_tokens = data["optimized_metrics"]["token_count"]
            self.assertGreater(orig_tokens, opt_tokens)
            self.assertEqual(data["tokens_saved"], orig_tokens - opt_tokens)

            expected_pct = round(((orig_tokens - opt_tokens) / orig_tokens) * 100, 2)
            self.assertEqual(data["reduction_percentage"], expected_pct)
            self.assertEqual(data["model_used"], "gemma-4-e4b-it-qat")
            print(f"[PASS] test_optimize_successful_with_mock (Saved: {data['tokens_saved']} tokens, {data['reduction_percentage']}%)")

    def test_optimize_timeout_returns_502(self):
        """POST /api/optimize returns 502 Bad Gateway when LM Studio inference times out."""
        with patch.object(lmstudio_service, "optimize_prompt", new_callable=AsyncMock) as mock_opt:
            mock_opt.side_effect = LMStudioServiceError(
                "LM Studio request timed out after 60.0 seconds. The local model took too long to generate."
            )
            response = self.client.post(
                "/api/optimize",
                json={"prompt": "Very long prompt...", "context_budget": 4096},
            )
            self.assertEqual(response.status_code, 502)
            data = response.json()
            self.assertEqual(data["error"], "LM Studio Processing Error")
            self.assertIn("timed out", data["message"])
            print("[PASS] test_optimize_timeout_returns_502")

    def test_optimize_token_expansion_honesty(self):
        """When optimized prompt is longer, system reports negative savings honestly without claiming false savings."""
        orig_prompt = "Quick prompt."
        expanded_prompt = "Role: Domain Expert. Detailed Instruction: Execute prompt with full architectural disambiguation."

        with patch.object(lmstudio_service, "optimize_prompt", new_callable=AsyncMock) as mock_opt:
            mock_opt.return_value = expanded_prompt

            response = self.client.post(
                "/api/optimize",
                json={"prompt": orig_prompt, "context_budget": 4096},
            )

            self.assertEqual(response.status_code, 200)
            data = response.json()
            self.assertLess(data["tokens_saved"], 0)
            self.assertLess(data["reduction_percentage"], 0.0)
            print(f"[PASS] test_optimize_token_expansion_honesty (Negative savings: {data['tokens_saved']})")

    def test_response_cleaner_preamble_and_thinking_removal(self):
        """Verify that reasoning tags, conversational preambles, and code fences are cleaned from LM Studio outputs."""
        svc = LMStudioService()

        # 1. Preamble removal
        raw = "Here is your optimized prompt:\n\nAnalyze the logs for errors."
        cleaned = svc.clean_optimized_response(raw)
        self.assertEqual(cleaned, "Analyze the logs for errors.")

        # 2. Markdown code fence stripping
        fenced = "```markdown\nAct as a security reviewer.\n```"
        cleaned_fence = svc.clean_optimized_response(fenced)
        self.assertEqual(cleaned_fence, "Act as a security reviewer.")

        # 3. Thinking tag stripping (<think>...</think> and <thought>...</thought>)
        thinking = "<think>\nThe user wants to optimize a prompt. I should strip fluff.\n</think>\nAct as a database administrator."
        cleaned_thinking = svc.clean_optimized_response(thinking)
        self.assertEqual(cleaned_thinking, "Act as a database administrator.")

        # 4. Trailing explanations stripping
        with_explanation = "Act as an API designer.\n\nExplanation:\nRemoved polite greetings to save 12 tokens."
        cleaned_explanation = svc.clean_optimized_response(with_explanation)
        self.assertEqual(cleaned_explanation, "Act as an API designer.")

        print("[PASS] test_response_cleaner_preamble_and_thinking_removal")

    def test_model_availability_matching(self):
        """Verify LMStudioService.is_model_available handles exact and normalized model IDs."""
        loaded_models = ["gemma-4-e4b-it-qat", "text-embedding-nomic-embed-text-v1.5"]
        self.assertTrue(LMStudioService.is_model_available("gemma-4-e4b-it-qat", loaded_models))
        self.assertTrue(LMStudioService.is_model_available("GEMMA-4-E4B-IT-QAT", loaded_models))
        self.assertFalse(LMStudioService.is_model_available("llama-3.2", loaded_models))
        print("[PASS] test_model_availability_matching")

    # --- Tests for Prompt Compression, Preservation, Retry/Retention, & Metrics ---

    def test_compression_removes_filler_and_reduces_tokens(self):
        """Test prompt compression: filler words removed and tokens reduced."""
        verbose_prompt = (
            "Hello there! I am hoping that you could please act as a Python software architect. "
            "Could you please provide the complete runnable code snippet? "
            "Thank you very much, I really appreciate your assistance!"
        )
        compressed = "Act as a Python software architect. Provide complete runnable code."

        orig_metrics = self.token_service.count_metrics(verbose_prompt)
        opt_metrics = self.token_service.count_metrics(compressed)

        # Filler removed
        for filler in ["Hello there", "hoping that you could please", "Thank you very much", "appreciate your assistance"]:
            self.assertNotIn(filler, compressed)

        # Token savings verified
        tokens_saved, reduction_pct = self.token_service.calculate_comparison(orig_metrics, opt_metrics)
        self.assertGreater(orig_metrics.token_count, opt_metrics.token_count)
        self.assertGreater(tokens_saved, 0)
        self.assertGreater(reduction_pct, 0.0)
        print(f"[PASS] test_compression_removes_filler_and_reduces_tokens (Reduced from {orig_metrics.token_count} to {opt_metrics.token_count} tokens, saved {tokens_saved} ({reduction_pct}%))")

    def test_requirement_preservation_constraints_and_variables(self):
        """Test that essential instructions, constraints, variable names, and error types are preserved."""
        technical_prompt = (
            "Please act as a security reviewer. Write a function inspect_token(auth_header: str) -> dict "
            "that validates JWT tokens. If invalid, raise AuthenticationError. "
            "Return JSON with keys 'user_id' and 'role'. Do not include extra conversational text."
        )
        compressed = (
            "Act as a security reviewer. Implement inspect_token(auth_header: str) -> dict to validate JWT tokens. "
            "Raise AuthenticationError if invalid. Return JSON with keys 'user_id' and 'role'. No conversational text."
        )

        # Essential requirements must be strictly preserved
        required_elements = [
            "inspect_token",
            "auth_header: str",
            "AuthenticationError",
            "'user_id'",
            "'role'",
            "JSON",
        ]
        for elem in required_elements:
            self.assertIn(elem, compressed, f"Required element '{elem}' must be preserved.")

        orig_metrics = self.token_service.count_metrics(technical_prompt)
        opt_metrics = self.token_service.count_metrics(compressed)
        self.assertLessEqual(opt_metrics.token_count, orig_metrics.token_count)
        print("[PASS] test_requirement_preservation_constraints_and_variables")

    def test_longer_output_retries_and_returns_shorter_retry(self):
        """When candidate 1 produces more tokens, system retries and returns candidate 2 if shorter."""
        svc = LMStudioService()
        orig_prompt = "Design a FastAPI authentication service with JWT."
        orig_tokens, _ = self.token_service.count_tokens(orig_prompt)

        cand1_expanded = (
            "You are a principal cloud architect and backend expert. In this comprehensive project, "
            "we are going to build an end-to-end enterprise grade FastAPI authentication service "
            "that leverages JSON Web Tokens (JWT) with HMAC-SHA256 signature verification."
        )
        cand2_shorter = "Build FastAPI auth service using JWT."

        with patch.object(svc, "check_health", new_callable=AsyncMock) as mock_health, \
             patch.object(svc, "_call_chat_completion", new_callable=AsyncMock) as mock_chat:

            mock_health.return_value = (True, ["gemma-4-e4b-it-qat"])
            # First attempt returns cand1 (longer), second attempt returns cand2 (shorter)
            mock_chat.side_effect = [cand1_expanded, cand2_shorter]

            import asyncio
            result = asyncio.run(svc.optimize_prompt(orig_prompt, token_service=self.token_service))

            # Must have retried and returned candidate 2
            self.assertEqual(result, cand2_shorter)
            self.assertEqual(mock_chat.call_count, 2)
            print("[PASS] test_longer_output_retries_and_returns_shorter_retry (Retried and returned candidate 2)")

    def test_longer_output_retains_original_prompt_when_retry_not_shorter(self):
        """When both candidate 1 and retry candidate 2 are longer, system retains original prompt."""
        svc = LMStudioService()
        orig_prompt = "Run test suite."
        orig_tokens, _ = self.token_service.count_tokens(orig_prompt)

        cand1_expanded = "Execute the complete test suite across all modules with verbose logging enabled."
        cand2_expanded = "Run all automated unit and integration tests with pytest reporting."

        with patch.object(svc, "check_health", new_callable=AsyncMock) as mock_health, \
             patch.object(svc, "_call_chat_completion", new_callable=AsyncMock) as mock_chat:

            mock_health.return_value = (True, ["gemma-4-e4b-it-qat"])
            mock_chat.side_effect = [cand1_expanded, cand2_expanded]

            import asyncio
            result = asyncio.run(svc.optimize_prompt(orig_prompt, token_service=self.token_service))

            # Must retain original prompt unchanged
            self.assertEqual(result, orig_prompt)
            self.assertEqual(mock_chat.call_count, 2)
            print("[PASS] test_longer_output_retains_original_prompt_when_retry_not_shorter (Original prompt retained)")

    def test_metric_calculation_accuracy_all_formulas(self):
        """Test exact calculation of characters, words, tokens, tokens saved, and reduction percentage."""
        prompt = "  Act as a Python software engineer. Implement binary search.  "
        metrics = self.token_service.count_metrics(prompt)

        # 1. Characters = len(prompt)
        self.assertEqual(metrics.character_count, len(prompt))

        # 2. Words = len(prompt.split())
        self.assertEqual(metrics.word_count, len(prompt.split()))

        # 3. Tokens = actual tiktoken count
        expected_tokens, _ = self.token_service.count_tokens(prompt)
        self.assertEqual(metrics.token_count, expected_tokens)

        # 4. Tokens Saved = Original Tokens - Optimized Tokens
        shorter_prompt = "Implement binary search in Python."
        shorter_metrics = self.token_service.count_metrics(shorter_prompt)

        tokens_saved, reduction_pct = self.token_service.calculate_comparison(metrics, shorter_metrics)
        self.assertEqual(tokens_saved, metrics.token_count - shorter_metrics.token_count)

        # 5. Reduction % = (Tokens Saved / Original Tokens) * 100
        expected_reduction = round((tokens_saved / metrics.token_count) * 100, 2)
        self.assertEqual(reduction_pct, expected_reduction)
        print(f"[PASS] test_metric_calculation_accuracy_all_formulas (Saved: {tokens_saved}, Reduction: {reduction_pct}%)")

    def test_empty_and_whitespace_prompt_handling_safety(self):
        """Handle empty and whitespace prompts safely without crashing or faking token savings."""
        svc = LMStudioService()

        # Token counting on empty strings
        empty_metrics = self.token_service.count_metrics("")
        self.assertEqual(empty_metrics.character_count, 0)
        self.assertEqual(empty_metrics.word_count, 0)
        self.assertEqual(empty_metrics.token_count, 0)

        # Comparison with 0 original tokens
        saved, pct = self.token_service.calculate_comparison(empty_metrics, empty_metrics)
        self.assertEqual(saved, 0)
        self.assertEqual(pct, 0.0)

        # LM Studio optimize prompt on empty / whitespace
        import asyncio
        res1 = asyncio.run(svc.optimize_prompt("", token_service=self.token_service))
        self.assertEqual(res1, "")

        res2 = asyncio.run(svc.optimize_prompt("   \n\t   ", token_service=self.token_service))
        self.assertEqual(res2, "   \n\t   ")

        print("[PASS] test_empty_and_whitespace_prompt_handling_safety")

    # --- ML Component Unit Tests ---

    def test_ml_classifier_training_and_evaluation_metrics(self):
        """Verify that the scikit-learn segment classifier trains and reports real evaluation metrics."""
        from ml.classifier import PromptSegmentClassifier
        clf = PromptSegmentClassifier()
        metrics = clf.get_evaluation_metrics()

        self.assertEqual(metrics["dataset_size"], 200)
        self.assertEqual(metrics["train_size"], 150)
        self.assertEqual(metrics["test_size"], 50)
        self.assertGreater(metrics["accuracy"], 0.70)
        self.assertGreater(metrics["f1_macro"], 0.70)
        self.assertEqual(len(metrics["classes"]), 5)
        self.assertIn("redundant_or_verbose", metrics["per_class"])
        print(f"[PASS] test_ml_classifier_training_and_evaluation_metrics (Accuracy: {metrics['accuracy']}, Macro F1: {metrics['f1_macro']})")

    def test_ml_classifier_segment_classification(self):
        """Verify that PromptSegmentClassifier identifies functional categories and confidence."""
        from ml.classifier import PromptSegmentClassifier
        from ml.dataset import ESSENTIAL_INSTRUCTION, REDUNDANT_OR_VERBOSE, CONSTRAINT_OR_QUANTITY

        clf = PromptSegmentClassifier()

        # Redundant filler
        label1, conf1 = clf.classify_segment("Hello there! Thank you very much in advance for your help.")
        self.assertEqual(label1, REDUNDANT_OR_VERBOSE)
        self.assertGreater(conf1, 0.0)

        # Essential task
        label2, conf2 = clf.classify_segment("Implement calculate_total(prices: list[float]) -> float.")
        self.assertEqual(label2, ESSENTIAL_INSTRUCTION)
        self.assertGreater(conf2, 0.0)

        # Hard constraint
        label3, conf3 = clf.classify_segment("Must run in O(log n) time complexity without external libraries.")
        self.assertEqual(label3, CONSTRAINT_OR_QUANTITY)
        self.assertGreater(conf3, 0.0)

        print("[PASS] test_ml_classifier_segment_classification")

    def test_ml_prompt_segmenter(self):
        """Verify prompt segmentation splits sentences and lists while preserving complexities and decimals."""
        from ml.classifier import segment_prompt

        prompt = (
            "Hello there! I need a Python 3.12 function.\n"
            "- Must run in O(log n) time.\n"
            "- Raise ValueError if invalid.\n"
            "Thank you very much!"
        )
        segments = segment_prompt(prompt)
        self.assertGreaterEqual(len(segments), 4)
        self.assertTrue(any("O(log n)" in s for s in segments))
        self.assertTrue(any("Python 3.12" in s for s in segments))
        print(f"[PASS] test_ml_prompt_segmenter (Extracted {len(segments)} segments)")

    def test_constraint_validator_catches_dropped_requirements(self):
        """Verify ConstraintValidator detects dropped quantities, formats, errors, and schema keys."""
        from ml.validator import ConstraintValidator

        constraints = [
            "Must run in O(log n) time complexity and limit memory to 256MB.",
            "Raise ValueError if price is negative.",
            "Return valid JSON with keys: 'vulnerability_type', 'severity_level'.",
        ]

        # Valid candidate: preserves all constraints
        cand_valid = (
            "Run in O(log n) with max 256MB. Raise ValueError on negative price. "
            "Return JSON with 'vulnerability_type' and 'severity_level'."
        )
        is_valid, missing = ConstraintValidator.validate_preservation(
            original_prompt="",
            candidate_prompt=cand_valid,
            constraint_segments=constraints,
        )
        self.assertTrue(is_valid)
        self.assertEqual(len(missing), 0)

        # Invalid candidate: dropped ValueError and 256MB
        cand_invalid = "Run in O(log n). Return JSON with 'vulnerability_type' and 'severity_level'."
        is_valid_inv, missing_inv = ConstraintValidator.validate_preservation(
            original_prompt="",
            candidate_prompt=cand_invalid,
            constraint_segments=constraints,
        )
        self.assertFalse(is_valid_inv)
        self.assertTrue(any("ValueError" in m for m in missing_inv))
        self.assertTrue(any("256MB" in m for m in missing_inv))
        print(f"[PASS] test_constraint_validator_catches_dropped_requirements (Correctly identified missing: {missing_inv})")

    def test_optimize_retries_when_constraint_dropped(self):
        """When candidate 1 drops a constraint, system retries and accepts candidate 2 if valid."""
        svc = LMStudioService()
        orig_prompt = "Act as Python expert. Implement func(x: int) -> int. Raise ValueError if x < 0. Thank you!"

        # Candidate 1 drops ValueError (fails validation)
        cand1_missing_constraint = "Implement func(x: int) -> int."
        # Candidate 2 retains ValueError (passes validation)
        cand2_valid = "Implement func(x: int) -> int. Raise ValueError if x < 0."

        with patch.object(svc, "check_health", new_callable=AsyncMock) as mock_health, \
             patch.object(svc, "_call_chat_completion", new_callable=AsyncMock) as mock_chat:

            mock_health.return_value = (True, ["gemma-4-e4b-it-qat"])
            mock_chat.side_effect = [cand1_missing_constraint, cand2_valid]

            import asyncio
            result, meta = asyncio.run(svc.optimize_prompt(orig_prompt, token_service=self.token_service, return_ml_metadata=True))

            self.assertEqual(result, cand2_valid)
            self.assertTrue(meta["retry_attempted"])
            self.assertTrue(meta["validation_passed"])
            self.assertEqual(mock_chat.call_count, 2)
            print("[PASS] test_optimize_retries_when_constraint_dropped (Retried and accepted valid candidate 2)")

    def test_get_ml_metrics_endpoint(self):
        """GET /api/ml/metrics returns 200 with verified training and evaluation metrics."""
        response = self.client.get("/api/ml/metrics")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["status"], "trained")
        self.assertEqual(data["metrics"]["dataset_size"], 200)
        self.assertEqual(data["metrics"]["train_size"], 150)
        self.assertEqual(data["metrics"]["test_size"], 50)
        self.assertIn("accuracy", data["metrics"])
        self.assertIn("f1_macro", data["metrics"])
        print(f"[PASS] test_get_ml_metrics_endpoint (Endpoint returned accurate metrics: Accuracy={data['metrics']['accuracy']})")

    # --- Phase 4 Regression Tests ---

    def test_regression_1_verbose_greeting_and_polite_wording_recognized_as_filler(self):
        """1. A verbose greeting and polite wording are recognized as potential filler."""
        from ml.classifier import PromptSegmentClassifier
        clf = PromptSegmentClassifier()
        prompt = (
            "Hello there! Good morning! I was really hoping that you could please help me out with something today.\n"
            "Write a binary search algorithm in Python that finds the index of a target element.\n"
            "Thank you very much in advance, I really appreciate all your valuable time and assistance!"
        )
        redundancies = clf.get_redundant_segments(prompt)
        self.assertGreater(len(redundancies), 0)
        self.assertTrue(any("hello there" in r.lower() or "good morning" in r.lower() for r in redundancies))
        self.assertTrue(any("thank you" in r.lower() or "appreciate" in r.lower() for r in redundancies))
        print(f"[PASS] test_regression_1_verbose_greeting_and_polite_wording_recognized_as_filler (Found: {redundancies})")

    def test_regression_2_python_task_with_formula_and_valueerror_not_classified_as_redundant(self):
        """2. A Python task with a formula and ValueError is not incorrectly classified entirely as redundant."""
        from ml.classifier import PromptSegmentClassifier
        from ml.dataset import REDUNDANT_OR_VERBOSE
        clf = PromptSegmentClassifier()
        prompt = (
            "Please write a function calculate_discount(price: float, discount: float) -> float "
            "using formula price * (1 - discount / 100) and raise ValueError if price < 0."
        )
        analysis = clf.classify_prompt(prompt)
        self.assertGreater(len(analysis), 0)
        for item in analysis:
            self.assertNotEqual(item["label"], REDUNDANT_OR_VERBOSE, "Essential task with formula/ValueError must not be redundant.")
            self.assertFalse(item["is_redundant"])
        print("[PASS] test_regression_2_python_task_with_formula_and_valueerror_not_classified_as_redundant")

    def test_regression_3_prompt_requiring_four_test_cases_preserves_number_four(self):
        """3. A prompt requiring exactly four test cases preserves the number four."""
        from ml.validator import ConstraintValidator
        orig = "Implement merge_sort(items: list[int]). Provide exactly four unit test cases covering edge cases."

        # Valid candidate: preserves number four
        valid_cand = "Implement merge_sort(items: list[int]). Provide four test cases for edge cases."
        is_valid, missing = ConstraintValidator.validate_preservation(orig, valid_cand)
        self.assertTrue(is_valid)
        self.assertEqual(len(missing), 0)

        # Invalid candidate: omits count of test cases
        invalid_cand = "Implement merge_sort(items: list[int]). Write unit tests covering edge cases."
        is_valid_inv, missing_inv = ConstraintValidator.validate_preservation(orig, invalid_cand)
        self.assertFalse(is_valid_inv)
        self.assertTrue(any("test case" in m.lower() for m in missing_inv))
        print(f"[PASS] test_regression_3_prompt_requiring_four_test_cases_preserves_number_four (Detected missing: {missing_inv})")

    def test_regression_4_discount_function_preserves_boundaries_and_formula(self):
        """4. A discount function prompt preserves both input boundaries and the exact calculation formula."""
        from ml.validator import ConstraintValidator
        orig = (
            "Implement calculate_discount(price: float, discount: float) -> float.\n"
            "Ensure 0 <= discount <= 100 and price >= 0.\n"
            "Compute total using formula: price * (1 - discount / 100)."
        )

        # Candidate 1: valid - preserves boundary and formula
        cand_valid = (
            "Implement calculate_discount(price: float, discount: float) -> float. "
            "Require 0 <= discount <= 100 and price >= 0. "
            "Formula: price * (1 - discount / 100)."
        )
        val_v, miss_v = ConstraintValidator.validate_preservation(orig, cand_valid)
        self.assertTrue(val_v)
        self.assertEqual(len(miss_v), 0)

        # Candidate 2: invalid - missing formula
        cand_no_formula = (
            "Implement calculate_discount(price: float, discount: float) -> float. "
            "Require 0 <= discount <= 100 and price >= 0. Apply standard discount."
        )
        val_f, miss_f = ConstraintValidator.validate_preservation(orig, cand_no_formula)
        self.assertFalse(val_f)
        self.assertTrue(any("formula" in m.lower() for m in miss_f))

        # Candidate 3: invalid - missing boundary
        cand_no_bound = (
            "Implement calculate_discount(price: float, discount: float) -> float. "
            "Formula: price * (1 - discount / 100)."
        )
        val_b, miss_b = ConstraintValidator.validate_preservation(orig, cand_no_bound)
        self.assertFalse(val_b)
        self.assertTrue(any("boundary" in m.lower() for m in miss_b))
        print("[PASS] test_regression_4_discount_function_preserves_boundaries_and_formula")

    def test_regression_5_required_markdown_sections_not_silently_removed(self):
        """5. Required Markdown sections are not silently removed."""
        from ml.validator import ConstraintValidator
        orig = (
            "Review the code security. Structure response with three sections: "
            "### Overview, ### Findings, and ### Remediation."
        )

        # Valid candidate: preserves all three sections
        cand_valid = (
            "Review code security. Output sections: ### Overview, ### Findings, and ### Remediation."
        )
        val_v, miss_v = ConstraintValidator.validate_preservation(orig, cand_valid)
        self.assertTrue(val_v)
        self.assertEqual(len(miss_v), 0)

        # Invalid candidate: dropped ### Findings and ### Remediation
        cand_dropped = "Review code security. Provide ### Overview with notes."
        val_inv, miss_inv = ConstraintValidator.validate_preservation(orig, cand_dropped)
        self.assertFalse(val_inv)
        self.assertTrue(any("Findings" in m or "Remediation" in m for m in miss_inv))
        print(f"[PASS] test_regression_5_required_markdown_sections_not_silently_removed (Detected: {miss_inv})")

    def test_regression_6_candidate_missing_critical_requirement_rejected_or_retried(self):
        """6. A candidate missing a critical requirement is rejected or retried."""
        svc = LMStudioService()
        orig = "Implement calculate_tax(income: float). Raise ValueError if income < 0. Thank you!"

        # Attempt 1 drops ValueError (rejected), Attempt 2 preserves ValueError (accepted)
        cand1_dropped = "Implement calculate_tax(income: float)."
        cand2_valid = "Implement calculate_tax(income: float). Raise ValueError if income < 0."

        with patch.object(svc, "check_health", new_callable=AsyncMock) as mock_health, \
             patch.object(svc, "_call_chat_completion", new_callable=AsyncMock) as mock_chat:
            mock_health.return_value = (True, ["gemma-4-e4b-it-qat"])
            mock_chat.side_effect = [cand1_dropped, cand2_valid]

            import asyncio
            result, meta = asyncio.run(svc.optimize_prompt(orig, token_service=self.token_service, return_ml_metadata=True))

            self.assertEqual(result, cand2_valid)
            self.assertTrue(meta["retry_attempted"])
            self.assertTrue(meta["validation_passed"])
            self.assertFalse(meta["original_retained"])
            self.assertEqual(mock_chat.call_count, 2)
            print("[PASS] test_regression_6_candidate_missing_critical_requirement_rejected_or_retried")

    def test_regression_7_if_retry_validation_fails_original_prompt_returned(self):
        """7. If retry validation fails, the original prompt is returned."""
        svc = LMStudioService()
        orig = "Implement calculate_tax(income: float). Raise ValueError if income < 0. Thank you!"

        # Both attempts drop the critical ValueError requirement
        cand1_dropped = "Implement calculate_tax(income: float)."
        cand2_still_dropped = "Tax calculation function for income."

        with patch.object(svc, "check_health", new_callable=AsyncMock) as mock_health, \
             patch.object(svc, "_call_chat_completion", new_callable=AsyncMock) as mock_chat:
            mock_health.return_value = (True, ["gemma-4-e4b-it-qat"])
            mock_chat.side_effect = [cand1_dropped, cand2_still_dropped]

            import asyncio
            result, meta = asyncio.run(svc.optimize_prompt(orig, token_service=self.token_service, return_ml_metadata=True))

            # Must fall back to the original prompt verbatim!
            self.assertEqual(result, orig)
            self.assertTrue(meta["original_retained"])
            self.assertFalse(meta["validation_passed"])
            self.assertTrue(meta["retry_attempted"])
            self.assertGreater(len(meta["missing_constraints"]), 0)
            print("[PASS] test_regression_7_if_retry_validation_fails_original_prompt_returned")

    def test_regression_8_classifier_identifies_no_redundancies_reports_honestly(self):
        """8. If the classifier identifies no redundancies, the application still reports that honestly and does not invent a redundancy count."""
        from ml.classifier import PromptSegmentClassifier
        clf = PromptSegmentClassifier()
        concise_prompt = "Implement quicksort in C++ with O(n log n) average time complexity."

        redundancies = clf.get_redundant_segments(concise_prompt)
        self.assertEqual(len(redundancies), 0)

        analysis = clf.classify_prompt(concise_prompt)
        self.assertTrue(all(not a["is_redundant"] for a in analysis))
        print(f"[PASS] test_regression_8_classifier_identifies_no_redundancies_reports_honestly (Redundancies: {len(redundancies)})")

    def test_regression_9_token_counts_and_reduction_percentages_remain_mathematically_correct(self):
        """9. Token counts and reduction percentages remain mathematically correct."""
        # 1. Positive reduction
        orig_m = self.token_service.count_metrics("A very long verbose prompt containing unnecessary words and filler.")
        opt_m = self.token_service.count_metrics("Short prompt.")
        saved, pct = self.token_service.calculate_comparison(orig_m, opt_m)
        self.assertEqual(saved, orig_m.token_count - opt_m.token_count)
        self.assertEqual(pct, round((saved / orig_m.token_count) * 100, 2))

        # 2. Negative savings (expansion)
        saved_neg, pct_neg = self.token_service.calculate_comparison(opt_m, orig_m)
        self.assertEqual(saved_neg, opt_m.token_count - orig_m.token_count)
        self.assertEqual(pct_neg, round((saved_neg / opt_m.token_count) * 100, 2))

        # 3. Zero savings
        saved_zero, pct_zero = self.token_service.calculate_comparison(opt_m, opt_m)
        self.assertEqual(saved_zero, 0)
        self.assertEqual(pct_zero, 0.0)
        print(f"[PASS] test_regression_9_token_counts_and_reduction_percentages_remain_mathematically_correct (Saved: {saved}, Pct: {pct}%)")

    def test_regression_10_existing_api_and_frontend_behavior_compatible(self):
        """10. Existing API and frontend behavior remains compatible."""
        # Health check endpoint
        res_h = self.client.get("/api/health")
        self.assertEqual(res_h.status_code, 200)
        data_h = res_h.json()
        self.assertIn("lmstudio_available", data_h)
        self.assertIn("status", data_h)

        # Analyze endpoint
        res_a = self.client.post("/api/analyze", json={"prompt": "Test prompt.", "context_budget": 4096})
        self.assertEqual(res_a.status_code, 200)
        data_a = res_a.json()
        self.assertIn("token_count", data_a)
        self.assertIn("character_count", data_a)

        # Optimize endpoint schema with ml_analysis
        with patch.object(lmstudio_service, "optimize_prompt", new_callable=AsyncMock) as mock_opt:
            mock_opt.return_value = ("Test prompt.", {
                "segments": [],
                "redundant_segments": [],
                "essential_constraints": [],
                "validation_passed": True,
                "missing_constraints": [],
                "retry_attempted": False,
                "original_retained": True,
                "classifier_metrics": {},
            })
            res_o = self.client.post("/api/optimize", json={"prompt": "Test prompt.", "context_budget": 4096})
            self.assertEqual(res_o.status_code, 200)
            data_o = res_o.json()
            self.assertIn("original_prompt", data_o)
            self.assertIn("optimized_prompt", data_o)
            self.assertIn("tokens_saved", data_o)
            self.assertIn("reduction_percentage", data_o)
            self.assertIn("ml_analysis", data_o)
        print("[PASS] test_regression_10_existing_api_and_frontend_behavior_compatible")

    # --- Task Required Test Cases (1 to 10) ---

    TEST_PROMPT_CALCULATE_AVERAGE = (
        "Create a Python function named `calculate_average(marks)` that accepts a list of student marks and "
        "returns the average using the formula `sum(marks) / len(marks)`. "
        "The list must contain at least one mark, and every mark must be between 0 and 100 inclusive. "
        "Raise a `ValueError` if the list is empty or contains an invalid mark. "
        "Do not use external libraries for the calculation. "
        "Include exactly 4 test cases covering normal marks, all-zero marks, all-100 marks, and an empty list. "
        "Return the Python code first, followed by a table containing all 4 test cases and their expected results."
    )

    def test_required_1_valid_optimization(self):
        """Test 1: Valid Optimization — candidate preserves all required elements from original prompt."""
        from ml.validator import ConstraintValidator
        cand = (
            "Create calculate_average(marks) to compute average student marks using formula sum(marks) / len(marks). "
            "List must contain at least one mark, each between 0 and 100 inclusive. "
            "Raise ValueError if list is empty or contains an invalid mark. "
            "Do not use external libraries for the calculation. "
            "Include exactly 4 test cases (normal marks, all-zero marks, all-100 marks, empty list). "
            "Return Python code first, followed by a table containing all 4 test cases and expected results."
        )
        is_valid, missing = ConstraintValidator.validate_preservation(self.TEST_PROMPT_CALCULATE_AVERAGE, cand)
        self.assertTrue(is_valid, f"Expected valid optimization to pass, but missing: {missing}")
        self.assertEqual(len(missing), 0)
        print("[PASS] test_required_1_valid_optimization")

    def test_required_2_missing_formula(self):
        """Test 2: Missing Formula — candidate removes sum(marks) / len(marks) without equivalent."""
        from ml.validator import ConstraintValidator
        cand = (
            "Create calculate_average(marks) to compute average student marks. "
            "List must contain at least one mark, each between 0 and 100 inclusive. "
            "Raise ValueError if list is empty or contains an invalid mark. "
            "Do not use external libraries for the calculation. "
            "Include exactly 4 test cases (normal marks, all-zero marks, all-100 marks, empty list). "
            "Return Python code first, followed by a table containing all 4 test cases and expected results."
        )
        is_valid, missing = ConstraintValidator.validate_preservation(self.TEST_PROMPT_CALCULATE_AVERAGE, cand)
        self.assertFalse(is_valid)
        self.assertTrue(any("formula" in m.lower() and "sum(marks) / len(marks)" in m for m in missing), f"Missing formula not reported: {missing}")
        print(f"[PASS] test_required_2_missing_formula (Reported: {missing})")

    def test_required_3_missing_exception(self):
        """Test 3: Missing Exception — candidate removes required ValueError behavior."""
        from ml.validator import ConstraintValidator
        cand = (
            "Create calculate_average(marks) to compute average student marks using formula sum(marks) / len(marks). "
            "List must contain at least one mark, each between 0 and 100 inclusive. "
            "Return None or handle empty/invalid marks silently without raising an error. "
            "Do not use external libraries for the calculation. "
            "Include exactly 4 test cases (normal marks, all-zero marks, all-100 marks, empty list). "
            "Return Python code first, followed by a table containing all 4 test cases and expected results."
        )
        is_valid, missing = ConstraintValidator.validate_preservation(self.TEST_PROMPT_CALCULATE_AVERAGE, cand)
        self.assertFalse(is_valid)
        self.assertTrue(any("ValueError" in m for m in missing), f"Missing ValueError not reported: {missing}")
        print(f"[PASS] test_required_3_missing_exception (Reported: {missing})")

    def test_required_4_missing_boundary(self):
        """Test 4: Missing Boundary — candidate removes inclusive 0-to-100 range requirement."""
        from ml.validator import ConstraintValidator
        cand = (
            "Create calculate_average(marks) to compute average student marks using formula sum(marks) / len(marks). "
            "List must contain at least one mark. "
            "Raise ValueError if list is empty or contains an invalid mark. "
            "Do not use external libraries for the calculation. "
            "Include exactly 4 test cases (normal marks, all-zero marks, all-100 marks, empty list). "
            "Return Python code first, followed by a table containing all 4 test cases and expected results."
        )
        is_valid, missing = ConstraintValidator.validate_preservation(self.TEST_PROMPT_CALCULATE_AVERAGE, cand)
        self.assertFalse(is_valid)
        self.assertTrue(any("boundary" in m.lower() or "0" in m for m in missing), f"Missing boundary not reported: {missing}")
        print(f"[PASS] test_required_4_missing_boundary (Reported: {missing})")

    def test_required_5_incorrect_test_count(self):
        """Test 5: Incorrect Test Count — original requires exactly 4 test cases, candidate specifies 14."""
        from ml.validator import ConstraintValidator
        cand = (
            "Create calculate_average(marks) to compute average student marks using formula sum(marks) / len(marks). "
            "List must contain at least one mark, each between 0 and 100 inclusive. "
            "Raise ValueError if list is empty or contains an invalid mark. "
            "Do not use external libraries for the calculation. "
            "Include exactly 14 test cases covering edge cases. "
            "Return Python code first, followed by a table containing all 14 test cases and expected results."
        )
        is_valid, missing = ConstraintValidator.validate_preservation(self.TEST_PROMPT_CALCULATE_AVERAGE, cand)
        self.assertFalse(is_valid)
        self.assertTrue(any("test case count" in m.lower() for m in missing), f"Incorrect test count not reported: {missing}")
        print(f"[PASS] test_required_5_incorrect_test_count (Reported: {missing})")

    def test_required_6_missing_prohibition(self):
        """Test 6: Missing Prohibition — original prohibits external libraries, candidate omits it."""
        from ml.validator import ConstraintValidator
        cand = (
            "Create calculate_average(marks) to compute average student marks using formula sum(marks) / len(marks). "
            "List must contain at least one mark, each between 0 and 100 inclusive. "
            "Raise ValueError if list is empty or contains an invalid mark. "
            "Include exactly 4 test cases (normal marks, all-zero marks, all-100 marks, empty list). "
            "Return Python code first, followed by a table containing all 4 test cases and expected results."
        )
        is_valid, missing = ConstraintValidator.validate_preservation(self.TEST_PROMPT_CALCULATE_AVERAGE, cand)
        self.assertFalse(is_valid)
        self.assertTrue(any("prohibition" in m.lower() for m in missing), f"Missing prohibition not reported: {missing}")
        print(f"[PASS] test_required_6_missing_prohibition (Reported: {missing})")

    def test_required_7_missing_output_ordering(self):
        """Test 7: Missing Output Ordering — candidate requests table but does not specify Python code first."""
        from ml.validator import ConstraintValidator
        cand = (
            "Create calculate_average(marks) to compute average student marks using formula sum(marks) / len(marks). "
            "List must contain at least one mark, each between 0 and 100 inclusive. "
            "Raise ValueError if list is empty or contains an invalid mark. "
            "Do not use external libraries for the calculation. "
            "Include exactly 4 test cases (normal marks, all-zero marks, all-100 marks, empty list). "
            "Return a table containing all 4 test cases and expected results, followed by the Python code."
        )
        is_valid, missing = ConstraintValidator.validate_preservation(self.TEST_PROMPT_CALCULATE_AVERAGE, cand)
        self.assertFalse(is_valid)
        self.assertTrue(any("output ordering" in m.lower() for m in missing), f"Missing output ordering not reported: {missing}")
        print(f"[PASS] test_required_7_missing_output_ordering (Reported: {missing})")

    def test_required_8_genuine_filler(self):
        """Test 8: Genuine Filler — identifies 'Hello!' or 'I hope you are doing well!' without losing task."""
        from ml.classifier import PromptSegmentClassifier
        clf = PromptSegmentClassifier()
        prompt = (
            "Hello! I hope you are doing well! "
            + self.TEST_PROMPT_CALCULATE_AVERAGE
            + " Thanks!"
        )
        classified = clf.classify_prompt(prompt)
        redundant_segments = [c["segment"] for c in classified if c["is_redundant"]]
        essential_segments = [c["segment"] for c in classified if c["is_essential"] or c["is_constraint"]]

        self.assertTrue(any("hello" in r.lower() for r in redundant_segments), "Hello should be classified as redundant")
        self.assertTrue(any("hope you are doing well" in r.lower() for r in redundant_segments), "I hope you are doing well should be redundant")
        self.assertTrue(any("thanks" in r.lower() for r in redundant_segments), "Thanks should be redundant")

        # Technical instructions and constraints must NOT be lost
        self.assertTrue(any("calculate_average" in e for e in essential_segments), "calculate_average must be preserved")
        self.assertTrue(any("ValueError" in e for e in essential_segments), "ValueError must be preserved")
        self.assertTrue(any("sum(marks)" in e for e in essential_segments), "Formula segment must be preserved")
        print(f"[PASS] test_required_8_genuine_filler (Found redundant filler: {redundant_segments})")

    def test_required_9_technical_requirement_protection(self):
        """Test 9: Technical Requirement Protection — segments with technical requirements not classified as redundant."""
        from ml.classifier import PromptSegmentClassifier
        clf = PromptSegmentClassifier()
        tech_segments = [
            "Create a Python function named `calculate_average(marks)` that accepts a list of student marks.",
            "The list must contain at least one mark, and every mark must be between 0 and 100 inclusive.",
            "Raise a `ValueError` if the list is empty or contains an invalid mark.",
            "Do not use external libraries for the calculation.",
            "Include exactly 4 test cases covering normal marks, all-zero marks, all-100 marks, and an empty list.",
            "Return the Python code first, followed by a table containing all 4 test cases and their expected results.",
        ]
        for seg in tech_segments:
            label, conf = clf.classify_segment(seg)
            self.assertNotEqual(
                label,
                "redundant_or_verbose",
                f"Technical requirement segment incorrectly classified as redundant: '{seg}'",
            )
        print("[PASS] test_required_9_technical_requirement_protection")

    def test_required_10_empty_candidate(self):
        """Test 10: Empty Candidate — optimizer produces empty candidate, validation fails safely, original retained."""
        from ml.validator import ConstraintValidator
        is_valid, missing = ConstraintValidator.validate_preservation(self.TEST_PROMPT_CALCULATE_AVERAGE, "")
        self.assertFalse(is_valid)
        self.assertTrue(any("empty" in m.lower() for m in missing))

        # Also test with LMStudioService fallback
        svc = LMStudioService()
        with patch.object(svc, "check_health", new_callable=AsyncMock) as mock_health, \
             patch.object(svc, "_call_chat_completion", new_callable=AsyncMock) as mock_chat:
            mock_health.return_value = (True, ["gemma-4-e4b-it-qat"])
            mock_chat.return_value = "" # Empty response from model

            import asyncio
            result, meta = asyncio.run(svc.optimize_prompt(
                self.TEST_PROMPT_CALCULATE_AVERAGE,
                token_service=self.token_service,
                return_ml_metadata=True,
            ))
            # Safely retained original prompt
            self.assertEqual(result, self.TEST_PROMPT_CALCULATE_AVERAGE)
            self.assertFalse(meta["validation_passed"])
            self.assertTrue(meta["original_retained"])
            self.assertTrue(any("empty" in m.lower() for m in meta["missing_constraints"]))
        print("[PASS] test_required_10_empty_candidate")


if __name__ == "__main__":
    unittest.main()

