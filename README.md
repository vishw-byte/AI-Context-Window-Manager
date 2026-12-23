# AI Context Window Manager — Prompt Optimizer MVP

> An academic prototype for analyzing, optimizing, and compressing LLM prompts to maximize context window efficiency while strictly preserving core instructions, constraints, and formats.

---

## 1. Project Overview

Large Language Models (LLMs) operate within bounded context windows (e.g., 4K, 8K, 32K, 128K tokens). Long, verbose prompts waste context space, increase inference latency, and elevate compute costs.

The **AI Context Window Manager** is an academic project designed to monitor and optimize token consumption across AI workflows. This MVP implements the core foundational module: the **Prompt Optimizer**.

### Current Prototype Scope
* **Non-destructive Prompt Compression**: Optimizes verbose prompts to reduce token count without modifying or replacing the user's original input.
* **Intent & Constraint Preservation**: Retains variables, code snippets, JSON schemas, safety guidelines, and task instructions while stripping conversational filler and preamble.
* **Fair Token Counting**: Uses the exact same tokenizer instance (`tiktoken` with `cl100k_base` BPE) to evaluate both original and compressed prompts.
* **Context Budget Simulation**: Simulates context window utilization against customizable limits (e.g., 2K, 4K, 8K, 16K, 32K).
* **Local & Private Execution**: Integrates with a local **LM Studio** instance via its OpenAI-compatible Chat Completions API without transmitting prompts to external cloud APIs.

---

## 2. Technologies Used

* **Frontend**: HTML5, Vanilla CSS3 (Custom Design System with Blue/Teal accents), Vanilla JavaScript (ES6+).
* **Backend**: Python 3.10+ (verified on 3.13.16), FastAPI, Uvicorn (ASGI), Pydantic v2 (Data validation contracts), HTTPX (Async HTTP client), `scikit-learn` (`TF-IDF` + `LogisticRegression` segment classifier).
* **Tokenizer Engine**: OpenAI `tiktoken` (`cl100k_base` BPE) with offline caching and empirical heuristic fallback.
* **AI Engine**: **LM Studio** local inference server running `gemma-4-e4b-it-qat` via OpenAI-compatible API (`/v1/chat/completions`).
* **Browser Extension**: Chromium Extension Manifest V3 (`sidePanel` API) with read-only adapters for **ChatGPT**, **Google Gemini**, and **Claude**.

---

## 3. Project Structure

```text
AI-context-Manager/
├── frontend/
│   ├── index.html              # Responsive UI with side-by-side prompt comparison
│   ├── styles.css              # Custom styling with blue/teal palette and progress meters
│   └── app.js                  # Frontend state, live counters, and backend integration
├── backend/
│   ├── main.py                 # FastAPI application, CORS, and endpoint routing
│   ├── requirements.txt        # Backend dependencies
│   ├── .env.example            # Environment configuration template
│   ├── .env                    # Local environment settings (git-ignored)
│   ├── test_api.py             # Automated unit & regression test suite (55 test methods)
│   ├── test_comparison_scenarios.py # Comparison scenario integration suite (7 test methods)
│   ├── data/
│   │   └── 9b5ad71b2ce5302211f9c61530b329a4922fc6a4 # Pre-cached BPE rank file (git-ignored)
│   ├── ml/
│   │   ├── classifier.py       # 5-class TF-IDF + LogisticRegression prompt classifier
│   │   ├── dataset.py          # 200 labeled segments (40 per class)
│   │   └── validator.py        # Structural ConstraintValidator (17 keys / 14 groups)
│   ├── schemas/
│   │   ├── __init__.py
│   │   ├── requests.py         # PromptAnalyzeRequest, PromptOptimizeRequest
│   │   └── responses.py        # TokenMetrics, AnalyzeResponse, OptimizeResponse, HealthResponse
│   └── services/
│       ├── __init__.py
│       ├── token_service.py    # Independent BPE and heuristic token counter
│       ├── lmstudio_service.py # LM Studio OpenAI-compatible API client & prompt optimizer
│       └── ollama_service.py   # Backward-compatibility alias adapter
├── extension/                  # Manifest V3 Chrome/Edge Side Panel extension & JS test suites
├── docs/                       # Capstone documentation (01–14, diagrams/, screens/)
├── README.md                   # Documentation, setup guide, and presentation notes
└── .gitignore                  # Git ignore rules for Python, venv, and cache files
```

---

## 4. Prerequisites

1. **Python 3.10+** (Tested on Python 3.13 64-bit on Windows).
2. **LM Studio** (For local AI inference).
   - Download from [https://lmstudio.ai](https://lmstudio.ai).
   - Loaded Model: `gemma-4-e4b-it-qat`.

---

## 5. Setting Up LM Studio

### Step 1: Launch LM Studio and Load the Model
1. Open LM Studio on your machine.
2. Ensure the model **`gemma-4-e4b-it-qat`** is downloaded and loaded into memory.

### Step 2: Start the Local Developer Server
1. Navigate to the **Developer** tab (the `<->` icon on the left sidebar).
2. Click **Start Server** on port **`1234`** (Default base URL: `http://127.0.0.1:1234/v1`).
3. Ensure the server status displays **Running**.

### Step 3: Verify the Local Models Endpoint
Check available models via PowerShell:
```powershell
curl http://127.0.0.1:1234/v1/models
```
Expected output includes:
```json
{
  "data": [
    {
      "id": "gemma-4-e4b-it-qat",
      "object": "model",
      "owned_by": "organization_owner"
    }
  ],
  "object": "list"
}
```

---

## 6. Backend Setup & Execution

### Step 1: Activate Virtual Environment
Open PowerShell in the project directory:
```powershell
cd "c:\AI context Manager\backend"
.\venv\Scripts\Activate.ps1
```

### Step 2: Install Dependencies
```powershell
pip install -r requirements.txt
```

### Step 3: Verify Environment Configuration
Configuration values in `backend/.env` (matching `backend/.env.example`):
```env
# LM Studio OpenAI-Compatible API Configuration
LMSTUDIO_BASE_URL=http://127.0.0.1:1234/v1
LMSTUDIO_MODEL=gemma-4-e4b-it-qat
LMSTUDIO_TIMEOUT=240.0
LMSTUDIO_READ_TIMEOUT=90.0

# Backward compatibility fallbacks
OLLAMA_HOST=http://127.0.0.1:1234/v1
OLLAMA_MODEL=gemma-4-e4b-it-qat

# Server & Budget Configuration
DEFAULT_CONTEXT_BUDGET=4096
BACKEND_HOST=127.0.0.1
BACKEND_PORT=8000
```

### Step 4: Run the Backend Server
Both `frontend/app.js` and `extension/shared/api-client.js` target port **`18001`** (overriding `.env` fallback default `BACKEND_PORT=8000`):
```powershell
uvicorn main:app --reload --host 127.0.0.1 --port 18001
```
* **API Documentation**: Open [http://127.0.0.1:18001/docs](http://127.0.0.1:18001/docs) in your browser for Swagger UI.

### Step 5: Run Automated Tests
```powershell
python -m unittest test_api test_comparison_scenarios -v
```
*(All `62` Python tests—`55` in `test_api.py` and `7` in `test_comparison_scenarios.py`—run in ~`3.3s` using isolated mocks without requiring a live LM Studio instance. Extension syntax and Node integration suites run via `node extension/tests/*.test.js`.)*

---

## 7. Running the Frontend

The frontend is built with pure web technologies and can be served with Python's built-in HTTP server:

```powershell
python -m http.server 5500 --directory "c:\AI context Manager\frontend"
```

Open **[http://127.0.0.1:5500/index.html](http://127.0.0.1:5500/index.html)** in any modern web browser.

---

## 8. REST API Endpoints

### 1. `GET /api/health`
Checks whether the FastAPI backend is operational and whether LM Studio is reachable.
* **Sample Response (LM Studio Online)**:
  ```json
  {
    "status": "healthy",
    "backend": "online",
    "lmstudio_available": true,
    "ollama_available": true,
    "configured_model": "gemma-4-e4b-it-qat",
    "lmstudio_base_url": "http://127.0.0.1:1234/v1",
    "ollama_host": "http://127.0.0.1:1234/v1",
    "message": "Backend is online. LM Studio is connected with model 'gemma-4-e4b-it-qat' ready. Total models available: 2."
  }
  ```
* **Sample Response (LM Studio Offline)**:
  ```json
  {
    "status": "healthy",
    "backend": "online",
    "lmstudio_available": false,
    "ollama_available": false,
    "configured_model": "gemma-4-e4b-it-qat",
    "lmstudio_base_url": "http://127.0.0.1:1234/v1",
    "ollama_host": "http://127.0.0.1:1234/v1",
    "message": "FastAPI backend is running. LM Studio API is currently offline at http://127.0.0.1:1234/v1."
  }
  ```

### 2. `POST /api/analyze`
Calculates character, word, and token counts, alongside context budget percentage.
* **Request**:
  ```json
  {
    "prompt": "Act as a software architect. Write a clean FastAPI REST API.",
    "context_budget": 4096
  }
  ```
* **Response**:
  ```json
  {
    "character_count": 67,
    "word_count": 10,
    "token_count": 13,
    "is_estimate": false,
    "tokenizer_name": "tiktoken (cl100k_base)",
    "estimation_method": "Exact byte-pair encoding (BPE) using cl100k_base tokenizer.",
    "context_budget": 4096,
    "budget_utilization_pct": 0.32
  }
  ```

### 3. `POST /api/optimize`
Sends the prompt to LM Studio's `/v1/chat/completions` with strict intent-preserving system rules and computes savings.
* **Request**:
  ```json
  {
    "prompt": "Hello there! In my project I really need you to please act as a Python expert and write a clean function calculate_area(radius) that computes the area of a circle. Please make sure to raise ValueError if radius is negative. Thank you so much!",
    "context_budget": 4096,
    "model": "gemma-4-e4b-it-qat"
  }
  ```
* **Response**:
  ```json
  {
    "original_prompt": "Hello there! In my project I really need you to please act as a Python expert and write a clean function calculate_area(radius) that computes the area of a circle. Please make sure to raise ValueError if radius is negative. Thank you so much!",
    "optimized_prompt": "Write a Python function `calculate_area(radius)` that computes the area of a circle (πr²). Raise `ValueError` if `radius < 0`.",
    "original_metrics": {
      "character_count": 223,
      "word_count": 39,
      "token_count": 48,
      "is_estimate": false,
      "tokenizer_name": "tiktoken (cl100k_base)"
    },
    "optimized_metrics": {
      "character_count": 126,
      "word_count": 19,
      "token_count": 28,
      "is_estimate": false,
      "tokenizer_name": "tiktoken (cl100k_base)"
    },
    "tokens_saved": 20,
    "reduction_percentage": 41.67,
    "model_used": "gemma-4-e4b-it-qat",
    "preserves_intent_notice": "Optimization attempted to preserve essential instructions, constraints, and output format without conversational filler. Semantic equivalence is not mathematically guaranteed."
  }
  ```

---

## 9. Exact Token Counting vs. Empirical Estimation

In production and academic contexts, distinguishing token counting methods is critical:

| Method | Mechanism | Label in API |
| :--- | :--- | :--- |
| **Exact BPE Tokenizer** | Uses Byte-Pair Encoding (`cl100k_base` via `tiktoken`) with vocabulary ranks. Token boundaries match modern LLM encodings. | `is_estimate: false`, `tokenizer_name: "tiktoken (cl100k_base)"` |
| **Empirical Estimate** | Heuristic character-to-token ratio (~4.0 characters per token for English text) used as an emergency fallback if compiled C++ BPE wheels are unavailable. | `is_estimate: true`, `tokenizer_name: "Empirical Heuristic Tokenizer"` |

Both original and optimized prompts are **always evaluated by the exact same tokenizer instance** to guarantee mathematical fairness.

---

## 10. Troubleshooting

* **Error: HTTP 503 (LM Studio Unavailable)**:
  - *Cause*: LM Studio local server is not running on port 1234.
  - *Fix*: Open LM Studio -> Developer Tab (`<->`) -> click **Start Server** on port `1234`.
* **Error: HTTP 404 (Model Not Loaded)**:
  - *Cause*: The model `gemma-4-e4b-it-qat` is not loaded in LM Studio.
  - *Fix*: Select and load `gemma-4-e4b-it-qat` into memory in LM Studio.
* **Error: HTTP 422 (Validation Error)**:
  - *Cause*: Input prompt was empty, composed entirely of whitespace, or exceeded the 100,000 character limit.

---

## 11. Testing Live LM Studio Integration

To verify that the live backend and LM Studio are communicating:

1. **Verify LM Studio Models Endpoint**:
   ```powershell
   curl http://127.0.0.1:1234/v1/models
   ```
2. **Start the FastAPI Backend**:
   ```powershell
   cd "c:\AI context Manager\backend"
   .\venv\Scripts\uvicorn.exe main:app --host 127.0.0.1 --port 18001 --reload
   ```
3. **Query Backend Health**:
   ```powershell
   curl http://127.0.0.1:18001/api/health
   ```
4. **Test Live Prompt Optimization**:
   ```powershell
   curl -X POST "http://127.0.0.1:18001/api/optimize" `
     -H "Content-Type: application/json" `
     -d '{"prompt": "Hello! Could you please write a Python function calculate_area(radius) that raises ValueError for negative radius? Thank you!", "context_budget": 4096}'
   ```

---

## 12. Browser Extension Security, Error Handling & Operations

### Starting Backend & LM Studio for the Extension
The Manifest V3 browser extension (`extension/`) targets `http://127.0.0.1:18001` (avoiding port `8000` conflicts):
1. Start **LM Studio**, load `gemma-4-e4b-it-qat`, and start the local server on port `1234`.
2. Start the FastAPI backend on port `18001`:
   ```powershell
   cd "c:\AI context Manager\backend"
   .\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 18001
   ```

### Security & Privacy Controls
- **Minimal Permissions**: Only `"sidePanel"` permission is requested; host access is strictly limited to `https://chatgpt.com/*`, `https://gemini.google.com/*`, `https://claude.ai/*`, and `http://127.0.0.1:18001/*`.
- **Sender & Message Validation**: `background.js`, `sidepanel.js`, and all three content adapters validate `sender.id === chrome.runtime.id` and restrict routed message types (`PING_ADAPTER`, `GET_PLATFORM_STATE`, `READ_PROMPT`).
- **Read-Only Adapters**: Content scripts never auto-read, auto-paste, or auto-submit prompts; extraction happens only when **Read Prompt** is clicked.
- **No External AI Cloud Calls**: All token counting (`tiktoken cl100k_base`) and prompt compression (`gemma-4-e4b-it-qat`) stay local.
- **Sanitized Errors & XSS Protection**: Extension UI uses `.textContent` / `.value` (never `innerHTML`), `frontend/app.js` escapes dynamic values via `escapeHtml()`, and FastAPI catches unhandled exceptions with sanitized JSON `500` responses without exposing stack traces.

### Error Handling & Known Limitations
- **Pre-existing Tabs After Reload**: Refresh open ChatGPT/Gemini/Claude tabs once after reloading the extension so content scripts attach.
- **Backend / LM Studio Offline**: Returns clear status banners (`Disconnected` / `LM Studio Offline`) while preserving the user's prompt in the Side Panel for retry.
- **Navigation During Optimization**: Tab switches update the platform indicator silently without canceling or losing in-flight optimization results.
- **Clipboard Denied**: Falls back from `navigator.clipboard.writeText` to `document.execCommand('copy')` and shows a manual-copy notice if both are blocked.
- **Fallback Retention**: If Gemma produces an empty, truncated (`finish_reason="length"`), longer, or constraint-violating candidate after retry, the original prompt is safely retained (`is_fallback: true`).
