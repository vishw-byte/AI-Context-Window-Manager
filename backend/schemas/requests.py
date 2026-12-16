from typing import Optional
from pydantic import BaseModel, Field, field_validator


class PromptAnalyzeRequest(BaseModel):
    """Request payload for analyzing a prompt's token footprint."""
    prompt: str = Field(
        ...,
        description="The raw input prompt to analyze.",
        max_length=100000,
    )
    context_budget: Optional[int] = Field(
        default=4096,
        ge=256,
        le=2000000,
        description="Configured demonstration context budget in tokens (e.g., 2048, 4096, 8192, 32768).",
    )

    @field_validator("prompt")
    @classmethod
    def validate_prompt_not_empty_or_whitespace(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("Prompt must not be empty or contain only whitespace characters.")
        return value


class PromptOptimizeRequest(BaseModel):
    """Request payload for optimizing a prompt using LM Studio."""
    prompt: str = Field(
        ...,
        description="The original prompt to optimize.",
        max_length=100000,
    )
    context_budget: Optional[int] = Field(
        default=4096,
        ge=256,
        le=2000000,
        description="Configured demonstration context budget in tokens.",
    )
    model: Optional[str] = Field(
        default=None,
        max_length=200,
        description="Optional override for the LM Studio model ID (defaults to gemma-4-e4b-it-qat).",
    )

    @field_validator("prompt")
    @classmethod
    def validate_prompt_not_empty_or_whitespace(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("Prompt must not be empty or contain only whitespace characters.")
        return value
