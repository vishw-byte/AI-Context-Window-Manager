# 5. Feasibility Study

## 5.1 Introduction to Feasibility Study

A feasibility study evaluates whether a software system is viable, sustainable, and practically deliverable within the constraints of available technology, hardware resources, cost boundaries, user workflows, project timelines, and legal or ethical obligations. For **AI Context Window Manager**, feasibility was assessed directly against the implemented architecture—spanning the **FastAPI** backend (`backend/`), **LM Studio** local LLM integration (`gemma-4-e4b-it-qat`), **Web Frontend Dashboard** (`frontend/`), and **Manifest V3 Browser Extension** (`extension/`)—and the verified Windows workstation environment documented in Sections `3.5` and `4`.

The study examines five core dimensions (**Technical**, **Economic**, **Operational**, **Schedule**, and **Legal/Ethical**), followed by a structured **Risk Analysis** and overall conclusion. Throughout this section, directly verified codebase and runtime facts are explicitly distinguished from estimates and unverified assumptions.

---

## 5.2 Technical Feasibility

### 5.2.1 Existing Technology Stack and Architecture
Backend, frontend, and local-model pipeline components have been implemented and verified through automated tests and live local HTTP runs, while full manual browser-extension end-to-end testing in Microsoft Edge (`M-01`–`M-08`) remains pending:

| Architectural Layer | Verified Technical Components | Technical Feasibility Evidence |
|---|---|---|
| **Web Frontend** | HTML5, Vanilla CSS3, Vanilla JS (ES6+) (`frontend/`) | Zero-bundler implementation served via standard HTTP (`127.0.0.1:5500`); debounced live analysis (`300ms`), side-by-side comparison metrics, and offline demo preview mode work reliably. |
| **Browser Extension** | Chrome Extension Manifest V3 (`sidePanel` API, Service Worker `background.js`, isolated adapters for ChatGPT, Gemini, Claude) | Minimal permission footprint (`["sidePanel"]` only), scoped `host_permissions`, and strictly read-only extraction tested in Node.js mocked DOM/HTTP integration suites; full manual browser E2E testing (`M-01`–`M-08`) is still pending. |
| **Backend API & Tokenizer** | Python `3.13.16` (`3.10+` baseline), FastAPI `0.162.0`, Uvicorn `0.54.0`, Pydantic `2.14.1`, HTTPX `0.28.1`, `tiktoken` `0.14.0` (`cl100k_base`) | Stateless ASGI execution with strict payload contracts (`max_length=100000`, `context_budget` `256..2,000,000`), CORS controls, and deterministic BPE counting (with empirical heuristic fallback). |
| **ML Classification & Constraint Validation** | `scikit-learn` `1.9.1` (`TF-IDF` + balanced `LogisticRegression`), `200`-segment balanced dataset, `ConstraintValidator` | The small 200-segment dataset allows lightweight CPU-based model training without requiring cloud GPU infrastructure (`0.88` stratified test accuracy, `0.8738` macro-F1 via `/api/ml/metrics`), paired with `14` active `checks_performed` groups (`17` extracted requirement keys) in `backend/ml/validator.py`. |
| **Local LLM Optimization** | **LM Studio** local OpenAI-compatible server (`http://127.0.0.1:1234/v1`) running `gemma-4-e4b-it-qat` (`Q4_0`, `loaded_context_length: 8192`) | Prompt optimization requests are processed locally via SSE streaming (`stream=True`, `temperature=0.2`, `reasoning_effort="none"` with HTTP `400` fallback), bounded timeouts (`90.0s` SSE chunk read / `240.0s` pipeline ceiling), and single-retry recovery. |

### 5.2.2 Browser Extension Compatibility
- **Verified Compatible Targets:** The Manifest V3 extension architecture targets Chromium-based browsers supporting the `sidePanel` API. Backend, frontend, and local-model pipeline testing has been completed as documented, and Phase 1–2 unpacked loading, Side Panel UI checks, and initial ChatGPT prompt checks passed manually in **Microsoft Edge**. Google Chrome shares the same MV3 `sidePanel` and content-script APIs and is target-compatible; however, **full manual browser-extension end-to-end testing is not yet complete**, and Edge manual test cases **`M-01` through `M-08`** (`PHASE8_E2E_TEST_REPORT.md`) remain pending.
- **Incompatible / Unsupported Browsers:** Browsers lacking Chromium Manifest V3 `sidePanel` support (such as Firefox without MV3 `sidePanel` parity or legacy browsers) cannot run the extension; however, users on any modern browser can still access the standalone **Web Frontend Dashboard**.

### 5.2.3 Hardware and Software Requirements
As established in Section `3.5`, local inference on consumer hardware is practical within clear bounds:
- **Verified Host Workstation:** Microsoft Windows 11 Home Single Language (`10.0.26300`, 64-bit), `Intel Core 5 210H` (`12` logical processors), `15.65 GB` RAM, integrated `Intel Graphics`, `Python 3.13.16`, `Node.js v24.14.1`, and `LM Studio` running `gemma-4-e4b-it-qat` (`Q4_0`, `loaded_context_length: 8192`).
- **Estimated Minimum Baseline (Unbenchmarked):** `8 GB` RAM, dual/quad-core x86_64 CPU, and `~4–6 GB` free disk space (for LM Studio desktop binary, `Q4_0` weights, Python virtual environment, and repository). Systems with `8 GB` RAM may experience memory swapping or slower token generation; dedicated GPUs with VRAM offloading are recommended for heavy prompt volumes.

### 5.2.4 Technical Limitations and Dependencies
- **Local Throughput Latency:** On the verified integrated-GPU workstation, `gemma-4-e4b-it-qat` generates tokens at approximately **5–7 tokens/second**. While short and medium prompts optimize in ~4–16 seconds, dense multi-constraint prompts (~1,400+ input tokens needing ~1,200+ output tokens) approach the bounded `240.0s` `LMSTUDIO_TIMEOUT` and fail safely with HTTP `502`.
- **External Model Context Limit:** LM Studio currently loads `gemma-4-e4b-it-qat` with `8,192` tokens (`loaded_context_length`). Even though FastAPI accepts prompts up to `100,000` characters, exceeding `8,192` combined system + user + completion tokens returns HTTP `400` from LM Studio.
- **Tokenizer Discrepancy:** `tiktoken` (`cl100k_base`) ensures identical before-and-after measurement metrics, whereas Gemma's internal SentencePiece/Gemma tokenizer partitions subwords slightly differently during inference.
- **Third-Party DOM Dependency:** Content adapters rely on DOM structures on `chatgpt.com`, `gemini.google.com`, and `claude.ai`; UI updates by platform vendors can break CSS/DOM selectors over time.
- **Offline Cache & Pre-Existing Tab Caveats:** Because `.gitignore` excludes `backend/data/`, a fresh clone lacks the cached `tiktoken` rank file unless populated locally. Additionally, because `chrome.scripting` is intentionally excluded, already-open AI tabs require one refresh after reloading the unpacked extension.

**Technical Verdict:** **Technically feasible** for local workstation deployment; backend (`62` Python tests), frontend integration, and local LM Studio HTTP pipeline testing are complete as documented alongside `4` Node-based JS mocked integration suites, while full manual browser-extension end-to-end testing (`M-01` through `M-08`) remains pending and inference speed is bounded by local CPU/RAM throughput.

---

## 5.3 Economic Feasibility

Because AI Context Window Manager routes prompt optimization through a locally hosted **LM Studio** model rather than metered cloud LLM APIs (`OpenAI API`, `Anthropic API`, `Gemini API`), no per-token cloud inference charges are incurred and Python open-source dependencies require no separate package license fees. However, not all system components can be assumed completely free: third-party licensing terms for LM Studio and the Gemma model have not yet been independently verified, and real **hardware ownership, electricity, broadband, and ongoing maintenance costs** still apply.

| Cost Category | Financial & Licensing Status | Verified / Estimated Basis | Notes & Distinctions |
|---|---|---|---|
| **Python Open-Source Dependencies** | **No separate package license fee** | Verified in `backend/venv` | FastAPI (`MIT`), Pydantic (`MIT`), `tiktoken` (`MIT`), Uvicorn (`BSD-3-Clause`), HTTPX (`BSD-3-Clause`), `python-dotenv` (`BSD-3-Clause`), and `scikit-learn` (`BSD-3-Clause`) are open-source packages requiring no per-seat fee. |
| **Cloud LLM APIs & Remote Hosting** | **No metered cloud API / SaaS charges** | Verified architecture | No external LLM provider API keys, paid vector databases, Vercel/Render hosting, or cloud telemetry subscriptions are used. |
| **LM Studio & Gemma Model Runtime** | **Third-party license terms unverified** | Pending upstream license check | LM Studio Desktop and `gemma-4-e4b-it-qat` run locally without metered cloud API billing, but their end-user/model licensing terms have not yet been independently verified for broader or non-academic use. |
| **Developer Workstation Hardware** | **Non-zero capital cost** *(if not already owned)* | Existing host (`Core 5 210H`, `15.65 GB` RAM) | Local quantization still requires a mid-range `16 GB` laptop/desktop; users without suitable existing hardware incur workstation acquisition or RAM upgrade expenses. |
| **Electrical Power & Hardware Wear** | **Non-zero operational cost** | Unmeasured desktop consumption | Running local LLM inference saturates CPU/integrated-GPU compute for 4–45+ seconds per optimization request, consuming workstation electricity. |
| **Internet Bandwidth** | **Non-zero ISP cost** | Standard broadband prerequisite | Required initially to install Python dependencies (`pip`), download `gemma-4-e4b-it-qat` weights and `tiktoken` cache, and browse online AI chat sites. |
| **Developer & Maintenance Effort** | **Non-zero labor/time cost** | Unquantified developer/student hours | Covers ongoing DOM selector maintenance when ChatGPT/Gemini/Claude change UI structure, prompt engineering updates, and manual browser testing. |

### Comparative Value Assessment
- Avoiding external cloud optimization API calls protects academic and individual developers from per-token usage charges during experimentation and iterative testing.
- Because the **scikit-learn** classifier trains locally on `200` segments (`backend/ml/dataset.py`), zero external data-labeling vendor fees or paid cloud GPU training infrastructure are needed.

**Economic Verdict:** **Conditionally feasible**, dependent on the availability of suitable existing desktop hardware and independent verification of applicable LM Studio and Gemma third-party licensing terms. Python open-source dependencies carry no separate package license fees and locally hosted inference avoids metered cloud LLM API charges, while workstation ownership, electricity, broadband, and maintenance costs still apply.

---

## 5.4 Operational Feasibility

### 5.4.1 Intended Users and Practical Workflow Fit
The primary user is a **Developer, Researcher, or Technical End-User** (see Section `8`) already composing technical prompts in ChatGPT, Gemini, Claude, or a local workspace. Operational friction is minimized through:
- **Zero Account Onboarding:** No login, registration, or role setup is required.
- **Two Familiar Entry Points:** Users can work standalone inside the **Web Frontend Dashboard** (with `2K`–`32K` context presets and sample loaders) or alongside live chat sessions via the **Browser Extension Side Panel** (supporting both **Read Prompt** extraction and **Direct Prompt Input**).
- **Strict Human-in-the-Loop Control:** Because the extension never auto-pastes or auto-submits prompts, users inspect the token reduction (`tokens_saved`, `reduction_percentage`), any `fallback_reason`, and the rewritten prompt before manually clicking **Copy Optimized Prompt**.
- **Transparent Failure Modes:** If LM Studio is stopped (`503`), the model is unloaded (`404`), the backend is unreachable (`Disconnected`), or constraints fail validation (`original_retained_fallback`), UI banners preserve the user's prompt untouched and display clear recovery guidance.

### 5.4.2 Installation, Execution, and Support Considerations
Operating the complete local stack currently requires **technical comfort with basic desktop services and CLI startup**:
1. Launching **LM Studio**, loading `gemma-4-e4b-it-qat`, and starting its Developer local server (`http://127.0.0.1:1234/v1`).
2. Activating `backend/venv` in PowerShell and starting **Uvicorn**—explicitly passing `--port 18001` (`uvicorn main:app --reload --host 127.0.0.1 --port 18001`) because `backend/.env` and `.env.example` default `BACKEND_PORT=8000` while the extension and `frontend/app.js` target port `18001`.
3. Serving `frontend/` (optional) and/or loading `extension/` in Chrome/Edge Developer Mode (`chrome://extensions/` or `edge://extensions/`).

**Maintenance Notes:** As observed during Phase 8 verification (`PHASE8_E2E_TEST_REPORT.md`), long-running backend processes must be restarted after backend updates so updated ML/validator code loads cleanly, and third-party website UI redesigns require periodic adapter updates in `extension/content/`.

**Operational Verdict:** **Operationally feasible** for technical users and capstone evaluation on a local machine, though non-technical general consumers would benefit from a future one-click desktop launcher/port unification.

---

## 5.5 Schedule Feasibility

### 5.5.1 Verified Project Milestones (Repository Evidence)
Instead of fabricating retrospective weekly logs, the timeline below distinguishes **verified repository dates** from **remaining verification and documentation activities**:

| Evidence Date / Status | Milestone / Phase | Verified Artifacts & Activities |
|---|---|---|
| **2026-12-07** *(Verified Git commit `f9aae48`)* | **Core Platform MVP (`Backend + Frontend + ML/Validator`)** | Delivered FastAPI backend (`main.py`), `TokenService`, `LMStudioService` (+ `OllamaService` compatibility alias), `PromptSegmentClassifier` + `200`-segment `dataset.py`, `ConstraintValidator`, responsive Web Dashboard (`frontend/`), and initial backend tests. |
| **2026-12-10** *(Verified report date in `PHASE8_E2E_TEST_REPORT.md`)* | **Extension Development, Optimization Fixes & Automated Pipeline Verification (`Phases 1–8`)** | Completed Manifest V3 Side Panel, `background.js`, `api-client.js`, ChatGPT/Gemini/Claude adapters, Phase 7 formula/noun/prohibition/timeout/frontend fixes, `4` Node.js automated JS integration test files (mocked DOM/HTTP), `62` Python backend tests, and live local-model HTTP pipeline verification; manual browser E2E matrix logged as pending. |
| **2026-12-16** *(Verified Git commit `2b448f4`)* | **Extension & Phase 8 Repository Consolidation** | Committed complete `extension/` codebase, Phase 7 improvements, `DATABASE_DATA_DICTIONARY.md`, and `PHASE8_E2E_TEST_REPORT.md` (`23` files changed, `+6,904` lines). |
| **2026-12-23** *(Completed)* | **Capstone Academic Documentation (`docs/01`–`14`)** | Completed all `14` Capstone sections (`docs/01`–`14`), `.env.example` synchronization (`LMSTUDIO_TIMEOUT=240.0`, `LMSTUDIO_READ_TIMEOUT=90.0`), `10` architecture/UML/storage PNG diagrams (`docs/diagrams/`), `5` UI screenshots (`docs/screens/`), and `README.md` alignment. |
| **Pending Execution** *(Documented in `PHASE8_E2E_TEST_REPORT.md`)* | **Manual Microsoft Edge E2E Matrix (`M-01`–`M-08`)** | Full manual browser-extension end-to-end testing in Edge against live `chatgpt.com`, `gemini.google.com`, `claude.ai`, `frontend/app.js`, unsupported pages, and offline/unloaded fault injection (`M-01`–`M-08` still pending). |

### 5.5.2 Scope & Timeline Control Assessment
Because backend, frontend, local-model pipeline implementation/testing, and Capstone documentation Sections `01`–`14` (with diagrams and screenshots) are complete on `master`, remaining schedule exposure is confined to **completing manual browser-extension test cases `M-01` through `M-08`** and **final academic metadata/submission review**. *(Estimated total duration placeholder `[Duration in Weeks]` in Section `3.1` should be filled in against the official university semester dates prior to submission.)*

**Schedule Verdict:** **Schedule feasible**; all critical engineering components exist in working code, leaving bounded documentation and manual verification tasks.

---

## 5.6 Legal and Ethical Feasibility

### 5.6.1 Open-Source Package & Third-Party Model Licensing
- **Python Libraries:** Dependencies verified in `backend/venv/` use standard permissive open-source licenses—**MIT** (`fastapi`, `pydantic`, `tiktoken`) and **BSD-3-Clause** (`uvicorn`, `httpx`, `python-dotenv`, `scikit-learn`)—permitting academic and non-commercial/open use with proper attribution notices.
- **Repository & Upstream Vendor Gaps:** The root repository currently does **not** include a project `LICENSE` file; adding an explicit open-source license is recommended before public distribution. Furthermore, **LM Studio** desktop software and **Google's Gemma weights** (`gemma-4-e4b-it-qat`) are governed by their respective third-party vendor licenses/terms rather than OSI-permissive Python package licenses and were not bundled inside Git.

### 5.6.2 Third-Party Website & Browser Extension Policies
- **Least-Privilege Extension Design:** `extension/manifest.json` requests only the `"sidePanel"` API permission and restricts host access strictly to `chatgpt.com`, `gemini.google.com`, `claude.ai`, and local `http://127.0.0.1:18001/*`.
- **Non-Invasive User Agency:** Content scripts do not inject advertisements, scrape multi-turn conversation history, bypass platform quotas/paywalls, or automate form submissions (`Send` clicks). Users still remain responsible for complying with the Terms of Service of OpenAI, Google, and Anthropic when interacting with those sites.

### 5.6.3 User Prompt Privacy
- **Local Loopback Inference Only:** Optimization requests are transmitted only between the browser client (`127.0.0.1:18001`) and the locally hosted **LM Studio** server (`127.0.0.1:1234/v1`); **zero external AI provider APIs** receive prompt content for optimization.
- **Zero Persistent Prompt Storage:** There is no SQL/NoSQL database (`0` tables), no telemetry logging of raw prompts to third-party servers, and zero `chrome.storage`, `localStorage`, `sessionStorage`, `IndexedDB`, or cookie persistence in `extension/` or `frontend/` (clipboard is written only on explicit Copy button click).
- **Dataset Ethics:** All `200` training segments in `backend/ml/dataset.py` are synthetic software/technical instruction phrases created for this project without personally identifiable information (PII).

### 5.6.4 Responsible AI Usage and Limitations
Because quantized LLMs remain stochastic, `OptimizeResponse` attaches an explicit `preserves_intent_notice` (*"Semantic equivalence is not mathematically guaranteed."*). Rather than hiding errors or fabricating token savings, the system enforces `ConstraintValidator` across `17` extracted keys (`14` active check groups), blocks shorter outputs that drop critical constraints, exposes exact `fallback_reason` strings, and retains the original prompt verbatim whenever compression is unsafe or fails to save tokens.

**Legal and Ethical Verdict:** **The project is suitable as an academic prototype, subject to verification of applicable third-party software and model licensing terms.** Adding a root repository `LICENSE` file is also recommended prior to any public distribution.

---

## 5.7 Risk Analysis

| Risk Area | Technical Context | Likelihood | Impact | Existing / Recommended Mitigation |
|---|---|---|---|---|
| **1. Local LLM Availability & Port Mismatch** | LM Studio offline, `gemma-4-e4b-it-qat` not loaded, or Uvicorn started on `.env` default `8000` while extension/frontend target `18001`. | Medium | High | Graceful `503`/`404` JSON errors without tracebacks (`main.py`); Side Panel `Backend` status badge (`Disconnected` / `LM Studio Offline`); standardize startup command (`--port 18001`) or align `.env`. |
| **2. Local Hardware & Timeout Bounds** | Integrated GPU (~5–7 tok/s) reaches `240.0s` `LMSTUDIO_TIMEOUT` on dense `1,400+` token prompts; `8 GB` RAM hosts risk memory pressure; LM Studio `8,192` token `n_ctx` ceiling. | Medium | Medium | SSE streaming (`90.0s` chunk `LMSTUDIO_READ_TIMEOUT`) prevents premature stalls; `_compute_max_tokens()` caps generation `[256..2048]`; clean `502` / `400` context-length messages allow user retry with shorter sections. |
| **3. Tokenizer Cache Missing on Fresh Clone** | `.gitignore` ignores `backend/data/`, so fresh Git clones lack `cl100k_base` rank cache (`9b5ad71b2ce5302211f9c61530b329a4922fc6a4`) when offline. | Medium | Low | `TokenService` falls back cleanly to heuristic counting and honestly sets `is_estimate=True`; document initial online pre-fetch step in setup instructions (`README.md`). |
| **4. External Platform DOM Changes** | ChatGPT, Gemini, or Claude update editor DOM (`ProseMirror`, Quill `rich-textarea`, Shadow DOM, `aria-label`), breaking `Read Prompt`. | High | Medium | Three isolated adapters with multi-level selector prioritization and sidebar/modal exclusion; users retain immediate **Direct Prompt Input** inside the Side Panel as an independent fallback. |
| **5. Model Hallucination or Constraint Loss** | Quantized Gemma inserts `<think>` tags, conversational preambles, answers the prompt instead of compressing it, omits formulas/bounds/nouns, or expands token count. | Medium | High | Multi-stage defense: strict `SYSTEM_OPTIMIZER_PROMPT`, `clean_optimized_response()`, `ConstraintValidator` (`17` keys / `14` checks), single retry (`RETRY_OPTIMIZER_PROMPT`), and verbatim original retention (`is_fallback=True`, honest `0` or negative delta). |
| **6. Unexecuted Manual Edge Verification / Stale Server Process** | Automated JS tests (`extension/tests/*.test.js`) use mocked DOM/HTTP in Node; manual Edge cases `M-01`–`M-08` remain pending; stale Uvicorn processes can serve old code (`PHASE8_E2E_TEST_REPORT.md`). | Medium | Medium | Restart Uvicorn on port `18001` before manual Edge run; execute and record `M-01`–`M-08` results prior to final viva/report sign-off. |

---

## 5.8 Feasibility Summary

| Dimension | Assessment | Summary Basis |
|---|---|---|
| **Technical Feasibility** | **Feasible** | Backend (`FastAPI`, `tiktoken`, `scikit-learn`, `LM Studio` `gemma-4-e4b-it-qat`), Web Dashboard (`frontend/`), and local-model pipeline testing are complete as documented alongside `4` Node-based mocked JS integration suites; full manual browser-extension end-to-end testing (`M-01` through `M-08`) remains pending, and inference speed is bounded at `~5–7 tok/s` on local hardware. |
| **Economic Feasibility** | **Conditionally Feasible** | Python open-source packages require no separate package license fees and locally hosted LM Studio avoids metered cloud LLM API charges, subject to suitable existing workstation availability, ongoing electricity/maintenance costs, and independent verification of LM Studio and Gemma third-party licensing terms. |
| **Operational Feasibility** | **Feasible** | Clean human-in-the-loop workflow (Read / Type -> Analyze -> Optimize -> Copy), zero auto-submission, and clear error banners; requires users to launch local LM Studio and Uvicorn on port `18001`. |
| **Schedule Feasibility** | **Feasible** | Engineering milestones from `2026-12-07` through `2026-12-16` are committed on `master`; documentation Sections `01`–`14`, diagrams, and UI screenshots are complete, leaving pending Edge manual test cases `M-01` through `M-08`. |
| **Legal & Ethical Feasibility** | **Conditionally Suitable** | The project is suitable as an academic prototype with privacy-preserving local loopback execution, zero persistent prompt database/storage, minimal `"sidePanel"` permissions, synthetic ML training data, and transparent AI notices (`preserves_intent_notice`), subject to verification of applicable third-party software and model licensing terms. |

### Overall Conclusion
**AI Context Window Manager** is **technically, operationally, and schedule-wise feasible**, **economically feasible subject to hardware availability and third-party licensing verification**, and **suitable as an academic prototype subject to verification of applicable third-party software and model licensing terms**. Completing the pending Microsoft Edge manual test cases (`M-01` through `M-08`), populating academic placeholders in Section `3.1`, independently reviewing LM Studio/Gemma license terms, and optionally adding a root `LICENSE` file will bring the project to full academic submission readiness.
