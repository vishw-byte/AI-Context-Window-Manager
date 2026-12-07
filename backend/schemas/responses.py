from typing import Optional
from pydantic import BaseModel, Field


class TokenMetrics(BaseModel):
    """Detailed token and text metrics for a prompt."""
    character_count: int = Field(..., description="Total characters in the text.")
    word_count: int = Field(..., description="Total words counted by whitespace separation.")
    token_count: int = Field(..., description="Count of tokens or empirical estimate.")
    is_estimate: bool = Field(
        ...,
        description="True if an exact model-compatible tokenizer was unavailable and count is an estimate.",
    )
    tokenizer_name: str = Field(..., description="Name of tokenizer or estimation algorithm used.")
    estimation_method: str = Field(..., description="Explanation of how tokens were counted or estimated.")
    budget_utilization_pct: Optional[float] = Field(
        None,
        description="Percentage of the configured context budget consumed by this prompt.",
    )


class AnalyzeResponse(BaseModel):
    """Response schema for POST /api/analyze."""
    character_count: int
    word_count: int
    token_count: int
    is_estimate: bool
    tokenizer_name: str
    estimation_method: str
    context_budget: int
    budget_utilization_pct: float


class OptimizeResponse(BaseModel):
    """Response schema for POST /api/optimize."""
    original_prompt: str
    optimized_prompt: str
    original_metrics: TokenMetrics
    optimized_metrics: TokenMetrics
    tokens_saved: int = Field(
        ...,
        description="Tokens saved calculated as: original_tokens - optimized_tokens.",
    )
    reduction_percentage: float = Field(
        ...,
        description="Percentage reduction calculated as: ((original_tokens - optimized_tokens) / original_tokens) * 100.",
    )
    model_used: str = Field(..., description="Model ID used for optimization (e.g., gemma-4-e4b-it-qat).")
    preserves_intent_notice: str = Field(
        default="Optimization attempted to preserve essential instructions, constraints, and output format without conversational filler. Semantic equivalence is not mathematically guaranteed.",
        description="Honest notice regarding intent preservation.",
    )
    is_fallback: bool = Field(
        default=False,
        description="True if the optimization fell back to retaining the original prompt.",
    )
    optimization_status: str = Field(
        default="optimized",
        description="Status indicator: 'optimized' | 'original_retained_fallback' | 'failed'.",
    )
    ml_analysis: Optional[dict] = Field(
        default=None,
        description="Machine learning text-segment classification, redundancy identification, and constraint validation report.",
    )


class HealthResponse(BaseModel):
    """Response schema for GET /api/health."""
    status: str
    backend: str
    lmstudio_available: bool = Field(..., description="True if local LM Studio API is reachable.")
    ollama_available: bool = Field(..., description="Backward-compatible alias for local AI engine availability.")
    configured_model: str = Field(..., description="Configured active model ID.")
    lmstudio_base_url: str = Field(..., description="LM Studio API base URL.")
    ollama_host: str = Field(..., description="Backward-compatible alias for AI host URL.")
    message: str = Field(..., description="Descriptive status message.")
