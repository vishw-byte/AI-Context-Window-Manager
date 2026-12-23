# 4. Tools and Technology

This section documents the complete software stack, machine-learning libraries, tokenization tools, local LLM integration, client platforms, and testing/development utilities verified in **AI Context Window Manager**. Every version and architectural role reported here is drawn directly from the project dependency manifests, installed Python virtual environment (`backend/venv/`), extension manifest, and application source files.

## 4.1 Layer-by-Layer Architecture Overview

Consistent with the runtime structure introduced in Section `3.4`, the application is organized across four local execution layers without an external cloud backend or persistent database:

| Architectural Layer | Source Location | Primary Responsibility | Verified Core Stack |
|---|---|---|---|
| **1. Supported Website Adapter Layer** | `extension/content/` | Read active prompt text from dynamic DOM, ProseMirror, Quill, or Shadow DOM composers only on explicit user action | Vanilla JavaScript (ES6+), DOM/Mutation-resilient selectors, Chrome `runtime.onMessage` |
| **2. Client Presentation Layer** | `extension/` & `frontend/` | Collect direct or extracted prompt text, invoke backend APIs, display exact token deltas, render fallback notices, and copy optimized prompts on click | Chromium Extension **Manifest V3** (`sidePanel`, Service Worker `background.js`), HTML5, CSS3, Vanilla JS (ES6+) |
| **3. Application, ML & Validation Layer** | `backend/` | Expose REST contracts, validate payloads, compute exact BPE tokens, classify prompt segments, stream compression requests, and enforce structural constraint checks | Python `3.13.16`, **FastAPI** `0.162.0`, **Uvicorn** `0.54.0`, **Pydantic** `2.14.1`, **scikit-learn** `1.9.1`, **tiktoken** `0.14.0`, **HTTPX** `0.28.1` |
| **4. Local LLM Inference Layer** | External local server (`127.0.0.1:1234/v1`) | Perform local instruction compression using the loaded quantized Gemma model via an OpenAI-compatible API | **LM Studio** local server running `gemma-4-e4b-it-qat` (`Q4_0`, `loaded_context_length: 8192`) |
| **Persistent Database / Cloud Storage** | *Not implemented* | Zero relational, document, or client-side database storage exists; all state is processed ephemerally in memory *(see section 11)* | None |

---

## 4.2 Core Technology Stack, Versions, and Justifications

### 4.2.1 Backend API and Runtime Stack (`backend/`)

| Technology | Minimum Version / Source | Verified Installed (`backend/venv/`) | Why Selected | Role in Actual Implementation |
|---|---|---|---|---|
| **Python** | `3.10+` *(runtime baseline; `README.md`)* | `3.13.16` | First-class ecosystem for FastAPI web services, `tiktoken` BPE bindings, and `scikit-learn` text classification without cross-language bridging. | Executes the FastAPI server, startup ML pipeline training, constraint validation, and automated `unittest` suites. |
| **FastAPI** *(with Starlette)* | `>=0.115.0` *(`backend/requirements.txt`)* | `fastapi 0.162.0` *(transitive `starlette 1.10.0`)* | Lightweight, high-performance ASGI framework providing native async request handling (`async def`), Pydantic schema integration, automatic OpenAPI docs, and custom exception handlers with minimal boilerplate. | Hosts `/api/health`, `/api/analyze`, `/api/optimize`, and `/api/ml/metrics`, CORS middleware scoped to `localhost` / `127.0.0.1`, and sanitized JSON error handlers (`backend/main.py`). |
| **Uvicorn** | `>=0.30.0` *(`uvicorn[standard]` in `backend/requirements.txt`)* | `uvicorn 0.54.0` | Standard production-capable ASGI server for FastAPI supporting async event-loop concurrency and local hot-reload development (`--reload`). | Serves the FastAPI ASGI application on loopback host/port (`.env` / `.env.example` default `BACKEND_PORT=8000`; extension/frontend runtime target `127.0.0.1:18001` via Uvicorn CLI `--port 18001`). |
| **Pydantic v2** | `>=2.7.0` *(`backend/requirements.txt`)* | `pydantic 2.14.1` | Enforces strict runtime request/response typing, numeric bounds, string length ceilings, and custom validators before business logic executes. | Defines `PromptAnalyzeRequest` / `PromptOptimizeRequest` (`prompt` `max_length=100000`, `context_budget` `256..2,000,000`, non-whitespace validator) and typed responses (`AnalyzeResponse`, `OptimizeResponse`, `HealthResponse`, `TokenMetrics`). |
| **HTTPX** | `>=0.27.0` *(`backend/requirements.txt`)* | `httpx 0.28.1` | Async-native HTTP client supporting fine-grained `Timeout(connect, read, write, pool)` controls and incremental Server-Sent Events (`aiter_lines()`) streaming; also powers FastAPI's `TestClient`. | Connects `LMStudioService` to `http://127.0.0.1:1234/v1/models` and `/chat/completions` (`stream=True`) so streaming tokens prevent false read timeouts on slow local hardware. |
| **python-dotenv** | `>=1.0.0` *(`backend/requirements.txt`)* | `python-dotenv 1.2.4` | Separates machine-specific runtime configuration (ports, URLs, timeouts, model name) cleanly from tracked source code. | Loads `backend/.env` variables at startup in `backend/main.py` via `load_dotenv()`. |

### 4.2.2 Tokenization Engine (`backend/services/token_service.py`)

| Technology | Minimum Version / Source | Verified Installed (`backend/venv/`) | Why Selected | Role in Actual Implementation |
|---|---|---|---|---|
| **OpenAI `tiktoken` (`cl100k_base`)** | `>=0.7.0` *(`backend/requirements.txt`)* | `tiktoken 0.14.0` | Provides deterministic, fast Byte-Pair Encoding (BPE) token counts written in Rust/Python. Counting both original and optimized prompts with one shared tokenizer prevents inflated or inconsistent savings percentages. | Implements `TokenService.count_tokens()` and `count_metrics()`. If `backend/data/` exists locally, `TIKTOKEN_CACHE_DIR` points to it (`backend/data/9b5ad71b2ce5302211f9c61530b329a4922fc6a4` on this workstation). Because `.gitignore` excludes `backend/data/`, offline tokenization requires populating that local cache before disconnecting from the network. |
| **Empirical Heuristic Fallback** | Built-in (`backend/services/token_service.py` — *custom module*) | Internal fallback (`math.ceil(len(text) / 4.0)`) | Guarantees `/api/analyze` remains functional even if `tiktoken` or its local BPE cache is unavailable on a fresh offline clone, while never masquerading estimates as exact counts. | Triggered only when `self.has_exact_tokenizer` is `False`; sets `is_estimate=True` and updates `tokenizer_name` / `estimation_method` honestly. |

> **Architectural Distinction on Tokenizers:** As noted in Section `2.4`, `cl100k_base` provides reproducible BPE measurements for fair before-and-after comparisons, whereas Gemma's internal tokenizer during LM Studio inference may segment whitespace or code tokens slightly differently.

### 4.2.3 Machine Learning Classification and Constraint Validation (`backend/ml/`)

| Technology / Component | Minimum Version / Source | Verified Installed (`backend/venv/`) | Why Selected | Role in Actual Implementation |
|---|---|---|---|---|
| **scikit-learn (`Pipeline`)** | `>=1.5.0` *(`backend/requirements.txt`)* | `scikit-learn 1.9.1` *(transitive `numpy 2.5.4`, `scipy 1.18.1`)* | Trains a deterministic `TF-IDF` + `LogisticRegression` text classifier directly in memory on CPU without needing GPU inference, heavy deep-learning frameworks, or serialized `.pkl` binaries. | Powers `PromptSegmentClassifier` (`backend/ml/classifier.py`). Vectorizes segments using `TfidfVectorizer(ngram_range=(1, 2), min_df=1, sublinear_tf=True, lowercase=True)` and classifies with `LogisticRegression(C=3.0, max_iter=1000, class_weight="balanced")`. |
| **Annotated Segment Dataset** | Custom project module (`backend/ml/dataset.py`) | `200` labeled segments (`40` per class, `5` classes) | Small, class-balanced dataset tailored specifically to prompt sentences rather than generic sentiment/news corpora, allowing stratified evaluation at startup (`test_size=0.25`, `random_state=42`). | Stored as `LabeledSegment` named tuples covering `essential_instruction`, `constraint_or_quantity`, `required_output_format`, `context_or_background`, and `redundant_or_verbose` (`0.88` test accuracy, `0.8738` macro-F1 reported via `/api/ml/metrics`). |
| **Deterministic Regex Guardrails & `ConstraintValidator`** | Custom project module (`backend/ml/validator.py`; Python `re`, `logging` stdlib) | Python `3.13.16` stdlib | Pure probabilistic classifiers or LLMs can occasionally mislabel imperative tasks wrapped in polite phrasing or silently drop numbers, formulas, and negative constraints. Rule-based verification eliminates guesswork. | Guardrails in `PromptSegmentClassifier._has_technical_requirements()` prevent technical clauses from being flagged redundant. `ConstraintValidator.extract_key_requirements()` extracts **`17` requirement keys** (`complexities`, `test_case_counts`, `boundaries`, `formulas`, `errors`, `http_errors`, `code_identifiers`, `parameters`, `prohibitions`, `output_ordering`, `table_contents`, `sections`, `formats`, `quoted_keys`, `state_tokens`, `quantities`, `instruction_nouns`). In `validate_comprehensive()`, these are evaluated across **`14` `checks_performed` validation groups** (`errors` combines `errors` + `http_errors`, `identifiers` combines `code_identifiers` + `parameters`, and `quantities` includes `complexities` — `17 - 3 = 14`), organized under `11` numbered validation steps (`# 1.`–`# 11.`, with `# 7a`/`# 7b` and `# 9` covering `quoted_keys` + `state_tokens`), consistent with Section `2.3.1`. |

### 4.2.4 Local LLM Inference Integration (`backend/services/lmstudio_service.py`)

| Technology / Component | Verified Configuration | Why Selected | Role in Actual Implementation |
|---|---|---|---|
| **LM Studio (OpenAI-Compatible API)** | Local server at `http://127.0.0.1:1234/v1` | Lets technical users run quantized open-weights LLMs locally with an OpenAI-compatible REST + SSE schema (`/models`, `/chat/completions`), ensuring optimization requests are processed through the locally hosted LLM without being sent to external AI provider APIs. | Queried by `LMStudioService` (`stream=True`, `temperature=0.2`, `reasoning_effort="none"` with HTTP `400` fallback, `_compute_max_tokens(orig_tokens)` in `[256, 2048]`). Applies **two distinct bounded timeouts**: an `httpx.Timeout` per-chunk SSE **read timeout** (`LMSTUDIO_READ_TIMEOUT`, `90.0s` in code defaults, `backend/.env.example`, and local `backend/.env`, clamped `<= LMSTUDIO_TIMEOUT`) and an overall wall-clock `asyncio.wait_for` **pipeline timeout** (`LMSTUDIO_TIMEOUT`, `240.0s` in code defaults, `backend/.env.example`, local `backend/.env`, and Section `2.4`). |
| **`gemma-4-e4b-it-qat`** | `arch: gemma4`, quantization `Q4_0`, `loaded_context_length: 8192` | Compact quantized instruction-tuned model practical to execute locally on consumer `16 GB` laptop hardware (~5–7 tok/s observed) while following multi-rule prompt-rewriting instructions. | Rewrites user prompts using `SYSTEM_OPTIMIZER_PROMPT` (and `RETRY_OPTIMIZER_PROMPT` on single-retry recovery), stripped of `<think>`/`<thought>` blocks and explanatory preambles by `clean_optimized_response()`. |
| **Legacy `OllamaService` Wrapper** | `backend/services/ollama_service.py` | Preserves backward compatibility with early project imports and `/api/health` response fields (`ollama_available`, `ollama_host`) without breaking external callers. | Subclasses `LMStudioService` (`OllamaService` mapping `host` -> `base_url`) and aliases exception classes (`OllamaConnectionError`, `OllamaModelNotFoundError`, `OllamaServiceError`). |

### 4.2.5 Browser Extension (`extension/`)

| Technology / Web API | Verified Specification | Why Selected | Role in Actual Implementation |
|---|---|---|---|
| **Chrome Extension Manifest V3** | `manifest_version: 3`, `"version": "0.1.0"` | Current mandatory Chromium extension standard (supported by both Microsoft Edge and Google Chrome) enforcing strict Content Security Policy (zero external scripts) and ephemeral background service workers. | Declares minimal permissions (`["sidePanel"]` only — **no** `storage`, `tabs`, `scripting`, or `<all_urls>`) and tightly scoped `host_permissions` (`chatgpt.com`, `gemini.google.com`, `claude.ai`, `http://127.0.0.1:18001/*`). |
| **Chrome Side Panel API (`sidePanel`)** | `"default_path": "sidepanel.html"` (`openPanelOnActionClick: true`) | Keeps the prompt optimizer visible alongside active AI chat tabs without injecting intrusive overlays into third-party websites or switching away from the user's tab. | Configured in `extension/background.js`; renders the unified UI (`sidepanel.html`, `sidepanel.css`, `sidepanel.js`) with automatic light/dark mode CSS tokens. |
| **Extension Service Worker (`background.js`)** | Manifest V3 Service Worker (`chrome.runtime`, `chrome.tabs`) | Isolates active-tab URL classification and message routing between the Side Panel and content scripts while enforcing sender verification (`sender.id === chrome.runtime.id`) and message-type allowlists. | Detects `chatgpt`, `gemini`, `claude`, or `unsupported` platforms, handles `GET_PLATFORM_STATE`, `READ_ACTIVE_PROMPT`, and `PING_ADAPTER`, and forwards tab navigation/activation events (`sidePanel` updates). |
| **Isolated Content Script Adapters** | Vanilla JS (`document_idle` injection in `extension/content/`) | Each target AI platform renders composers differently (ChatGPT `ProseMirror`/`plaintext-only`/`textarea`, Gemini Quill `rich-textarea`/Shadow DOM bullet lists, Claude `ProseMirror`/`Tiptap`); isolating adapters avoids cross-site fragility. | `chatgpt-adapter.js`, `gemini-adapter.js`, and `claude-adapter.js` traverse visible composer nodes cleanly, exclude sidebars/history/modals, preserve blank lines and bullets, and respond strictly read-only to user-triggered `READ_PROMPT` messages. |
| **Fetch API, `AbortController`, & Clipboard API** | Browser Web Standards (ES6+) | Zero-dependency HTTP calls with deterministic client-side timeouts (`health: 7s`, `analyze: 10s`, `optimize: 260s`) and user-triggered manual copying. | `extension/shared/api-client.js` implements `BackendApiClient` with strict response schema validation; `sidepanel.js` writes copied output via `navigator.clipboard.writeText()` (with textarea `document.execCommand('copy')` fallback). |

### 4.2.6 Web Frontend Dashboard (`frontend/`)

| Technology | Verified Specification | Why Selected | Role in Actual Implementation |
|---|---|---|---|
| **HTML5, CSS3 & Vanilla JavaScript (ES6+)** | No bundler or SPA framework (`index.html`, `styles.css`, `app.js`) | Zero build step, instant startup via any local static file server (`127.0.0.1:5500`) or direct file opening, and minimal footprint for a single-workspace dashboard. | Implements dual-pane Original/Optimized workspace, context budget preset buttons (`2048`–`32768`) + custom numeric budget input (`512`–`2,000,000`), `300ms` debounced `/api/analyze` telemetry, exact `.toFixed(2)` savings calculation, ML segment cards, fallback reason banner, and offline preview demo mode (runs standalone when the backend is offline). |
| **Google Fonts (Optional Enhancement)** | `Plus Jakarta Sans` & `JetBrains Mono` in `frontend/index.html` | Enhances typography and monospace prompt legibility when online while falling back cleanly to OS sans-serif/monospace fonts offline *(omitted completely in `extension/sidepanel.html` to keep the extension 100% self-contained)*. | Linked via `<link rel="stylesheet">` in `frontend/index.html` only. |

---

## 4.3 Implemented vs. Optional, Legacy, or Non-Implemented Technologies

To maintain strict transparency and avoid overstating architectural scope, the following boundary summarizes what is active in code versus what is merely compatibility-wrapped or excluded:

| Category | Technology / Component | Status in Project | Exact Clarification |
|---|---|---|---|
| **Core Backend & Inference** | Python + FastAPI + Uvicorn + HTTPX + `tiktoken` + `scikit-learn` + LM Studio (`gemma-4-e4b-it-qat`) | **Implemented (Active)** | Fully active and exercised by `backend/main.py` and test suites. |
| **Compatibility / Graceful Fallback** | `backend/services/ollama_service.py` & `ollama_*` fields | **Legacy Alias Only** | Wraps `LMStudioService`; does **not** connect to a separate Ollama daemon. |
| **Compatibility / Graceful Fallback** | Empirical character/4 token estimator (`TokenService`) | **Fallback Only** | Runs only if `tiktoken` fails to load; responses explicitly flag `is_estimate=true`. |
| **Optional Offline Typography** | Google Fonts (`Plus Jakarta Sans`, `JetBrains Mono`) | **Optional Web Enhancement** | Used only in `frontend/index.html`; falls back to system fonts offline; absent in `extension/`. |
| **Frontend Offline Preview** | `DEMO_OPTIMIZATIONS` preview mode (`frontend/app.js`) | **Offline UI Fallback** | Activates only when `http://127.0.0.1:18001` is unreachable so UI layout can still be inspected. |
| **Databases / ORM / Migrations** | SQLite, PostgreSQL, MySQL, MongoDB, SQLAlchemy, Alembic | **Not Implemented** | Zero database engine, zero ORM models, and zero migrations exist (`DATABASE_DATA_DICTIONARY.md`). |
| **Client-Side Persistence** | `chrome.storage`, `localStorage`, `sessionStorage`, `IndexedDB`, Cookies | **Not Implemented** | Verified zero occurrences across `extension/` and `frontend/`; only explicit Copy writes to system clipboard. |
| **Cloud / External AI APIs** | OpenAI API, Anthropic Claude API, Google Gemini API | **Not Implemented** | All optimization stays local (`127.0.0.1:1234/v1`); `chatgpt.com`, `gemini.google.com`, and `claude.ai` are visited websites read via DOM adapters, never API endpoints. |
| **Frontend Frameworks / Containerization** | React, Next.js, TypeScript, Vite, Docker, Cloud Hosting | **Not Implemented** | Deliberately avoided to preserve zero-build simplicity and local-first desktop execution. |

---

## 4.4 Development, Testing, and Version-Control Tools

| Purpose | Tool / Command Used | Verified Usage in Repository |
|---|---|---|
| **Python Environment & Packaging** | `venv` (`backend/venv/`) & `pip` | Isolates FastAPI, ML, and tokenizer dependencies (`backend/requirements.txt`). |
| **Backend Automated Testing** | Python `unittest`, `unittest.mock` (`AsyncMock`, `patch`), `fastapi.testclient.TestClient` | Executes `62` unit, ML classifier, validator, API validation, and comparison scenario tests across `backend/test_api.py` and `backend/test_comparison_scenarios.py` without needing LM Studio running. |
| **JavaScript Syntax & Automated Integration Tests** | **Node.js `v24.14.1`** (`node --check`, built-in `assert`, `vm`, `http`) | Verifies syntax across all `11` JS files (`extension/` + `frontend/app.js`) and executes **JavaScript automated integration tests** using mocked DOM nodes, mocked `chrome.*` APIs, `vm` sandboxes, and a local Node `http` mock server (not a real browser instance) across `extension/tests/chatgpt-adapter.test.js`, `extension/tests/gemini-adapter.test.js`, `extension/tests/claude-adapter.test.js`, and `extension/tests/e2e-integration.test.js`. |
| **Live Integration Benchmarking** | Running FastAPI (`18001`) + LM Studio (`1234`) + HTTP test scripts | Exercises end-to-end HTTP token reduction, validation retry, and fallback accuracy against the actual `gemma-4-e4b-it-qat` model (`PHASE8_E2E_TEST_REPORT.md`). |
| **Browser Extension Testing** | Microsoft Edge (`edge://extensions/` Developer Mode; Chromium MV3 compatible) | Manually loads the unpacked `extension/` folder, verifies Side Panel rendering, platform detection, and browser DevTools consoles. |
| **Version Control & Repo Hygiene** | **Git** (`2.54.0.windows.1`) & **GitHub** (`master` branch), `.gitignore`, `.env.example` | Tracks `backend/`, `frontend/`, `extension/`, and `docs/` under `vishw-byte/AI-Context-Window-Manager`, while `.gitignore` excludes `backend/venv/`, `__pycache__/`, `.env`, `.env.local`, IDE metadata (`.vscode/`, `.idea/`), OS files, and `backend/data/`. |
| **Workstation Shell & Documentation** | Windows PowerShell (Windows 11 64-bit) & GitHub Flavored Markdown | Drives virtual environment activation, test runs, API verification, and repository documentation under `docs/`. |

---

## 4.5 Local Runtime Configuration and Deployment Environment

Consistent with Sections `3.4` and `3.5`, the system executes purely on a single workstation via local loopback networking rather than remote cloud servers (`Vercel`/`Render` are **not** used).

### Runtime Service Topology and Ports

| Local Service | Endpoint / URL | Notes & Configuration Source |
|---|---|---|
| **LM Studio Server** | `http://127.0.0.1:1234/v1` | Default `LMSTUDIO_BASE_URL`; serves `gemma-4-e4b-it-qat` (`loaded_context_length: 8192`). |
| **FastAPI Backend** | `http://127.0.0.1:18001` *(extension & frontend target)* | Both `backend/.env.example` and the local `backend/.env` set `BACKEND_PORT=8000` (falling back to `8000` in `backend/main.py`). The browser extension (`extension/shared/api-client.js`, `extension/manifest.json`) and web frontend (`frontend/app.js`) target port `18001`, supplied via Uvicorn CLI (`--port 18001`) when launching the server. |
| **Web Dashboard Static Server** | `http://127.0.0.1:5500` *(optional)* | Listed in `ALLOWED_ORIGINS` (`backend/main.py`) alongside `http://localhost:5500` and port `3000`; any `localhost` / `127.0.0.1` port is also permitted via regex (`allow_credentials=False`). |
| **Unpacked Extension** | Loaded from `C:\AI context Manager\extension` | Loaded in Microsoft Edge (`edge://extensions/`) or Google Chrome (`chrome://extensions/`). |

### Configuration Environment Variables and Timeout Reconciliation

| Configuration Source | `LMSTUDIO_TIMEOUT` (Wall-Clock) | `LMSTUDIO_READ_TIMEOUT` (Per-Chunk SSE Read) | `BACKEND_PORT` |
|---|---|---|---|
| **Code Defaults (`LMStudioService.__init__`, `main.py`)** | `240.0` seconds *(bounded `asyncio.wait_for` deadline; matches Section `2.4`)* | `90.0` seconds *(`httpx.Timeout` stream read timeout, clamped `<= LMSTUDIO_TIMEOUT`)* | `8000` |
| **Template File (`backend/.env.example`)** | `240.0` seconds *(updated to match code defaults and active runtime)* | `90.0` seconds *(updated to match code defaults and active runtime)* | `8000` |
| **Active Local `backend/.env`** | `240.0` seconds | `90.0` seconds | `8000` *(overridden to `18001` on Uvicorn launch)* |

All configurable runtime keys are templated without secrets in `backend/.env.example` matching the active local `backend/.env` values:

```ini
LMSTUDIO_BASE_URL=http://127.0.0.1:1234/v1
LMSTUDIO_MODEL=gemma-4-e4b-it-qat
LMSTUDIO_TIMEOUT=240.0
LMSTUDIO_READ_TIMEOUT=90.0
OLLAMA_HOST=http://127.0.0.1:1234/v1
OLLAMA_MODEL=gemma-4-e4b-it-qat
DEFAULT_CONTEXT_BUDGET=4096
BACKEND_HOST=127.0.0.1
BACKEND_PORT=8000
```

*(Note: For verified workstation hardware specifications and untested cross-platform notes, see section `3.5`.)*

### Operational Notes Verified During Testing
- **Offline Tokenizer Cache Requirement:** Because `.gitignore` excludes `backend/data/`, a fresh Git clone does **not** automatically contain the `cl100k_base` rank cache (`backend/data/9b5ad71b2ce5302211f9c61530b329a4922fc6a4`). Offline exact `tiktoken` counting requires populating that local cache before disconnecting (for example, via an initial online run or copying the rank file locally); otherwise `TokenService` falls back safely to its empirical heuristic (`is_estimate=True`).
- **Fresh Process Requirement:** As observed during Phase 8 verification (`PHASE8_E2E_TEST_REPORT.md`), long-running `uvicorn` instances must be restarted whenever backend ML classifier or validator modules are updated so active port `18001` reflects the latest disk code.
