# 11. Database Design

> **Critical Architectural Fact:** **AI Context Window Manager does not implement a SQL or NoSQL database.** Thorough inspection of `backend/`, `frontend/`, `extension/`, dependency manifests (`backend/requirements.txt`), and environment configuration confirms **`0` database engines, `0` relational tables, `0` ORM models, `0` migration scripts, and `0` persistent browser storage records** (consistent with `DATABASE_DATA_DICTIONARY.md` and Section `9.3` ADR-001). Rather than fabricating fictional database tables or an Entity-Relationship (ER) diagram, this chapter documents the project's **database-free stateless architecture**, ephemeral Pydantic data contracts, runtime data structures, storage boundaries, and potential future persistence paths.

---

## 11.1 Introduction to Database Design

In conventional multi-user web applications, database design defines persistent schemas, primary and foreign keys, normalization rules, indexes, and transactional storage for accounts, sessions, billing records, and historical domain logs. Those persistence layers are essential when state must survive server restarts or be shared across concurrent authenticated users.

**AI Context Window Manager** addresses a fundamentally different problem: **real-time, privacy-focused local prompt footprint analysis and compression on a single developer workstation**. Every analytical operation (`/api/analyze`) and optimization request (`/api/optimize`) is self-contained—all required inputs (`prompt`, `context_budget`, optional `model`) arrive inside the incoming HTTP JSON payload and return directly inside the response JSON without querying or mutating persistent historical records.

Adopting a **stateless, database-free local-processing architecture** satisfies the project's functional and privacy requirements directly:
- **Zero Persistence Footprint:** Eliminating SQLite, PostgreSQL, or MongoDB removes schema migration overhead (`alembic`), connection pooling setup, and application-managed prompt storage on disk.
- **Transient Request Execution:** FastAPI processes prompts in RAM per request, delegates compression to local **LM Studio** (`http://127.0.0.1:1234/v1`), validates output constraints deterministically, and discards request payloads when the HTTP response completes.
- **Clear Separation Between Contracts and Tables:** Structured Pydantic v2 models (`backend/schemas/`) enforce strict typing, length limits, and numerical bounds in memory without persisting rows to storage.

---

## 11.2 Database Requirement Analysis

Inspection of all project requirements (Section `2`), user roles (Section `8`), and implemented codebases (`backend/main.py`, `frontend/app.js`, `extension/`) confirms why no database is required in the current release:

| Requirement Area | Current Implementation Status | Architectural Justification |
|---|---|---|
| **User Registration & Login** | **Not Required (`0` tables)** | Operates as a single-user local productivity tool on loopback (`127.0.0.1`) with no accounts, passwords, or JWT/session tables (`section 8.1`). |
| **Billing & Subscriptions** | **Not Required (`0` tables)** | Prompt optimization runs locally via LM Studio (`gemma-4-e4b-it-qat`) with no metered cloud API billing or subscription tiers (`section 5.3`). |
| **Persistent Prompt History** | **Excluded by Scope** | Conversation history and multi-session prompt archives were explicitly excluded (`section 2.3.2`) to avoid storing sensitive code snippets or specifications on disk. |
| **User Profile & Saved Preferences** | **Not Required** | Context budgets (`4096` default, `2K`–`32K` presets) and active platform badges live ephemerally in browser UI memory during the open session. |
| **Database-Backed Analytics** | **Not Required** | Token deltas (`tokens_saved`, `reduction_percentage`) and ML evaluation metrics (`GET /api/ml/metrics`) are computed dynamically in memory per request/startup. |
| **ML Dataset Storage** | **In-Source Constant (`dataset.py`)** | The `200` synthetic `LabeledSegment` training rows (`40` per class across `5` classes) reside directly inside Python source (`backend/ml/dataset.py`) and train in RAM at FastAPI startup. |

Introducing a relational or document database engine into the current single-user local workflow would add installation friction, migration maintenance, disk-cleanup concerns for sensitive prompts, and schema coupling without serving any in-scope feature.

---

## 11.3 Database Architecture and Storage Strategy

Although no database engine exists, data still passes through **seven distinct runtime and local-filesystem locations**. Distinguishing **where** data exists, **why** each location exists, **how long** it persists, and **which component controls its lifecycle** prevents misleading storage claims:

![AI Context Window Manager Data-Handling and Ephemeral Storage Architecture](diagrams/data-storage-architecture.png)

*Figure 11.1: Database-free data-handling and ephemeral storage architecture of AI Context Window Manager, distinguishing volatile client/server RAM, static read-only cache/config artifacts, external LM Studio runtime memory, and explicit non-implementation of SQL/NoSQL databases.*

| # | Data-Handling Location | Information Handled | Purpose / Why It Exists | Temporary vs. Persistent | Lifecycle Controller |
|---|---|---|---|---|---|
| **1** | **In-Memory Python Objects (`backend/`)** | Request DTOs, `TokenMetrics`, `PromptSegmentClassifier` (`TF-IDF` + `LogisticRegression` weights & `evaluation_metrics`), segmented text, `ValidationReport` dicts, candidate strings | Executes tokenization, ML classification, constraint checks, single retry, and response serialization without disk I/O | **Temporary (RAM):** Per-request strings/reports are garbage-collected after request completion; classifier weights live for `uvicorn` process uptime | Python runtime & FastAPI / Uvicorn process lifecycle |
| **2** | **HTTP Request & Response Payloads** | JSON bodies on `GET /api/health`, `POST /api/analyze`, `POST /api/optimize`, `GET /api/ml/metrics` (`127.0.0.1:18001` & `127.0.0.1:1234/v1`) | Transports prompt inputs, token counts, deltas, and `ml_analysis` between browser client, FastAPI, and LM Studio | **Temporary (In-Transit):** Exists in loopback socket/HTTP buffers during request/SSE streaming | Browser `fetch()`, HTTPX client, ASGI server (`uvicorn`), and OS TCP loopback stack |
| **3** | **Browser UI State (`frontend/app.js`, `extension/sidepanel.js`)** | `state.originalText` / `state.currentPrompt`, `state.optimizedText` / `state.optimizedPrompt`, `state.currentBudget`, `state.stats`, sequence counters; **zero** `chrome.storage`, `localStorage`, `sessionStorage`, `IndexedDB`, or cookies | Powers interactive editing, debounced token telemetry, comparison rendering, and stale-response cancellation | **Temporary (Volatile Tab/Panel RAM):** Cleared when page reloads, tab closes, or Side Panel resets | Browser tab / Chromium Side Panel JS execution context |
| **4** | **System Clipboard (Post-Copy Only)** | Copied `optimized_prompt` string only after clicking **Copy Optimized Prompt** (`navigator.clipboard.writeText()` or `document.execCommand('copy')`) | Supports manual human-in-the-loop pasting into ChatGPT, Gemini, or Claude without automated insertion | **OS-Managed Retention:** Persists in OS clipboard (and any OS clipboard history service) until overwritten or cleared | User action initiates write; Operating System / user manages retention |
| **5** | **Local Tokenizer Cache (`backend/data/`)** | `cl100k_base` BPE rank file (`9b5ad71b2ce5302211f9c61530b329a4922fc6a4`, `1,681,126` bytes) | Enables offline exact `tiktoken` encoding via `TIKTOKEN_CACHE_DIR` (`TokenService`); falls back to `~4.0 chars/token` if absent | **Static Read-Only Cache File (Git-Ignored):** Remains on local disk across runs (not tracked in Git; zero user prompt data) | Local workstation filesystem / user setup (`tiktoken` download or local population) |
| **6** | **Local LM Studio Runtime Memory** | Loaded `gemma-4-e4b-it-qat` (`Q4_0`) model weights, KV attention cache (`loaded_context_length: 8192`), active chat completion buffers | Executes local neural prompt compression inside an isolated C++/GPU desktop inference server | **External Runtime Memory:** Weights remain resident while loaded; prompt/KV buffers managed per completion by LM Studio | External **LM Studio Desktop** application & OS memory manager |
| **7** | **Environment Configuration (`backend/.env`, `.env.example`)** | `LMSTUDIO_BASE_URL`, `LMSTUDIO_MODEL`, `LMSTUDIO_TIMEOUT` (`240.0`), `LMSTUDIO_READ_TIMEOUT` (`90.0`), `OLLAMA_*` aliases, `DEFAULT_CONTEXT_BUDGET`, `BACKEND_HOST`, `BACKEND_PORT` | Separates local ports, timeouts, and model ID from source code (`load_dotenv()`) without DB credentials or cloud API keys | **Persistent Config Files:** Static text files (`.env` git-ignored; `.env.example` tracked) containing zero user prompts | Developer / Local Runtime Maintainer |

> **Scope Caveat on Volatility:** While the application itself stores zero prompts in any database or browser storage, claiming that every byte vanishes instantaneously from hardware is technically inaccurate—OS virtual memory paging/swap, browser page caches, clipboard history managers, and LM Studio's internal runtime buffers remain outside Python/JavaScript application control.

---

## 11.4 Data Dictionary / Logical Data Structures

> **Schema Distinction:** None of the structures below are persistent database tables, ORM models, or SQL schemas. Every entry represents an **ephemeral in-memory Pydantic v2 DTO** (`backend/schemas/`), **Python runtime dictionary**, or **static in-source training record** (`backend/ml/dataset.py`).

### 11.4.1 `PromptAnalyzeRequest` (`backend/schemas/requests.py`)
Validates incoming `POST /api/analyze` payloads before calling `TokenService`.

| Field Name | Data Type | Required / Optional | Validation Constraints | Description | Example Value |
|---|---|---|---|---|---|
| `prompt` | `str` | Required | `max_length=100000`; custom `@field_validator` rejects empty or whitespace-only strings | Raw prompt text submitted for token analysis | `"Act as a Python developer. Write calculate_total(prices)."` |
| `context_budget` | `Optional[int]` | Optional (default `4096`) | `ge=256`, `le=2000000` | Target context window budget in tokens for utilization calculation | `4096` |

### 11.4.2 `PromptOptimizeRequest` (`backend/schemas/requests.py`)
Validates incoming `POST /api/optimize` payloads before running ML classification and LM Studio inference.

| Field Name | Data Type | Required / Optional | Validation Constraints | Description | Example Value |
|---|---|---|---|---|---|
| `prompt` | `str` | Required | `max_length=100000`; custom `@field_validator` rejects empty or whitespace-only strings | Original prompt text submitted for constraint-preserving compression | `"Hello there! Please write add_numbers(a, b). Thanks!"` |
| `context_budget` | `Optional[int]` | Optional (default `4096`) | `ge=256`, `le=2000000` | Context budget applied to both `original_metrics` and `optimized_metrics` | `4096` |
| `model` | `Optional[str]` | Optional (default `None`) | `max_length=200` | Optional override for the LM Studio model ID (defaults to `gemma-4-e4b-it-qat`) | `null` |

### 11.4.3 `TokenMetrics` (`backend/schemas/responses.py`)
Shared embedded DTO returned inside `OptimizeResponse` (both `original_metrics` and `optimized_metrics`) and mirrored by `AnalyzeResponse`.

| Field Name | Data Type | Required / Optional | Validation Constraints | Description | Example Value |
|---|---|---|---|---|---|
| `character_count` | `int` | Required | `>= 0` (`len(text)`) | Exact character length of the evaluated text | `94` |
| `word_count` | `int` | Required | `>= 0` (`len(text.split())`) | Whitespace-delimited word count | `12` |
| `token_count` | `int` | Required | `>= 0` | Exact `cl100k_base` BPE token count or empirical fallback count | `18` |
| `is_estimate` | `bool` | Required | Boolean (`False` for exact `tiktoken`; `True` for heuristic fallback) | Discloses whether count came from BPE encoding or character heuristic | `false` |
| `tokenizer_name` | `str` | Required | Non-empty string | Active tokenizer label (`"tiktoken (cl100k_base)"` or `"Empirical Heuristic Tokenizer"`) | `"tiktoken (cl100k_base)"` |
| `estimation_method` | `str` | Required | Non-empty string | Technical description of the counting algorithm used | `"Exact byte-pair encoding (BPE) using cl100k_base tokenizer."` |
| `budget_utilization_pct` | `Optional[float]` | Optional (default `None`) | Rounded to 2 decimal places when `context_budget > 0` | Percentage of `context_budget` consumed (`round((token_count / context_budget) * 100, 2)`) | `0.44` |

### 11.4.4 `AnalyzeResponse` (`backend/schemas/responses.py`)
Returned ephemerally by `POST /api/analyze`.

| Field Name | Data Type | Required / Optional | Validation Constraints | Description | Example Value |
|---|---|---|---|---|---|
| `character_count` | `int` | Required | `>= 0` | Total characters in analyzed prompt | `94` |
| `word_count` | `int` | Required | `>= 0` | Total whitespace-separated words | `12` |
| `token_count` | `int` | Required | `>= 0` | Exact or fallback token count | `18` |
| `is_estimate` | `bool` | Required | Boolean | Indicates exact `tiktoken` vs. heuristic fallback | `false` |
| `tokenizer_name` | `str` | Required | String | Identifier of active tokenizer | `"tiktoken (cl100k_base)"` |
| `estimation_method` | `str` | Required | String | Counting methodology explanation | `"Exact byte-pair encoding (BPE)..."` |
| `context_budget` | `int` | Required | `256`–`2,000,000` (echoed or `4096`) | Context budget used to compute utilization | `4096` |
| `budget_utilization_pct` | `float` | Required | `>= 0.0` (`0.0` if unavailable) | Percentage of context budget consumed | `0.44` |

### 11.4.5 `OptimizeResponse` (`backend/schemas/responses.py`)
Returned ephemerally by `POST /api/optimize`.

| Field Name | Data Type | Required / Optional | Validation Constraints | Description | Example Value |
|---|---|---|---|---|---|
| `original_prompt` | `str` | Required | Echoes validated input prompt | Original unmodified input prompt | `"Hello there! ..."` |
| `optimized_prompt` | `str` | Required | String | Compressed prompt, or `original_prompt` verbatim on fallback | `"Act as a Python developer. ..."` |
| `original_metrics` | `TokenMetrics` | Required | Embedded Pydantic model | Token metrics for `original_prompt` | `{token_count: 22, ...}` |
| `optimized_metrics` | `TokenMetrics` | Required | Embedded Pydantic model | Token metrics for `optimized_prompt` via same `TokenService` | `{token_count: 13, ...}` |
| `tokens_saved` | `int` | Required | Signed integer (`orig - opt`) | Net token difference (may be `0` or negative if expanded) | `9` |
| `reduction_percentage` | `float` | Required | Rounded to 2 decimal places | `round((tokens_saved / orig_tokens) * 100, 2)` | `40.91` |
| `model_used` | `str` | Required | String | Target LM Studio model ID | `"gemma-4-e4b-it-qat"` |
| `preserves_intent_notice` | `str` | Required (has default) | Static disclaimer default | States optimization attempts preservation without mathematical semantic equivalence | `"Optimization attempted to preserve... Semantic equivalence is not mathematically guaranteed."` |
| `is_fallback` | `bool` | Required (default `False`) | Boolean | `True` when original prompt was retained (`original_retained` or identical output) | `false` |
| `optimization_status` | `str` | Required (default `"optimized"`) | `"optimized"` or `"original_retained_fallback"` (schema notes `"failed"` state string) | Outcome status of optimization pipeline | `"optimized"` |
| `ml_analysis` | `Optional[dict]` | Optional (default `None`) | Nested dictionary or `None` | Segment classification, validation details, retry state, and `fallback_reason` | `{validation_passed: true, ...}` |

### 11.4.6 `HealthResponse` (`backend/schemas/responses.py`)
Returned by `GET /api/health`.

| Field Name | Data Type | Required / Optional | Validation Constraints | Description | Example Value |
|---|---|---|---|---|---|
| `status` | `str` | Required | String | Service status (`"healthy"`) | `"healthy"` |
| `backend` | `str` | Required | String | Backend operational flag (`"online"`) | `"online"` |
| `lmstudio_available` | `bool` | Required | Boolean | Whether `GET {base_url}/models` returned HTTP `200` | `true` |
| `ollama_available` | `bool` | Required | Boolean | Backward-compatible alias matching `lmstudio_available` | `true` |
| `configured_model` | `str` | Required | String | Active configured model ID | `"gemma-4-e4b-it-qat"` |
| `lmstudio_base_url` | `str` | Required | URL string | Configured LM Studio base URL | `"http://127.0.0.1:1234/v1"` |
| `ollama_host` | `str` | Required | URL string | Backward-compatible alias matching `lmstudio_base_url` | `"http://127.0.0.1:1234/v1"` |
| `message` | `str` | Required | String | Descriptive backend and model readiness summary | `"Backend is online. LM Studio is connected..."` |

### 11.4.7 Internal Runtime Data Structures (Services & ML Modules)
Beyond the REST schemas above, four backend components maintain strictly **in-memory** or **static in-source** structures:

- **`TokenService` (`backend/services/token_service.py`):** Holds `encoding_name` (`"cl100k_base"`), `_encoding` (in-memory `tiktoken.Encoding` loaded via `TIKTOKEN_CACHE_DIR=backend/data` when present), and `has_exact_tokenizer` (`bool`), returning ephemeral `(token_count, is_estimate)` tuples and `TokenMetrics` objects.
- **`PromptSegmentClassifier` & `LabeledSegment` (`backend/ml/classifier.py`, `dataset.py`):** Stores `200` static `LabeledSegment(text, label)` named tuples in source (`40` per class across `CATEGORY_LABELS`), fits an in-memory `scikit-learn` `Pipeline` (`TfidfVectorizer` + `LogisticRegression`) at startup, populates `evaluation_metrics` (`dataset_size`, `train_size`, `test_size`, `accuracy`, `precision_macro`, `recall_macro`, `f1_macro`, `f1_weighted`, `per_class`), and emits per-request segment classification dicts (`segment`, `label`, `label_description`, `confidence`, `is_redundant`, `is_essential`, `is_constraint`).
- **`ConstraintValidator` (`backend/ml/validator.py`):** `extract_key_requirements()` constructs a transient `17`-key dictionary (`complexities`, `test_case_counts`, `boundaries`, `formulas`, `errors`, `http_errors`, `code_identifiers`, `parameters`, `prohibitions`, `output_ordering`, `table_contents`, `sections`, `formats`, `quoted_keys`, `state_tokens`, `quantities`, `instruction_nouns`), and `validate_comprehensive()` builds an ephemeral `ValidationReport` dict (`is_valid`, `missing_critical`, `passed_checks`, `failed_checks`, `needs_semantic_review`, `checks` covering up to `14` active groups, `total_requirements_checked`, `extracted_requirements`, `debug_summary`).
- **`LMStudioService` (`backend/services/lmstudio_service.py`):** Holds only service settings (`base_url`, `default_model`, `timeout=240.0`, `read_timeout=90.0`) plus references to `TokenService`, `PromptSegmentClassifier`, and `ConstraintValidator`; per-request execution assembles the `ml_analysis` dictionary (`segments`, `redundant_segments`, `essential_constraints`, `validation_passed`, `missing_constraints`, conditional `fallback_reason`, `validation_details`, `retry_attempted`, `original_retained`, `classifier_metrics`) and discards all prompt/candidate variables once `optimize_prompt()` returns.

---

## 11.5 Data Flow and Lifecycle

Every prompt travels ephemerally through ten operational stages without touching a persistent database:

1. **Prompt Entry or Extraction (`Client Browser RAM`):** The user either types/pastes text into `#originalPromptInput` (`frontend/app.js`) / `#currentPromptInput` (`extension/sidepanel.js`) or clicks **Read Prompt** on ChatGPT, Gemini, or Claude, triggering an isolated read-only adapter (`chrome.runtime`) to return active composer text into client JS `state`.
2. **HTTP Request Dispatch (`Loopback Network Buffer`):** After `300ms`/`350ms` debounce or explicit **Optimize Prompt** click, the client posts JSON `{prompt, context_budget}` to `http://127.0.0.1:18001/api/analyze` or `/api/optimize`.
3. **Payload Validation (`Pydantic v2 RAM`):** `PromptAnalyzeRequest` / `PromptOptimizeRequest` validates non-whitespace text (`1..100,000` chars) and `context_budget` (`256..2,000,000`), returning HTTP `422` immediately on failure.
4. **Baseline Tokenization (`TokenService`):** `TokenService.count_metrics()` computes exact `cl100k_base` counts (reading `backend/data/` once at startup) or falls back cleanly to heuristic counting (`is_estimate=True`).
5. **Segment Classification (`PromptSegmentClassifier` RAM):** `classify_prompt()` splits text (`segment_prompt()`), masks backtick code spans, protects technical segments via `_has_technical_requirements()`, and tags redundant filler versus essential instructions/constraints in memory.
6. **Local LLM Candidate Generation (`LM Studio External Process`):** `LMStudioService` probes `GET /models`, posts `SYSTEM_OPTIMIZER_PROMPT` + prompt payload to `http://127.0.0.1:1234/v1/chat/completions` (`stream=True`, `temperature=0.2`, `reasoning_effort="none"` with `400` fallback), reads SSE chunks (`90.0s` read / `240.0s` deadline), and strips `<think>` tags and preambles (`clean_optimized_response()`).
7. **Constraint & Reduction Validation (`ConstraintValidator` RAM):** `validate_comprehensive()` audits `17` extracted keys across up to `14` active groups and verifies `cand_tokens < orig_tokens`, executing at most `1` retry (`RETRY_OPTIMIZER_PROMPT`) if remaining time budget permits, or retaining `original_prompt` verbatim (`is_fallback=True` + `fallback_reason`).
8. **HTTP Response & Server Release (`FastAPI`):** `backend/main.py` computes final `opt_metrics`, `tokens_saved`, and `reduction_percentage`, serializes `OptimizeResponse` JSON back to the browser, and drops all per-request variables from FastAPI RAM.
9. **Client Display (`Client Browser RAM`):** `frontend/app.js` / `sidepanel.js` renders before/after text, token metrics (`.toFixed(2)%`), fallback notices, and ML segment cards inside volatile UI memory (lost on page reload or Side Panel reset).
10. **Optional Manual Clipboard Copy (`OS Clipboard`):** Only when the user clicks **Copy Optimized Prompt**, the client writes `optimized_prompt` to the system clipboard for manual review and pasting—never auto-pasting or auto-submitting.

---

## 11.6 Database Security and Privacy Considerations

- **Zero Persistent Prompt Database:** Because `0` SQL/NoSQL tables and `0` server-side history logs exist, a compromised disk or repository clone contains zero stored user prompts or historical optimization records.
- **Strict Input Validation (`Pydantic v2` & `BackendApiClient`):** Rejecting empty/whitespace strings, `> 100,000`-character prompts, and out-of-range budgets (`< 256` or `> 2,000,000`) at both the client and FastAPI boundary mitigates oversized-payload memory spikes (`HTTP 422`).
- **Loopback Defaults & Origin Controls:** `extension/manifest.json` and `BackendApiClient` hard-target `http://127.0.0.1:18001`, while `backend/main.py` defaults `BACKEND_HOST="127.0.0.1"`, configures `CORSMiddleware` for `localhost`/`127.0.0.1` with `allow_credentials=False`, and `LMStudioService` defaults to local `http://127.0.0.1:1234/v1`—avoiding external cloud AI APIs under default configuration *(note: `BACKEND_HOST` and `LMSTUDIO_BASE_URL` remain `.env`-configurable, and `18001` does not require bearer auth on localhost; see Section `7.7`)*.
- **Environment Variable & Repo Hygiene:** `.gitignore` excludes `.env`, `.env.local`, `backend/venv/`, and `backend/data/`, while `backend/.env.example` documents only non-secret local ports, URLs, model ID, and timeouts—zero database passwords or cloud API keys exist.
- **Absence of Persistent Browser Storage:** Verified scans across `extension/` and `frontend/` show zero writes to `chrome.storage`, `localStorage`, `sessionStorage`, `IndexedDB`, or `document.cookie`, preventing cross-session prompt residue in browser storage APIs.
- **Clipboard & External Runtime Memory Boundaries:** System clipboard retention after clicking Copy (including Windows clipboard history if enabled by the user), OS virtual memory swap/pagefiles, browser DOM memory caches, and LM Studio's internal desktop runtime buffers/logs remain governed by the operating system and external desktop runtime rather than application-level sanitization—absolute "zero trace on hardware" guarantees are intentionally avoided.

---

## 11.7 Database Design Limitations and Future Scope

### Current Limitations Resulting from Stateless Design
- **No Optimization History Across Sessions:** Refreshing the Web Dashboard, closing the Extension Side Panel, or restarting the browser clears the current before-and-after prompt workspace permanently.
- **No Saved User Preferences or Custom Presets:** Selected custom context budgets (`#customBudgetInput`) reset to `4096` upon page reload because no `localStorage` or `chrome.storage` persistence is enabled.
- **No Historical Token-Savings Analytics:** Users cannot view cumulative monthly tokens saved, historical fallback frequency, or prompt version diffs over time.
- **Static In-Source ML Training Corpus:** `PromptSegmentClassifier` retrains at every FastAPI startup from the fixed `200`-row `DATASET` in `backend/ml/dataset.py`; there is no database-backed active learning or user feedback loop.

### Future Database Integration Possibilities *(Not Implemented)*
If future project iterations expand beyond a single-user stateless prototype, persistence could be introduced cleanly behind repository abstractions without altering the core optimization pipeline:
1. **Optional Opt-In Local History (`SQLite` or `chrome.storage.local`):** Store timestamped optimization sessions (`original_tokens`, `optimized_tokens`, `model_used`, `is_fallback`) strictly under explicit user consent with configurable retention/purge controls.
2. **Saved Context Budget & Prompt Templates (`IndexedDB` / Local DB):** Persist custom model context limits and reusable system prompt snippets across browser restarts.
3. **Multi-User & Enterprise Team Sync *(Future Cloud Scope)*:** Introducing multi-user accounts, role-based access control, cross-device history sync, or team-wide token-savings dashboards would justify a server-side relational database (e.g., PostgreSQL with SQLAlchemy + Alembic migrations), user authentication, and encrypted-at-rest storage policies.
