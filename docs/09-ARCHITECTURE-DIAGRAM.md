# 9. Architecture Diagram

## 9.1 System Architecture

![AI Context Window Manager system architecture diagram](diagrams/architecture.png)

*Figure 9.1 illustrates the complete four-tier local runtime architecture of **AI Context Window Manager**: optional external AI website browser tabs (`chatgpt.com`, `gemini.google.com`, `claude.ai`), two browser client surfaces (Manifest V3 Side Panel extension `extension/` and Web Frontend Dashboard `frontend/`), the stateless FastAPI application backend (`127.0.0.1:18001`) housing tokenization, ML classification, validation, and orchestration (`backend/`), and the local LM Studio inference server (`127.0.0.1:1234/v1`). Related module contracts are detailed in `section 6`, security boundaries in `section 7.6`, storage omission rationale in `section 11`, and planned client UI layouts in `section 12`.*

### Component Responsibility Summary

| Tier / Component | Source Location | Primary Architectural Responsibility |
|---|---|---|
| **Target AI Websites (Tabs)** | `chatgpt.com`, `gemini.google.com`, `claude.ai` | External browser pages where users draft prompts; read strictly on demand when **Read Prompt** is clicked, with zero auto-paste or auto-submit. |
| **Isolated Content Script Adapters** | `extension/content/` (`chatgpt-adapter.js`, `gemini-adapter.js`, `claude-adapter.js`) | Detect supported domains/routes, locate active ProseMirror / Quill / Shadow DOM / `<textarea>` composers while excluding sidebars and chat history, preserve formatting/bullets, and answer read-only `READ_PROMPT` messages (`section 6.8`). |
| **Extension Service Worker** | `extension/background.js` | Enforces `sender.id === chrome.runtime.id`, routes allowlisted messages (`PING_ADAPTER`, `GET_PLATFORM_STATE`, `READ_PROMPT`), configures Side Panel behavior, and broadcasts `ACTIVE_TAB_CHANGED`. |
| **Extension Side Panel & API Client** | `extension/sidepanel.*`, `extension/shared/api-client.js` | Shared Side Panel UI supporting Direct Prompt Input and Read Prompt, single-flight locking (`_optimizeInFlight`), schema checks, `AbortController` timeouts (`7s`/`10s`/`260s`), `.toFixed(2)` deltas, `fallback_reason` display, and manual clipboard copy. |
| **Web Frontend Dashboard** | `frontend/` (`index.html`, `styles.css`, `app.js`) | Standalone browser workspace featuring `2K`–`32K` / custom context budget simulation, `300ms` debounced `/api/analyze`, side-by-side comparison panes, ML segment visualization, and offline preview demo fallback (`section 7.2`). |
| **FastAPI Router & Pydantic v2 Schemas** | `backend/main.py`, `backend/schemas/` | Validates inputs (`<= 100,000` chars, budget `256..2,000,000`), configures localhost CORS (`allow_credentials=False`), exposes `/api/health`, `/api/analyze`, `/api/optimize`, and `/api/ml/metrics`, and returns sanitized HTTP JSON errors (`422`, `404`, `502`, `503`, `500`) (`section 6.3`). |
| **`TokenService`** | `backend/services/token_service.py`, `backend/data/` | Computes deterministic BPE token counts (`tiktoken` `cl100k_base` with local cache fallback to ~4 chars/token heuristic) so original and optimized prompts always use the exact same tokenizer (`section 6.4`). |
| **`LMStudioService` *(Coordinator)*** | `backend/services/lmstudio_service.py`, `ollama_service.py` | Coordinates the complete optimization workflow: invokes `PromptSegmentClassifier`, checks LM Studio availability, streams completions from `gemma-4-e4b-it-qat`, cleans thinking/preamble tags, invokes `TokenService` and `ConstraintValidator`, performs at most `1` retry, or retains the original prompt verbatim (`section 6.6`). |
| **`PromptSegmentClassifier`** | `backend/ml/classifier.py`, `backend/ml/dataset.py` | Segments text and runs in-memory `TF-IDF` + balanced `LogisticRegression` (trained at startup on `200` segments across `5` classes) protected by technical regex guardrails (`section 6.5`). |
| **`ConstraintValidator`** | `backend/ml/validator.py` | Audits `17` extracted requirement keys consolidated into `14` active `checks_performed` validation groups (contiguous formulas, instruction nouns, bounds, errors/HTTP status codes, uppercase enum states, singular/plural prohibitions, sections, output order) (`section 6.7`). |
| **LM Studio Local Server** | `http://127.0.0.1:1234/v1` | External desktop inference runtime serving `gemma-4-e4b-it-qat` (`Q4_0`, `loaded_context_length: 8192`) locally over its OpenAI-compatible HTTP/SSE API. |

---

## 9.2 Machine Learning & Prompt Optimization Pipeline

![Machine learning and constraint-preserving optimization pipeline diagram](diagrams/ml-pipeline.png)

*Figure 9.2 traces both execution stages of the AI/ML architecture (`section 6.5`–`6.7`): **Stage A** trains the `scikit-learn` segment classifier synchronously in memory on CPU when FastAPI initializes (`200` balanced segments split `150` train / `50` stratified held-out test, achieving `0.88` accuracy and `0.8738` macro-F1), while **Stage B** executes per optimization request—segmenting text, protecting technical clauses with deterministic guardrails, streaming compressed candidates from LM Studio (`gemma-4-e4b-it-qat`), verifying token reduction via `TokenService` and constraint integrity via `ConstraintValidator`, executing at most one feedback-guided retry, or falling back safely to the original prompt.*

### Model Deployment and Execution Mode
- **`PromptSegmentClassifier` Execution Location & Mode:** Runs **in-process inside the FastAPI Python backend** (`backend/main.py` -> `lmstudio_service.classifier`) rather than as a separate microservice or scheduled batch job. Startup training completes synchronously in RAM on CPU using `dataset.py`, and classification predictions execute **in real time per request** during `POST /api/optimize`.
- **`gemma-4-e4b-it-qat` Execution Location & Mode:** Runs in a **separate local desktop process** (**LM Studio** on `http://127.0.0.1:1234/v1`) because quantized `4B`-parameter LLM weights require dedicated C++/GPU runtime memory management (`loaded_context_length: 8192`). Generation executes **in real time per request** via incremental SSE streaming (`stream=True`) so active token emission prevents premature read timeouts.

---

## 9.3 Key Design Decisions (Architecture Decision Records)

### ADR-001: Stateless FastAPI Backend with Zero Persistent Database
**Decision:** Build the backend as a single stateless FastAPI application processing prompts transiently in RAM, with zero SQL/NoSQL database tables (`section 11`, `DATABASE_DATA_DICTIONARY.md`).  
**Why:** Prompt optimization requires no multi-user accounts, billing records, or cross-session persistence. Avoiding SQLite/PostgreSQL/ORM setup eliminates schema migrations, reduces workstation dependencies, and ensures the application itself does not intentionally persist user prompts in a database, application log store, browser storage, or application-managed prompt history. (Operating-system memory paging/swap, clipboard history, browser caches, and external inference runtime buffers remain outside application-level control and are not guaranteed.) We considered adding SQLite for local prompt history, but explicitly kept conversation/prompt persistence out of project scope (`section 2.3.2`).  
**Trade-off accepted:** Users cannot browse past optimization sessions after refreshing the browser or closing the Side Panel; adding optional opt-in local history later would require explicit storage consent and schema design.

### ADR-002: Local LM Studio Inference (`gemma-4-e4b-it-qat`) over External Cloud LLM APIs
**Decision:** Delegate prompt rewriting exclusively to a locally hosted LM Studio OpenAI-compatible server (`http://127.0.0.1:1234/v1`) running `gemma-4-e4b-it-qat`, rather than integrating hosted OpenAI, Anthropic, or Google Gemini APIs.  
**Why:** Technical prompts frequently contain internal code snippets, database schemas, and proprietary specs that users prefer not to send to external optimization APIs, and local execution avoids per-token cloud inference charges (`section 5.3`). Running LM Studio as a separate local inference server (`http://127.0.0.1:1234/v1`) via its OpenAI-compatible `/chat/completions` + SSE API also isolates quantized `gemma-4-e4b-it-qat` weight loading, `8,192`-token context memory management, and long-running token generation from the lightweight FastAPI application process.  
**Trade-off accepted:** Performance depends on the user's workstation hardware and LM Studio's `8,192`-token loaded context ceiling; prior project testing recorded in `PHASE8_E2E_TEST_REPORT.md` (not re-benchmarked in this documentation pass) observed `4.13s–45.40s` end-to-end durations across `E2E-OPT-01`–`07` and noted `~5–7 tok/s` throughput on integrated graphics, which can approach the `240.0s` configured `LMSTUDIO_TIMEOUT` deadline on dense `1,400+` token prompts requiring large outputs.

### ADR-003: Single Unified Manifest V3 Side Panel with Isolated Site Adapters
**Decision:** Implement one Chrome/Edge Manifest V3 extension (`extension/`) sharing one `sidepanel.js` UI, one `background.js` router, and one `BackendApiClient`, paired with three isolated per-site content scripts (`chatgpt-adapter.js`, `gemini-adapter.js`, `claude-adapter.js`), instead of building separate extensions or injecting floating UI buttons directly into third-party websites.  
**Why:** Each AI chat platform changes its editor DOM independently (ProseMirror, Quill `rich-textarea`, Shadow DOM). Isolating DOM selectors inside thin adapters prevents a ChatGPT markup update from breaking Gemini or Claude extraction, while keeping optimization UI and HTTP logic unified in the Side Panel avoids duplication and respects strict CSP/origin boundaries. In `extension/manifest.json`, access is explicitly scoped across three separate declarations: `"permissions"` contains `["sidePanel"]`; `"host_permissions"` scopes network/origin access to `["https://chatgpt.com/*", "https://gemini.google.com/*", "https://claude.ai/*", "http://127.0.0.1:18001/*"]`; and `"content_scripts"` declares one `matches` entry per site (`https://chatgpt.com/*`, `https://gemini.google.com/*`, `https://claude.ai/*`) at `"document_idle"`.  
**Trade-off accepted:** Excluding broad API permissions such as `chrome.scripting` or `<all_urls>` keeps declared extension access scoped to those named origins and scripts, meaning pre-existing AI browser tabs open before reloading an unpacked extension require one manual page refresh before adapters attach; vendor DOM updates still require maintaining the affected adapter file.

### ADR-004: Strictly Read-Only Extraction and Manual Copy Workflow
**Decision:** Restrict content script adapters to read-only inspection triggered solely by clicking **Read Prompt**, paired with manual clipboard copy (**Copy Optimized Prompt**), rather than auto-injecting or auto-submitting rewritten prompts.  
**Why:** Even with structural checks, LLM rewrites are stochastic (`preserves_intent_notice`). Automatic insertion or clicking website Submit buttons could silently overwrite user edits, bypass human review, or violate third-party UI workflows (`section 7.6`).  
**Trade-off accepted:** Users perform one extra manual paste (`Ctrl+V`) into ChatGPT, Gemini, or Claude after reviewing token savings.

### ADR-005: Hybrid ML Classifier + Deterministic `ConstraintValidator` with Single Retry & Fallback
**Decision:** Combine an in-process `scikit-learn` `TF-IDF` + `LogisticRegression` segment classifier (`200` segments, `5` classes, guarded by regex rules) ahead of generation with post-generation structural validation (`ConstraintValidator`, `17` extracted keys -> `14` active groups), capped at `1` retry before reverting verbatim to the original prompt.  
**Why:** Unconstrained LLM compression can drop subtle boundaries (`0..100 inclusive`), formulas (`sum(marks) / len(marks)`), ordinary instruction nouns (`numbers`), or prohibitions (`webhooks`). Replacing zero-guardrail rewriting or heavy fine-tuned transformers (which need large corpora and extra inference memory) with a fast linear classifier + deterministic structural validator catches silent losses deterministically, and verbatim fallback (`is_fallback=true` + `fallback_reason`) prevents corrupt outputs from masking as savings (`section 6.5`–`6.7`).  
**Trade-off accepted:** Short, already-concise, or dense multi-constraint prompts sometimes report `0.00%` reduction when safe compression is infeasible; structural checking verifies element presence/syntax rather than formal semantic equivalence.

### ADR-006: Backend `TokenService` (`tiktoken` `cl100k_base`) over Client-Side Heuristics
**Decision:** Centralize all before-and-after token counting inside backend `TokenService` using `tiktoken` (`cl100k_base`, with an explicitly flagged `~4.0 chars/token` fallback when offline cache is absent) instead of computing token estimates independently in browser JavaScript.  
**Why:** Client-side character/word division creates inconsistent discrepancies between original and compressed metrics. Measuring both prompts through one deterministic backend tokenizer ensures authentic `tokens_saved` and `.toFixed(2)` `reduction_percentage` parity across both the Web Dashboard and Browser Extension (`section 6.4`).  
**Trade-off accepted:** `cl100k_base` subword boundaries differ slightly from Gemma's internal SentencePiece vocabulary, and offline BPE counting on a fresh Git clone requires populating the git-ignored `backend/data/` cache locally (`section 4.5`).
