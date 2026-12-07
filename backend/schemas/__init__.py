"""Pydantic schemas package for API request and response data contracts."""
from .requests import PromptAnalyzeRequest, PromptOptimizeRequest
from .responses import (
    AnalyzeResponse,
    HealthResponse,
    OptimizeResponse,
    TokenMetrics,
)

__all__ = [
    "PromptAnalyzeRequest",
    "PromptOptimizeRequest",
    "AnalyzeResponse",
    "HealthResponse",
    "OptimizeResponse",
    "TokenMetrics",
]
