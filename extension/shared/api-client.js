/**
 * AI Context Window Manager — Shared Backend API Client
 * Phase 3: Integrates with the existing FastAPI backend endpoints:
 *   - GET  /api/health
 *   - POST /api/analyze
 *   - POST /api/optimize
 *
 * Reuses the existing backend, tiktoken service, and LM Studio + Gemma workflow.
 * Does not duplicate prompt optimization logic in JavaScript.
 */

(function (globalScope) {
  'use strict';

  const DEFAULT_BASE_URL = 'http://127.0.0.1:18001';
  const DEFAULT_CONTEXT_BUDGET = 4096;
  const MAX_PROMPT_LENGTH = 100000;

  const DEFAULT_TIMEOUTS = {
    health: 7000, // Allows FastAPI's 3s LM Studio check_health() probe to complete cleanly
    analyze: 10000,
    optimize: 260000 // Covers LMSTUDIO_TIMEOUT=240s bounded pipeline plus HTTP/JSON overhead
  };

  class ApiClientError extends Error {
    constructor(message, options = {}) {
      super(message);
      this.name = 'ApiClientError';
      this.code = options.code || 'API_ERROR';
      this.status = typeof options.status === 'number' ? options.status : 0;
      this.recommendation = options.recommendation || '';
      this.details = Array.isArray(options.details) ? options.details : [];
    }
  }

  function validatePromptInput(prompt) {
    if (typeof prompt !== 'string' || !prompt.trim()) {
      throw new ApiClientError('Prompt must not be empty or whitespace-only.', {
        code: 'VALIDATION_ERROR',
        status: 422
      });
    }
    if (prompt.length > MAX_PROMPT_LENGTH) {
      throw new ApiClientError(`Prompt exceeds the ${MAX_PROMPT_LENGTH.toLocaleString()} character limit.`, {
        code: 'VALIDATION_ERROR',
        status: 422
      });
    }
  }

  function normalizeContextBudget(contextBudget) {
    if (contextBudget === undefined || contextBudget === null) {
      return DEFAULT_CONTEXT_BUDGET;
    }
    const num = Number(contextBudget);
    if (!Number.isInteger(num) || num < 256 || num > 2000000) {
      throw new ApiClientError('Context budget must be an integer between 256 and 2,000,000.', {
        code: 'VALIDATION_ERROR',
        status: 422
      });
    }
    return num;
  }

  function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function validateHealthResponse(data) {
    if (
      !isPlainObject(data) ||
      typeof data.status !== 'string' ||
      typeof data.backend !== 'string' ||
      typeof data.lmstudio_available !== 'boolean' ||
      typeof data.configured_model !== 'string' ||
      typeof data.message !== 'string'
    ) {
      throw new ApiClientError(
        'Received an unexpected response from http://127.0.0.1:18001/api/health. Verify the FastAPI backend is running on port 18001.',
        { code: 'INVALID_RESPONSE' }
      );
    }
    return data;
  }

  function validateAnalyzeResponse(data) {
    if (
      !isPlainObject(data) ||
      typeof data.character_count !== 'number' ||
      typeof data.word_count !== 'number' ||
      typeof data.token_count !== 'number' ||
      typeof data.is_estimate !== 'boolean' ||
      typeof data.tokenizer_name !== 'string' ||
      typeof data.context_budget !== 'number' ||
      typeof data.budget_utilization_pct !== 'number'
    ) {
      throw new ApiClientError('Backend returned an invalid /api/analyze response.', {
        code: 'INVALID_RESPONSE'
      });
    }
    return data;
  }

  function validateOptimizeResponse(data) {
    if (
      !isPlainObject(data) ||
      typeof data.original_prompt !== 'string' ||
      typeof data.optimized_prompt !== 'string' ||
      !data.optimized_prompt.trim() ||
      !isPlainObject(data.original_metrics) ||
      typeof data.original_metrics.token_count !== 'number' ||
      !isPlainObject(data.optimized_metrics) ||
      typeof data.optimized_metrics.token_count !== 'number' ||
      typeof data.tokens_saved !== 'number' ||
      typeof data.reduction_percentage !== 'number' ||
      typeof data.model_used !== 'string'
    ) {
      throw new ApiClientError('Backend returned an invalid /api/optimize response.', {
        code: 'INVALID_RESPONSE'
      });
    }
    return data;
  }

  function mapHttpError(status, payload, endpointPath) {
    const serverError = isPlainObject(payload) ? payload.error : '';
    const serverMsg = isPlainObject(payload) ? payload.message : '';
    const recommendation = isPlainObject(payload) ? payload.recommendation || '' : '';
    const details = isPlainObject(payload) && Array.isArray(payload.details) ? payload.details : [];

    if (status === 422) {
      return new ApiClientError(serverMsg || 'Invalid prompt or configuration parameters.', {
        code: 'VALIDATION_ERROR',
        status,
        details
      });
    }

    if (status === 503) {
      return new ApiClientError(
        serverMsg || 'LM Studio local server is unavailable.',
        {
          code: 'LMSTUDIO_UNAVAILABLE',
          status,
          recommendation:
            recommendation || 'Start LM Studio and run its local server on http://127.0.0.1:1234.'
        }
      );
    }

    if (status === 404) {
      if (serverError === 'Model Not Loaded') {
        return new ApiClientError(
          serverMsg || 'Configured Gemma model is not loaded in LM Studio.',
          {
            code: 'MODEL_NOT_LOADED',
            status,
            recommendation:
              recommendation || "Load 'gemma-4-e4b-it-qat' in LM Studio and retry."
          }
        );
      }

      return new ApiClientError(
        `Endpoint ${endpointPath} returned 404 Not Found. Another service may be using port 18001 instead of FastAPI.`,
        {
          code: 'INVALID_RESPONSE',
          status,
          recommendation: 'Ensure the AI Context Window Manager FastAPI backend is running on port 18001.'
        }
      );
    }

    if (status === 502) {
      return new ApiClientError(
        serverMsg || 'LM Studio failed or timed out while processing the prompt.',
        {
          code: 'LMSTUDIO_ERROR',
          status,
          recommendation:
            recommendation || 'Check LM Studio server logs or try with a shorter prompt.'
        }
      );
    }

    return new ApiClientError(
      serverMsg || `Backend request failed with HTTP ${status}.`,
      {
        code: 'HTTP_ERROR',
        status,
        recommendation
      }
    );
  }

  class BackendApiClient {
    constructor(options = {}) {
      this.baseUrl = (options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
      this.timeouts = Object.assign({}, DEFAULT_TIMEOUTS, options.timeouts || {});
      this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalScope) : null);
      this._optimizeInFlight = false;
    }

    isOptimizeInFlight() {
      return this._optimizeInFlight;
    }

    async _request(path, options = {}) {
      if (!this.fetchImpl) {
        throw new ApiClientError('Fetch API is unavailable in this environment.', {
          code: 'ENVIRONMENT_ERROR'
        });
      }

      const method = options.method || 'GET';
      const timeoutMs = options.timeoutMs || 10000;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      const fetchOptions = {
        method,
        signal: controller.signal,
        headers: {}
      };

      if (options.body !== undefined) {
        fetchOptions.headers['Content-Type'] = 'application/json';
        fetchOptions.body = JSON.stringify(options.body);
      }

      let response;
      try {
        response = await this.fetchImpl(`${this.baseUrl}${path}`, fetchOptions);
      } catch (err) {
        if (err && err.name === 'AbortError') {
          throw new ApiClientError(
            `Request to ${path} timed out after ${Math.round(timeoutMs / 1000)}s.`,
            {
              code: 'TIMEOUT',
              recommendation: 'Verify FastAPI and LM Studio are responsive and try again.'
            }
          );
        }

        throw new ApiClientError(
          `Cannot connect to FastAPI backend at ${this.baseUrl}.`,
          {
            code: 'CONNECTION_REFUSED',
            recommendation: 'Start the FastAPI backend on http://127.0.0.1:18001 and refresh.'
          }
        );
      } finally {
        clearTimeout(timeoutId);
      }

      const contentType = (response.headers && response.headers.get('content-type')) || '';
      let parsedBody = null;
      const rawText = await response.text();

      if (rawText) {
        try {
          parsedBody = JSON.parse(rawText);
        } catch (_parseErr) {
          if (response.ok) {
            throw new ApiClientError(`Backend returned invalid JSON for ${path}.`, {
              code: 'INVALID_RESPONSE',
              status: response.status
            });
          }
          parsedBody = response.status >= 500
            ? { message: `Backend server error (HTTP ${response.status}). Check local backend logs.` }
            : { message: 'Backend returned a non-JSON error response.' };
        }
      } else if (response.ok) {
        throw new ApiClientError(`Backend returned an empty response for ${path}.`, {
          code: 'INVALID_RESPONSE',
          status: response.status
        });
      }

      if (!response.ok) {
        // Distinguish non-FastAPI 404/error responses from FastAPI JSON errors
        if (response.status === 404 && !contentType.includes('application/json')) {
          parsedBody = null;
        }
        throw mapHttpError(response.status, parsedBody, path);
      }

      return parsedBody;
    }

    /**
     * GET /api/health
     */
    async checkHealth() {
      const data = await this._request('/api/health', {
        method: 'GET',
        timeoutMs: this.timeouts.health
      });
      return validateHealthResponse(data);
    }

    /**
     * POST /api/analyze
     */
    async analyzePrompt(prompt, contextBudget = DEFAULT_CONTEXT_BUDGET) {
      validatePromptInput(prompt);
      const budget = normalizeContextBudget(contextBudget);

      const data = await this._request('/api/analyze', {
        method: 'POST',
        timeoutMs: this.timeouts.analyze,
        body: {
          prompt,
          context_budget: budget
        }
      });
      return validateAnalyzeResponse(data);
    }

    /**
     * POST /api/optimize
     * Prevents concurrent duplicate optimization calls while one is already in flight.
     */
    async optimizePrompt(prompt, options = {}) {
      if (this._optimizeInFlight) {
        throw new ApiClientError('An optimization request is already in progress.', {
          code: 'DUPLICATE_REQUEST'
        });
      }

      validatePromptInput(prompt);
      const budget = normalizeContextBudget(options.contextBudget);
      const body = {
        prompt,
        context_budget: budget
      };

      if (typeof options.model === 'string' && options.model.trim()) {
        body.model = options.model.trim();
      }

      this._optimizeInFlight = true;
      try {
        const data = await this._request('/api/optimize', {
          method: 'POST',
          timeoutMs: this.timeouts.optimize,
          body
        });
        return validateOptimizeResponse(data);
      } finally {
        this._optimizeInFlight = false;
      }
    }
  }

  const exported = {
    DEFAULT_BASE_URL,
    DEFAULT_CONTEXT_BUDGET,
    ApiClientError,
    BackendApiClient
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    globalScope.AICWMApiClient = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
