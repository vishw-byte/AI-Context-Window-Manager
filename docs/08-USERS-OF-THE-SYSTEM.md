# 8. Users of the System

## 8.1 Operational User Model and Contexts

Unlike multi-tenant web marketplaces or enterprise portals that divide access across **Guest**, **Customer**, **Seller**, and **Admin** accounts, **AI Context Window Manager** is engineered as a **single-human-actor local productivity system** (see `section 1.3`). Inspection of `backend/main.py`, `frontend/`, `extension/`, and `DATABASE_DATA_DICTIONARY.md` confirms that **zero user accounts, login credentials, password hashes, JWT/session tokens, or role-based permission tables exist**.

Rather than inventing unimplemented roles, user interactions are modeled accurately around **one primary human actor (`Developer / Technical End-User`)** operating across **three distinct operational contexts**:

| Operational Context | Who Performs It | Primary Interface(s) | Core Goal |
|---|---|---|---|
| **1. Web Dashboard User** *(Live Connected or Offline Demo Mode)* | Developer, student, student/faculty evaluator, or prompt author | Standalone Web Dashboard (`frontend/index.html`, `styles.css`, `app.js` at optional `http://127.0.0.1:5500/index.html`) | Benchmark prompt token footprints against `2K`–`32K` / custom context budgets, compare before-and-after text, inspect ML segment cards, and test sample prompts. |
| **2. Browser Extension User** *(Supported AI Tab or Unsupported Tab)* | Active ChatGPT, Google Gemini, or Claude practitioner | Chromium Manifest V3 Side Panel (`extension/sidepanel.html`, `sidepanel.js`) alongside active browser tabs | Extract draft prompts safely from supported composers (or type directly on unsupported tabs), run local optimization via FastAPI (`127.0.0.1:18001`), inspect savings/fallback feedback, and copy prompts manually back into chat. |
| **3. Local Runtime Maintainer / Evaluator** | Developer or technical reviewer setting up and verifying the stack | Workstation PowerShell CLI, `backend/.env`, Uvicorn (`--port 18001`), LM Studio Desktop (`127.0.0.1:1234/v1`), DevTools consoles | Configure and launch local FastAPI + LM Studio (`gemma-4-e4b-it-qat`), populate offline `tiktoken` cache if needed, run `62` Python & `4` JS automated test suites, inspect `/api/ml/metrics`, and maintain DOM adapters if vendor UIs change. |

> **Authentication Policy Note:** No registration screen, user profile, or administrator approval workflow exists because all processing executes locally on the user's own workstation loopback (`127.0.0.1`) with zero shared database state (`section 11`).

---

## 8.2 Permissions and Capabilities Matrix

The matrix below documents which actions are available—and intentionally restricted—across the three operational user contexts and key page states:

| Action / System Capability | Web Dashboard User (Live Backend) | Web Dashboard User (Offline Demo) | Extension User (Supported AI Tab) | Extension User (Unsupported Tab) | Local Runtime Maintainer / Evaluator |
|---|:---:|:---:|:---:|:---:|:---:|
| Enter / edit prompt directly in workspace | ✔ | ✔ | ✔ | ✔ | ✔ |
| Configure prototype context budget (`2K`–`32K` / custom) | ✔ | ✔ | | | ✔ |
| Load built-in sample prompts (`Verbose` / `Technical`) | ✔ | ✔ | | | ✔ |
| Compute exact `tiktoken` (`cl100k_base`) token count (`/api/analyze`) | ✔ | | ✔ | ✔ | ✔ |
| Simulate client-side heuristic token count (`~4 chars/tok`) | | ✔ | | | ✔ |
| Trigger **Read Prompt** on active composer (`ChatGPT` / `Gemini` / `Claude`) | | | ✔ | | ✔ |
| Optimize prompt via local LM Studio `gemma-4-e4b-it-qat` (`/api/optimize`) | ✔ | | ✔ | ✔ | ✔ |
| View before/after metrics, `tokens_saved`, and `fallback_reason` | ✔ | ✔ *(Preview)* | ✔ | ✔ | ✔ |
| View per-segment ML classification cards & test accuracy | ✔ | | | | ✔ |
| Copy optimized prompt manually to system clipboard | ✔ | ✔ | ✔ | ✔ | ✔ |
| Configure `.env`, start Uvicorn (`18001`), load LM Studio (`1234`) | | | | | ✔ |
| Query `/api/ml/metrics`, `/docs` Swagger UI & run test suites | | | | | ✔ |
| **Auto-paste or auto-submit prompt into external AI website** | **✗** *(Prohibited)* | **✗** | **✗** | **✗** | **✗** |
| **Access prior chat history, user accounts, or saved prompt DB** | **✗** *(None)* | **✗** | **✗** | **✗** | **✗** |

---

## 8.3 User Characteristics and Typical Usage Patterns

| User Context | Expected Technical Skill Level | Hardware / Environment Prerequisites | Typical Usage Pattern |
|---|---|---|---|
| **Web Dashboard User** | **Basic to Moderate:** Comfortable opening local web URLs, pasting/editing prompts, interpreting token counts, and using clipboard copy-paste. | Modern desktop web browser (Chrome, Edge, Firefox, etc.); no extension installation needed. Works offline in Preview Demo Mode if FastAPI is unreachable at load. | Short interactive evaluation and prompt-tuning sessions; comparing how polite framing vs. concise imperatives impact `2K`–`32K` token budgets. |
| **Browser Extension User** | **Basic to Moderate:** Familiar with Chromium Extension Side Panels, authenticated web sessions on `chatgpt.com` / `gemini.google.com` / `claude.ai`, and manual copy-paste. | Google Chrome or Microsoft Edge with unpacked `extension/` loaded in Developer Mode (`section 3.5`), active accounts on AI websites for **Read Prompt**, and running local backend/LM Studio for live optimization. | Iterative daily authoring inside ChatGPT, Gemini, or Claude: drafting complex prompts with lists or constraints, clicking **Read Prompt**, checking tokens/savings, and manually pasting optimized text back. |
| **Local Runtime Maintainer / Evaluator** | **Moderate to Technical:** Comfortable using Windows PowerShell, Python virtual environments (`venv`), Uvicorn CLI flags (`--port 18001`), LM Studio Server controls, Git, and automated test runners (`unittest`, `node`). | Workstation matching Section `3.5` requirements (`Windows 11` 64-bit verified; `16 GB` RAM recommended for `gemma-4-e4b-it-qat`), Python `3.13.16`, Node.js `v24.14.1`, and LM Studio Desktop. | Starting local backend + model services cleanly, running `62` Python & `4` Node automated suites, restarting Uvicorn after code edits, executing manual Edge tests (`M-01`–`M-08`), and maintaining DOM selectors. |

---

## 8.4 How Users Access and Interact with the System

Users access the system through two browser client interfaces backed by one local REST service (`see section 12` for complete screen layouts, empty/loading/error states, and UI walkthroughs):

1. **Accessing via Web Frontend Dashboard (`frontend/`):**
   - Maintained or served locally (`python -m http.server 5500 --directory frontend`) and opened in any browser at `http://127.0.0.1:5500/index.html`.
   - At load, `app.js` pings `http://127.0.0.1:18001/api/health`; if both FastAPI and LM Studio are active, live BPE tokenization and local Gemma optimization unlock immediately. If offline at page load, the user receives Preview Demo Mode clearly marked with a status banner rather than silently failing.

2. **Accessing via Chromium Browser Extension (`extension/`):**
   - Loaded unpacked from `C:\AI context Manager\extension` in Microsoft Edge (`edge://extensions/`) or Google Chrome (`chrome://extensions/`).
   - Clicking the toolbar icon opens the unified Side Panel (`openPanelOnActionClick: true`). On `chatgpt.com`, `gemini.google.com`, or `claude.ai`, users either click **Read Prompt** to extract their draft composer text safely or type directly into the Side Panel box, then click **Optimize Prompt** and **Copy Optimized Prompt**. *(Pre-existing open AI tabs must be refreshed once after reloading the unpacked extension because `chrome.scripting` is intentionally excluded.)*

3. **Maintaining Runtime Operations (`Local Maintainer / Evaluator`):**
   - Starts LM Studio with `gemma-4-e4b-it-qat` on `http://127.0.0.1:1234/v1` and launches FastAPI explicitly on port `18001` (`uvicorn main:app --reload --host 127.0.0.1 --port 18001`) to match both `frontend/app.js` and `extension/shared/api-client.js` (overriding `.env` template default `BACKEND_PORT=8000`).
   - Inspects Swagger documentation (`http://127.0.0.1:18001/docs`) and `GET /api/ml/metrics` (`see section 6` and `section 13` for system evaluation metrics).
