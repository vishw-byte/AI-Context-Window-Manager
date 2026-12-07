import math
import os
from pathlib import Path
from typing import Optional
from schemas.responses import TokenMetrics

# Optional import of tiktoken for exact BPE token counting
try:
    # Ensure offline cache directory is set to avoid external network requests
    data_dir = Path(__file__).resolve().parent.parent / "data"
    if data_dir.exists():
        os.environ.setdefault("TIKTOKEN_CACHE_DIR", str(data_dir))
    import tiktoken
    TIKTOKEN_AVAILABLE = True
except ImportError:
    TIKTOKEN_AVAILABLE = False


class TokenService:
    """
    Dedicated Token Service for fair, consistent token counting.
    Separates token counting from model generation.
    Clearly distinguishes exact tokenizer counts from empirical estimates.
    """

    def __init__(self, encoding_name: str = "cl100k_base"):
        self.encoding_name = encoding_name
        self._encoding = None
        self.has_exact_tokenizer = False

        if TIKTOKEN_AVAILABLE:
            try:
                self._encoding = tiktoken.get_encoding(encoding_name)
                self.has_exact_tokenizer = True
            except Exception:
                self._encoding = None
                self.has_exact_tokenizer = False

    @property
    def tokenizer_name(self) -> str:
        if self.has_exact_tokenizer:
            return f"tiktoken ({self.encoding_name})"
        return "Empirical Heuristic Tokenizer"

    @property
    def estimation_method(self) -> str:
        if self.has_exact_tokenizer:
            return f"Exact byte-pair encoding (BPE) using {self.encoding_name} tokenizer."
        return "Empirical estimation (~4.0 characters/token). Clearly labeled as an estimate."

    def count_tokens(self, text: str) -> tuple[int, bool]:
        """
        Count tokens in exact text using tiktoken cl100k_base.
        Returns: (token_count, is_estimate)
        """
        if not text:
            return 0, not self.has_exact_tokenizer

        if self.has_exact_tokenizer and self._encoding is not None:
            try:
                tokens = len(self._encoding.encode(text))
                return tokens, False
            except Exception:
                pass

        # Empirical estimation fallback (~4 characters per token)
        estimated_tokens = max(1, math.ceil(len(text) / 4.0)) if text.strip() else 0
        return estimated_tokens, True

    def count_metrics(self, text: str, context_budget: Optional[int] = None) -> TokenMetrics:
        """
        Generate complete metrics for a given prompt string:
        - Characters: len(prompt)
        - Words: len(prompt.split())
        - Tokens: actual tiktoken count
        """
        char_count = len(text) if text else 0
        word_count = len(text.split()) if text else 0
        token_count, is_estimate = self.count_tokens(text)

        budget_pct = None
        if context_budget and context_budget > 0:
            budget_pct = round((token_count / context_budget) * 100, 2)

        return TokenMetrics(
            character_count=char_count,
            word_count=word_count,
            token_count=token_count,
            is_estimate=is_estimate,
            tokenizer_name=self.tokenizer_name,
            estimation_method=self.estimation_method,
            budget_utilization_pct=budget_pct,
        )

    def calculate_comparison(
        self,
        orig_metrics: TokenMetrics,
        opt_metrics: TokenMetrics,
    ) -> tuple[int, float]:
        """
        Calculate mathematical comparison:
        Tokens Saved = Original Tokens - Optimized Tokens
        Reduction % = ((Original Tokens - Optimized Tokens) / Original Tokens) * 100
        """
        tokens_saved = orig_metrics.token_count - opt_metrics.token_count

        if orig_metrics.token_count > 0:
            reduction_pct = round((tokens_saved / orig_metrics.token_count) * 100, 2)
        else:
            reduction_pct = 0.0

        return tokens_saved, reduction_pct
