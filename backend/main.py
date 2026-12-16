import os
from contextlib import asynccontextmanager
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

# Load environment configuration
load_dotenv()

from schemas.requests import PromptAnalyzeRequest, PromptOptimizeRequest
from schemas.responses import (
    AnalyzeResponse,
    HealthResponse,
    OptimizeResponse,
)
from services.lmstudio_service import (
    LMStudioConnectionError,
    LMStudioModelNotFoundError,
    LMStudioService,
    LMStudioServiceError,
)
from services.ollama_service import (
    OllamaConnectionError,
    OllamaModelNotFoundError,
    OllamaServiceError,
)
from services.token_service import TokenService

# Service Singletons
token_service = TokenService()
lmstudio_service = LMStudioService()
# Backward-compatibility alias
ollama_service = lmstudio_service


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup & shutdown events."""
    print("AI Context Window Manager Backend initialized.")
    yield
    print("AI Context Window Manager Backend shutting down.")


app = FastAPI(
    title="AI Context Window Manager — Prompt Optimizer API",
    description="REST API for prompt token analysis, fair token estimation, and LM Studio-powered prompt optimization.",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS Configuration for local frontend origins
ALLOWED_ORIGINS = [
    "http://127.0.0.1:5500",
    "http://localhost:5500",
    "http://127.0.0.1:3000",
    "http://localhost:3000",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)


# --- Custom Exception Handlers ---

@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    """Transform Pydantic validation errors into clean, friendly error messages."""
    error_messages = []
    for error in exc.errors():
        field = " -> ".join(str(loc) for loc in error.get("loc", []))
        msg = error.get("msg", "Invalid input")
        error_messages.append(f"{field}: {msg}")

    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={
            "error": "Validation Error",
            "message": "Invalid prompt or configuration parameters.",
            "details": error_messages,
        },
    )


@app.exception_handler(LMStudioConnectionError)
@app.exception_handler(OllamaConnectionError)
async def lmstudio_connection_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={
            "error": "LM Studio Unavailable",
            "message": str(exc),
            "recommendation": "Start LM Studio and ensure the local server is running on http://127.0.0.1:1234.",
        },
    )


@app.exception_handler(LMStudioModelNotFoundError)
@app.exception_handler(OllamaModelNotFoundError)
async def lmstudio_model_not_found_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=status.HTTP_404_NOT_FOUND,
        content={
            "error": "Model Not Loaded",
            "message": str(exc),
            "recommendation": "Load the model 'gemma-4-e4b-it-qat' in LM Studio (Developer tab -> Start Server).",
        },
    )


@app.exception_handler(LMStudioServiceError)
@app.exception_handler(OllamaServiceError)
async def lmstudio_service_error_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=status.HTTP_502_BAD_GATEWAY,
        content={
            "error": "LM Studio Processing Error",
            "message": str(exc),
            "recommendation": "Check LM Studio console logs or try with a smaller prompt.",
        },
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    """Return a sanitized error response without exposing internal stack traces."""
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "error": "Internal Server Error",
            "message": "An unexpected backend error occurred.",
            "recommendation": "Check the local FastAPI terminal logs and try again.",
        },
    )


# --- API Endpoints ---

@app.get(
    "/api/health",
    response_model=HealthResponse,
    summary="Check Backend and LM Studio Health",
    tags=["Health"],
)
async def health_check():
    """
    Check if the FastAPI backend is operational and verify LM Studio connectivity.
    """
    is_available, loaded_models = await lmstudio_service.check_health()
    configured_model = lmstudio_service.default_model

    if is_available:
        model_ready = lmstudio_service.is_model_available(configured_model, loaded_models)
        if model_ready:
            message = (
                f"Backend is online. LM Studio is connected with model '{configured_model}' ready. "
                f"Total models available: {len(loaded_models)}."
            )
        else:
            message = (
                f"Backend online. LM Studio is running, but configured model '{configured_model}' is not loaded. "
                f"Load '{configured_model}' in LM Studio. (Loaded: {loaded_models})"
            )
    else:
        message = (
            f"FastAPI backend is running. LM Studio API is currently offline at {lmstudio_service.base_url}. "
            "Prompt analysis is fully operational; prompt optimization requires LM Studio local server to be started."
        )

    return HealthResponse(
        status="healthy",
        backend="online",
        lmstudio_available=is_available,
        ollama_available=is_available,
        configured_model=configured_model,
        lmstudio_base_url=lmstudio_service.base_url,
        ollama_host=lmstudio_service.base_url,
        message=message,
    )


@app.post(
    "/api/analyze",
    response_model=AnalyzeResponse,
    summary="Analyze Prompt Token Footprint",
    tags=["Analysis"],
)
async def analyze_prompt(request: PromptAnalyzeRequest):
    """
    Analyze the prompt text for characters, words, tokens, and context budget utilization.
    Guarantees no hallucinated token counts; clearly identifies estimates.
    """
    metrics = token_service.count_metrics(
        text=request.prompt,
        context_budget=request.context_budget,
    )

    return AnalyzeResponse(
        character_count=metrics.character_count,
        word_count=metrics.word_count,
        token_count=metrics.token_count,
        is_estimate=metrics.is_estimate,
        tokenizer_name=metrics.tokenizer_name,
        estimation_method=metrics.estimation_method,
        context_budget=request.context_budget or 4096,
        budget_utilization_pct=metrics.budget_utilization_pct or 0.0,
    )


@app.post(
    "/api/optimize",
    response_model=OptimizeResponse,
    summary="Optimize Prompt via LM Studio",
    tags=["Optimization"],
)
async def optimize_prompt(request: PromptOptimizeRequest):
    """
    Optimize the prompt text using the configured LM Studio model (gemma-4-e4b-it-qat).
    Counts tokens for both original and optimized prompts fairly using the exact same tokenizer service.
    """
    # 1. Count original tokens using token service
    orig_metrics = token_service.count_metrics(
        text=request.prompt,
        context_budget=request.context_budget,
    )

    # 2. Call LM Studio for optimization via ML-guided segment analysis
    opt_result = await lmstudio_service.optimize_prompt(
        prompt=request.prompt,
        model=request.model,
        token_service=token_service,
        return_ml_metadata=True,
    )

    if isinstance(opt_result, tuple):
        optimized_text, ml_metadata = opt_result
    else:
        optimized_text, ml_metadata = opt_result, None

    # 3. Count optimized tokens using the EXACT SAME tokenizer service
    opt_metrics = token_service.count_metrics(
        text=optimized_text,
        context_budget=request.context_budget,
    )

    # 4. Compute mathematical savings
    tokens_saved, reduction_pct = token_service.calculate_comparison(orig_metrics, opt_metrics)

    # 5. Determine optimization status and fallback indication
    is_fallback = False
    opt_status = "optimized"
    if ml_metadata and ml_metadata.get("original_retained"):
        is_fallback = True
        opt_status = "original_retained_fallback"
    elif optimized_text == request.prompt:
        is_fallback = True
        opt_status = "original_retained_fallback"

    return OptimizeResponse(
        original_prompt=request.prompt,
        optimized_prompt=optimized_text,
        original_metrics=orig_metrics,
        optimized_metrics=opt_metrics,
        tokens_saved=tokens_saved,
        reduction_percentage=reduction_pct,
        model_used=request.model or lmstudio_service.default_model,
        is_fallback=is_fallback,
        optimization_status=opt_status,
        ml_analysis=ml_metadata,
    )


@app.get(
    "/api/ml/metrics",
    summary="Get ML Segment Classifier Evaluation Metrics",
    tags=["Machine Learning"],
)
async def get_ml_metrics():
    """Return actual evaluation metrics computed on the stratified test set."""
    if lmstudio_service.classifier:
        metrics = lmstudio_service.classifier.get_evaluation_metrics()
        return {"status": "trained", "metrics": metrics}
    return {"status": "uninitialized", "metrics": {}}


if __name__ == "__main__":
    import uvicorn
    host = os.getenv("BACKEND_HOST", "127.0.0.1")
    port = int(os.getenv("BACKEND_PORT", "8000"))
    uvicorn.run("main:app", host=host, port=port, reload=True)
