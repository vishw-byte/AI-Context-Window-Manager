# 10. UML Diagrams

Unified Modeling Language (UML) diagrams document the behavioral workflows, runtime interactions, static class structures, and modular dependencies of **AI Context Window Manager** as verified in the implemented source tree (`backend/`, `frontend/`, and `extension/`). Rather than duplicating the four-tier deployment overview and Architecture Decision Records covered in Section `9`, this chapter focuses on UML actor interactions, execution control flow, message sequencing, object/module organization, component wiring, and request lifecycle states.

---

## 10.1 Use Case Diagram

### Purpose and Actor Scope
The Use Case Diagram captures every supported user capability and external runtime boundary without introducing unimplemented account roles such as Admin, Guest, Seller, or Customer. Consistent with Section `8`, the system serves **one human actor (`Developer / End-User`)** across three operational contexts (Web Dashboard User, Browser Extension User, and Local Runtime Maintainer / Evaluator) alongside **two secondary external boundaries**:

| Actor / Boundary | Classification | Role in System Interactions |
|---|---|---|
| **Developer / End-User** | Primary Human Actor | Supplies prompts directly or clicks **Read Prompt**, triggers health checks and token analysis, launches local optimization, inspects savings/ML output, copies results manually, and maintains/evaluates the local runtime. |
| **Supported AI Website Tab** | Secondary External System | Live browser tabs on `https://chatgpt.com/`, `https://gemini.google.com/`, or `https://claude.ai/` inspected strictly read-only when **Read Prompt** (`UC3`) is clicked. |
| **LM Studio Local Server** | Secondary External Local Server | Local OpenAI-compatible inference server (`http://127.0.0.1:1234/v1`) serving `gemma-4-e4b-it-qat` for health checks (`UC1`) and prompt rewriting (`UC5`). |

![AI Context Window Manager UML Use Case Diagram](diagrams/use-case-diagram.png)

*Figure 10.1: UML Use Case Diagram illustrating the nine implemented use cases (`UC1`–`UC9`) inside the `AI Context Window Manager` boundary (`127.0.0.1:18001`), single primary human actor, and external local/browser interfaces.*

### Key Relationships
- **Baseline Token Measurement (`<<include>>`):** Entering a prompt directly (`UC2`), extracting an active composer prompt (`UC3`), and optimizing a prompt (`UC5`) each include `UC4: Analyze Token Footprint` (`POST /api/analyze` / `TokenService`) so token metrics always share one deterministic `cl100k_base` baseline (or explicitly flagged heuristic fallback).
- **Mandatory Safety Gate (`<<include>>`):** `UC5: Optimize Prompt Locally` unconditionally includes `UC6: Validate & Safe Fallback` (`ConstraintValidator`) so unreduced or constraint-dropping candidates never bypass verification.
- **Human-in-the-Loop Agency:** `UC3` communicates read-only with the active browser tab only upon manual click, and `UC8: Copy Optimized Prompt` writes exclusively to the user's system clipboard—no use case automatically pastes or submits prompts.

---

## 10.2 Activity Diagram

### Purpose and Swimlane Partitioning
The Activity Diagram traces the complete control flow and decision gates of the prompt analysis and optimization pipeline across three swimlanes corresponding to the actual process boundaries:
1. **User & Client UI (`frontend/` and `extension/`):** Direct input or manual `Read Prompt` extraction, debounced `/api/analyze`, triggering `Optimize Prompt`, displaying results or errors, and manual clipboard copying.
2. **FastAPI Backend, ML & Validator (`127.0.0.1:18001`):** Pydantic v2 payload validation, `TokenService` scoring, `PromptSegmentClassifier` classification, LM Studio health probing, constraint payload preparation, response cleaning, `ConstraintValidator` checking, single-retry budget evaluation, and original-prompt fallback.
3. **LM Studio Server (`127.0.0.1:1234/v1`):** SSE-streamed generation using `gemma-4-e4b-it-qat`.

![AI Context Window Manager UML Activity Diagram](diagrams/activity-diagram.png)

*Figure 10.2: UML Activity Diagram showing the end-to-end prompt optimization workflow across client UI, FastAPI backend services, and LM Studio, including error exits (`422`, `503`, `404`, `502`), single-retry gating, and safe original-prompt fallback.*

### Workflow Execution Rules
- **Input & Health Gates:** Invalid payloads (`empty`, whitespace-only, `> 100,000` chars, or `context_budget` outside `256..2,000,000`) terminate early with HTTP `422`. Unreachable LM Studio (`503`) or an unloaded `gemma-4-e4b-it-qat` model (`404`) aborts optimization cleanly without discarding the user's prompt.
- **Single-Retry Time Budget:** If Attempt 1 produces an empty/truncated output (`finish_reason == "length"`), fails `ConstraintValidator` (`17` extracted keys across `14` validation groups), or has `cand1_tokens >= orig_tokens`, `LMStudioService.optimize_prompt()` checks whether `remaining_after_1 >= max(15.0, min(elapsed_1 * 0.75, 45.0))` within the `240.0s` `LMSTUDIO_TIMEOUT` deadline. At most **one** retry (`RETRY_OPTIMIZER_PROMPT`) runs before falling back verbatim to the original prompt (`is_fallback=True` + `fallback_reason`).

---

## 10.3 Sequence Diagram

### Purpose and Participating Lifelines
The Sequence Diagram models the chronological message exchange across eight concrete runtime participants: **Human User**, **Client UI** (`frontend/app.js` or `extension/sidepanel.js` + `BackendApiClient`), **FastAPI & Pydantic** (`backend/main.py` + `schemas/requests.py`), **`TokenService`**, **`LMStudioService`**, **`PromptSegmentClassifier`**, **`ConstraintValidator`**, and **LM Studio (`gemma-4-e4b-it-qat`)**.

![AI Context Window Manager UML Sequence Diagram](diagrams/sequence-diagram.png)

*Figure 10.3: UML Sequence Diagram detailing synchronous and asynchronous HTTP/SSE interactions across `/api/analyze` and `/api/optimize`, Pydantic rejection (`422`), LM Studio streaming, candidate validation, optional single retry (`opt`), and final comparison delivery.*

### Important Interaction Details
- **Controller Delegation (`main.py` -> `LMStudioService`):** The FastAPI `/api/optimize` handler counts `orig_metrics` via `TokenService`, delegates the full optimization lifecycle to `LMStudioService.optimize_prompt(..., return_ml_metadata=True)`, and then calls `TokenService.count_metrics()` and `calculate_comparison()` on the finalized text so original and optimized counts always use the exact same tokenizer instance.
- **Error & Combined Fragments:** The `alt [Invalid Input]` fragment depicts immediate Pydantic `422` rejection before touching `TokenService` or LM Studio. The `opt` fragment inside `LMStudioService` executes Attempt 2 (`RETRY_OPTIMIZER_PROMPT` carrying `retry_feedback`) only when Attempt 1 fails validation or fails to reduce tokens and sufficient remaining time budget exists.
- **Non-Invasive Completion:** Once `OptimizeResponse` returns (`step 16`), the UI stays passive until the user clicks **Copy Optimized Prompt** (`step 17`).

---

## 10.4 Class Diagram

### Purpose and Hybrid Implementation Architecture
Inspecting the Python and JavaScript codebase reveals a **hybrid OOP and functional-module architecture** rather than a uniform object-oriented hierarchy across every layer:
- **Backend (`backend/`):** Domain services (`TokenService`, `LMStudioService`, `OllamaService`, `PromptSegmentClassifier`, `ConstraintValidator`) and Pydantic v2 DTOs (`PromptAnalyzeRequest`, `PromptOptimizeRequest`, `TokenMetrics`, `AnalyzeResponse`, `OptimizeResponse`, `HealthResponse`) are concrete Python classes, whereas FastAPI endpoint handlers (`health_check`, `analyze_prompt`, `optimize_prompt`, `get_ml_metrics`) in `backend/main.py` and `segment_prompt()` in `backend/ml/classifier.py` are module-level functions.
- **Clients (`extension/` and `frontend/`):** `extension/shared/api-client.js` defines two ES6 classes (`BackendApiClient` and `ApiClientError` inheriting `Error`), whereas `frontend/app.js`, `extension/sidepanel.js`, `extension/background.js`, and the three content adapters (`chatgpt-adapter.js`, `gemini-adapter.js`, `claude-adapter.js`) are deliberately structured as self-contained functional IIFE modules rather than fabricated OOP classes.

![AI Context Window Manager UML Class Diagram](diagrams/class-diagram.png)

*Figure 10.4: UML Class Diagram representing verified backend Python classes, Pydantic v2 schemas, `LabeledSegment`, extension ES6 classes (`BackendApiClient`, `ApiClientError`), and non-OOP functional JS modules.*

### Verified Class Relationships and Stereotypes
- **Composition (`*--`):** `OptimizeResponse` embeds two `TokenMetrics` objects (`original_metrics` and `optimized_metrics`).
- **Inheritance (`<|--`):** `OllamaService` (`backend/services/ollama_service.py`) subclasses `LMStudioService` strictly as a backward-compatible alias mapping `host` to `base_url`. Likewise, `LMStudioServiceError` (`Exception`) is subclassed by `LMStudioConnectionError` and `LMStudioModelNotFoundError` (aliased as `Ollama*Error`).
- **Method Qualifiers:** Static methods (`{static}`) include `LMStudioService.is_model_available`, `LMStudioService._compute_max_tokens`, and `ConstraintValidator._noun_variants_regex`; class methods (`{classmethod}` / `{cls}`) include `ConstraintValidator.extract_key_requirements`, `validate_preservation`, `validate_comprehensive`, and Pydantic `validate_prompt_not_empty_or_whitespace`.
- **Associations & Dependencies (`..>`):** `LMStudioService` coordinates `PromptSegmentClassifier` (which loads `200` `LabeledSegment` tuples from `dataset.py`), `TokenService`, and `ConstraintValidator`. Functional JS client modules instantiate `BackendApiClient` and communicate with FastAPI strictly over HTTP JSON (`127.0.0.1:18001`).

---

## 10.5 Component Diagram

### Purpose and Component Boundaries
The Component Diagram maps physical source modules onto deployable software components and highlights the stateless execution boundary (no database component). Consistent with Section `9.1`, browser clients (`extension/` and `frontend/`) are strictly separated from the backend FastAPI subsystem (`127.0.0.1:18001`) and the external local inference runtime (`LM Studio` at `127.0.0.1:1234/v1`).

![AI Context Window Manager UML Component Diagram](diagrams/component-diagram.png)

*Figure 10.5: UML Component Diagram showing the browser client layer (Web Dashboard, MV3 Side Panel + `BackendApiClient`, `background.js`, and isolated site adapters), the stateless FastAPI backend subsystem, and the local LM Studio inference server.*

### Component Dependencies
- **Extension Adapter Isolation:** `chatgpt-adapter.js`, `gemini-adapter.js`, and `claude-adapter.js` depend solely on live DOM structures of their respective target websites and exchange allowlisted `chrome.runtime` messages with `background.js` (`PING_ADAPTER`, `GET_PLATFORM_STATE`, `READ_PROMPT`).
- **Client-to-Backend Interface:** Both `sidepanel.js` (via `BackendApiClient`) and `frontend/app.js` depend on the FastAPI REST interface (`GET /api/health`, `POST /api/analyze`, `POST /api/optimize`, `GET /api/ml/metrics`) over loopback port `18001`, while `frontend/app.js` also retains a local offline preview fallback when `18001` is unreachable at page load.
- **Backend Internal Wiring:** The FastAPI router delegates analysis to `TokenService` (`cl100k_base` with local `backend/data/` cache and empirical heuristic fallback) and delegates optimization to `LMStudioService`, which coordinates `PromptSegmentClassifier`, `ConstraintValidator`, `TokenService`, and the external LM Studio HTTP/SSE server (`gemma-4-e4b-it-qat`, `Q4_0`, `n_ctx = 8,192`).

---

## 10.6 Additional UML Diagrams (State Machine Diagram)

### Relevance Assessment
In accordance with the project's stateless architecture (`0` SQL/NoSQL tables and `0` multi-node cloud deployment tiers), persistent Entity-Relationship state diagrams and multi-server Deployment diagrams are omitted rather than fabricated (runtime topology is covered in Section `9.1`, and schema contracts in Section `11`). Conversely, the client UI and optimization request lifecycle transitions across explicit runtime states defined in `extension/sidepanel.js` (`PLATFORM_STATES`, `BACKEND_STATES`, `isLoading`, `isOptimizing`) and `backend/schemas/responses.py` (`OptimizeResponse.optimization_status`), making a **UML State Machine Diagram** directly relevant and grounded in source code.

*(Note: Official `FCAIT-PG/Capstone-Sample` `DOCUMENTATION-GUIDE.md` could not be accessed externally during this session, so the inclusion of a State Machine Diagram here reflects verified architectural relevance rather than an externally audited mandatory-diagram checklist.)*

![AI Context Window Manager UML State Machine Diagram](diagrams/state-diagram.png)

*Figure 10.6: UML State Machine Diagram capturing verified client and optimization lifecycle states from startup detection through token analysis, in-flight SSE optimization, `optimized` vs. `original_retained_fallback` completion, and error recovery.*

### State Transition Summary
- **Startup & Connectivity States:** On launch or manual **Refresh**, the Side Panel enters `Detecting / Checking` (`GET /api/health` + `PING_ADAPTER`), transitioning either to `Ready (Prompt Editing)` (with platform badge `ChatGPT`, `Gemini`, `Claude`, or `Unsupported Website`) or `Backend / Engine Offline` (`Disconnected` or `LM Studio Offline` on HTTP `503`/`404`).
- **Analysis & In-Flight Locking:** Editing or clicking **Read Prompt** triggers debounced (`350ms`) `Analyzing Tokens` (`POST /api/analyze`), returning cleanly to `Ready` with exact `cl100k_base` counts. Clicking **Optimize Prompt** enters `Optimizing (In-Flight)` with `BackendApiClient._optimizeInFlight = true` to prevent overlapping requests.
- **Deterministic Outcome States:** Based on `TokenService` and `ConstraintValidator` results after at most one retry, execution transitions to `Optimized` (`optimization_status = 'optimized'`, enabling manual copy), `Original Retained Fallback` (`is_fallback = true` + `fallback_reason` explaining why the original prompt was preserved), or `Error State` (`422` / `502` / timeout / clipboard denied) while preserving the user's input untouched. Editing or clicking **Clear** resets output back to `Ready (Prompt Editing)`.
