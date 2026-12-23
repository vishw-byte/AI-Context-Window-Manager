# 6. Modules of the System

## 6.1 Introduction

**AI Context Window Manager** is structured as a set of decoupled, single-responsibility functional modules distributed across a **Web Frontend Dashboard** (`frontend/`), a **Manifest V3 Browser Extension** (`extension/`), and a stateless **FastAPI Backend** (`backend/`) connected locally to **LM Studio**.

Dividing the system into independent modules achieves four concrete engineering goals:

1. **Tokenizer and Optimization Parity:** Isolating BPE token counting inside one backend `TokenService` guarantees that original and optimized prompts—whether arriving from the Web Dashboard or the Browser Extension—are scored by the exact same tokenizer algorithm (`cl100k_base`) with zero duplicated client logic.
2. **Defense-in-Depth Compression:** Separating ML text-segment classification (`PromptSegmentClassifier`), local LLM generation (`LMStudioService`), and deterministic constraint verification (`ConstraintValidator`) prevents LLM stochastic rewrites from silently discarding formulas, numeric bounds, identifiers, or security prohibitions.
3. **Platform Isolation Across AI Websites:** Separating platform-specific DOM traversal into three isolated content adapters (`chatgpt-adapter.js`, `gemini-adapter.js`, `claude-adapter.js`) allows one shared extension controller (`background.js`), one shared API client (`api-client.js`), and one shared Side Panel UI (`sidepanel.js`) to support three distinct editor engines without cross-site fragility.
4. **Stateless Execution:** All runtime modules exchange typed payloads in memory over HTTP JSON and browser messaging without requiring a database engine or external cloud AI provider APIs.

| Module Section | Module Name | Primary Location | Core Responsibilities |
|---|---|---|---|
| **6.2** | Frontend Dashboard Module | `frontend/` (`index.html`, `styles.css`, `app.js`) | Standalone browser workspace, budget presets, debounced `/api/analyze`, optimization comparison, ML breakdown cards, clipboard copy, offline preview demo |
| **6.3** | Backend API Module | `backend/main.py`, `backend/schemas/` | FastAPI lifecycle, CORS, `/api/health`, `/api/analyze`, `/api/optimize`, `/api/ml/metrics`, Pydantic v2 contracts, sanitized exception handling |
| **6.4** | Tokenization Module | `backend/services/token_service.py`, `backend/data/` | `tiktoken` (`cl100k_base`) BPE token counting, offline cache binding, heuristic fallback, delta calculation |
| **6.5** | Prompt Processing & Classification Module | `backend/ml/classifier.py`, `backend/ml/dataset.py` | Prompt segmentation (`segment_prompt`), 5-class `TF-IDF` + `LogisticRegression` training/inference on `200` labeled segments, technical guardrails |
| **6.6** | Local LLM Optimization Module | `backend/services/lmstudio_service.py`, `ollama_service.py` | OpenAI-compatible LM Studio `/models` and `/chat/completions` integration, SSE streaming, bounded timeouts, retry loop, output cleanup |
| **6.7** | Constraint Validation Module | `backend/ml/validator.py` | `ConstraintValidator` (`17` extracted keys -> `14` active `checks_performed` groups), safe original retention, `fallback_reason` generation |
| **6.8** | Browser Extension Module | `extension/` | Manifest V3 setup, Service Worker routing (`background.js`), Side Panel (`sidepanel.js`), `BackendApiClient`, ChatGPT/Gemini/Claude adapters |
| **6.9** | Testing & Error Handling Module | `backend/test_*.py`, `extension/tests/*.test.js` | `62` Python backend tests (`unittest` + `TestClient`), `4` Node.js mocked integration suites, multi-layer error isolation |
| **6.10** | Module Interaction & Workflow | Cross-module end-to-end orchestration | Complete lifecycle from prompt input/read through analysis, optimization, validation, and manual copy |

---

## 6.2 Frontend Dashboard Module

### Purpose and Responsibilities
Provides a standalone browser workspace allowing users to draft or load prompts, inspect real-time token metrics against selectable context budgets, trigger local LM Studio optimization, compare before-and-after results with ML segment insights, and copy optimized prompts without needing third-party AI websites open.

### Main Files and Key Functions (`frontend/`)
- **`frontend/index.html` & `frontend/styles.css`:** Dual-pane UI (`Section A` Original Prompt, `Section B` Analysis & Context Budget Gauge, `Section C` Optimized Prompt, `Section D` Before/After Comparison Card & ML Analysis Card, plus optional Google Fonts with OS fallback).
- **`frontend/app.js`:** Configured with `CONFIG.apiBase = 'http://127.0.0.1:18001/api'`, `defaultBudget: 4096`, `analyzeDebounceMs: 300`, built-in presentation prompts (`SAMPLES.verbose`, `SAMPLES.technical`), and offline demo fallbacks (`DEMO_OPTIMIZATIONS`).
  - `checkBackendHealth()`: Calls `GET /api/health` on initialization to toggle live backend mode (`state.isDemoMode = false`) or preview simulation mode.
  - `setBudget(newBudget)` & `updateBudgetGauge()`: Supports preset chips (`2048`, `4096`, `8192`, `16384`, `32768`) and custom integer budgets (`512`–`2,000,000`), updating progress bar utilization percentages.
  - `handlePromptInput()` & `fetchBackendAnalysis(promptText)`: Applies a `300ms` debounce with sequence token `state.analyzeSeq`, sending `POST /api/analyze` and applying exact `applyExactOriginalAnalysis(data)` counts (never replacing backend counts with local estimates when live).
  - `handleOptimizeClick()`: Dispatches `POST /api/optimize`, populates Section C counters, delegates delta rendering to `renderComparisonMetrics()`, displays `data.is_fallback` / `ml_analysis.fallback_reason`, and invokes `renderMlAnalysis(data.ml_analysis)` (escaping all untrusted text via `escapeHtml()` to prevent DOM XSS).
  - `handleCopyClick()`: Uses `navigator.clipboard.writeText()` inside secure contexts with `document.execCommand('copy')` fallback on explicit user click.

### Inputs, Processing, and Outputs
- **Inputs:** Raw prompt text (`textarea`), selected/custom `context_budget`, user clicks (`Analyze`, `Optimize`, `Regenerate`, `Copy`, `Clear`, `Load Verbose/Technical Sample`).
- **Processing:** Debounced HTTP `GET`/`POST` calls to `http://127.0.0.1:18001/api`, exact numeric formatting (`.toFixed(2)` for `reduction_percentage`), and conditional offline preview simulation (`simulateOptimization`) only when the backend is confirmed offline.
- **Outputs:** Character/word/token counters, budget utilization bar, before/after comparison metrics, `scikit-learn` classified segment badges, fallback status badges, and toast notifications.

### Dependencies and Error Handling
- Depends on `backend/main.py` running on `127.0.0.1:18001`.
- When live optimization receives a non-200 HTTP response or fetch network error, `handleOptimizeClick()` explicitly displays `showToast(..., 'error')`, resets `toggleProcessingState(false)` in `finally`, and **never** silently substitutes simulated demo text for real backend failures.

---

## 6.3 Backend API Module

### Purpose and Responsibilities
Exposes a stateless REST/JSON interface over ASGI, enforces request payload contracts, wires `TokenService` and `LMStudioService` singletons cleanly, configures local-origin CORS access, and sanitizes all unexpected exceptions so internal Python tracebacks never leak to clients.

### Main Files, Classes, and Endpoints (`backend/`)
- **`backend/main.py`:** Initializes `load_dotenv()`, instantiates singletons `token_service = TokenService()` and `lmstudio_service = LMStudioService()` (plus backward-compatible alias `ollama_service = lmstudio_service`), registers `@asynccontextmanager lifespan`, and applies `CORSMiddleware` (`ALLOWED_ORIGINS` for ports `5500`/`3000` plus `allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?"`, `allow_credentials=False`, `allow_methods=["GET", "POST", "OPTIONS"]`, `allow_headers=["Content-Type"]`).
- **`backend/schemas/requests.py`:** Pydantic v2 input models:
  - `PromptAnalyzeRequest`: `prompt` (`str`, `max_length=100000`, custom `validate_prompt_not_empty_or_whitespace`), `context_budget` (`Optional[int]`, default `4096`, `ge=256`, `le=2000000`).
  - `PromptOptimizeRequest`: `prompt` (`max_length=100000`, non-whitespace validator), `context_budget` (`256..2,000,000`), `model` (`Optional[str]`, `max_length=200`).
- **`backend/schemas/responses.py`:** Pydantic v2 output models: `TokenMetrics`, `AnalyzeResponse`, `OptimizeResponse` (carrying `tokens_saved`, `reduction_percentage`, `is_fallback`, `optimization_status`, `ml_analysis`, and `preserves_intent_notice`), and `HealthResponse`.

| Method & Path | Handler Function | Processing Steps | Response Model / Output |
|---|---|---|---|
| `GET /api/health` | `health_check()` | Calls `lmstudio_service.check_health()` (`GET 127.0.0.1:1234/v1/models`) and `is_model_available()` | `HealthResponse` (`status`, `backend`, `lmstudio_available`, legacy `ollama_*` aliases, `configured_model`, `message`) |
| `POST /api/analyze` | `analyze_prompt(request)` | Invokes `token_service.count_metrics(prompt, context_budget)` | `AnalyzeResponse` (`character_count`, `word_count`, `token_count`, `is_estimate`, `tokenizer_name`, `budget_utilization_pct`) |
| `POST /api/optimize` | `optimize_prompt(request)` | 1. Counts `orig_metrics`<br>2. Calls `lmstudio_service.optimize_prompt(..., return_ml_metadata=True)`<br>3. Counts `opt_metrics` via same `token_service`<br>4. Computes `tokens_saved` & `reduction_percentage`<br>5. Sets `is_fallback` & `optimization_status` | `OptimizeResponse` (`original_prompt`, `optimized_prompt`, both `TokenMetrics`, deltas, `model_used`, fallback state, `ml_analysis`) |
| `GET /api/ml/metrics` | `get_ml_metrics()` | Reads `lmstudio_service.classifier.get_evaluation_metrics()` | `{"status": "trained" | "uninitialized", "metrics": {...}}` |

### Error Handling Architecture
`backend/main.py` registers centralized FastAPI exception handlers:
- `RequestValidationError` -> HTTP `422` JSON with structured `field: msg` details.
- `LMStudioConnectionError` / `OllamaConnectionError` -> HTTP `503` JSON (`"LM Studio Unavailable"` + localhost port `1234` recommendation).
- `LMStudioModelNotFoundError` / `OllamaModelNotFoundError` -> HTTP `404` JSON (`"Model Not Loaded"` + `gemma-4-e4b-it-qat` guidance).
- `LMStudioServiceError` / `OllamaServiceError` -> HTTP `502` JSON (`"LM Studio Processing Error"` covering timeouts, context length `400`, or malformed JSON).
- Generic `Exception` -> HTTP `500` JSON (`"Internal Server Error"` without tracebacks).

---

## 6.4 Tokenization Module

### Purpose and Responsibilities
Separates token counting completely from LLM inference so both original and optimized prompts are measured deterministically on the exact same tokenizer scale, while distinguishing exact BPE tokenization from heuristic fallback estimation.

### Main File, Class, and Methods (`backend/services/token_service.py`)
- **Class `TokenService(encoding_name="cl100k_base")`:**
  - Startup cache binding: Detects `backend/data/` (`Path(__file__).resolve().parent.parent / "data"`) and sets `TIKTOKEN_CACHE_DIR` before importing/loading `tiktoken.get_encoding("cl100k_base")`. Because `.gitignore` excludes `backend/data/`, exact offline counting requires that rank cache to be populated locally before disconnecting from the network.
  - `count_tokens(text: str) -> tuple[int, bool]`: Returns `(len(self._encoding.encode(text)), False)` when `tiktoken` loads cleanly, or falls back to `(max(1, math.ceil(len(text) / 4.0)), True)` for non-whitespace strings if `tiktoken` or its rank cache is unavailable (`0` for empty strings).
  - `count_metrics(text: str, context_budget: Optional[int]) -> TokenMetrics`: Computes `character_count`, `word_count`, `token_count`, `is_estimate`, `tokenizer_name` (`"tiktoken (cl100k_base)"` vs `"Empirical Heuristic Tokenizer"`), `estimation_method`, and rounded `budget_utilization_pct`.
  - `calculate_comparison(orig_metrics, opt_metrics) -> tuple[int, float]`: Computes exact signed `tokens_saved = orig_metrics.token_count - opt_metrics.token_count` (preserving `0` or negative expansion values honestly) and `reduction_percentage = round((tokens_saved / orig_tokens) * 100, 2)`.

### Dependencies and Interactions
Used directly by `backend/main.py` (`/api/analyze`, `/api/optimize`) and injected into `LMStudioService` to enforce strict post-generation token reduction (`cand_tokens < orig_tokens`).

---

## 6.5 Prompt Processing and Classification Module

### Purpose and Responsibilities
Decomposes incoming prompts into logical clauses, trains an in-memory 5-class text classifier at backend startup on `200` balanced examples, protects polite-wrapped technical instructions using regex domain guardrails, and highlights redundant filler versus critical requirements before local LLM compression runs.

### Main Files, Classes, and Functions (`backend/ml/`)
- **`backend/ml/dataset.py`:** Defines `NamedTuple` `LabeledSegment(text, label)` and `DATASET` containing **`200` balanced segments (`40` per class)** across five categories (`CATEGORY_LABELS`), retrieved via `get_dataset()`:
  1. `essential_instruction` — Core command, primary task, or action requested.
  2. `constraint_or_quantity` — Numeric bounds, runtime complexity, formulas, limits, or prohibitions.
  3. `required_output_format` — JSON/YAML/CSV/Markdown schemas, sections, or serialization structures.
  4. `context_or_background` — Domain context, persona, or architectural background.
  5. `redundant_or_verbose` — Conversational greetings, pleasantries, throat-clearing, or filler wording.
- **`backend/ml/classifier.py`:**
  - `segment_prompt(prompt: str) -> list[str]`: Splits prompts across newlines and sentence boundaries (`.`, `!`, `?`), strips list bullets, masks inline backtick spans (`__BACKTICK_SPAN_i__`) so dots/ellipses inside code tokens do not split sentences, and separates comma-delimited leading greetings or trailing sign-offs into distinct segments.
  - `PromptSegmentClassifier(random_state=42)`:
    - `train(test_size=0.25)`: Performs stratified `train_test_split`, fits a scikit-learn `Pipeline` of `TfidfVectorizer(ngram_range=(1, 2), min_df=1, sublinear_tf=True, lowercase=True)` + `LogisticRegression(C=3.0, max_iter=1000, class_weight="balanced")` in memory on CPU, and populates `evaluation_metrics` (`accuracy`, `precision_macro`, `recall_macro`, `f1_macro`, `f1_weighted`, and `per_class` scores—yielding `0.88` accuracy and `0.8738` macro-F1 on the `50`-segment held-out split).
    - `_has_technical_requirements(text)` & `_is_pure_filler(text)`: Guardrail methods checking exception/HTTP error tokens, `snake_case`/function calls, inline math formulas, Big-O bounds, format keywords (including `docstring`/`docstrings`, `rbac`, `jwt`, `webhook`, `rollback`), `"act as a/an/the"` personas, `TASK_VERBS` (`act`, `add`, `provide`, `include`, `ensure`, etc.), quantity units, and prohibitions.
    - `classify_segment(segment)` & `classify_prompt(prompt)`: Applies Rule 1 (`_is_pure_filler` -> `redundant_or_verbose` @ `0.99`), runs TF-IDF + LogisticRegression `predict`/`predict_proba`, and blocks reclassification as `redundant_or_verbose` whenever `_has_technical_requirements` is true.

### Outputs and Interactions
Produces per-segment classification dictionaries (`is_redundant`, `is_essential`, `is_constraint`, `confidence`), extracts `redundant_segments` and `essential_constraints` for `LMStudioService`, and serves aggregate metrics on `GET /api/ml/metrics`.

---

## 6.6 Local LLM Optimization Module

### Purpose and Responsibilities
Constructs non-duplicating prompt-compression requests, verifies local LM Studio readiness, streams completions over SSE from the local `gemma-4-e4b-it-qat` model under strict timeouts, strips model reasoning artifacts, and executes at most one targeted retry when candidates omit constraints or fail to shrink tokens.

### Main Files, Classes, and Methods (`backend/services/lmstudio_service.py`, `ollama_service.py`)
- **`LMStudioService` (`backend/services/lmstudio_service.py`):**
  - Configuration: Reads `LMSTUDIO_BASE_URL` (default `http://127.0.0.1:1234/v1`), `LMSTUDIO_MODEL` (default `gemma-4-e4b-it-qat`), `LMSTUDIO_TIMEOUT` (`240.0s` bounded wall-clock pipeline timeout), and `LMSTUDIO_READ_TIMEOUT` (`90.0s` per-chunk SSE read timeout clamped `<= self.timeout`).
  - `check_health()` & `is_model_available()`: Probes `GET {base_url}/models` with a `3.0s` client timeout and matches loaded model IDs flexibly by exact name, lowercase match, or basename.
  - `_compute_max_tokens(orig_tokens)`: Caps completion length dynamically to `min(max(orig_tokens + 48, 256), 2048)` to prevent runaway output on large prompts.
  - `_call_chat_completion(..., stream=True)`: Posts to `{base_url}/chat/completions` (`temperature=0.2`, `reasoning_effort="none"` with automatic HTTP `400` retry omitting `reasoning_effort` if unsupported). Reads Server-Sent Events (`data:` lines until `[DONE]`), rejects truncated generations (`finish_reason == "length"` returns `""`), and maps HTTP `404` -> `LMStudioModelNotFoundError` and `400` context-length overflows or malformed chunks -> `LMStudioServiceError`.
  - `clean_optimized_response(raw_text)`: Strips `<think>...</think>` and `<thought>...</thought>` reasoning blocks, removes leaked preambles (`"Here is your optimized prompt:"`), drops trailing `"Explanation:"`/`"Changes made:"` sections, and unwraps enclosing triple-backtick fences.
  - `optimize_prompt(...)`:
    1. Safely returns empty/whitespace prompts unchanged.
    2. Classifies segments via `PromptSegmentClassifier` and checks LM Studio / model availability (`503` / `404` on failure).
    3. Executes **Attempt 1** with `SYSTEM_OPTIMIZER_PROMPT` under `httpx.Timeout(connect=10.0, read=self.read_timeout, write=30.0, pool=10.0)` and wall-clock `asyncio.wait_for`.
    4. Cleans and scores Attempt 1 with `TokenService` and `ConstraintValidator.validate_comprehensive()`. Returns immediately if `cand1_tokens < orig_tokens` and `is_valid_1` is true.
    5. Otherwise, if `remaining_after_1 >= max(15.0, min(elapsed_1 * 0.75, 45.0))`, runs **Attempt 2** (`RETRY_OPTIMIZER_PROMPT`) embedding explicit validation failure feedback (`retry_feedback`).
    6. Retains the original prompt verbatim via `ConstraintValidator` fallback metadata if Attempt 2 still fails validation or fails to reduce tokens.
- **`OllamaService` (`backend/services/ollama_service.py`):** Thin subclass and exception-alias wrapper preserving backward compatibility for legacy imports without running a separate Ollama daemon.

---

## 6.7 Constraint Validation Module

### Purpose and Responsibilities
Audits candidate compressed prompts against extracted structural requirements from the original prompt and ML-identified constraint segments, blocking unsafe reductions and forcing verbatim retention of the original prompt with transparent failure diagnostics whenever critical information is dropped.

### Main File, Class, and Methods (`backend/ml/validator.py`)
- **`ConstraintValidator`:**
  - `extract_key_requirements(original_prompt, constraint_segments)`: Extracts **`17` distinct requirement keys**:
    1. `complexities`
    2. `test_case_counts`
    3. `boundaries`
    4. `formulas`
    5. `errors`
    6. `http_errors`
    7. `code_identifiers`
    8. `parameters`
    9. `prohibitions`
    10. `output_ordering`
    11. `table_contents`
    12. `sections`
    13. `formats`
    14. `quoted_keys`
    15. `state_tokens`
    16. `quantities` *(initialized with `set(complexities)` plus numeric values with units)*
    17. `instruction_nouns` *(ordinary nouns following action verbs, e.g., `"numbers"` in `"Sort numbers ascending"`)*

  - `validate_comprehensive(original_prompt, candidate_prompt, constraint_segments)`: Consolidates the `17` extracted keys into **`14` active `checks_performed` validation groups** executed across `11` numbered pipeline steps (`# 1.`–`# 11.`, including sub-steps `# 7a`/`# 7b` and `# 9a`/`# 9b`):

| Validation Step | `checks_performed` Key (`14` Groups) | Mapped Keys from `17` Extracted Keys | Verification Logic |
|---|---|---|---|
| `# 1` | `test_case_counts` | `test_case_counts` | Matches exact, minimum, or maximum test counts across digits and number words (`WORD_TO_NUM`). |
| `# 2` | `errors` | `errors` + `http_errors` | Word-boundary matching for exception classes (`ValueError`, etc.) and HTTP status codes (`401`, `403`, `422`, etc.). |
| `# 3` | `identifiers` | `code_identifiers` + `parameters` | Word-boundary preservation of `snake_case` names, signatures, and parameters. |
| `# 4` | `boundaries` | `boundaries` | Preserves numeric ranges (comma/decimal variants + `"inclusive"` / `<=` checks), inequalities, and non-empty minimum constraints. |
| `# 5` | `formulas` | `formulas` | Requires contiguous mathematical expressions preserving operators and structured function calls (rejecting scattered operands like `sum/len` for `sum(marks) / len(marks)`). |
| `# 6` | `prohibitions` | `prohibitions` | Enforces negative rules (`do not`, `must not`, `never`, `without`), including external-library bans and singular/plural noun equivalence (`webhook` <-> `webhooks`). |
| `# 7` | `formats` | `formats` | Matches required output formats (`json`, `yaml`, `table`, literal Markdown headers for `markdown`). |
| `# 7a` | `output_ordering` *(when present)* | `output_ordering` | Checks sequence rules such as code before table (`first ... followed by/then`). |
| `# 7b` | `table_contents` *(when present)* | `table_contents` | Verifies table columns/rows (`test cases`, `expected results`). |
| `# 8` | `sections` | `sections` | Verifies required Markdown heading labels. |
| `# 9a` | `quoted_keys` | `quoted_keys` | Preserves exact JSON/schema key strings. |
| `# 9b` | `state_tokens` | `state_tokens` | Case-sensitive word-boundary matching of uppercase enum/payment states (`PENDING`, `REFUNDED`). |
| `# 10` | `quantities` | `quantities` *(includes `complexities`)* | Exact numeric values with unit normalization (`15m`/`15 minutes`, `5/15/45s`, `50k records`, `3 retries`) and Big-O complexities. |
| `# 11` | `instruction_nouns` | `instruction_nouns` | Ensures core non-meta nouns paired with action verbs are retained via inflection regexes and safe synonyms. |

  - **Mapping Reconciliation:** Exactly `3` consolidations explain `17` extracted keys -> `14` active validation groups (`errors` + `http_errors`, `code_identifiers` + `parameters`, and `complexities` seeded into `quantities`; `17 - 3 = 14`).

### Original Retention & Fallback Behavior
If `validate_comprehensive()` finds any `missing_critical` item—or if `cand_tokens >= orig_tokens`—and retry recovery fails or lacks remaining time (`remaining_after_1 < max(15.0, min(elapsed_1 * 0.75, 45.0))`), `LMStudioService` retains the original prompt verbatim (`is_fallback=True`, `optimization_status="original_retained_fallback"`) and builds `ml_analysis["fallback_reason"]` explaining whether constraints failed or tokens did not drop.

---

## 6.8 Browser Extension Module

### Purpose and Responsibilities
Integrates the local backend (`http://127.0.0.1:18001`) directly into Chromium browser tabs via a least-privilege **Manifest V3 Side Panel**, supporting user-triggered **Read Prompt** extraction across **ChatGPT**, **Google Gemini**, and **Claude** as well as independent **Direct Prompt Input**, while strictly prohibiting automatic pasting or prompt submission.

### Sub-Components (`extension/`)

| File / Component | Responsibilities & Key Functions |
|---|---|
| **`extension/manifest.json`** | `manifest_version: 3`, `"version": "0.1.0"`, minimal `permissions: ["sidePanel"]` only (no `storage` or `scripting`), scoped `host_permissions` (`chatgpt.com`, `gemini.google.com`, `claude.ai`, `http://127.0.0.1:18001/*`), Service Worker `background.js`, `side_panel.default_path: "sidepanel.html"`, and three `document_idle` `content_scripts`. |
| **`extension/background.js`** | Configures `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`, classifies URLs in `detectPlatformFromUrl(url)`, validates `sender.id === chrome.runtime.id`, routes allowlisted adapter requests (`PING_ADAPTER`, `GET_PLATFORM_STATE`, `READ_PROMPT`) via `handleRouteAdapterMessage()`, and broadcasts `ACTIVE_TAB_CHANGED` on `tabs.onActivated` / `tabs.onUpdated`. |
| **`extension/sidepanel.html`, `.css`, `.js`** | Shared Side Panel UI with automatic light/dark CSS variables. Supports **Direct Prompt Input** (`handleDirectPromptInput`, `350ms` debounced `analyzePromptWithBackend` with `analyzeRequestSeq` stale-response guard), **Read Prompt** (`handleReadPromptClick` -> `routeAdapterMessage` -> `/api/analyze`), **Optimize Prompt** (`handleOptimizePromptClick` with `optimizeSeq` tab-switch protection), metrics display (`tokens_saved`, `.toFixed(2)%`, `ml_analysis.fallback_reason`), and **Copy Optimized Prompt** (`handleCopyOptimizedClick` -> `navigator.clipboard.writeText` with `execCommand('copy')` fallback). |
| **`extension/shared/api-client.js`** | `BackendApiClient` targeting `http://127.0.0.1:18001` with `AbortController` timeouts (`health: 7s`, `analyze: 10s`, `optimize: 260s`), single-flight duplicate lock (`_optimizeInFlight`), client input/budget validation, strict response schema validators, and `ApiClientError` mapping (`CONNECTION_REFUSED`, `TIMEOUT`, `VALIDATION_ERROR`, `LMSTUDIO_UNAVAILABLE`, `MODEL_NOT_LOADED`, `LMSTUDIO_ERROR`, `INVALID_RESPONSE`). |
| **`extension/content/chatgpt-adapter.js`** | Detects `chatgpt.com` (excluding `/auth/`, `/share/`), locates `#prompt-textarea`, `div.ProseMirror`, `contenteditable="plaintext-only"`, or fallback visible `<textarea>` via `findActiveComposer()`, excludes nav/aside/search/modals (`isUnrelatedEditable`), and serializes multiline/paragraph text on `READ_PROMPT`. |
| **`extension/content/gemini-adapter.js`** | Detects `gemini.google.com`, traverses Quill `rich-textarea .ql-editor` and open `shadowRoot` hosts (`findComposerInShadowRoots`), tracks `ql-indent-*` classes and `<ul>`/`<ol>` list structures via `serializeListElement()` / `serializeComposerChildren()` so bullet/numbered lists and blank lines are preserved accurately. |
| **`extension/content/claude-adapter.js`** | Detects `claude.ai`, targets `[data-testid="chat-input"]` / `fieldset div.ProseMirror` composers, walks ProseMirror `<p>`, `<ul>`/`<ol>`, and `<pre>` code blocks via `serializeComposerChildren()`, and excludes conversation history, sidebars, and modals. |

### Verification Status Boundary
Adapter extraction (`chatgpt-adapter.test.js`, `gemini-adapter.test.js`, `claude-adapter.test.js`) and Side Panel/Background/ApiClient routing (`e2e-integration.test.js`) have been verified using **automated mocked JavaScript tests in Node.js** (mocked DOM trees, `vm` sandboxes, mocked `chrome.*` APIs, and local Node HTTP servers). Full live browser testing across real **Microsoft Edge** tabs (**manual test cases `M-01` through `M-08`** in `PHASE8_E2E_TEST_REPORT.md`) remains **pending user execution**.

---

## 6.9 Testing and Error Handling Module

### Purpose and Responsibilities
Organizes automated unit, ML/validator regression, and mocked integration tests across Python and Node.js while verifying deterministic error propagation and UI state recovery across every boundary.

### Automated Test Organization

| Suite File | Runner / Environment | Test Scope & Verified Cases |
|---|---|---|
| **`backend/test_api.py`** | Python `unittest` + `TestClient` + `AsyncMock` | **`55` test methods** in `TestPromptOptimizerAPI`: health offline/online, `/api/analyze` budgets, `/api/optimize` `503`/`404`/`502` error states, `<think>` & preamble cleanup, formula operand-scatter check, instruction-noun retention, singular/plural prohibition checks, retry & original-prompt fallback, `reasoning_effort="none"` + `finish_reason="length"` SSE handling, and zero-traceback exception sanitization. |
| **`backend/test_comparison_scenarios.py`** | Python `unittest` + `TestClient` | **`7` test methods** in `TestComparisonScenarios`: long prompt reduction, uncompressible fallback retention, identical zero-delta comparison, empty `422` safety, LM Studio timeout/unavailable (`502`/`503`), malformed payload validation, and negative-saving honesty. |
| **`extension/tests/chatgpt-adapter.test.js`** | Node.js `v24.14.1` (`vm` + mock DOM) | Automated integration suite verifying missing/empty composer, ProseMirror multiline + blank lines, `<textarea>` fallback, sidebar exclusion, `/auth/` route rejection, and foreign `sender.id` blocking. |
| **`extension/tests/gemini-adapter.test.js`** | Node.js `v24.14.1` (`vm` + mock DOM) | Automated integration suite covering the 3-bullet calculator regression, nested/ordered Quill lists, empty `ql-blank`, Shadow DOM `rich-textarea`, sidebar exclusion, and unsupported domains. |
| **`extension/tests/claude-adapter.test.js`** | Node.js `v24.14.1` (`vm` + mock DOM) | Automated integration suite covering Claude detection, ProseMirror multiline/lists/code blocks, dynamic mounts, sidebar/past-message exclusion, and unsupported routes. |
| **`extension/tests/e2e-integration.test.js`** | Node.js `v24.14.1` (`vm` + local `http`) | Automated integration suite covering `background.js` routing & sender allowlist, `BackendApiClient` error/timeout mapping, Side Panel mid-flight tab switches, `is_fallback`/`fallback_reason`, clipboard failure recovery, and `frontend/app.js` port `18001` & `.toFixed(2)` metric parity. |

*(Cross-reference: Automated `62/62` Python tests, all `4` mocked JS test suites, and live LM Studio HTTP integration checks `E2E-OPT-01`..`07` are recorded in `PHASE8_E2E_TEST_REPORT.md`, whereas live Microsoft Edge manual scenarios `M-01`–`M-08` remain pending.)*

---

## 6.10 Module Interaction and Workflow

### End-to-End Runtime Sequence
1. **Initialization (`6.2`, `6.3`, `6.8`):** Opening the Web Dashboard or Extension Side Panel triggers `GET /api/health` (`127.0.0.1:18001`), which probes `LMStudioService.check_health()` (`127.0.0.1:1234/v1/models`). In the extension, `sidepanel.js` simultaneously queries `background.js` (`GET_ACTIVE_PLATFORM`) and `PING_ADAPTER` to display `ChatGPT`, `Gemini`, `Claude`, or `Unsupported Website`.
2. **Prompt Input / User-Triggered Read (`6.2`, `6.8`):** The user either types directly into the prompt box or clicks **Read Prompt**. Clicking **Read Prompt** sends `ROUTE_ADAPTER_MESSAGE` (`READ_PROMPT`) via `background.js` to the active platform adapter, which traverses the visible composer DOM read-only and returns formatted text (`prompt`).
3. **Token Analysis (`6.3`, `6.4`):** Debounced input or extracted prompt text posts to `POST /api/analyze`, where `TokenService` returns exact `cl100k_base` metrics (`token_count`, `budget_utilization_pct`, `is_estimate`).
4. **ML-Guided Compression & Validation (`6.3`, `6.5`, `6.6`, `6.7`):** Clicking **Optimize Prompt** sends `POST /api/optimize`. `PromptSegmentClassifier` flags redundant filler vs. essential tasks/constraints; `LMStudioService` streams a rewrite from `gemma-4-e4b-it-qat`, strips `<think>`/preambles, and passes Candidate 1 to `TokenService` and `ConstraintValidator.validate_comprehensive()` (`17` keys -> `14` checks). If rejected and time permits, one validation-guided retry runs; otherwise the original prompt is retained verbatim (`is_fallback=True`, `fallback_reason`).
5. **Comparison & Manual Copy (`6.2`, `6.8`):** The backend returns both `TokenMetrics` objects, exact `tokens_saved`, `reduction_percentage`, and `ml_analysis`. The user reviews the diff and explicitly clicks **Copy Optimized Prompt** to paste it manually—no automated pasting or submission ever occurs.

```mermaid
flowchart TD
    U["User Action (Web Dashboard or Edge/Chrome Side Panel)"] -->|"Type Direct Prompt or Click Read Prompt"| SRC{"Prompt Source"}
    SRC -->|"Read Prompt (Extension)"| BG["background.js (Sender & Allowlist Router)"]
    BG -->|"READ_PROMPT"| ADP["Content Adapter (chatgpt / gemini / claude)"]
    ADP -->|"Read-Only Formatted Text"| UI["Client UI (sidepanel.js / frontend app.js)"]
    SRC -->|"Direct Input"| UI

    UI -->|"POST /api/analyze (127.0.0.1:18001)"| API["FastAPI Backend (backend/main.py + Pydantic v2)"]
    API --> TOK["TokenService (tiktoken cl100k_base / heuristic fallback)"]
    TOK -->|"AnalyzeResponse"| UI

    UI -->|"Click Optimize Prompt -> POST /api/optimize"| API
    API --> CLS["PromptSegmentClassifier (TF-IDF + LogisticRegression, 200 segments)"]
    CLS -->|"Redundant vs Essential Segments"| LLM["LMStudioService (SSE stream to 127.0.0.1:1234/v1)"]
    LLM -->|"Raw Completion -> clean_optimized_response()"| VAL["ConstraintValidator (17 keys -> 14 checks_performed)"]
    VAL -->|"cand_tokens < orig_tokens & is_valid"| API
    VAL -->|"Rejected or Not Shorter"| RET{"Retry Budget Left?"}
    RET -->|"Yes (Max 1 Retry)"| LLM
    RET -->|"No -> Retain Original"| API
    API -->|"OptimizeResponse + Token Deltas + fallback_reason"| UI
    UI -->|"Manual Click Copy Optimized Prompt"| CLIP["System Clipboard (No Auto-Paste / No Auto-Submit)"]
```
