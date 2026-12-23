# 3. Project Profile

> **Note on Academic Placeholders:** Personal student details, enrollment numbers, faculty guide names, coordinator names, and institutional metadata that are not stored in the repository are intentionally marked as placeholders (`[...]`) below for completion prior to final college submission.

## 3.1 Project Summary Table

| Item | Details |
|---|---|
| **Project title** | AI Context Window Manager — Prompt Optimizer & Browser Extension |
| **Project type** | Capstone project |
| **Project category** | AI Developer Tooling, NLP / Prompt Optimization, and Browser Productivity Software |
| **Domain** | Large Language Model (LLM) Context Efficiency and Applied Machine Learning |
| **Platform** | Web application (`frontend/`), REST API backend (`backend/`), and Chromium Manifest V3 Browser Extension (`extension/`) |
| **Team members** | `[Student 1 Name, Enrollment Number]`<br>`[Optional Student 2 Name, Enrollment Number]` |
| **Project guide** | `[Guide Name and Designation]` |
| **Project coordinator** | `[Coordinator Name]` |
| **Department** | `[Department Name]` |
| **Institution** | `[Institution Name]` |
| **Academic year** | `[Academic Year]` |
| **Project duration** | `[Duration in Weeks, e.g., 14 Weeks]` *(see section 5.5)* |
| **Verified development OS** | Microsoft Windows 11 Home Single Language (`10.0.26300`, 64-bit) — *see section 3.5 for verified host specs and untested cross-platform notes* |
| **Web frontend** | HTML5, Vanilla CSS3, Vanilla JavaScript (ES6+) |
| **Browser extension** | Chrome/Edge Extension Manifest V3 (`sidePanel` API, Service Worker `background.js`, read-only DOM content script adapters for ChatGPT, Google Gemini, and Claude) |
| **Back end** | Python `3.10+` (`3.13.16` verified), FastAPI (`>=0.115.0`), Uvicorn (`>=0.30.0`), Pydantic v2 (`>=2.7.0`), HTTPX (`>=0.27.0`), python-dotenv (`>=1.0.0`) |
| **Tokenizer engine** | OpenAI `tiktoken` (`>=0.7.0`, `cl100k_base` BPE cached locally in `backend/data/`) with empirical fallback |
| **Machine learning** | Python `scikit-learn` (`>=1.5.0`) — `TfidfVectorizer` + `LogisticRegression` 5-class segment classifier trained in memory at startup on `200` labeled segments (`backend/ml/dataset.py`) |
| **Local LLM inference** | **LM Studio** local OpenAI-compatible server (`http://127.0.0.1:1234/v1`) running `gemma-4-e4b-it-qat` (`Q4_0`) |
| **Database & client persistence** | **None implemented** — stateless server execution (0 DB tables); zero `chrome.storage`, `localStorage`, `sessionStorage`, `IndexedDB`, or cookies used in `extension/` or `frontend/` *(system clipboard is written only on explicit Copy click; see section 11)* |
| **Deployment environment** | Local workstation loopback (`127.0.0.1:18001` FastAPI backend, `127.0.0.1:1234` LM Studio server, `127.0.0.1:5500` optional static frontend server, unpacked MV3 browser extension) |
| **Source code repository** | `https://github.com/vishw-byte/AI-Context-Window-Manager` (`master` branch) |
| **Live public demo** | Not deployed publicly (local-first desktop execution for privacy and local LLM inference) |

## 3.2 Project Description and Objectives

**AI Context Window Manager** is a local-first prompt engineering tool that measures prompt token consumption accurately, removes conversational fluff and redundancy while preserving strict technical constraints, and delivers side-by-side token savings analytics across two client surfaces: a standalone Web Dashboard (`frontend/`) and a unified Manifest V3 Chrome/Edge Side Panel extension (`extension/`) supporting **ChatGPT** (`chatgpt.com`), **Google Gemini** (`gemini.google.com`), and **Claude** (`claude.ai`).

In alignment with the complete definitions in sections 2.1 and 2.2, the core objectives of the system are:

1. Measure tokens deterministically across before-and-after prompts using one shared `tiktoken` (`cl100k_base`) engine.
2. Compress verbose prompts locally via LM Studio (`gemma-4-e4b-it-qat`) with SSE streaming and bounded timeouts, keeping sensitive prompts off external cloud APIs.
3. Guide compression and enforce safety using an in-memory `scikit-learn` 5-class prompt-segment classifier alongside a deterministic structural `ConstraintValidator` with single-retry recovery and honest fallback retention.
4. Preserve user control strictly across all supported AI websites (`chatgpt.com`, `gemini.google.com`, `claude.ai`) through read-only DOM extraction and manual copy-paste workflows with zero automatic prompt submission.

## 3.3 Technologies and Development Tools

| Layer / Role | Selected Technology / Tool | Version / Spec Verified in Project |
|---|---|---|
| **Web Client UI** | HTML5, CSS3, Vanilla JS | Responsive side-by-side comparison workspace (`frontend/index.html`, `styles.css`, `app.js`) |
| **Browser Extension** | Chrome Extension Manifest V3 | `manifest_version: 3`, `sidePanel` permission only (no `storage` permission), scoped `host_permissions` (`chatgpt.com`, `gemini.google.com`, `claude.ai`, `127.0.0.1:18001`) |
| **Backend Web Framework** | FastAPI + Uvicorn (ASGI) | `fastapi>=0.115.0`, `uvicorn[standard]>=0.30.0` |
| **Schema Validation** | Pydantic v2 | `pydantic>=2.7.0` (`PromptAnalyzeRequest`, `PromptOptimizeRequest`, `AnalyzeResponse`, `OptimizeResponse`, `HealthResponse`, `TokenMetrics`) |
| **Async HTTP Client** | HTTPX | `httpx>=0.27.0` (SSE streaming client to LM Studio; FastAPI `TestClient` transport) |
| **Token Counting** | `tiktoken` (`cl100k_base`) | `tiktoken>=0.7.0` with offline BPE rank cache (`backend/data/`) |
| **ML Classification** | `scikit-learn` | `scikit-learn>=1.5.0` (`TfidfVectorizer` 1–2 ngrams + balanced `LogisticRegression`) |
| **Local LLM Server** | LM Studio (`OpenAI-compatible`) | `gemma-4-e4b-it-qat` (`arch: gemma4`, `Q4_0`, `loaded_context_length: 8192`) |
| **Client-Side Persistence** | Volatile In-Memory State Only | Verified source scan shows zero `chrome.storage`, `localStorage`, `sessionStorage`, `IndexedDB`, or cookie usage; only user-initiated clipboard writes (`navigator.clipboard.writeText` / `document.execCommand('copy')`) occur |
| **Testing & QA Tools** | Python `unittest` & Node.js | `62` backend/ML/validator tests (`backend/test_api.py`, `backend/test_comparison_scenarios.py`), Node syntax checks (`node --check`), `4` extension/frontend suites (`extension/tests/*.test.js`) |
| **Version Control** | Git & GitHub | Local Git repository on branch `master` tracking `origin/master` (`vishw-byte/AI-Context-Window-Manager`) |

## 3.4 Architecture and Deployment Environment

### Actual Runtime Architecture
The system operates without a central database using four local tiers connected over browser runtime messaging and loopback HTTP *(detailed further in section 9)*:

1. **AI Website Layer (Optional Browser Source):** Active tabs on `https://chatgpt.com/`, `https://gemini.google.com/`, and `https://claude.ai/` host isolated read-only content adapters (`chatgpt-adapter.js`, `gemini-adapter.js`, `claude-adapter.js`) that inspect the visible composer only when requested.
2. **Client Interfaces:**
   - **Extension Side Panel (`extension/sidepanel.html`, `sidepanel.js`):** Receives extracted or directly typed prompts, calls `BackendApiClient` (`extension/shared/api-client.js`), displays exact token deltas and `ml_analysis.fallback_reason`, holds state strictly in volatile JavaScript runtime memory, and writes to the clipboard only when the user clicks **Copy Optimized Prompt**.
   - **Web Frontend (`frontend/index.html`, `app.js`):** Provides a standalone comparison dashboard with budget simulation presets (`2K`–`32K` tokens), debounced `/api/analyze` counters, ML segment breakdown cards, volatile runtime state, and an offline preview fallback.
3. **FastAPI Application Tier (`backend/main.py`):** Exposes `/api/health`, `/api/analyze`, `/api/optimize`, and `/api/ml/metrics` on `http://127.0.0.1:18001` (with `CORSMiddleware` scoped to `localhost` / `127.0.0.1` origins, `allow_credentials=False`).
4. **Local Inference Engine (LM Studio):** Runs independently at `http://127.0.0.1:1234/v1`, executing `gemma-4-e4b-it-qat` locally to compress prompts when requested.

### Environment Variables Configured
Configuration keys defined for local runtime (with actual values kept untracked in `backend/.env`):
- `LMSTUDIO_BASE_URL`, `LMSTUDIO_MODEL`, `LMSTUDIO_TIMEOUT`, `LMSTUDIO_READ_TIMEOUT`
- `OLLAMA_HOST`, `OLLAMA_MODEL` *(legacy aliases)*
- `DEFAULT_CONTEXT_BUDGET`, `BACKEND_HOST`, `BACKEND_PORT`

## 3.5 Hardware and Software Requirements

### Verified Development Environment (Directly Observed)
All development, automated tests, and live LM Studio benchmarks in this repository were verified on the following workstation environment:

| Component | Verified Specification |
|---|---|
| **Operating System** | Microsoft Windows 11 Home Single Language (`10.0.26300`, 64-bit) |
| **Processor** | Intel Core 5 210H (`12` logical processors) |
| **System Memory (RAM)** | `15.65 GB` (~`16 GB` RAM) |
| **Graphics** | Intel Graphics (integrated GPU; local inference runs at ~5–7 tok/s) |
| **Python Runtime** | Python `3.13.16` (`backend/venv/`) |
| **Node.js Runtime** | Node.js `v24.14.1` |
| **LM Studio Model** | `gemma-4-e4b-it-qat` (`Q4_0`, `loaded_context_length: 8192`) at `http://127.0.0.1:1234/v1` |
| **Supported Target Browsers** | Chromium Manifest V3 browsers with Side Panel API (**Microsoft Edge** manually verified for Phases 1–2 UI loading; **Google Chrome** target-compatible via MV3) |

### Estimated Minimum & Recommended Requirements (Not Independently Benchmarked)
- **Estimated Minimum Hardware:** Dual/Quad-core x86_64 processor, **8 GB RAM** *(estimated floor; may experience slower `gemma-4-e4b-it-qat` inference or memory pressure)*, and **~4–6 GB free disk space** *(estimated for LM Studio Desktop, `Q4_0` model weights, Python `venv`, and source tree)*.
- **Estimated Recommended Hardware:** Multi-core modern CPU with **16 GB+ RAM** (matching the verified host) and a dedicated GPU with VRAM offloading for faster large-prompt throughput.
- **Potential Compatible OS Platforms (Untested):** While Python, FastAPI, LM Studio, and Chromium MV3 extensions are cross-platform by design, **macOS and Linux have not been tested** in this project; Windows 11 (64-bit) is the only verified host operating system.

### End-User Software Prerequisites
- Local FastAPI backend running on `http://127.0.0.1:18001` and LM Studio running on `http://127.0.0.1:1234` with `gemma-4-e4b-it-qat` loaded.
- Unpacked `extension/` loaded in Chromium Developer Mode (`edge://extensions/` or `chrome://extensions/`), or browser access to the local Web Dashboard (`http://127.0.0.1:5500/index.html`).
- Internet connectivity is required only when loading external AI chat websites (`chatgpt.com`, `gemini.google.com`, `claude.ai`); standalone direct prompt analysis and local optimization work offline.

## 3.6 Repository Information

| Attribute | Details |
|---|---|
| **GitHub URL** | `https://github.com/vishw-byte/AI-Context-Window-Manager` |
| **Local Workspace Path** | `C:\AI context Manager` |
| **Verified Active Branch** | `master` (tracking `origin/master`; kept unchanged during documentation work) |
| **Top-Level Folders** | `backend/` (FastAPI, ML, services, schemas, tests), `frontend/` (Web Dashboard), `extension/` (MV3 Browser Extension & suites), `docs/` (Capstone Chapters `01`–`14`, `diagrams/`, `screens/`) |
| **Security & Repo Hygiene** | `.gitignore` excludes `backend/venv/`, `__pycache__/`, `.env`, `.env.local`, IDE folders, and `backend/data/`; `.env.example` documents non-secret defaults |
