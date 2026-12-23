# 2. Project Definition

## 2.1 Problem Statement

Developers, researchers, and technical practitioners working with Large Language Models (LLMs) frequently compose detailed prompts containing conversational greetings, polite framing, explanatory repetition, and verbose phrasing alongside critical engineering constraints. Because LLMs process prompts within bounded context windows (`4,096`, `8,192`, `32,768`, or `128,000` tokens) and incur inference time and token cost proportional to sequence length, excessive prompt verbosity wastes context budget, degrades Time-to-First-Token (TTFT) and generation latency, and reduces space available for code listings, schemas, or multi-turn outputs.

Manual prompt shortening is tedious and error-prone, while naive automated summarisation or third-party cloud rewriting tools pose two major hazards for technical workflows: (1) they often alter or silently drop exact identifiers, arithmetic formulas, numeric boundaries, exception classes, workflow states, or security prohibitions, and (2) sending proprietary code or internal system specifications to external cloud APIs creates privacy and compliance risks.

**AI Context Window Manager** addresses these problems by providing an entirely local, non-destructive prompt analysis and compression platform—accessible through both a standalone Web Dashboard and a Manifest V3 Browser Extension for **ChatGPT**, **Google Gemini**, and **Claude**—that measures tokens accurately, strips conversational bloat using a local ML-guided **LM Studio** (`gemma-4-e4b-it-qat`) workflow, and enforces deterministic structural requirement validation with honest fallback retention whenever compression is unsafe or ineffective.

## 2.2 Objectives

The project was defined around the following specific, verifiable objectives (evaluated in section 14.2):

1. **Build a Fair and Exact Token Analysis Service:** Provide deterministic token, character, word, and context-budget utilization measurement (`POST /api/analyze`) powered by OpenAI `tiktoken` (`cl100k_base` BPE with offline rank caching) and an explicitly labeled empirical estimation fallback so before/after comparisons always use the exact same tokenizer.
2. **Design a Privacy-Preserving Local Optimization Backend:** Implement a stateless FastAPI service (`POST /api/optimize`, `GET /api/health`) integrated with a local LM Studio inference server (`gemma-4-e4b-it-qat` at `http://127.0.0.1:1234/v1`) using SSE streaming and bounded timeouts (`LMSTUDIO_READ_TIMEOUT` and `LMSTUDIO_TIMEOUT`) without transmitting prompts to external cloud APIs.
3. **Train and Integrate an ML Prompt-Segment Classifier:** Build a `scikit-learn` (`TF-IDF` + `LogisticRegression`) classifier (`GET /api/ml/metrics`) trained on an annotated segment dataset (`200` segments across `5` functional classes) with deterministic technical guardrails to separate conversational filler from essential tasks, constraints, and output formats.
4. **Enforce Deterministic Requirement Preservation and Honest Fallback:** Implement a structural `ConstraintValidator` checking instruction nouns, `snake_case` code identifiers, contiguous mathematical formulas, numeric boundaries, duration/retry units, exception types, HTTP status codes, uppercase enum/payment states, Markdown section ordering, and singular/plural prohibitions—performing at most one targeted retry and safely retaining the original prompt verbatim (`is_fallback: true`) with an explicit `fallback_reason` whenever constraints cannot be preserved or tokens are not reduced.
5. **Deliver an Interactive Web Dashboard:** Provide an HTML5/CSS3/Vanilla JavaScript web interface (`frontend/`) supporting live `/api/analyze` token counting, customizable context budget simulation (`2K`–`32K` presets and custom values), side-by-side before/after comparison metrics, ML segment breakdowns, clipboard copy, and an offline preview demo mode.
6. **Build One Unified Browser Extension Across Major AI Platforms:** Implement a Chrome/Microsoft Edge Manifest V3 extension (`extension/`) with a single shared Side Panel, background service router, shared API client, and three isolated read-only content adapters for **ChatGPT** (`chatgpt.com`), **Google Gemini** (`gemini.google.com`), and **Claude** (`claude.ai`) supporting multiline, blank-line, and list extraction cleanly across dynamic DOM/SPA updates.
7. **Guarantee Strict Human-in-the-Loop Safety and Security Controls:** Ensure prompts are read strictly on explicit user click, never auto-pasted or auto-submitted to any AI website, isolate runtime messaging via `chrome.runtime.id` checks and allowlisted message types, validate request sizes (`<= 100,000` chars), restrict CORS policies, and sanitize server errors against stack-trace leaks or XSS.
8. **Verify System Reliability Through Automated and Live Testing:** Validate the frontend, extension adapters, REST contracts, classifier metrics, validator rules, and live LM Studio inference against unit tests, reliability fault-injection scenarios, and multi-category live prompt benchmarks.

## 2.3 Project Scope

### 2.3.1 In-Scope Features

The following capabilities are implemented within the scope of the current project:

| Area | Implemented In-Scope Capability |
|---|---|
| **Token Footprint Analysis** | Exact `tiktoken` (`cl100k_base`) counting, character/word counts, offline cached rank file (`backend/data/`), empirical fallback disclosure, and context-budget utilization simulation (`256`–`2,000,000` tokens). |
| **Local LLM Prompt Compression** | OpenAI-compatible SSE streaming integration with local LM Studio (`gemma-4-e4b-it-qat`), `reasoning_effort="none"` configuration with HTTP `400` fallback, preamble/`<think>` cleanup, and bounded token limits (`_compute_max_tokens`). |
| **ML Segment Classification** | Startup-trained 5-class `TF-IDF` + `LogisticRegression` classifier (`essential_instruction`, `constraint_or_quantity`, `required_output_format`, `context_or_background`, `redundant_or_verbose`) plus deterministic domain guardrails. |
| **Constraint Validation & Fallback** | Post-generation structural validation across `14` active `checks_performed` validation groups (`17` extracted requirement keys), single validation-guided retry when remaining time budget permits, and honest retention of the original prompt (`is_fallback`, `optimization_status`, `fallback_reason`). |
| **Web Frontend Dashboard** | Browser UI (`frontend/index.html`, `styles.css`, `app.js`) targeting `http://127.0.0.1:18001/api`, with live debounced `/api/analyze`, side-by-side comparison, visual usage bars, ML segment cards, clipboard copy, and offline demo preview. |
| **Browser Extension (MV3)** | Unified Chrome/Edge Side Panel (`extension/`), direct prompt input box, platform detection (`ChatGPT`, `Gemini`, `Claude`, `Unsupported Website`), manual **Read Prompt** extraction, **Optimize Prompt**, metric deltas, **Copy Optimized Prompt** with `execCommand` fallback, and error/loading state management. |
| **Automated Test Suites** | `62` Python backend/ML/validator unit & regression tests (`test_api.py`, `test_comparison_scenarios.py`), `3` persistent browser adapter test suites (`chatgpt-adapter.test.js`, `gemini-adapter.test.js`, `claude-adapter.test.js`), and end-to-end JS integration tests (`e2e-integration.test.js`). |

### 2.3.2 Out-of-Scope Features

The following features are intentionally excluded from the current system scope (with potential future directions noted in section 14.5):

- **Automatic Prompt Injection or Submission:** The extension never automatically inserts optimized prompts into ChatGPT, Gemini, or Claude composers and never triggers their Send buttons.
- **Persistent Database & User Accounts:** No relational/NoSQL database, user registration/login, role-based administration, or server-side storage of prompt history is implemented (see section 11).
- **Conversation History & Cross-Platform Memory:** The system inspects only the active composer input upon request and never reads prior chat turns, sidebar threads, or browser history.
- **Cloud LLM APIs & External Token Billing:** No OpenAI Cloud, Anthropic Cloud, Google Gemini Cloud APIs, paid API keys, or SaaS telemetry endpoints are integrated.
- **Multi-Model Benchmarking & Streaming UI Output:** Side-by-side comparison across multiple LLMs and token-by-token UI streaming to the browser client are excluded (`stream=True` operates strictly between FastAPI and LM Studio).
- **Subscription, Payment, or Production Cloud Deployment:** No SaaS multi-tenancy, authentication tokens on loopback HTTP, or cloud hosting pipeline is included.

## 2.4 Assumptions and Constraints

### Assumptions
- The system executes on a single-user local workstation (tested on Windows with Python `3.13.16` and Node.js `v24.14.1`) running LM Studio on `http://127.0.0.1:1234/v1` with `gemma-4-e4b-it-qat` loaded.
- Users operate the browser extension in Google Chrome or Microsoft Edge (Chromium Manifest V3 with Side Panel support) and hold active authenticated sessions on supported AI platforms when using **Read Prompt**.
- All prompt text is written primarily in English, matching the tokenizer configuration (`cl100k_base`) and scikit-learn training dataset (`200` English prompt segments).

### Constraints
- **Local Inference Hardware Speed:** Observed local inference throughput for `gemma-4-e4b-it-qat` (`Q4_0`, `loaded_context_length: 8192`) averages ~5–7 tokens/second; consequently, very large prompts (~1,400+ tokens requiring >1,200 generated tokens) approach or reach the bounded `240.0s` optimization timeout (`LMSTUDIO_TIMEOUT`) and trigger a controlled HTTP `502` timeout response rather than hanging indefinitely.
- **Tokenizer Approximation vs. Model Tokenizer:** Metrics reported via `tiktoken` (`cl100k_base`) provide exact, reproducible BPE measurements across all tests, though Gemma's internal SentencePiece/Gemma tokenizer may split individual code or punctuation sequences slightly differently during inference.
- **DOM Coupling on External Platforms:** Content script adapters depend on client-side DOM structures on `chatgpt.com`, `gemini.google.com`, and `claude.ai`; major third-party UI redesigns could require selector updates.
- **Pre-Existing Tab Reload Rule:** Because `chrome.scripting` permission is omitted to enforce least-privilege access, AI chat tabs open prior to reloading the unpacked extension require one manual page refresh before content adapters attach.
- **Lightweight Structural Validation:** `ConstraintValidator` enforces deterministic lexical and syntactic requirement preservation (`snake_case` names, contiguous formulas, bounds, prohibitions, sections, states, nouns) and does not provide formal theorem-proving of full semantic equivalence.

## 2.5 Deliverables

The completed project deliverables in `C:\AI context Manager` comprise:

1. **FastAPI Backend Service (`backend/`):** Application entry point (`main.py`), Pydantic request/response schemas (`schemas/`), tokenization and LM Studio services (`services/`), ML classifier and constraint validator (`ml/`), environment template (`.env.example`), offline tokenizer cache (`data/`), and `62` automated unit/integration tests.
2. **Web Frontend Dashboard (`frontend/`):** Responsive browser interface (`index.html`, `styles.css`, `app.js`) integrated with port `18001` endpoints (`/api/health`, `/api/analyze`, `/api/optimize`, `/api/ml/metrics`).
3. **Manifest V3 Browser Extension (`extension/`):** Extension manifest (`manifest.json`), background service worker (`background.js`), shared API client (`shared/api-client.js`), Side Panel UI (`sidepanel.html`, `sidepanel.css`, `sidepanel.js`), three content script adapters (`content/`), and persistent JavaScript test suites (`tests/`).
4. **Verification & Architecture Artifacts:** End-to-end test report (`PHASE8_E2E_TEST_REPORT.md`), data dictionary audit (`DATABASE_DATA_DICTIONARY.md`), and the structured Capstone documentation set in `docs/` (`01-INTRODUCTION.md` through `14-CONCLUSION-AND-FUTURE-SCOPE.md`, `docs/diagrams/`, and `docs/screens/`).
5. **Project Repository (`https://github.com/vishw-byte/AI-Context-Window-Manager`):** Version-controlled source tree excluding virtual environments, `.env` secrets, and binary model weights via `.gitignore`.
