/**
 * AI Context Window Manager — Side Panel Controller
 * Phase 6: Integrates Claude alongside ChatGPT, Gemini, and direct prompt input,
 * routing adapter messages through the shared background worker / tab API and
 * reusing the single FastAPI + LM Studio optimization pipeline.
 */

(function () {
  'use strict';

  const ANALYZE_DEBOUNCE_MS = 350;

  const PLATFORM_STATES = {
    detecting: {
      text: 'Detecting website...',
      pillClass: 'status-pill detecting'
    },
    unsupported: {
      text: 'Unsupported Website',
      pillClass: 'status-pill unsupported'
    },
    chatgpt: {
      text: 'ChatGPT',
      pillClass: 'status-pill supported'
    },
    gemini: {
      text: 'Gemini',
      pillClass: 'status-pill supported'
    },
    claude: {
      text: 'Claude',
      pillClass: 'status-pill supported'
    }
  };

  const SUPPORTED_PLATFORMS = new Set(['chatgpt', 'gemini', 'claude']);

  const BACKEND_STATES = {
    checking: {
      text: 'Checking...',
      pillClass: 'status-pill detecting'
    },
    disconnected: {
      text: 'Disconnected',
      pillClass: 'status-pill disconnected'
    },
    lmstudioOffline: {
      text: 'LM Studio Offline',
      pillClass: 'status-pill unsupported'
    },
    connected: {
      text: 'Connected',
      pillClass: 'status-pill connected'
    }
  };

  const apiClient = window.AICWMApiClient
    ? new window.AICWMApiClient.BackendApiClient()
    : null;

  const state = {
    activeTabId: null,
    activePlatform: 'unsupported',
    adapterReady: false,
    backendOnline: false,
    lmstudioAvailable: false,
    configuredModel: 'gemma-4-e4b-it-qat',
    currentPrompt: '',
    optimizedPrompt: '',
    originalAnalysis: null,
    lastOptimization: null,
    isLoading: false,
    isOptimizing: false,
    refreshSeq: 0,
    optimizeSeq: 0,
    analyzeTimerId: null,
    analyzeRequestSeq: 0,
    copyTimerId: null,
    successTimerId: null
  };

  const dom = {
    refreshStatusBtn: document.getElementById('refreshStatusBtn'),
    platformBadge: document.getElementById('platformBadge'),
    platformText: document.getElementById('platformText'),
    backendBadge: document.getElementById('backendBadge'),
    backendText: document.getElementById('backendText'),
    loadingBanner: document.getElementById('loadingBanner'),
    loadingText: document.getElementById('loadingText'),
    errorBanner: document.getElementById('errorBanner'),
    errorText: document.getElementById('errorText'),
    dismissErrorBtn: document.getElementById('dismissErrorBtn'),
    successBanner: document.getElementById('successBanner'),
    successText: document.getElementById('successText'),
    dismissSuccessBtn: document.getElementById('dismissSuccessBtn'),
    placeholderNoticeText: document.getElementById('placeholderNoticeText'),
    clearPromptBtn: document.getElementById('clearPromptBtn'),
    originalTokenBadge: document.getElementById('originalTokenBadge'),
    currentPromptInput: document.getElementById('currentPromptInput'),
    currentPromptMeta: document.getElementById('currentPromptMeta'),
    readPromptBtn: document.getElementById('readPromptBtn'),
    optimizeBtn: document.getElementById('optimizeBtn'),
    optimizeBtnText: document.getElementById('optimizeBtnText'),
    optimizedTokenBadge: document.getElementById('optimizedTokenBadge'),
    optimizedPromptOutput: document.getElementById('optimizedPromptOutput'),
    metricOriginalTokens: document.getElementById('metricOriginalTokens'),
    metricOptimizedTokens: document.getElementById('metricOptimizedTokens'),
    metricSavedCell: document.getElementById('metricSavedCell'),
    metricTokensSaved: document.getElementById('metricTokensSaved'),
    metricReductionCell: document.getElementById('metricReductionCell'),
    metricReductionPct: document.getElementById('metricReductionPct'),
    comparisonSummary: document.getElementById('comparisonSummary'),
    optimizedPromptMeta: document.getElementById('optimizedPromptMeta'),
    copyBtn: document.getElementById('copyBtn'),
    copyBtnText: document.getElementById('copyBtnText')
  };

  function getPlatformDisplayName(platformKey) {
    const config = PLATFORM_STATES[platformKey];
    return config ? config.text : 'Unsupported Website';
  }

  function isSupportedPlatform(platformKey) {
    return SUPPORTED_PLATFORMS.has(platformKey);
  }

  function setPlatformState(stateKey) {
    state.activePlatform = stateKey;
    const config = PLATFORM_STATES[stateKey] || PLATFORM_STATES.unsupported;
    dom.platformBadge.className = config.pillClass;
    dom.platformText.textContent = config.text;
    syncActionButtons();
  }

  function setBackendState(stateKey) {
    const config = BACKEND_STATES[stateKey] || BACKEND_STATES.disconnected;
    dom.backendBadge.className = config.pillClass;
    dom.backendText.textContent = config.text;
    syncActionButtons();
  }

  function syncActionButtons() {
    const busy = state.isLoading || state.isOptimizing;
    const hasPrompt = state.currentPrompt.trim().length > 0;
    const hasAnyChars = state.currentPrompt.length > 0;
    const hasOptimized = state.optimizedPrompt.trim().length > 0;

    dom.refreshStatusBtn.disabled = busy;
    dom.clearPromptBtn.disabled = busy || !hasAnyChars;
    dom.currentPromptInput.readOnly = busy;
    dom.readPromptBtn.disabled = busy || !isSupportedPlatform(state.activePlatform);
    dom.optimizeBtn.disabled = busy || !hasPrompt || !state.backendOnline;
    dom.optimizeBtnText.textContent = state.isOptimizing ? 'Optimizing...' : 'Optimize Prompt';
    dom.copyBtn.disabled = busy || !hasOptimized;
  }

  function setLoadingState(isLoading, message = 'Loading...') {
    state.isLoading = isLoading;
    syncActionButtons();

    if (isLoading) {
      dom.loadingText.textContent = message;
      dom.loadingBanner.classList.remove('hidden');
    } else {
      dom.loadingBanner.classList.add('hidden');
    }
  }

  function setErrorState(message) {
    if (message) {
      setSuccessState(null);
      dom.errorText.textContent = message;
      dom.errorBanner.classList.remove('hidden');
    } else {
      dom.errorText.textContent = '';
      dom.errorBanner.classList.add('hidden');
    }
  }

  function setSuccessState(message, autoHideMs = 0) {
    if (state.successTimerId) {
      clearTimeout(state.successTimerId);
      state.successTimerId = null;
    }

    if (message) {
      dom.successText.textContent = message;
      dom.successBanner.classList.remove('hidden');
      if (autoHideMs > 0) {
        state.successTimerId = setTimeout(() => {
          setSuccessState(null);
        }, autoHideMs);
      }
    } else {
      dom.successText.textContent = '';
      dom.successBanner.classList.add('hidden');
    }
  }

  function formatApiErrorMessage(error) {
    if (!error) {
      return 'An unexpected backend error occurred.';
    }
    if (error.recommendation) {
      return `${error.message} ${error.recommendation}`;
    }
    return error.message || 'Backend request failed.';
  }

  function detectPlatformFromUrl(url) {
    if (!url || typeof url !== 'string') {
      return 'unsupported';
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return 'unsupported';
      }
      const host = parsed.hostname.toLowerCase();
      if (host === 'chatgpt.com' || host.endsWith('.chatgpt.com')) {
        return 'chatgpt';
      }
      if (host === 'gemini.google.com') {
        return 'gemini';
      }
      if (host === 'claude.ai' || host.endsWith('.claude.ai')) {
        return 'claude';
      }
      return 'unsupported';
    } catch (_err) {
      return 'unsupported';
    }
  }

  function getActiveTab() {
    return new Promise((resolve, reject) => {
      if (!chrome.tabs || !chrome.tabs.query) {
        reject(new Error('Chrome tabs API is unavailable.'));
        return;
      }

      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(tabs && tabs.length > 0 ? tabs[0] : null);
      });
    });
  }

  function sendMessageToTabDirect(tabId, payload) {
    return new Promise((resolve, reject) => {
      if (!chrome.tabs || !chrome.tabs.sendMessage) {
        reject(new Error('Chrome tab messaging API is unavailable.'));
        return;
      }

      chrome.tabs.sendMessage(tabId, payload, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(response);
      });
    });
  }

  /**
   * Route adapter requests through the shared background worker when available,
   * falling back to direct tab messaging if no background router responds.
   */
  function routeAdapterMessage(tabId, payload) {
    if (chrome.runtime && typeof chrome.runtime.sendMessage === 'function') {
      return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(
          {
            type: 'ROUTE_ADAPTER_MESSAGE',
            tabId,
            payload
          },
          (response) => {
            if (chrome.runtime.lastError) {
              sendMessageToTabDirect(tabId, payload).then(resolve, reject);
              return;
            }
            if (!response) {
              sendMessageToTabDirect(tabId, payload).then(resolve, reject);
              return;
            }
            if (response.code === 'ADAPTER_UNREACHABLE') {
              reject(new Error(response.error));
              return;
            }
            resolve(response);
          }
        );
      });
    }

    return sendMessageToTabDirect(tabId, payload);
  }

  function resetOptimizedOutput() {
    state.optimizedPrompt = '';
    state.lastOptimization = null;

    dom.optimizedPromptOutput.value = '';
    dom.optimizedTokenBadge.textContent = '— tokens';

    dom.metricOriginalTokens.textContent = state.originalAnalysis
      ? state.originalAnalysis.token_count.toLocaleString()
      : '—';
    dom.metricOptimizedTokens.textContent = '—';
    dom.metricTokensSaved.textContent = '—';
    dom.metricReductionPct.textContent = '—';

    dom.metricSavedCell.className = 'metric-cell';
    dom.metricReductionCell.className = 'metric-cell';
    dom.comparisonSummary.textContent = '';
    dom.comparisonSummary.className = 'comparison-summary hidden';
    dom.optimizedPromptMeta.textContent = 'Manual paste keeps you in full control';

    syncActionButtons();
  }

  function renderOriginalAnalysis(analysis, sourceLabel = '') {
    state.originalAnalysis = analysis;
    const tokenText = `${analysis.token_count.toLocaleString()} tokens`;
    dom.originalTokenBadge.textContent = tokenText;
    dom.metricOriginalTokens.textContent = analysis.token_count.toLocaleString();

    const sourcePrefix = sourceLabel ? `${sourceLabel} • ` : '';
    dom.currentPromptMeta.textContent =
      `${sourcePrefix}${analysis.token_count.toLocaleString()} tokens (${analysis.tokenizer_name}) • ${analysis.character_count.toLocaleString()} chars`;
  }

  function renderOptimizationComparison(result) {
    state.optimizedPrompt = result.optimized_prompt;
    state.lastOptimization = result;

    const origTokens = result.original_metrics.token_count;
    const optTokens = result.optimized_metrics.token_count;
    const saved = result.tokens_saved;
    const pct = result.reduction_percentage;
    const formattedPct = `${pct.toFixed(2)}%`;

    dom.originalTokenBadge.textContent = `${origTokens.toLocaleString()} tokens`;
    dom.optimizedPromptOutput.value = result.optimized_prompt;
    dom.optimizedTokenBadge.textContent = `${optTokens.toLocaleString()} tokens`;

    dom.metricOriginalTokens.textContent = origTokens.toLocaleString();
    dom.metricOptimizedTokens.textContent = optTokens.toLocaleString();
    dom.metricReductionPct.textContent = formattedPct;

    if (saved > 0) {
      dom.metricTokensSaved.textContent = `+${saved.toLocaleString()}`;
      dom.metricSavedCell.className = 'metric-cell positive';
      dom.metricReductionCell.className = 'metric-cell positive';
      dom.comparisonSummary.className = 'comparison-summary positive';
      dom.comparisonSummary.textContent =
        `Saved ${saved.toLocaleString()} tokens (${formattedPct} reduction) via ${result.model_used}.`;
    } else if (saved === 0) {
      dom.metricTokensSaved.textContent = '0';
      dom.metricSavedCell.className = 'metric-cell';
      dom.metricReductionCell.className = 'metric-cell';
      dom.comparisonSummary.className = 'comparison-summary';
      const mlFallbackReason = result.ml_analysis && typeof result.ml_analysis.fallback_reason === 'string'
        ? result.ml_analysis.fallback_reason
        : '';
      dom.comparisonSummary.textContent = result.is_fallback
        ? `Original prompt retained (${result.model_used}): ${mlFallbackReason || 'no shorter valid compression preserved all requirements.'}`
        : `0 tokens saved (identical ${optTokens.toLocaleString()}-token footprint).`;
    } else {
      dom.metricTokensSaved.textContent = saved.toLocaleString();
      dom.metricSavedCell.className = 'metric-cell negative';
      dom.metricReductionCell.className = 'metric-cell negative';
      dom.comparisonSummary.className = 'comparison-summary negative';
      dom.comparisonSummary.textContent =
        `Optimized prompt expanded by ${Math.abs(saved).toLocaleString()} tokens (${formattedPct}) via ${result.model_used}.`;
    }

    dom.optimizedPromptMeta.textContent =
      `${result.optimized_metrics.character_count.toLocaleString()} chars • ${result.optimized_metrics.word_count.toLocaleString()} words • ${result.optimized_metrics.tokenizer_name}`;
    syncActionButtons();
  }

  /**
   * Analyze a prompt via POST /api/analyze with sequence guard so stale responses are ignored.
   */
  async function analyzePromptWithBackend(promptText, sourceLabel = '') {
    if (!apiClient || !promptText || !promptText.trim()) {
      return;
    }

    const requestSeq = ++state.analyzeRequestSeq;
    try {
      const analysis = await apiClient.analyzePrompt(promptText);
      if (requestSeq !== state.analyzeRequestSeq || state.currentPrompt !== promptText) {
        return;
      }

      state.backendOnline = true;
      setBackendState(state.lmstudioAvailable ? 'connected' : 'lmstudioOffline');
      renderOriginalAnalysis(analysis, sourceLabel);
    } catch (error) {
      if (requestSeq !== state.analyzeRequestSeq) {
        return;
      }

      state.originalAnalysis = null;
      dom.originalTokenBadge.textContent = '— tokens';
      if (!state.lastOptimization) {
        dom.metricOriginalTokens.textContent = '—';
      }

      if (error.code === 'CONNECTION_REFUSED') {
        state.backendOnline = false;
        setBackendState('disconnected');
        dom.currentPromptMeta.textContent =
          `${promptText.length.toLocaleString()} chars • Connect FastAPI backend to count exact tokens`;
      } else {
        dom.currentPromptMeta.textContent =
          `${promptText.length.toLocaleString()} chars • Token analysis failed`;
        setErrorState(formatApiErrorMessage(error));
      }
      syncActionButtons();
    }
  }

  function scheduleDirectPromptAnalysis(promptText) {
    if (state.analyzeTimerId) {
      clearTimeout(state.analyzeTimerId);
      state.analyzeTimerId = null;
    }

    if (!promptText || !promptText.trim()) {
      state.analyzeRequestSeq++;
      state.originalAnalysis = null;
      dom.originalTokenBadge.textContent = '0 tokens';
      dom.currentPromptMeta.textContent = 'Enter text or read from ChatGPT / Gemini / Claude to count tokens';
      resetOptimizedOutput();
      return;
    }

    dom.currentPromptMeta.textContent =
      `${promptText.length.toLocaleString()} chars • Counting tokens...`;

    state.analyzeTimerId = setTimeout(() => {
      state.analyzeTimerId = null;
      analyzePromptWithBackend(promptText, 'Direct input');
    }, ANALYZE_DEBOUNCE_MS);
  }

  /**
   * Check local FastAPI backend and LM Studio health via GET /api/health.
   */
  async function checkBackendHealth() {
    if (!apiClient) {
      state.backendOnline = false;
      state.lmstudioAvailable = false;
      setBackendState('disconnected');
      setErrorState('Backend API client failed to load.');
      return;
    }

    setBackendState('checking');
    try {
      const health = await apiClient.checkHealth();
      state.backendOnline = health.backend === 'online';
      state.lmstudioAvailable = Boolean(health.lmstudio_available);
      state.configuredModel = health.configured_model || 'gemma-4-e4b-it-qat';

      if (state.backendOnline && state.lmstudioAvailable) {
        setBackendState('connected');
      } else if (state.backendOnline) {
        setBackendState('lmstudioOffline');
      } else {
        setBackendState('disconnected');
      }
    } catch (error) {
      state.backendOnline = false;
      state.lmstudioAvailable = false;
      setBackendState('disconnected');

      if (error && error.code === 'INVALID_RESPONSE') {
        setErrorState(formatApiErrorMessage(error));
      }
    }
  }

  /**
   * Detect active website platform (ChatGPT, Gemini, or Unsupported) and refresh backend health.
   * Preserves any prompt currently entered in the Side Panel.
   */
  async function refreshPlatformAndBackend() {
    const seq = ++state.refreshSeq;

    // If an optimization request is in flight, update platform status silently
    // without clearing or interrupting the active optimization loading state.
    if (state.isOptimizing) {
      try {
        const tabResult = await getActiveTab();
        if (seq !== state.refreshSeq) {
          return;
        }
        if (!tabResult || typeof tabResult.id !== 'number') {
          state.activeTabId = null;
          state.adapterReady = false;
          setPlatformState('unsupported');
        } else {
          state.activeTabId = tabResult.id;
          setPlatformState(detectPlatformFromUrl(tabResult.url));
        }
      } catch (_err) {
        // Preserve in-flight optimization UI even if tab lookup briefly fails during navigation.
      }
      return;
    }

    setErrorState(null);
    setPlatformState('detecting');
    setLoadingState(true, 'Checking website and backend status...');

    try {
      const [tabResult] = await Promise.all([
        getActiveTab(),
        checkBackendHealth()
      ]);
      if (seq !== state.refreshSeq) {
        return;
      }

      let platformNotice = '';
      if (!tabResult || typeof tabResult.id !== 'number') {
        state.activeTabId = null;
        state.adapterReady = false;
        setPlatformState('unsupported');
        platformNotice = 'No active tab detected. You can type or paste a prompt directly below to optimize.';
      } else {
        state.activeTabId = tabResult.id;
        const detectedPlatform = detectPlatformFromUrl(tabResult.url);

        if (!isSupportedPlatform(detectedPlatform)) {
          state.adapterReady = false;
          setPlatformState('unsupported');
          platformNotice = 'You can type or paste any prompt directly below, or switch to ChatGPT, Gemini, or Claude to read from the page.';
        } else {
          const platformLabel = getPlatformDisplayName(detectedPlatform);
          setPlatformState(detectedPlatform);
          try {
            const adapterState = await routeAdapterMessage(tabResult.id, { type: 'PING_ADAPTER' });
            state.adapterReady = Boolean(adapterState && adapterState.ok);

            if (adapterState && adapterState.unsupportedRoute) {
              platformNotice = `${platformLabel} detected (no active chat composer on this route). You can still type a prompt directly below.`;
            } else if (adapterState && !adapterState.composerFound) {
              platformNotice = `${platformLabel} detected. Waiting for composer, or type a prompt directly below.`;
            } else {
              platformNotice = `${platformLabel} detected. Type directly below or click "Read Prompt" to load from ${platformLabel}.`;
            }
          } catch (_pingErr) {
            state.adapterReady = false;
            platformNotice = `${platformLabel} detected (refresh tab once to attach adapter), or type a prompt directly below.`;
          }
        }
      }

      if (!state.backendOnline) {
        platformNotice += ' FastAPI backend is currently offline at http://127.0.0.1:18001.';
      } else if (!state.lmstudioAvailable) {
        platformNotice += ' Backend is online, but LM Studio is offline (token counting works; optimization requires LM Studio).';
      }

      dom.placeholderNoticeText.textContent = platformNotice;

      if (state.backendOnline && state.currentPrompt.trim() && !state.originalAnalysis) {
        analyzePromptWithBackend(state.currentPrompt);
      }
    } catch (error) {
      state.adapterReady = false;
      setPlatformState('unsupported');
      setErrorState(error.message || 'Failed to detect website or backend status.');
    } finally {
      if (!state.isOptimizing && seq === state.refreshSeq) {
        setLoadingState(false);
      }
    }
  }

  /**
   * Handle direct typing or pasting inside the Side Panel prompt box.
   */
  function handleDirectPromptInput() {
    setErrorState(null);
    setSuccessState(null);
    state.currentPrompt = dom.currentPromptInput.value;
    state.originalAnalysis = null;
    resetOptimizedOutput();
    syncActionButtons();
    scheduleDirectPromptAnalysis(state.currentPrompt);
  }

  function handleClearPromptClick() {
    if (state.analyzeTimerId) {
      clearTimeout(state.analyzeTimerId);
      state.analyzeTimerId = null;
    }
    state.analyzeRequestSeq++;
    state.currentPrompt = '';
    state.originalAnalysis = null;
    dom.currentPromptInput.value = '';
    dom.originalTokenBadge.textContent = '0 tokens';
    dom.currentPromptMeta.textContent = 'Enter text or read from ChatGPT / Gemini / Claude to count tokens';
    setErrorState(null);
    setSuccessState(null);
    resetOptimizedOutput();
    dom.currentPromptInput.focus();
  }

  /**
   * Read the prompt from the active supported AI website (ChatGPT or Gemini) on user click,
   * then count tokens via POST /api/analyze.
   */
  async function handleReadPromptClick() {
    if (state.isLoading || state.isOptimizing) {
      return;
    }

    if (state.analyzeTimerId) {
      clearTimeout(state.analyzeTimerId);
      state.analyzeTimerId = null;
    }

    setErrorState(null);
    setSuccessState(null);
    setLoadingState(true, 'Reading prompt from active tab...');

    try {
      const tab = await getActiveTab();
      const detectedPlatform = tab ? detectPlatformFromUrl(tab.url) : 'unsupported';

      if (!tab || typeof tab.id !== 'number' || !isSupportedPlatform(detectedPlatform)) {
        setPlatformState('unsupported');
        setErrorState('Active tab is not a supported AI website (ChatGPT, Gemini, or Claude).');
        return;
      }

      const platformLabel = getPlatformDisplayName(detectedPlatform);
      state.activeTabId = tab.id;
      setPlatformState(detectedPlatform);
      setLoadingState(true, `Reading prompt from ${platformLabel}...`);

      let response;
      try {
        response = await routeAdapterMessage(tab.id, { type: 'READ_PROMPT' });
      } catch (_msgErr) {
        setErrorState(
          `Could not connect to the ${platformLabel} page adapter. Refresh the ${platformLabel} tab once and try again.`
        );
        return;
      }

      if (!response) {
        setErrorState(`No response received from the ${platformLabel} adapter.`);
        return;
      }

      if (!response.ok) {
        setErrorState(response.error || `${platformLabel} prompt composer is currently unavailable.`);
        return;
      }

      if (response.isEmpty) {
        state.currentPrompt = '';
        state.originalAnalysis = null;
        dom.currentPromptInput.value = '';
        dom.originalTokenBadge.textContent = '0 tokens';
        dom.currentPromptMeta.textContent =
          `${platformLabel} prompt box is empty. Type a prompt on ${platformLabel} (or directly here).`;
        resetOptimizedOutput();
        return;
      }

      state.currentPrompt = response.prompt;
      dom.currentPromptInput.value = response.prompt;
      state.originalAnalysis = null;
      resetOptimizedOutput();

      setLoadingState(true, 'Counting tokens via FastAPI...');
      await analyzePromptWithBackend(response.prompt, platformLabel);
    } catch (error) {
      setErrorState(error.message || 'Unexpected error while reading prompt.');
    } finally {
      if (!state.isOptimizing) {
        setLoadingState(false);
      }
    }
  }

  /**
   * Send the active prompt (from either direct input or supported website) to POST /api/optimize.
   */
  async function handleOptimizePromptClick() {
    if (state.isLoading || state.isOptimizing || !apiClient || apiClient.isOptimizeInFlight()) {
      return;
    }

    if (state.analyzeTimerId) {
      clearTimeout(state.analyzeTimerId);
      state.analyzeTimerId = null;
    }

    const promptText = dom.currentPromptInput.value;
    state.currentPrompt = promptText;

    if (!promptText || !promptText.trim()) {
      setErrorState('Enter a prompt or read one from ChatGPT, Gemini, or Claude before optimizing.');
      syncActionButtons();
      return;
    }

    setErrorState(null);
    setSuccessState(null);
    state.isOptimizing = true;
    const optSeq = ++state.optimizeSeq;
    const loadingLabel = promptText.length >= 1500
      ? `Optimizing large prompt via ${state.configuredModel} (local inference may take 1–3 min)...`
      : `Optimizing prompt via ${state.configuredModel}...`;
    setLoadingState(true, loadingLabel);

    try {
      const result = await apiClient.optimizePrompt(promptText);
      if (optSeq !== state.optimizeSeq) {
        return;
      }
      state.backendOnline = true;
      state.lmstudioAvailable = true;
      setBackendState('connected');
      renderOptimizationComparison(result);
    } catch (error) {
      if (optSeq !== state.optimizeSeq) {
        return;
      }
      if (error.code === 'CONNECTION_REFUSED') {
        state.backendOnline = false;
        setBackendState('disconnected');
      } else if (error.code === 'LMSTUDIO_UNAVAILABLE' || error.code === 'MODEL_NOT_LOADED') {
        state.lmstudioAvailable = false;
        setBackendState('lmstudioOffline');
      }
      setErrorState(formatApiErrorMessage(error));
    } finally {
      if (optSeq === state.optimizeSeq) {
        state.isOptimizing = false;
        setLoadingState(false);
      }
    }
  }

  /**
   * Copy optimized prompt text to clipboard with visual confirmation.
   * Never auto-pastes or auto-submits to any website.
   */
  async function handleCopyOptimizedClick() {
    const textToCopy = dom.optimizedPromptOutput.value;
    if (!textToCopy || !textToCopy.trim()) {
      setErrorState('No optimized prompt available to copy.');
      return;
    }

    setErrorState(null);

    try {
      let copied = false;
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
          await navigator.clipboard.writeText(textToCopy);
          copied = true;
        } catch (_clipboardErr) {
          copied = false;
        }
      }

      if (!copied) {
        dom.optimizedPromptOutput.focus();
        dom.optimizedPromptOutput.select();
        copied = typeof document.execCommand === 'function' && document.execCommand('copy');
      }

      if (!copied) {
        throw new Error('Clipboard access denied.');
      }

      if (state.copyTimerId) {
        clearTimeout(state.copyTimerId);
      }

      const targetLabel = isSupportedPlatform(state.activePlatform)
        ? getPlatformDisplayName(state.activePlatform)
        : 'your AI chat';

      dom.copyBtnText.textContent = 'Copied!';
      dom.copyBtn.classList.add('copied');
      setSuccessState(`Optimized prompt copied. Paste it manually into ${targetLabel} when ready.`, 3000);

      state.copyTimerId = setTimeout(() => {
        dom.copyBtnText.textContent = 'Copy Optimized Prompt';
        dom.copyBtn.classList.remove('copied');
        state.copyTimerId = null;
      }, 2000);
    } catch (_err) {
      setErrorState('Clipboard access was denied. Please select and copy the optimized prompt manually.');
    }
  }

  function registerEventListeners() {
    dom.refreshStatusBtn.addEventListener('click', () => {
      refreshPlatformAndBackend();
    });

    dom.currentPromptInput.addEventListener('input', handleDirectPromptInput);
    dom.clearPromptBtn.addEventListener('click', handleClearPromptClick);
    dom.readPromptBtn.addEventListener('click', handleReadPromptClick);
    dom.optimizeBtn.addEventListener('click', handleOptimizePromptClick);
    dom.copyBtn.addEventListener('click', handleCopyOptimizedClick);

    dom.dismissErrorBtn.addEventListener('click', () => {
      setErrorState(null);
    });

    dom.dismissSuccessBtn.addEventListener('click', () => {
      setSuccessState(null);
    });

    if (chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener((message, sender) => {
        if (chrome.runtime.id && sender && sender.id && sender.id !== chrome.runtime.id) {
          return false;
        }
        if (!message || typeof message !== 'object') {
          return false;
        }
        if (
          message.type === 'ACTIVE_TAB_CHANGED' ||
          message.type === 'CHATGPT_NAVIGATION_CHANGED' ||
          message.type === 'GEMINI_NAVIGATION_CHANGED' ||
          message.type === 'CLAUDE_NAVIGATION_CHANGED'
        ) {
          refreshPlatformAndBackend();
        }
        return false;
      });
    }

    syncActionButtons();
  }

  function init() {
    registerEventListeners();
    refreshPlatformAndBackend();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
