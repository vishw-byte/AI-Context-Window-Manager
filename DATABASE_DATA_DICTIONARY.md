# Database Data Dictionary — AI Context Window Manager

**Project Location:** `c:\AI context Manager`  
**Inspection Date:** 2026-12-10  
**Architecture Status:** Stateless REST API + Browser Extension + Web Frontend (No Persistent Database Implemented)

---

## 1. Database Overview

After inspecting the entire codebase (`backend/`, `frontend/`, `extension/`, dependency manifests, and `.env` configuration files), **no database system is implemented in the AI Context Window Manager project**.

- **Implemented Database Engine:** None (no SQLite, PostgreSQL, MySQL, MongoDB, Redis, or file-backed database exists).
- **Implemented ORM / Migrations / SQL Scripts:** None (`backend/requirements.txt` includes only `fastapi`, `uvicorn[standard]`, `pydantic`, `httpx`, `tiktoken`, `python-dotenv`, and `scikit-learn`; no `sqlalchemy`, `alembic`, `pymongo`, or `.sql` files exist).
- **Implemented Browser Persistence:** None (`frontend/` and `extension/` do not write to `localStorage`, `sessionStorage`, `IndexedDB`, or `chrome.storage`).
- **Architectural Design Rationale:** Prompts, token metrics, and optimized outputs are intentionally processed **statelessly in RAM** per HTTP request and never persisted to disk or sent to cloud services, aligning with the project's privacy and strict-scope rules (no conversation history, no user accounts, no cloud storage).

Because no persistent database tables exist, this document explicitly records that **0 database tables** exist while documenting all **ephemeral Pydantic data contracts, static in-source ML dataset structures, local binary tokenizer cache files, and volatile UI state objects** observed in the source code.

---

## 2. Complete Database Schema

### Implemented Persistent Database Objects

| Object Type | Count | Details |
|---|---:|---|
| Database Instances / Schemas | 0 | No RDBMS or NoSQL database exists |
| Tables | 0 | None implemented |
| Columns (Persisted) | 0 | None implemented |
| Primary Keys | 0 | None implemented |
| Foreign Keys | 0 | None implemented |
| Unique Constraints | 0 | None implemented |
| Not-Null Constraints (DB) | 0 | Enforced only in-memory via Pydantic v2 DTOs |
| Default Values (DB) | 0 | Enforced only in-memory via Pydantic v2 DTOs and Python constructors |
| Indexes | 0 | None implemented |
| Check Constraints | 0 | Enforced only in-memory via Pydantic `Field` bounds (`ge`, `le`, `max_length`) |
| SQL Enum Types | 0 | String category constants defined in `backend/ml/dataset.py` (`CATEGORY_LABELS`) |
| Views / Triggers / Stored Procedures / Sequences | 0 | None implemented |

### Actual Data Structures Present in Source Code

While no SQL schema exists, the application defines structured **non-persistent data models and static artifacts**:

1. **Pydantic v2 Request/Response Contracts (Ephemeral, Per-Request RAM):**
   - `PromptAnalyzeRequest` (`backend/schemas/requests.py`)
   - `PromptOptimizeRequest` (`backend/schemas/requests.py`)
   - `TokenMetrics` (`backend/schemas/responses.py`)
   - `AnalyzeResponse` (`backend/schemas/responses.py`)
   - `OptimizeResponse` (`backend/schemas/responses.py`)
   - `HealthResponse` (`backend/schemas/responses.py`)
2. **In-Memory ML & Validation Structures (`backend/ml/`, `backend/services/`):**
   - `LabeledSegment` (`NamedTuple` in `backend/ml/dataset.py`, static `DATASET` list of 200 tuples)
   - `MLAnalysisMetadata` (`dict` returned via `OptimizeResponse.ml_analysis`)
   - `PromptSegmentClassifier.evaluation_metrics` (`dict` computed at startup in RAM)
3. **Static Files on Disk:**
   - `backend/data/9b5ad71b2ce5302211f9c61530b329a4922fc6a4` (1,681,126 bytes — offline `tiktoken` BPE vocabulary cache for `cl100k_base`)
4. **Volatile Browser Memory (`frontend/app.js`, `extension/sidepanel.js`):**
   - JavaScript `state` objects cleared on page reload or Side Panel close.

---

## 3. Table-wise Data Dictionary

> **Note:** **0 persistent database tables** are implemented in this repository. The tables below document every implemented **in-memory Pydantic DTO, static dataset structure, and runtime state object** accurately using the requested dictionary format so no table or column is invented.

### 3.1 `[Ephemeral Input DTO]` `PromptAnalyzeRequest` (`backend/schemas/requests.py`)

| Table Name | Column Name | Data Type | Size | Primary Key | Foreign Key | Nullable | Default Value | Description |
|---|---|---|---|---|---|---|---|---|
| `PromptAnalyzeRequest` *(In-Memory DTO)* | `prompt` | `str` (Pydantic string) | `1` to `100,000` chars (`max_length=100000`) | No *(N/A - No DB)* | No | No *(Required; non-whitespace validated)* | None | Raw prompt text submitted for token analysis (`POST /api/analyze`). |
| `PromptAnalyzeRequest` *(In-Memory DTO)* | `context_budget` | `int` (Pydantic integer) | `256` to `2,000,000` (`ge=256, le=2000000`) | No *(N/A - No DB)* | No | Yes (`Optional[int]`) | `4096` | Target context window budget in tokens used to calculate utilization percentage. |

---

### 3.2 `[Ephemeral Input DTO]` `PromptOptimizeRequest` (`backend/schemas/requests.py`)

| Table Name | Column Name | Data Type | Size | Primary Key | Foreign Key | Nullable | Default Value | Description |
|---|---|---|---|---|---|---|---|---|
| `PromptOptimizeRequest` *(In-Memory DTO)* | `prompt` | `str` (Pydantic string) | `1` to `100,000` chars (`max_length=100000`) | No *(N/A - No DB)* | No | No *(Required; non-whitespace validated)* | None | Original user prompt submitted for compression via LM Studio (`POST /api/optimize`). |
| `PromptOptimizeRequest` *(In-Memory DTO)* | `context_budget` | `int` (Pydantic integer) | `256` to `2,000,000` (`ge=256, le=2000000`) | No *(N/A - No DB)* | No | Yes (`Optional[int]`) | `4096` | Context window budget in tokens used for `original_metrics` and `optimized_metrics`. |
| `PromptOptimizeRequest` *(In-Memory DTO)* | `model` | `str` (Pydantic string) | Up to `200` chars (`max_length=200`) | No *(N/A - No DB)* | No | Yes (`Optional[str]`) | `None` *(falls back to `LMSTUDIO_MODEL`)* | Optional LM Studio model identifier override. |

---

### 3.3 `[Ephemeral Embedded DTO]` `TokenMetrics` (`backend/schemas/responses.py`)

| Table Name | Column Name | Data Type | Size | Primary Key | Foreign Key | Nullable | Default Value | Description |
|---|---|---|---|---|---|---|---|---|
| `TokenMetrics` *(Embedded DTO)* | `character_count` | `int` | `>= 0` | No *(N/A - No DB)* | No | No | None | Exact character length (`len(text)`). |
| `TokenMetrics` *(Embedded DTO)* | `word_count` | `int` | `>= 0` | No *(N/A - No DB)* | No | No | None | Whitespace-delimited word count (`len(text.split())`). |
| `TokenMetrics` *(Embedded DTO)* | `token_count` | `int` | `>= 0` | No *(N/A - No DB)* | No | No | None | BPE token count via `tiktoken` (`cl100k_base`) or heuristic estimate fallback. |
| `TokenMetrics` *(Embedded DTO)* | `is_estimate` | `bool` | 1 bit | No *(N/A - No DB)* | No | No | None | `False` when exact `tiktoken` encoding is used; `True` if heuristic fallback is used. |
| `TokenMetrics` *(Embedded DTO)* | `tokenizer_name` | `str` | Unbounded string | No *(N/A - No DB)* | No | No | None | Human-readable tokenizer name (e.g., `"tiktoken (cl100k_base)"`). |
| `TokenMetrics` *(Embedded DTO)* | `estimation_method` | `str` | Unbounded string | No *(N/A - No DB)* | No | No | None | Methodology explanation string for counting or estimation. |
| `TokenMetrics` *(Embedded DTO)* | `budget_utilization_pct` | `float` | Rounded to 2 decimals | No *(N/A - No DB)* | No | Yes (`Optional[float]`) | `None` | Percentage of `context_budget` consumed: `round((token_count / context_budget) * 100, 2)`. |

---

### 3.4 `[Ephemeral Output DTO]` `AnalyzeResponse` (`backend/schemas/responses.py`)

| Table Name | Column Name | Data Type | Size | Primary Key | Foreign Key | Nullable | Default Value | Description |
|---|---|---|---|---|---|---|---|---|
| `AnalyzeResponse` *(In-Memory DTO)* | `character_count` | `int` | `>= 0` | No *(N/A - No DB)* | No | No | None | Total characters in analyzed prompt. |
| `AnalyzeResponse` *(In-Memory DTO)* | `word_count` | `int` | `>= 0` | No *(N/A - No DB)* | No | No | None | Total whitespace-separated words. |
| `AnalyzeResponse` *(In-Memory DTO)* | `token_count` | `int` | `>= 0` | No *(N/A - No DB)* | No | No | None | Computed token count. |
| `AnalyzeResponse` *(In-Memory DTO)* | `is_estimate` | `bool` | 1 bit | No *(N/A - No DB)* | No | No | None | Indicates exact tokenizer vs. empirical character estimate. |
| `AnalyzeResponse` *(In-Memory DTO)* | `tokenizer_name` | `str` | Unbounded string | No *(N/A - No DB)* | No | No | None | Tokenizer identifier used. |
| `AnalyzeResponse` *(In-Memory DTO)* | `estimation_method` | `str` | Unbounded string | No *(N/A - No DB)* | No | No | None | Description of counting method. |
| `AnalyzeResponse` *(In-Memory DTO)* | `context_budget` | `int` | `256`–`2,000,000` | No *(N/A - No DB)* | No | No | None | Echoed or default (`4096`) context budget in tokens. |
| `AnalyzeResponse` *(In-Memory DTO)* | `budget_utilization_pct` | `float` | `>= 0.0` | No *(N/A - No DB)* | No | No | None | Percentage of context budget consumed (`0.0` if unavailable). |

---

### 3.5 `[Ephemeral Output DTO]` `OptimizeResponse` (`backend/schemas/responses.py`)

| Table Name | Column Name | Data Type | Size | Primary Key | Foreign Key | Nullable | Default Value | Description |
|---|---|---|---|---|---|---|---|---|
| `OptimizeResponse` *(In-Memory DTO)* | `original_prompt` | `str` | `1`–`100,000` chars | No *(N/A - No DB)* | No | No | None | Original unmodified user prompt. |
| `OptimizeResponse` *(In-Memory DTO)* | `optimized_prompt` | `str` | Variable string | No *(N/A - No DB)* | No | No | None | Compressed prompt output (or original prompt verbatim if fallback triggered). |
| `OptimizeResponse` *(In-Memory DTO)* | `original_metrics` | `TokenMetrics` (object) | Nested JSON object | No *(N/A - No DB)* | No *(Nested composition)* | No | None | Token metrics of `original_prompt`. |
| `OptimizeResponse` *(In-Memory DTO)* | `optimized_metrics` | `TokenMetrics` (object) | Nested JSON object | No *(N/A - No DB)* | No *(Nested composition)* | No | None | Token metrics of `optimized_prompt` computed by the same tokenizer. |
| `OptimizeResponse` *(In-Memory DTO)* | `tokens_saved` | `int` | Signed integer | No *(N/A - No DB)* | No | No | None | Token difference: `original_tokens - optimized_tokens` (negative if expanded). |
| `OptimizeResponse` *(In-Memory DTO)* | `reduction_percentage` | `float` | Signed float (2 decimals) | No *(N/A - No DB)* | No | No | None | `round(((original_tokens - optimized_tokens) / original_tokens) * 100, 2)`. |
| `OptimizeResponse` *(In-Memory DTO)* | `model_used` | `str` | Up to `200` chars | No *(N/A - No DB)* | No | No | None | Model ID used (e.g., `"gemma-4-e4b-it-qat"`). |
| `OptimizeResponse` *(In-Memory DTO)* | `preserves_intent_notice` | `str` | Unbounded string | No *(N/A - No DB)* | No | No | Notice string | Honest disclaimer noting semantic equivalence is not mathematically guaranteed. |
| `OptimizeResponse` *(In-Memory DTO)* | `is_fallback` | `bool` | 1 bit | No *(N/A - No DB)* | No | No | `False` | `True` when original prompt was retained safely instead of an unsafe/longer candidate. |
| `OptimizeResponse` *(In-Memory DTO)* | `optimization_status` | `str` | Enum-like string | No *(N/A - No DB)* | No | No | `"optimized"` | Runtime status (`"optimized"`, `"original_retained_fallback"`, `"failed"`). |
| `OptimizeResponse` *(In-Memory DTO)* | `ml_analysis` | `dict` (JSON object) | Nested dictionary | No *(N/A - No DB)* | No | Yes (`Optional[dict]`) | `None` | Segment classification, validation details, retry flag, and `fallback_reason`. |

---

### 3.6 `[Ephemeral Output DTO]` `HealthResponse` (`backend/schemas/responses.py`)

| Table Name | Column Name | Data Type | Size | Primary Key | Foreign Key | Nullable | Default Value | Description |
|---|---|---|---|---|---|---|---|---|
| `HealthResponse` *(In-Memory DTO)* | `status` | `str` | Short string | No *(N/A - No DB)* | No | No | None | Service health status (`"healthy"`). |
| `HealthResponse` *(In-Memory DTO)* | `backend` | `str` | Short string | No *(N/A - No DB)* | No | No | None | Backend availability (`"online"`). |
| `HealthResponse` *(In-Memory DTO)* | `lmstudio_available` | `bool` | 1 bit | No *(N/A - No DB)* | No | No | None | Whether `GET {LMSTUDIO_BASE_URL}/models` succeeded. |
| `HealthResponse` *(In-Memory DTO)* | `ollama_available` | `bool` | 1 bit | No *(N/A - No DB)* | No | No | None | Backward-compatible alias equal to `lmstudio_available`. |
| `HealthResponse` *(In-Memory DTO)* | `configured_model` | `str` | Short string | No *(N/A - No DB)* | No | No | None | Active configured LM Studio model ID. |
| `HealthResponse` *(In-Memory DTO)* | `lmstudio_base_url` | `str` | URL string | No *(N/A - No DB)* | No | No | None | Configured LM Studio base URL (`http://127.0.0.1:1234/v1`). |
| `HealthResponse` *(In-Memory DTO)* | `ollama_host` | `str` | URL string | No *(N/A - No DB)* | No | No | None | Backward-compatible alias equal to `lmstudio_base_url`. |
| `HealthResponse` *(In-Memory DTO)* | `message` | `str` | Variable string | No *(N/A - No DB)* | No | No | None | Human-readable status and loaded model readiness summary. |

---

### 3.7 `[In-Memory Dict & Static Python Source]` `MLAnalysisMetadata` & `LabeledSegment` (`backend/ml/dataset.py`, `classifier.py`, `lmstudio_service.py`)

| Table Name | Column Name | Data Type | Size | Primary Key | Foreign Key | Nullable | Default Value | Description |
|---|---|---|---|---|---|---|---|---|
| `LabeledSegment` *(Static Python Source)* | `text` | `str` | 200 balanced rows in `DATASET` | No *(N/A - Python NamedTuple)* | No | No | None | Annotated training prompt segment (`40` per class across 5 classes). |
| `LabeledSegment` *(Static Python Source)* | `label` | `str` | 5 constants (`CATEGORY_LABELS`) | No *(N/A - Python NamedTuple)* | No | No | None | Functional category (`essential_instruction`, `constraint_or_quantity`, `required_output_format`, `context_or_background`, `redundant_or_verbose`). |
| `MLAnalysisMetadata` *(In-Memory Dict)* | `segments` | `list[dict]` | Dynamic list | No *(N/A - In-Memory)* | No | No | `[]` | Classified segment dicts (`segment`, `label`, `label_description`, `confidence`, `is_redundant`, `is_essential`, `is_constraint`). |
| `MLAnalysisMetadata` *(In-Memory Dict)* | `redundant_segments` | `list[str]` | Dynamic list | No *(N/A - In-Memory)* | No | No | `[]` | Subset of segments flagged as conversational filler. |
| `MLAnalysisMetadata` *(In-Memory Dict)* | `essential_constraints` | `list[str]` | Dynamic list | No *(N/A - In-Memory)* | No | No | `[]` | Subset of segments flagged as essential or constraints/formats. |
| `MLAnalysisMetadata` *(In-Memory Dict)* | `validation_passed` | `bool` | 1 bit | No *(N/A - In-Memory)* | No | No | None | Result of `ConstraintValidator.validate_comprehensive()`. |
| `MLAnalysisMetadata` *(In-Memory Dict)* | `missing_constraints` | `list[str]` | Dynamic list | No *(N/A - In-Memory)* | No | No | `[]` | Human-readable list of dropped or violated requirements. |
| `MLAnalysisMetadata` *(In-Memory Dict)* | `fallback_reason` | `str` | Variable string | No *(N/A - In-Memory)* | No | Yes *(Present only on fallback)* | None | Specific explanation when `original_retained=True` (omitted when optimized). |
| `MLAnalysisMetadata` *(In-Memory Dict)* | `validation_details` | `dict` | Nested dictionary | No *(N/A - In-Memory)* | No | Yes | `{}` | Detailed breakdown (`passed_checks`, `failed_checks`, `needs_semantic_review`, `checks`, `extracted_requirements`, `debug_summary`). |
| `MLAnalysisMetadata` *(In-Memory Dict)* | `retry_attempted` | `bool` | 1 bit | No *(N/A - In-Memory)* | No | No | `False` | Whether Attempt 2 (`RETRY_OPTIMIZER_PROMPT`) executed. |
| `MLAnalysisMetadata` *(In-Memory Dict)* | `original_retained` | `bool` | 1 bit | No *(N/A - In-Memory)* | No | No | `False` | `True` if candidate was rejected/empty/longer and original prompt was kept. |
| `MLAnalysisMetadata` *(In-Memory Dict)* | `classifier_metrics` | `dict` | Evaluation dictionary | No *(N/A - In-Memory)* | No | No | `{}` | Startup scikit-learn test-split metrics (`dataset_size`, `accuracy`, `f1_macro`, `per_class`, etc.). |

---

## 4. Primary Key and Foreign Key Details

- **Database Primary Keys:** **None.** There are zero database tables, surrogate IDs (`id`, `uuid`), or natural primary keys persisted anywhere in the backend or extension.
- **Database Foreign Keys:** **None.** All request/response objects live only for the duration of an HTTP call.
- **Validation & Integrity Rules (In-Memory Only):**
  - `PromptAnalyzeRequest.prompt` & `PromptOptimizeRequest.prompt`: non-empty/non-whitespace enforced by `@field_validator("prompt")`; max length `100,000` characters enforced by Pydantic `Field(max_length=100000)`.
  - `context_budget`: bounded integer `256 <= context_budget <= 2000000`.
  - `model`: bounded string `max_length=200`.

---

## 5. Relationship Documentation

- **One-to-One Database Relationships:** None implemented. *(In-memory DTO composition only: `OptimizeResponse` embeds one `original_metrics: TokenMetrics` object and one `optimized_metrics: TokenMetrics` object per JSON payload; `OptimizeResponse` optionally embeds one `ml_analysis` dictionary.)*
- **One-to-Many Database Relationships:** None implemented. *(In-memory composition only: `MLAnalysisMetadata` holds zero-to-many classified `segments`, `redundant_segments`, `essential_constraints`, and `missing_constraints` strings/objects for a single request.)*
- **Many-to-Many Database Relationships:** None implemented.
- **Foreign Key References:** None implemented.

---

## 6. Mermaid ER Diagram

> **Important:** Because no database exists, the Mermaid diagram below illustrates the **implemented in-memory API schema and ML data composition** (`backend/schemas/` and `backend/ml/`), **not** persisted database tables.

```mermaid
erDiagram
    PROMPT_ANALYZE_REQUEST {
        string prompt "1..100000 chars, non-whitespace"
        int context_budget "256..2000000, default 4096"
    }

    PROMPT_OPTIMIZE_REQUEST {
        string prompt "1..100000 chars, non-whitespace"
        int context_budget "256..2000000, default 4096"
        string model "optional, max 200 chars"
    }

    TOKEN_METRICS {
        int character_count
        int word_count
        int token_count
        bool is_estimate
        string tokenizer_name
        string estimation_method
        float budget_utilization_pct "nullable"
    }

    ANALYZE_RESPONSE {
        int character_count
        int word_count
        int token_count
        bool is_estimate
        string tokenizer_name
        string estimation_method
        int context_budget
        float budget_utilization_pct
    }

    OPTIMIZE_RESPONSE {
        string original_prompt
        string optimized_prompt
        int tokens_saved
        float reduction_percentage
        string model_used
        string preserves_intent_notice
        bool is_fallback
        string optimization_status
    }

    ML_ANALYSIS_METADATA {
        bool validation_passed
        bool retry_attempted
        bool original_retained
        string fallback_reason "nullable, present on fallback"
    }

    CLASSIFIED_SEGMENT {
        string segment
        string label
        string label_description
        float confidence
        bool is_redundant
        bool is_essential
        bool is_constraint
    }

    HEALTH_RESPONSE {
        string status
        string backend
        bool lmstudio_available
        bool ollama_available
        string configured_model
        string lmstudio_base_url
        string ollama_host
        string message
    }

    LABELED_SEGMENT_STATIC {
        string text "200 static source tuples"
        string label "5 category constants"
    }

    PROMPT_ANALYZE_REQUEST ||--|| ANALYZE_RESPONSE : "stateless_compute_in_ram"
    PROMPT_OPTIMIZE_REQUEST ||--|| OPTIMIZE_RESPONSE : "stateless_optimize_in_ram"
    OPTIMIZE_RESPONSE ||--|{ TOKEN_METRICS : "embeds_original_and_optimized"
    OPTIMIZE_RESPONSE ||--o| ML_ANALYSIS_METADATA : "embeds_optional_ml_report"
    ML_ANALYSIS_METADATA ||--o{ CLASSIFIED_SEGMENT : "contains_in_memory"
    LABELED_SEGMENT_STATIC ||..o{ CLASSIFIED_SEGMENT : "trains_startup_classifier"
```

---

## 7. Database Configuration

| Component | Configured Implementation | Source Reference |
|---|---|---|
| Database Engine | **None** | `backend/requirements.txt`, `backend/main.py` |
| Connection String / Pool | **None** | `backend/.env`, `backend/.env.example` |
| ORM / Query Builder | **None** | `backend/` |
| Migration System | **None** (no Alembic or SQL migration scripts) | Repository root |
| Initialization Process | FastAPI startup (`main.py`) instantiates `TokenService` (loads `tiktoken cl100k_base` from `backend/data/`) and `LMStudioService` (trains `PromptSegmentClassifier` in RAM from `backend/ml/dataset.py`). | `backend/main.py`, `backend/services/token_service.py`, `backend/services/lmstudio_service.py` |

### Environment Configuration Present (`backend/.env.example` / `backend/.env`)

No database credentials, API keys, or secrets exist in `.env` or `.env.example`. Only local service endpoints, model selection, timeouts, and budget defaults are configured:

- `LMSTUDIO_BASE_URL` (default `http://127.0.0.1:1234/v1`)
- `LMSTUDIO_MODEL` (default `gemma-4-e4b-it-qat`)
- `LMSTUDIO_TIMEOUT` (`120.0` in `.env.example`; `240.0` in active local `.env`)
- `LMSTUDIO_READ_TIMEOUT` (`90.0` in active local `.env`, optional in service constructor)
- `OLLAMA_HOST` / `OLLAMA_MODEL` (backward-compatibility aliases pointing to local LM Studio)
- `DEFAULT_CONTEXT_BUDGET` (`4096`)
- `BACKEND_HOST` (`127.0.0.1`), `BACKEND_PORT` (`8000` in `.env` / launched on `18001` for extension)

---

## 8. Application Data Flow

```text
ChatGPT / Gemini / Claude Web Page (DOM Composer)
   │  (User clicks "Read Prompt" -> read-only extraction)
   ▼
Extension Content Adapter (chatgpt-adapter.js / gemini-adapter.js / claude-adapter.js)
   │  (chrome.runtime messaging via background.js router)
   ▼
Chrome/Edge Side Panel (sidepanel.js + api-client.js)  OR  Web Frontend (frontend/app.js)
   │  (HTTP POST JSON to http://127.0.0.1:18001 or :8000)
   ▼
FastAPI Backend (backend/main.py)
   ├──► GET  /api/health     ──► LMStudioService.check_health() ──► GET {LMSTUDIO_BASE_URL}/models
   ├──► GET  /api/ml/metrics ──► PromptSegmentClassifier.evaluation_metrics (RAM)
   ├──► POST /api/analyze    ──► TokenService.count_metrics() (tiktoken BPE via backend/data/)
   └──► POST /api/optimize   ──►
            1. TokenService counts original tokens
            2. PromptSegmentClassifier classifies segments in RAM
            3. LMStudioService streams completion from LM Studio (gemma-4-e4b-it-qat)
            4. ConstraintValidator validates candidate requirements & token reduction
            5. Optional 1 validation-guided retry if budget allows; else retains original prompt
            6. TokenService counts optimized tokens & computes savings
            7. Returns OptimizeResponse JSON (all prompt & metric data discarded from server RAM)
```

### Data Persistence Classification

| Data Category | Storage Location | Lifetime | Persisted to Disk / DB? |
|---|---|---|---|
| User prompt text & optimized output | Browser DOM/JS `state` + FastAPI request RAM | Request / open tab session | **No** (cleared on reload/request completion) |
| Token counts, savings, & validation reports | API JSON payload + UI `state` | Request / open tab session | **No** |
| ML training segments (`DATASET`, 200 items) | Python source (`backend/ml/dataset.py`) | Permanent in source code | **Source code only** (no DB) |
| Trained TF-IDF + LogisticRegression model | Process RAM (`PromptSegmentClassifier`) | FastAPI process uptime | **No** (retrained in memory at startup) |
| `tiktoken` `cl100k_base` vocabulary file | Local file (`backend/data/...`) | Static cache file on disk | **Read-only cache file** (gitignored) |
| Configuration settings | `backend/.env` / `extension/shared/api-client.js` | Local config files | **Config file only** (no DB) |

---

## 9. Missing Database Components

Because the project was intentionally built without a database layer, the following database components do **not** exist in the current codebase:

- Database server / embedded engine (e.g., SQLite file or PostgreSQL server connection)
- Database connection manager, pooling, and session lifecycle (`SessionLocal`, `AsyncSession`)
- ORM declarative models (`Base`, table classes, column mappings)
- Migration framework and revision history (e.g., `alembic.ini`, `alembic/versions/`)
- Repository / DAO persistence modules
- Persistent tables for prompt history, optimization logs, user profiles, or analytics metrics (explicitly excluded by project scope)

---

## 10. Final Database Architecture Summary

1. **No Database Implemented:** Thorough inspection of all Python, JavaScript, dependency, environment, and extension files confirms **zero database engines, zero SQL tables, zero ORM models, zero migrations, and zero client-side persistent storage**.
2. **Stateless Privacy-First Processing:** Every `/api/analyze` and `/api/optimize` request validates inputs via Pydantic v2 (`PromptAnalyzeRequest`, `PromptOptimizeRequest`), computes exact token counts via `tiktoken` (`cl100k_base`), runs in-memory ML segment classification (`scikit-learn`), optimizes via local LM Studio (`gemma-4-e4b-it-qat`), validates constraints, and returns ephemeral JSON DTOs (`AnalyzeResponse`, `OptimizeResponse`) without storing any user prompt data.
3. **Zero Invented Schema Elements:** All dictionaries, fields, and diagrams in this report reflect strictly verified classes, fields, static source tuples, cache files, and environment keys present in `c:\AI context Manager`.
