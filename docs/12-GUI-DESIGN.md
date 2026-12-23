# 12. GUI Design

## 12.1 Introduction to GUI Design

Graphical User Interface (GUI) design translates backend processing capabilities into predictable, legible, and low-friction visual workflows. For **AI Context Window Manager**, interface clarity is especially critical because users must inspect token measurements, verify that technical constraints survive automated prompt rewriting, and recognize immediately when local inference is unavailable or when the system safely reverts to the original prompt.

Usability and accessibility guide the presentation layer across four practical goals:
- **Immediate Visibility of System State:** Dedicated status badges communicate FastAPI connectivity, LM Studio readiness, active website platform detection, and tokenizer mode (`tiktoken cl100k_base` vs. fallback estimate) before users initiate optimization.
- **Human-in-the-Loop Control:** Neither interface alters external AI chat tabs without explicit user action. Prompt reading occurs solely on button click, and optimized output is delivered via manual clipboard copy rather than automatic insertion or submission.
- **Lightweight Accessibility & Responsive Layout:** Interfaces apply semantic landmarks (`<header>`, `<main>`, `<aside>`, `<section>`), `.sr-only` labels (`frontend/styles.css`), `aria-live` status regions, `role="progressbar"` meter attributes (`aria-valuenow`, `aria-valuemin`, `aria-valuemax`), and CSS grid breakpoints across desktop, tablet, and narrow Chromium Side Panel viewports (`@media (max-width: 340px)`).
- **Dual-Surface Architecture:** Users interact through two zero-build Vanilla HTML5/CSS3/ES6+ JavaScript surfaces backed by one local FastAPI server (`http://127.0.0.1:18001`):
  1. **Web Frontend Dashboard (`frontend/`):** Full-width comparison and context-budget benchmarking workspace (`index.html`, `styles.css`, `app.js`).
  2. **Manifest V3 Browser Extension Side Panel (`extension/`):** Compact companion panel (`sidepanel.html`, `sidepanel.css`, `sidepanel.js`, `shared/api-client.js`) operating alongside **ChatGPT**, **Google Gemini**, and **Claude** tabs.

---

## 12.2 Web Dashboard Interface

The Web Dashboard (`frontend/index.html`, `styles.css`, `app.js`) provides a standalone workspace accessible in any modern browser (commonly served at `http://127.0.0.1:5500/index.html`).

- **Sticky Application Header & Status Pills:** Displays the **AI Context Window Manager** brand mark alongside `#backendStatusBadge` (`Mode: FastAPI Connected` or `Preview Demo`) and `#ollamaStatusBadge` (`LM Studio: Online (gemma-4-e4b-it-qat)`, `LM Studio Offline`, or `LM Studio (Standby)`).
- **Mode Notice & Sample Loader Banner (`#demoBanner`):** Indicates `LIVE BACKEND ACTIVE`, `AI ENGINE OFFLINE`, or `PHASE 1 UI PREVIEW`, paired with quick-load buttons **Load Verbose Sample** (`#loadSampleVerboseBtn`) and **Load Technical Sample** (`#loadSampleTechBtn`).
- **Context Budget Configuration Bar (`.budget-card`):** Provides preset chips (`2K (2,048)`, `4K (4,096)` active by default, `8K (8,192)`, `16K (16,384)`, `32K (32,768)`) and a numeric `#customBudgetInput` (`min="512"`, `max="2000000"`, `step="512"`, HTML prototype note clarifying external platform limits are untouched).
- **Dual-Pane Workspace (`.workspace-grid`):**
  - **Step 1 — Original Prompt (`Section A`):** Editable `#originalPromptInput` (`textarea`), `#clearBtn`, live counters (`Characters`, `Words`, `Est. Tokens`), `#analyzeBtn`, and primary `#optimizeBtn` (`Ctrl+Enter` / `Cmd+Enter` shortcut supported).
  - **Step 2 — Optimized Prompt (`Section C`):** Read-only `#optimizedPromptOutput` (`textarea`), `#sourceIndicatorBadge` (`Intent-Preserving`, `Live LM Studio (...)`, `Original Retained (...)`, or `Preview Simulation (Demo)`), `#loadingOverlay` spinner, output counters, `#regenerateBtn`, and `#copyBtn` (**Copy Optimized Prompt**).
- **Metrics Row (`.metrics-grid`):**
  - **Original Prompt Analysis (`Section B`):** Displays `#tokenizerInfoBadge`, `#detailCharCount`, `#detailWordCount`, `#detailTokenCount`, `#tokenMethodLabel`, and the **Context Budget Gauge** (`#budgetProgressFill` transitioning blue-teal `<= 70%`, amber `> 70%`, red `> 90%`).
  - **Step 3 — Before-and-After Comparison (`Section D`):** Side-by-side `#compBeforePrompt` / `#compAfterPrompt` panes, `#compProviderPill`, a 6-tile numerical stats grid (`Original Words`, `Optimized Words`, `Original Tokens`, `Optimized Tokens`, `Tokens Saved`, `Reduction` to `.toFixed(2)%`), horizontal `#barOriginal` / `#barOptimized` footprint bars, and `#comparisonSummaryText`.
- **ML Segment Analysis Card (`#mlCard`, `Section E`):** Hidden during initial load and Demo Mode; appears after live `/api/optimize` responses containing `ml_analysis`, showing `#mlModelBadge` (`Test Acc: 88.0%`), **Redundancies Identified**, **Constraints Preserved**, **Validation** status (`Mandatory Checks Passed` or `Violated (Original Retained)`), and color-coded escaped segment cards (`Redundant / Filler`, `Essential Task`, `Constraint`, `Context`).
- **Toast & Error Feedback (`#toast`):** Fixed bottom-right alert (`role="alert"`) communicating validation warnings, backend connection errors, fallback retention reasons, and clipboard copy confirmation.

---

## 12.3 Browser Extension Interface

The Manifest V3 Browser Extension (`extension/sidepanel.html`, `sidepanel.css`, `sidepanel.js`) delivers a compact vertical Side Panel configured with `openPanelOnActionClick: true` (`background.js`), supporting automatic light and dark themes via `@media (prefers-color-scheme: dark)` without external font CDN links.

- **Compact Header & Status Bar:** Features the extension title, `#refreshStatusBtn` reload icon, `#platformBadge` (`Detecting website...`, `ChatGPT`, `Gemini`, `Claude`, or `Unsupported Website`), and `#backendBadge` (`Checking...`, `Connected`, `LM Studio Offline`, or `Disconnected`).
- **Contextual Banners & Workflow Notice:** Conditionally reveals `#loadingBanner` (spinner), dismissible `#errorBanner`, dismissible `#successBanner`, and `#placeholderNoticeText` guiding users to refresh pre-existing AI tabs once if adapters are unattached or type directly on unsupported pages.
- **Before — Original Prompt Card:** Contains `#clearPromptBtn`, `#originalTokenBadge`, `#currentPromptInput` (`textarea` accepting direct edits or extracted text), `#currentPromptMeta`, **Read Prompt** (`#readPromptBtn`), and **Optimize Prompt** (`#optimizeBtn`).
- **After — Optimized Prompt & Comparison Card:** Displays `#optimizedTokenBadge`, read-only `#optimizedPromptOutput`, a 4-cell `.metrics-strip` (`Original`, `Optimized`, `Tokens Saved`, `Reduction` at `.toFixed(2)%`), `#comparisonSummary` (displaying `ml_analysis.fallback_reason` when retained), helper note `"Manual paste keeps you in full control"`, and **Copy Optimized Prompt** (`#copyBtn`).
- **Supported Platforms & Strict Human Control:** Supports **ChatGPT** (`https://chatgpt.com/*`), **Google Gemini** (`https://gemini.google.com/*`), and **Claude** (`https://claude.ai/*`) via isolated content scripts (`chatgpt-adapter.js`, `gemini-adapter.js`, `claude-adapter.js`). Prompt reading happens **only** when the user clicks **Read Prompt** (`READ_PROMPT`), and the extension never auto-pastes into page composers or clicks website Submit buttons.

---

## 12.4 UI Components and Controls

Every interactive and informational element below was verified in `frontend/index.html`, `frontend/app.js`, `extension/sidepanel.html`, and `extension/sidepanel.js`:

| Component | Location | Purpose | User Interaction | Behaviour |
|---|---|---|---|---|
| `#originalPromptInput` / `#currentPromptInput` | Dashboard (Sec. A) / Side Panel | Enter or review prompt text | Type, paste, edit, or `Ctrl/Cmd+Enter` (Dashboard) | Triggers immediate char/word counts, resets stale output, and debounces `POST /api/analyze` (`300ms` / `350ms`) |
| `#loadSampleVerboseBtn`, `#loadSampleTechBtn` | Dashboard Banner | Load presentation prompt samples | Click | Populates `#originalPromptInput` with built-in verbose or security JSON sample and runs `/api/analyze` |
| `.btn-chip` (`2K`–`32K`) & `#customBudgetInput` | Dashboard Budget Card | Configure context window simulation | Click preset or type number (`512`–`2,000,000` input) | Updates `state.currentBudget`, toggles `.active` chip styling, and refreshes `#budgetProgressFill` |
| `#readPromptBtn` (**Read Prompt**) | Side Panel | Extract active composer text from AI tab | Click | Enabled only on ChatGPT/Gemini/Claude tabs; sends `READ_PROMPT` via `background.js` and runs `/api/analyze` |
| `#analyzeBtn` (**Analyze Prompt**) | Dashboard (Sec. A) | Manually trigger token counting | Click | Calls `POST /api/analyze` and displays toast with exact `tiktoken` token count and tokenizer label |
| `#optimizeBtn` (**Optimize Prompt**) / `#regenerateBtn` | Dashboard & Side Panel | Run local prompt optimization | Click | Locks buttons/loading indicator; calls `POST /api/optimize` (`260s` timeout in `BackendApiClient`) or Demo simulation if Dashboard offline |
| `#clearBtn` / `#clearPromptBtn` | Dashboard & Side Panel | Clear prompt input and comparison | Click | Clears prompt text, cancels pending debounce timers (`analyzeSeq` / `analyzeRequestSeq`), zeroes counters |
| `#optimizedPromptOutput` | Dashboard & Side Panel | Display compressed or retained prompt | Read-only scroll / select | Populated solely from backend `optimized_prompt` (or Demo simulation in offline Dashboard); never editable |
| `#copyBtn` (**Copy Optimized Prompt**) | Dashboard & Side Panel | Copy result for manual pasting | Click | Calls `navigator.clipboard.writeText()` with `document.execCommand('copy')` fallback; shows `"Copied!"` / `"Copied to Clipboard!"` for `2,000ms` |
| `#backendStatusBadge`, `#ollamaStatusBadge`, `#platformBadge`, `#backendBadge` | Headers (Dashboard / Side Panel) | Show server, model, and tab platform state | Passive / `#refreshStatusBtn` click | Reflect live `GET /api/health` and `chrome.tabs` platform status (`Connected`, `LM Studio Offline`, `Disconnected`, `ChatGPT`/`Gemini`/`Claude`) |
| `#budgetProgressFill` & `#mlCard` | Dashboard (Sec. B & E) | Visualize budget load and ML segments | Passive inspection | Colors bar blue-teal/amber/red by percentage; renders `escapeHtml()`-sanitized ML segment cards on live optimize |
| `.metrics-strip`, `.comparison-stats`, `#comparisonSummaryText` | Dashboard (Sec. D) & Side Panel | Compare before/after tokens & savings | Passive inspection | Displays signed `tokens_saved`, `.toFixed(2)%` reduction, and `ml_analysis.fallback_reason` on fallback |
| `#loadingOverlay`, `#loadingBanner`, `#errorBanner`, `#successBanner`, `#toast` | Dashboard & Side Panel | Feedback during async operations & errors | Wait or click dismiss (`×`) | Displays spinner during requests; always resets loading state in `finally` on error/timeout |

---

## 12.5 User Interaction and Navigation Flow

The user journey across both clients follows an eight-step human-in-the-loop flow:

1. **Open Client Interface:** Open `frontend/index.html` (`http://127.0.0.1:5500/index.html`) or click the extension toolbar icon to open `sidepanel.html`. Both run `GET /api/health` against `127.0.0.1:18001`; the extension also inspects the active tab URL via `chrome.tabs`.
2. **Provide Prompt:** Type or paste text directly (or click **Load Verbose/Technical Sample** on the Dashboard; or click **Read Prompt** in the Side Panel on ChatGPT, Gemini, or Claude).
3. **Analyze Token Footprint:** Debounced input (`300ms` Dashboard / `350ms` Side Panel) or clicking **Analyze Prompt** calls `POST /api/analyze`, updating exact `tiktoken (cl100k_base)` counts and tokenizer badges.
4. **Configure Context Budget *(Web Dashboard Only)*:** Click `2K`–`32K` chips or enter a custom budget in `#customBudgetInput` to inspect budget utilization (`#budgetPercentageLabel` and `#budgetProgressFill`).
5. **Start Optimization:** Click **Optimize Prompt** (or press `Ctrl/Cmd+Enter` on the Dashboard). Loading indicators activate while `POST /api/optimize` executes local ML classification, LM Studio inference, and `ConstraintValidator`.
6. **Review Output & Fallback Status:** Inspect the rewritten text in `#optimizedPromptOutput`, noting whether `Live LM Studio` succeeded or `Original Retained` (`is_fallback`) triggered with an explicit `fallback_reason`.
7. **Compare Token Metrics:** Inspect original vs. optimized token counts, `+tokens_saved`, `.toFixed(2)%` reduction, visual bars (Dashboard), and per-segment ML classification pills (Dashboard `#mlCard`).
8. **Manually Copy Prompt:** Click **Copy Optimized Prompt** to place text on the system clipboard, then switch to ChatGPT, Gemini, or Claude and paste (`Ctrl+V`) manually.

### Key Workflow Differences: Web Dashboard vs. Browser Extension
- **Prompt Source:** Only the Extension can extract live composer drafts from ChatGPT, Gemini, and Claude via **Read Prompt**; only the Web Dashboard includes sample prompt buttons.
- **Visual Depth vs. Compactness:** The Web Dashboard provides context budget presets (`2K`–`32K`), visual token footprint bars, a 6-card stats grid, and `#mlCard` segment badges; the Side Panel compresses feedback into a vertical `4`-cell metric strip (`<= 340px` wraps to `2×2`) suited for side-by-side browsing.
- **Offline Simulation Fallback:** When `127.0.0.1:18001` is unreachable at initial load, the Web Dashboard activates **Interactive Demo Mode** (`simulateOptimization`); the Extension disables **Optimize Prompt** (`!state.backendOnline`) rather than simulating optimizations.

---

## 12.6 UI Validation and Error States

All error states preserve the user's current prompt input (`#originalPromptInput` / `#currentPromptInput`) untouched and reset loading indicators in `finally` blocks:

| UI Condition / State | Trigger | Verified UI Behavior & Exact Feedback |
|---|---|---|
| **Empty Prompt** | Blank or whitespace-only input | **Clear**, **Analyze**, and **Optimize** buttons remain `disabled`; submitting via code/shortcut triggers `"Please enter a prompt before optimizing."` (Dashboard) or `"Enter a prompt or read one from ChatGPT, Gemini, or Claude before optimizing."` (Side Panel). |
| **Invalid Input (`422`)** | `> 100,000` chars or invalid budget (`256..2,000,000` API / `BackendApiClient`) | `BackendApiClient` throws `ApiClientError` (`VALIDATION_ERROR`, `422`), e.g. `"Prompt exceeds the 100,000 character limit."`; Dashboard surfaces HTTP `422` `errData.message` toast. |
| **Backend Offline** | `http://127.0.0.1:18001` unreachable | Dashboard enters **Preview Demo** on load (`"Backend offline. Using client-side simulation."`) or shows `"Backend connection failed..."` toast on live submit, and shows `"—"` (`"Backend offline (exact tiktoken unavailable)"`) on `/api/analyze` failure. Extension sets `#backendBadge` to `Disconnected` and disables **Optimize Prompt**. |
| **LM Studio Unavailable / Unloaded (`503` / `404`)** | LM Studio stopped on `:1234` or `gemma-4-e4b-it-qat` not loaded | Dashboard shows `AI ENGINE OFFLINE` (`"LM Studio Offline: Start LM Studio on port 1234..."`); Extension sets `#backendBadge` to `LM Studio Offline` (`Analyze` still works; `Optimize` surfaces `503`/`404` guidance). |
| **Unsupported Website** | Extension open on non-AI URL (`example.com`, `/auth/`, `/share/`) | `#platformBadge` shows `Unsupported Website`; **Read Prompt** is disabled; `#placeholderNoticeText` notes user can still type/paste directly below. |
| **Optimization In Progress** | `POST /api/optimize` in flight | Dashboard displays `#loadingOverlay`; Side Panel disables buttons, sets `#optimizeBtnText` to `"Optimizing..."`, displays `"Optimizing large prompt via ... (local inference may take 1–3 min)..."` when `>= 1,500` chars, and `BackendApiClient._optimizeInFlight` blocks duplicate requests (`DUPLICATE_REQUEST`). |
| **Optimization Failure / Timeout (`502` / `500` / `260s`)** | `LMStudioServiceError`, timeout, or `500` | Resets spinners in `finally`; displays `ApiClientError` recommendation or generic HTTP `500` message without raw stack traces or HTML leakage (`api-client.js` shields non-JSON `>= 500` responses). |
| **Original Prompt Fallback** | `data.is_fallback === true` | Dashboard shows `Fallback: Retained` pill and `Original prompt retained (...): ${fallbackReason}`; Side Panel displays `Original prompt retained (${model_used}): ${mlFallbackReason}` in `#comparisonSummary` with `0` saved (`0.00%`). |
| **Clipboard Permission Failure** | `navigator.clipboard.writeText` & `execCommand('copy')` both blocked | Dashboard shows `"Could not access clipboard. Please copy manually."`; Side Panel shows `"Clipboard access was denied. Please select and copy the optimized prompt manually."`. |

---

## 12.7 GUI Design Principles

- **Simplicity & Visual Hierarchy:** Both interfaces group actions strictly around a three-step linear mental model (**Before -> Optimize -> After/Compare**), avoiding nested menus, configuration modals, or account chrome.
- **Cross-Surface Consistency:** Shared color semantics (`#2563eb` primary blue, `#0d9488` teal optimization accent, `#16a34a` green savings, `#d97706` amber warning/fallback, `#dc2626` red error), `.toFixed(2)%` reduction precision, and `Before`/`After` badges create uniform interpretation across `frontend/` and `extension/`.
- **Code & Prompt Readability:** Textareas and comparison panes use monospace font stacks (`JetBrains Mono` / `Cascadia Code` / `Consolas`) with `spellcheck="false"` so code identifiers, formulas, and JSON schemas do not get red spellcheck underlines.
- **Clear Status Feedback:** Debounced `"..."` / `"Counting tokens..."` placeholders, spinner overlays, and `2,000ms` button confirmation (`Copied!`) inform the user of every state transition.
- **User Control & Privacy-Conscious Interactions:** Read-only extraction only on click, manual clipboard copy only, zero browser storage (`chrome.storage`, `localStorage`, `cookies`), and zero external CDN font calls inside `extension/sidepanel.html`.
- **Verified Responsive & Accessibility Support:** `frontend/styles.css` collapses two-column workspaces and metrics grids below `900px` and `768px`, and reflows `.comparison-stats` from `6` to `3` (`<= 960px`) and `2` (`<= 580px`) columns. `extension/sidepanel.css` adapts automatically to OS dark mode (`prefers-color-scheme: dark`) and wraps `.metrics-strip` to `2×2` below `340px`. Both HTML files provide `aria-label`, `aria-live`, and `role="status"`/`"alert"`/`"progressbar"` attributes where implemented.

---

## 12.8 Screenshots and Visual Documentation

All screenshots below were captured directly from the running `frontend/` and `extension/` codebases inside Microsoft Edge (`127.0.0.1:5500` and unpacked MV3 `sidepanel.html` against FastAPI `127.0.0.1:18001`).

### Web Dashboard (`frontend/index.html`)

![Web Dashboard connected to FastAPI backend with LM Studio offline](screens/web-dashboard.png)

*Figure 12.1: Live Web Frontend Dashboard (`127.0.0.1:5500/index.html`) connected to FastAPI (`127.0.0.1:18001`), showing `Mode: FastAPI Connected`, `LM Studio: LM Studio Offline`, context budget presets (`2K`–`32K`, `4096` selected), dual prompt panes, and analysis/comparison cards.*

![Web Dashboard displaying live tiktoken cl100k_base token analysis](screens/prompt-analysis.png)

*Figure 12.2: Live Token Analysis state after clicking **Load Verbose Sample** (`743` characters, `119` words). FastAPI `POST /api/analyze` returned exact `140` tokens (`tiktoken (cl100k_base)`) and `3.42%` (`140 / 4,096 tokens`) Context Budget Utilization.*

![Web Dashboard displaying Interactive Demo Mode optimization comparison](screens/optimization-result.png)

*Figure 12.3: Before-and-After Comparison state captured in **Interactive Demo Mode** (`PHASE 1 UI PREVIEW`, FastAPI offline on load) after clicking **Optimize Prompt** on the verbose sample (`743` chars / `119` words compressed to `265` chars / `36` words via client-side preview simulation, displaying `0 tokens (est.)` honestly rather than fabricating offline BPE counts). Note: Live LM Studio optimization and the Section E ML Segment Analysis card (`#mlCard`) require LM Studio running locally on port `1234` with `gemma-4-e4b-it-qat` loaded, which was offline during capture.*

### Browser Extension Side Panel (`extension/sidepanel.html`)

![Manifest V3 Browser Extension Side Panel initial state](screens/browser-extension.png)

*Figure 12.4: Genuine Manifest V3 Extension Side Panel (`extension/sidepanel.html`) rendered at `430×820` in Microsoft Edge during startup status detection (`Platform: Detecting website...`, `Backend: Checking...`, before/after cards, and manual clipboard footer `"Manual paste keeps you in full control"`).*

![Manifest V3 Browser Extension Side Panel with live backend token analysis](screens/browser-extension-prompt.png)

*Figure 12.5: Browser Extension Side Panel connected to live FastAPI (`127.0.0.1:18001`, showing `Backend: LM Studio Offline`) after entering a direct prompt (`128` chars) and receiving live `POST /api/analyze` telemetry (`25 tokens`, `tiktoken (cl100k_base)`).*

> **Unavailable Runtime States During Capture:** Because LM Studio (`127.0.0.1:1234/v1`) and live authenticated ChatGPT/Gemini/Claude tabs were not active during this automated capture pass, live Gemma optimization results (`browser-extension-result.png` and live `#mlCard` output) were not fabricated; those interactive flows remain covered under the pending manual Microsoft Edge verification checklist (`M-01`–`M-08`, `PHASE8_E2E_TEST_REPORT.md`).
