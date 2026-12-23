# 13. Testing

## 13.1 Introduction to Software Testing

Software testing systematically verifies that an application satisfies its functional specifications, enforces boundary conditions, handles faults cleanly, and avoids regressions as new features are integrated. For **AI Context Window Manager**, thorough testing is especially vital because the system coordinates deterministic tokenization, probabilistic ML text classification, stochastic local LLM inference (**LM Studio** + `gemma-4-e4b-it-qat`), and live third-party browser DOM extraction across **ChatGPT**, **Google Gemini**, and **Claude**.

A defect in prompt compression—such as dropping a mathematical formula, altering a numeric bound, misclassifying an instruction noun as filler, leaking raw stack traces, or auto-submitting a prompt—would silently corrupt engineering intent. Consequently, the project adopts a **multi-layered verification strategy**:
1. **Isolated Automated Python Suite (`backend/`):** `62` `unittest` cases exercising REST routes, Pydantic v2 validation, `TokenService`, `PromptSegmentClassifier`, `ConstraintValidator`, SSE streaming/truncation handling, and comparison math using `TestClient` and `AsyncMock` without requiring a live LM Studio instance.
2. **Automated JavaScript Integration Suites (`extension/tests/`):** `node --check` syntax verification across all `11` `.js` files plus `4` Node.js integration suites using `vm` sandboxes, mocked DOM trees, mocked `chrome.*` APIs, and a local Node `http` server.
3. **Live Local-Model & Negative HTTP Verification (`PHASE8_E2E_TEST_REPORT.md`):** Prior end-to-end HTTP runs (`2026-12-10`) against live FastAPI (`127.0.0.1:18001` / `18099`) and live LM Studio (`127.0.0.1:1234/v1`).
4. **Manual Chromium Browser Verification:** Earlier Phases 1–2 manual checks in Microsoft Edge (`edge://extensions/`) plus the still-pending live Edge E2E checklist (`M-01`–`M-08`).

---

## 13.2 Testing Objectives

Testing activities across the repository target ten explicit objectives:

1. **Verify Prompt Input Validation:** Ensure empty, whitespace-only, missing `prompt`, `> 100,000`-character, and invalid `context_budget` (`< 256` or `> 2,000,000`) inputs fail deterministically with HTTP `422` or client `VALIDATION_ERROR`.
2. **Verify Deterministic Token Counting:** Confirm `POST /api/analyze` and `POST /api/optimize` evaluate both original and optimized prompts using the same `tiktoken` (`cl100k_base`) engine and compute exact signed `tokens_saved` and `reduction_percentage`.
3. **Verify ML Segment Classification:** Confirm `PromptSegmentClassifier` trains cleanly on `200` segments (`5` classes), reports genuine `75/25` evaluation metrics via `GET /api/ml/metrics`, and protects polite-wrapped technical clauses via guardrails.
4. **Verify Local LM Studio Integration:** Confirm `LMStudioService` probes `/models`, streams `/chat/completions`, disables reasoning cleanly (`reasoning_effort="none"` with `400` fallback), rejects truncated outputs (`finish_reason == "length"`), and respects `90.0s`/`240.0s` timeouts.
5. **Verify Optimization Output & Response Cleaning:** Confirm `<think>`/`<thought>` tags, preambles, trailing explanations, and outer code fences are stripped cleanly without altering essential requirements.
6. **Verify Constraint Validation & Retry/Fallback:** Confirm `ConstraintValidator` catches dropped formulas, boundaries, instruction nouns, enum states, prohibitions, and section headers across `17` extracted keys (`14` active groups), executes at most `1` retry, and retains the original prompt verbatim (`is_fallback=True`) when unsafe or unreduced.
7. **Verify API Responses & Error Sanitization:** Confirm `422`, `404`, `502`, `503`, and `500` JSON responses omit Python stack traces (`Traceback`) and preserve CORS localhost rules (`allow_credentials=False`).
8. **Verify Browser Extension Functionality:** Confirm `background.js` sender verification and message allowlisting (`PING_ADAPTER`, `GET_PLATFORM_STATE`, `READ_PROMPT`), `BackendApiClient` error mapping and single-flight locking, Side Panel state transitions, and DOM extraction across ChatGPT, Gemini, and Claude adapters.
9. **Verify Web Frontend Dashboard Behaviour:** Confirm `frontend/app.js` targets `http://127.0.0.1:18001/api`, uses live `/api/analyze` counts, formats `.toFixed(2)%`, and surfaces `is_fallback` + `ml_analysis.fallback_reason`.
10. **Verify Human-in-the-Loop Safety & Clipboard Handling:** Confirm zero automatic prompt pasting or submission occurs and clipboard denial degrades gracefully without losing prompt output.

---

## 13.3 Testing Environment

Verified environment specifications observed directly from `backend/venv/`, Node.js runtime, `extension/manifest.json`, and `PHASE8_E2E_TEST_REPORT.md`:

| Environment Component | Verified Specification |
|---|---|
| **Operating System** | Microsoft Windows 11 Home Single Language (`10.0.26300`, 64-bit) *(Intel Core 5 210H, `15.65 GB` RAM, integrated Intel Graphics)* |
| **Python Runtime** | Python `3.13.16` (`backend/venv/`) |
| **Backend Framework & Server** | FastAPI `0.162.0` (`starlette 1.10.0`), Uvicorn `0.54.0`, Pydantic `2.14.1`, HTTPX `0.28.1`, `python-dotenv 1.2.4` |
| **Tokenizer & ML Libraries** | `tiktoken 0.14.0` (`cl100k_base`, local cache `backend/data/9b5ad71b2ce5302211f9c61530b329a4922fc6a4`), `scikit-learn 1.9.1` (`numpy 2.5.4`, `scipy 1.18.1`) |
| **Frontend & Extension Stack** | HTML5, CSS3, Vanilla JS (ES6+), Chromium Extension Manifest V3 (`sidePanel` permission only) |
| **Node.js Runtime** | Node.js `v24.14.1` |
| **Testing Frameworks & Harnesses** | Python `unittest`, `unittest.mock` (`AsyncMock`, `patch`), `fastapi.testclient.TestClient`; Node.js built-in `assert`, `vm`, `http`, `node --check` |
| **Backend Target Port** | `http://127.0.0.1:18001` *(passed via `uvicorn --port 18001`; `.env`/`.env.example` default `BACKEND_PORT=8000`)* |
| **Local LLM Server & Model** | LM Studio (`http://127.0.0.1:1234/v1`) serving `gemma-4-e4b-it-qat` (`arch: gemma4`, `Q4_0`, `loaded_context_length: 8192`) |

---

## 13.4 Testing Methodologies

| Methodology | Automated vs. Manual | Scope and Execution Mechanism |
|---|---|---|
| **Unit Testing** | **Automated** | Isolates individual backend helpers (`TokenService`, `PromptSegmentClassifier.classify_segment`, `clean_optimized_response`, `ConstraintValidator.validate_comprehensive`) using deterministic assertions in `backend/test_api.py`. |
| **Integration Testing** | **Automated** | Combines FastAPI + `PromptSegmentClassifier` + `TokenService` + `ConstraintValidator` with mocked `LMStudioService` calls (`test_comparison_scenarios.py`), and tests extension `background.js` + `sidepanel.js` + `BackendApiClient` + `frontend/app.js` inside Node `vm` sandboxes against a local `http` server (`e2e-integration.test.js`). |
| **API & Validation Testing** | **Automated + Live HTTP** | Verifies `/api/health`, `/api/analyze`, `/api/optimize`, `/api/ml/metrics`, CORS headers, and HTTP `422` / `404` / `502` / `503` / `500` JSON contracts via `TestClient` and live `127.0.0.1:18001` HTTP probes (`PHASE8_E2E_TEST_REPORT.md`). |
| **Functional & Error-Handling Testing** | **Automated** | Validates empty candidates, truncated SSE (`finish_reason="length"`), traceback suppression, mid-flight tab switches, retry exhaustion, fallback retention, and clipboard permission denial. |
| **Browser Extension Adapter Testing** | **Automated (Mocked DOM)** | Executes `chatgpt-adapter.test.js`, `gemini-adapter.test.js`, and `claude-adapter.test.js` against synthetic DOM trees (`ProseMirror`, Quill `.ql-editor`, Shadow DOM, `<textarea>`, sidebars, `/auth/`, `/login`) in Node.js `vm`. |
| **End-to-End & Manual Browser Testing** | **Historical Live HTTP + Pending Manual Edge** | Live HTTP + Gemma benchmarks (`E2E-OPT-01`–`07`) executed on `2026-12-10` (`PHASE8_E2E_TEST_REPORT.md`); Phases 1–2 Edge load passed manually; full interactive Edge matrix **`M-01`–`M-08` remains pending user execution**. |
| **Performance / Latency Observation** | **Measured During Live Runs** | Wall-clock optimization durations (`4.13s–45.40s`) and observed ~`5–7 tok/s` hardware throughput recorded in `PHASE8_E2E_TEST_REPORT.md` (not load-tested under multi-user concurrency). |

---

## 13.5 Test Case Documentation

All 18 required test scenarios below map strictly to observed source implementations and verified test outputs (`2026-12-23` local automated execution, `2026-12-10` Phase 8 live report, or explicit `Not Executed` where no dedicated automated test ran):

| Test ID | Test Scenario | Input | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| **TC-01** | Valid prompt analysis | `"This is a clean, academic prompt test for context window analysis."`, `budget=4096` (`test_analyze_valid_prompt`) | HTTP `200`, `character_count=67`, `word_count=11`, `token_count > 0`, `tiktoken (cl100k_base)` | HTTP `200`, `token_count=13`, exact chars/words (`test_api.py`, verified `2026-12-23`) | **Passed** *(Automated)* |
| **TC-02** | Empty prompt validation | `{"prompt": "", "context_budget": 4096}` (`test_analyze_empty_and_whitespace_prompts`, `test_scenario_4`) | HTTP `422` Validation Error; client raises `VALIDATION_ERROR` | HTTP `422` returned cleanly on `/api/analyze` and `/api/optimize` (`2026-12-23`) | **Passed** *(Automated)* |
| **TC-03** | Whitespace-only input | `{"prompt": "   \n\t   "}` (`test_api.py`, `e2e-integration.test.js`, `PHASE8_E2E_TEST_REPORT.md`) | HTTP `422` JSON without traceback; client rejects `'   '` | HTTP `422` in `TestClient`, Node `assert.rejects`, and Phase 8 live `18001` check | **Passed** *(Automated + Live)* |
| **TC-04** | Maximum prompt length (`> 100,000` chars) | `'a'.repeat(100001)` (`e2e-integration.test.js`, Phase 8 live `18001`) | Client `BackendApiClient` throws `VALIDATION_ERROR`; FastAPI returns HTTP `422` | Client `VALIDATION_ERROR` passed (`2026-12-23`); live `18001` returned HTTP `422` (`2026-12-10`) | **Passed** *(JS Automated + Phase 8 Live)* |
| **TC-05** | Invalid context budget | `{"prompt": "Valid text", "context_budget": 10}` (`test_scenario_6_failed_api_request`) | HTTP `422` Validation Error (`context_budget >= 256`) | HTTP `422` `"Validation Error"` (`test_comparison_scenarios.py`, `2026-12-23`) | **Passed** *(Automated)* |
| **TC-06** | Fair token counting & delta math | Same prompt text measured via `TokenService` (`test_metric_calculation_accuracy_all_formulas`) | `tokens_saved = orig - opt`; `reduction_percentage = round((saved / orig) * 100, 2)` | Saved `7`, `53.85%` (`test_api.py`, `2026-12-23`); live `/api/analyze` matched `/api/optimize` (`140` tok UI screenshot) | **Passed** *(Automated + Live)* |
| **TC-07** | Heuristic tokenizer fallback (`is_estimate=True`) | `TokenService` when `tiktoken` / `cl100k_base` cache unavailable | Falls back to `math.ceil(len(text) / 4.0)` with `is_estimate=True` | Logic verified in `token_service.py`, **no dedicated automated unit test executes this offline fallback branch** | **Not Executed** *(Code-Verified Only)* |
| **TC-08** | ML prompt classification & guardrails | `PromptSegmentClassifier` (`200` segments) + polite technical tasks (`test_classifier_preserves_polite_wrapped_technical_requirements`) | Stratified `75/25` metrics reported on `/api/ml/metrics`; `act/add/provide/include/ensure/docstrings` never flagged redundant | `Accuracy=0.88`, `Macro F1=0.8738`; polite technical tasks protected (`2026-12-23`) | **Passed** *(Automated)* |
| **TC-09** | LM Studio unavailable (`503`) | `LMStudioConnectionError` / offline `:1234` (`test_optimize_when_lmstudio_offline_returns_503`, `e2e-integration.test.js`) | HTTP `503` `"LM Studio Unavailable"` + port `1234` hint; client maps `LMSTUDIO_UNAVAILABLE` | Passed in Python `TestClient` and Node mock server (`2026-12-23`); live manual `M-07` pending | **Passed** *(Automated)* |
| **TC-10** | Model not loaded (`404`) | `LMStudioModelNotFoundError` (`test_optimize_model_not_installed_returns_404`, `e2e-integration.test.js`) | HTTP `404` `"Model Not Loaded"` + `gemma-4-e4b-it-qat` recommendation; client maps `MODEL_NOT_LOADED` | Passed in Python `TestClient` and Node mock server (`2026-12-23`); live manual `M-07` pending | **Passed** *(Automated)* |
| **TC-11** | Successful optimization | Verbose/technical prompts (`test_optimize_successful_with_mock`, `E2E-OPT-01`, `03`, `04`, `06`, `07`) | Filler removed, tokens reduced (`> 0`), technical constraints intact | Mocked `18` tok saved (`36.73%`, `2026-12-23`); live Gemma `E2E-OPT-01..07` saved `5.29%–35.29%` (`2026-12-10`) | **Passed** *(Mocked Automated + Phase 8 Live)* |
| **TC-12** | Constraint validation failure | Candidate drops `sum(marks) / len(marks)`, `numbers`, `ValueError`, bounds, or `webhooks` (`test_api.py`) | `ConstraintValidator.validate_comprehensive()` returns `is_valid=False` with `missing_critical` | Scattered `sum/len`, dropped `numbers`, altered `45s`/`100000`, missing `ValueError` all rejected (`2026-12-23`) | **Passed** *(Automated)* |
| **TC-13** | Single-retry behaviour | Attempt 1 drops constraint or expands tokens (`test_longer_output_retries_and_returns_shorter_retry`, `test_optimize_retries_when_constraint_dropped`) | Executes **Attempt 2** (`RETRY_OPTIMIZER_PROMPT` + feedback) and accepts if shorter & valid | Confirmed retry runs once and returns Candidate 2 (`2026-12-23`) | **Passed** *(Automated)* |
| **TC-14** | Original prompt fallback | Attempt 1 & Attempt 2 fail validation or do not reduce tokens (`test_regression_7`, `E2E-OPT-02` on `18099`) | Retains `original_prompt` verbatim, `is_fallback=True`, `0` saved, non-empty `fallback_reason` | Retained verbatim in `test_api.py`, `test_comparison_scenarios.py` (`2026-12-23`), and live `E2E-OPT-02` (`2026-12-10`) | **Passed** *(Automated + Phase 8 Live)* |
| **TC-15** | API error responses & sanitization | `502` timeout, `500` unhandled exception, malformed JSON (`test_unhandled_exception_does_not_leak_stack_trace`, `e2e-integration.test.js`) | JSON `502`/`500`/`422` without `Traceback` or secret paths; client strips HTML `500` | Passed across Python `TestClient`, Node `http` fault server (`2026-12-23`), and Phase 8 live `18001` | **Passed** *(Automated + Phase 8 Live)* |
| **TC-16** | Browser extension platform detection | URL routing across `chatgpt.com`, `gemini.google.com`, `claude.ai`, `/auth/`, `example.com` | Identifies supported platforms, rejects `/auth/`/`/login` & unsupported domains, rejects foreign `sender.id` | Passed in `chatgpt-adapter.test.js`, `gemini-adapter.test.js`, `claude-adapter.test.js`, `e2e-integration.test.js` (`2026-12-23`, mocked DOM) | **Passed** *(Mocked)* / **Pending Live (`M-01`–`M-05`)** |
| **TC-17** | Manual prompt extraction (**Read Prompt**) | Clicking **Read Prompt** on ProseMirror, Quill/Shadow DOM bullets, `<textarea>`, dynamic mount | Extracts multiline text, lists, and code blocks; excludes sidebars/history; zero auto-submit | Passed across all 3 mocked adapter suites (`2026-12-23`), including Gemini 3-bullet calculator regression | **Passed** *(Mocked)* / **Pending Live (`M-01`–`M-03`)** |
| **TC-18** | Manual clipboard copying & permission denial | Click Copy button (`navigator.clipboard.writeText` allowed vs. throws `Denied`) | Writes `optimized_prompt` to clipboard on allow; shows clear manual-copy error on deny | Passed in `e2e-integration.test.js` (`2026-12-23`, mocked clipboard); live manual `M-01`–`M-03` pending | **Passed** *(Mocked)* / **Pending Live (`M-01`–`M-03`)** |

---

## 13.6 Backend Testing

The Python test codebase resides in `backend/` and runs via Python's standard `unittest` runner without external test runner plugins or live LM Studio dependencies:

```powershell
cd "c:\AI context Manager\backend"
.\venv\Scripts\python.exe -m unittest test_api test_comparison_scenarios -v
```

- **`backend/test_api.py` (`TestPromptOptimizerAPI`, `55` test methods):**
  - **API & Health (`test_health_endpoint_*`, `test_get_ml_metrics_endpoint`):** Verifies `/api/health` offline/online schemas (including legacy `ollama_available` alias) and `/api/ml/metrics` (`Accuracy=0.88`, `Macro F1=0.8738`).
  - **Pydantic & Endpoint Validation (`test_analyze_*`, `test_empty_and_whitespace_*`):** Tests `422` validation on empty/whitespace inputs and exact `budget_utilization_pct` calculations.
  - **TokenService & Metric Math (`test_metric_calculation_accuracy_all_formulas`, `test_regression_9_*`, `test_optimize_token_expansion_honesty`):** Checks `tokens_saved`, `reduction_percentage`, and honest negative savings when outputs expand.
  - **PromptSegmentClassifier (`test_ml_classifier_*`, `test_ml_prompt_segmenter`, `test_classifier_preserves_polite_wrapped_technical_requirements`):** Audits 5-segment splitting, stratified metrics, and guardrail protection for `act`, `add`, `provide`, `include`, `ensure`, `docstring`/`docstrings`.
  - **LMStudioService (`test_response_cleaner_*`, `test_model_availability_matching`, `test_lmstudio_payload_disables_reasoning_*`, `test_streaming_sse_*`, `test_timeout_config_*`):** Tests `<think>`/preamble stripping, flexible model matching, `reasoning_effort="none"`, SSE `finish_reason="length"` truncation rejection, `90.0s`/`240.0s` timeout errors, and zero-traceback HTTP `500` handling.
  - **ConstraintValidator (`test_constraint_validator_*`, `test_formula_validation_rejects_partial_operand_scatter`, `test_semantic_instruction_noun_*`, `test_prohibition_singular_plural_*`, `test_complex_constraint_*`):** Verifies contiguous formula enforcement (`sum(marks) / len(marks)` vs. `sum/len`), ordinary instruction noun preservation (`numbers`), singular/plural prohibitions (`webhook`/`webhooks`, `signature`/`signatures`), numeric bounds, payment states, retry intervals (`5/15/45s`), and section ordering.
- **`backend/test_comparison_scenarios.py` (`TestComparisonScenarios`, `7` test methods):**
  - Verifies end-to-end `/api/optimize` comparison contracts across safe compression, constraint-loss fallback (`is_fallback=True`), identical zero-delta prompts, empty `422`, `503`/`502` LM Studio errors, invalid `context_budget` (`10` -> `422`), and negative savings honesty.

---

## 13.7 Frontend and Browser Extension Testing

JavaScript quality and integration tests are executed with Node.js `v24.14.1`:

```powershell
# 1. Syntax check across all 11 JS files (extension/ + frontend/app.js)
Get-ChildItem -Path extension,frontend -Filter "*.js" -Recurse | ForEach-Object { node --check $_.FullName }

# 2. Automated mocked integration suites
node extension/tests/chatgpt-adapter.test.js
node extension/tests/gemini-adapter.test.js
node extension/tests/claude-adapter.test.js
node extension/tests/e2e-integration.test.js
```

| Test File | Environment / Mocking | Verified Coverage |
|---|---|---|
| `extension/tests/chatgpt-adapter.test.js` | Node `vm` + mocked ChatGPT DOM (`5` test groups) | Missing composer (`COMPOSER_NOT_FOUND`), empty ProseMirror, multiline + blank lines + sidebar exclusion, `<textarea>` fallback, `/auth/login` rejection, foreign `sender.id` blocking. |
| `extension/tests/gemini-adapter.test.js` | Node `vm` + mocked Quill/Shadow DOM (`6` test groups) | Regression test for exact 3-bullet Python calculator prompt, ordered/nested `ql-indent-1` lists + code indentation, empty `ql-blank`, Shadow DOM `rich-textarea`, dynamic replacement + sidebar exclusion, unsupported domains. |
| `extension/tests/claude-adapter.test.js` | Node `vm` + mocked ProseMirror DOM (`5` test groups) | Claude detection + empty ProseMirror, single-line extraction, multiline + nested lists + `<pre><code>` blocks + `$100 & <tags>`, dynamic mounting excluding past `user-message`/sidebar, `/login` & unsupported domain rejection. |
| `extension/tests/e2e-integration.test.js` | Node `vm` + mocked `chrome.*` + local Node `http` fault server (`3` test suites) | **Background Worker:** `sender.id` check, `SUBMIT_PROMPT` block, `READ_PROMPT` & `GET_ACTIVE_PLATFORM` routing. **BackendApiClient:** `CONNECTION_REFUSED`, `422` validation (`'   '`, `100,001` chars), sanitized HTML `500`, `503` offline, `404` model unloaded, `TIMEOUT`. **Side Panel:** `Unsupported Website` -> `Gemini` -> `Read Prompt` -> mid-flight switch to `Claude` -> `tokens_saved` (`+3`, `42.86%`), clipboard copy, fallback with `fallback_reason`, clipboard-denied error recovery. **Web Frontend (`frontend/app.js`):** port `18001` target, `/api/analyze` token count (`4`), `.toFixed(2)%`, `is_fallback` + `fallback_reason`. |

**Distinction from Real Browser Testing:** All four Node.js suites validate real production JS files (`background.js`, `api-client.js`, `sidepanel.js`, `frontend/app.js`, and the three adapters) using **mocked DOM trees, `vm` sandboxes, mocked `chrome.*` APIs, and a mock HTTP server** rather than launching live `chatgpt.com`, `gemini.google.com`, or `claude.ai` sessions. Additionally, live headless Edge/Chrome verification during Section `12.8` (`2026-12-23`) confirmed `frontend/index.html` and unpacked `extension/sidepanel.html` communicate genuinely with `http://127.0.0.1:18001/api/analyze` (see Figures `12.2` and `12.5` in `docs/12-GUI-DESIGN.md`).

---

## 13.8 Test Results and Analysis

### A. Fresh Automated Test Run (`2026-12-23`)

| Suite / Check | Executed On | Result | Observed Details |
|---|---|---|---|
| Python Backend (`test_api.py` + `test_comparison_scenarios.py`) | `2026-12-23` *(Mocked LM Studio)* | **62 / 62 Passed** (`3.285s`) | `55` tests in `test_api.py` + `7` tests in `test_comparison_scenarios.py`; `0` failures, `0` skipped. |
| ML Evaluation (`GET /api/ml/metrics` / `PromptSegmentClassifier`) | `2026-12-23` *(Startup in RAM)* | **Verified** | `dataset_size=200` (`150` train / `50` test): `accuracy=0.88`, `precision_macro=0.8909`, `recall_macro=0.88`, `f1_macro=0.8738`, `f1_weighted=0.8738`. |
| JS Syntax Check (`node --check`) | `2026-12-23` | **11 / 11 Passed** | Zero syntax errors across `extension/` and `frontend/app.js`. |
| Extension & Frontend Node Integration Suites | `2026-12-23` *(Mocked DOM & HTTP)* | **4 / 4 Suites Passed** | `chatgpt` (`5/5`), `gemini` (`6/6`), `claude` (`5/5`), `e2e-integration` (`3/3` suites) all printed `[PASS]` with exit code `0`. |

### B. Historical Live LM Studio HTTP Benchmark Results (`PHASE8_E2E_TEST_REPORT.md`, `2026-12-10`)
*(Note: LM Studio was offline during `2026-12-23` documentation verification, so live optimization numbers below reflect historical Phase 8 test execution recorded in `PHASE8_E2E_TEST_REPORT.md` rather than newly re-run live calls.)*

- **Negative Live Validation & CORS (`127.0.0.1:18001`):** Whitespace-only (`422`), `100,001` chars (`422`), malformed `{bad` JSON (`422` without traceback), and `OPTIONS /api/optimize` (`allow_credentials != true`) all **passed**.
- **Live Prompt Optimization (`gemma-4-e4b-it-qat`, `Q4_0`, `loaded_context_length: 8192`):**

| Test ID & Prompt Category | Target Port & Date | Duration | Orig Tokens | Opt Tokens | Saved (% Red.) | Validation / Fallback Outcome |
|---|---|---:|---:|---:|---:|---|
| **E2E-OPT-01** Short Verbose (`add_numbers`) | `18001` (`2026-12-10`) | `4.13s` | `34` | `22` | `12` (`35.29%`) | Validation passed; filler removed, signature preserved. |
| **E2E-OPT-02** Semantic Minimal (`Sort numbers ascending.`) | `18099` fresh code (`2026-12-10`) | `4.72s` | `4` | `4` | `0` (`0.00%`) | `is_fallback=True`; safely retained `'Sort numbers ascending.'` *(caught stale pre-Phase-7 process on `18001`)*. |
| **E2E-OPT-03** Medium REST API + JWT + HTTP `401`/`422` | `18001` (`2026-12-10`) | `7.53s` | `55` | `50` | `5` (`9.09%`) | Validation passed; constraints and docstrings kept. |
| **E2E-OPT-04** Long E-Commerce (`SELECT FOR UPDATE` + pytest) | `18001` (`2026-12-10`) | `14.36s` | `121` | `109` | `12` (`9.92%`) | Validation passed; lock, RBAC, and bounds kept. |
| **E2E-OPT-05** Formula (`sum(marks) / len(marks)` + `0..100`) | `18001` / `18099` (`2026-12-10`) | `9.58s` / `16.24s` | `84` / `59` | `67` / `59` | `17` (`20.24%`) / `0` (`0.00%`) | `18001` passed; `18099` rejected dropped output ordering and surfaced `fallback_reason`. |
| **E2E-OPT-06** Security-Heavy (`HMAC-SHA256`, PAN/CVV, `403`/`401`) | `18001` / `18099` (`2026-12-10`) | `11.51s` / `7.67s` | `82` / `45` | `77` / `40` | `5` (`6.10%`) / `5` (`11.11%`) | Validation passed; singular/plural `webhook` ↔ `webhooks` preserved. |
| **E2E-OPT-07** Complex Multi-Constraint (4 roles, 6 states, `5/15/45s`) | `18001` (`2026-12-10`) | `45.40s` | `340` | `322` | `18` (`5.29%`) | Validation passed; all states, retry intervals, formulas, and sections kept. |

### C. Manual Testing Status
- **Completed Previously:** Phase 1 extension manifest/Side Panel UI loading and Phase 2 Edge manual checks (`ChatGPT` detection, empty/single-line/multiline prompt reading, zero console errors) passed as recorded in project phase approvals (`section 5.2.2`).
- **Pending User Execution (`M-01`–`M-08` in `PHASE8_E2E_TEST_REPORT.md`):** Live Edge manual runs across logged-in `chatgpt.com` (`M-01`), `gemini.google.com` (`M-02`), `claude.ai` (`M-03`), `http://127.0.0.1:5500/index.html` (`M-04`), `example.com` (`M-05`), live backend stop/recovery (`M-06`), live LM Studio stop/eject (`M-07`), and extension reload + tab refresh (`M-08`) remain **Pending**.

---

## 13.9 Limitations and Future Testing Scope

Based strictly on verified project evidence:
1. **Pending Live Browser E2E Execution (`M-01`–`M-08`):** Automated extension tests rely on mocked DOM and `vm` stubs; full manual verification against live authenticated ChatGPT, Gemini, and Claude sessions in Microsoft Edge remains pending (`PHASE8_E2E_TEST_REPORT.md`).
2. **Mocked vs. Live LM Studio Gap:** All `62` Python tests mock `LMStudioService` / HTTP calls for deterministic speed (`3.285s`), so live neural variability, `<think>` tag leaks, and token latency are only captured when LM Studio is actively running (`2026-12-10` runs).
3. **Hardware-Bound Throughput & Context Ceiling:** Observed `~5–7 tok/s` throughput on the `15.65 GB` integrated-GPU host means dense `1,400+` token prompts approach the `240.0s` `LMSTUDIO_TIMEOUT` deadline (`PHASE8_E2E_TEST_REPORT.md`), while LM Studio's `loaded_context_length: 8192` rejects larger inputs with HTTP `400`.
4. **Heuristic Fallback & `100k` Boundary Test Gaps:** `TokenService` heuristic fallback (`is_estimate=True`) lacks a dedicated isolated unit test in `test_api.py` (though verified by code inspection), and Google Chrome / macOS / Linux cross-platform browser testing has not been performed (`section 3.5`).
5. **External DOM Selector Volatility:** Because `chatgpt-adapter.js`, `gemini-adapter.js`, and `claude-adapter.js` bind to third-party DOM selectors, vendor UI updates require updating mocked fixtures and re-verifying live extraction.
6. **Future Testing Roadmap:** Adding an isolated unit test for `TokenService` offline fallback, running Playwright/Puppeteer browser automation against a test fixture page or live Edge profile, executing multi-hardware LM Studio throughput benchmarks (dedicated GPU vs. integrated GPU), and completing `M-01`–`M-08` before final viva sign-off.
