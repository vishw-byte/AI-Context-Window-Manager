"""
Backward-compatibility adapter for OllamaService.
Delegates to LMStudioService to ensure existing imports and references function seamlessly.
"""
from services.lmstudio_service import (
    LMStudioConnectionError,
    LMStudioModelNotFoundError,
    LMStudioService,
    LMStudioServiceError,
)

# Exception aliases for backward compatibility
OllamaServiceError = LMStudioServiceError
OllamaConnectionError = LMStudioConnectionError
OllamaModelNotFoundError = LMStudioModelNotFoundError


class OllamaService(LMStudioService):
    """
    Backward-compatible subclass of LMStudioService.
    Ensures seamless operation if legacy code instantiates OllamaService.
    """
    def __init__(self, *args, **kwargs):
        # Map legacy 'host' parameter to 'base_url' if provided
        if "host" in kwargs:
            kwargs["base_url"] = kwargs.pop("host")
        super().__init__(*args, **kwargs)
