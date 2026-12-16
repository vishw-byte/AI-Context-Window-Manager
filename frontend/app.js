/**
 * AI Context Window Manager — Prompt Optimizer Frontend Logic
 * Phase 1: Interactive UI & Preview Demonstration Engine
 */

(function () {
  'use strict';

  // --- Configuration & State ---
  const CONFIG = {
    apiBase: 'http://127.0.0.1:18001/api',
    defaultBudget: 4096,
    analyzeDebounceMs: 300,
  };

  const state = {
    currentBudget: CONFIG.defaultBudget,
    originalText: '',
    optimizedText: '',
    isDemoMode: false,
    backendConnected: false,
    modelName: 'gemma-4-e4b-it-qat',
    isProcessing: false,
    lastOptimizationSource: null, // 'backend' | 'demo'
    analyzeTimerId: null,
    analyzeSeq: 0,
    stats: {
      original: { chars: 0, words: 0, tokens: 0 },
      optimized: { chars: 0, words: 0, tokens: 0 },
      tokensSaved: 0,
      reductionPct: 0.0,
    },
  };

  // Sample prompts for academic presentations & quick demonstration
  const SAMPLES = {
    verbose: `Hello there! I am hoping that you could please act as a world-class professional Python software architect and full-stack engineer. In my current project, I really need you to help me design and implement a very clean, modular, and robust REST API using FastAPI. It is really super important that the code adheres to clean architecture principles and includes proper Pydantic schemas for data validation. Also, please make sure that you do not forget to add detailed docstrings for every single function and class, because readability and code maintainability are top priorities for our team. Could you please provide the complete runnable code snippet and explain each step in detail? Thank you very much, I really appreciate your assistance!`,
    technical: `System Context: You are an AI code reviewer specialized in security vulnerability detection.
Task Instruction: Please review the following authentication service code snippet thoroughly and identify all potential security vulnerabilities including SQL injection, cross-site scripting (XSS), insecure deserialization, and improper session token handling.
Required Output Format: You must output your analysis as a strictly valid JSON array of objects, where each object contains exactly these fields: "vulnerability_type", "severity_level" (must be one of: LOW, MEDIUM, HIGH, CRITICAL), "file_location", and "recommended_remediation".
Important Constraints: Do not produce any conversational preamble, pleasantries, or concluding text outside of the raw JSON response block.`,
  };

  const DEMO_OPTIMIZATIONS = {
    verbose: `Act as a senior Python software architect. Implement a modular FastAPI REST API following clean architecture with Pydantic request/response validation schemas. Include type hints and concise docstrings for all functions and classes. Provide complete, runnable code.`,
    technical: `Role: Security Code Reviewer.
Task: Inspect the authentication service code for SQL injection, XSS, insecure deserialization, and session flaws.
Output: Return strictly a valid JSON array of objects with keys:
- "vulnerability_type" (string)
- "severity_level" ("LOW" | "MEDIUM" | "HIGH" | "CRITICAL")
- "file_location" (string)
- "recommended_remediation" (string)
Constraint: Return only the JSON payload without conversational text.`,
  };

  // --- DOM Elements ---
  const dom = {
    // Header & Badges
    backendStatusBadge: document.getElementById('backendStatusBadge'),
    ollamaStatusBadge: document.getElementById('ollamaStatusBadge'),
    modeLabel: document.getElementById('modeLabel'),
    ollamaLabel: document.getElementById('ollamaLabel'),

    // Demo Banner & Source Indicators
    demoBanner: document.getElementById('demoBanner'),
    demoBadge: document.getElementById('demoBadge'),
    demoBannerText: document.getElementById('demoBannerText'),
    sourceIndicatorBadge: document.getElementById('sourceIndicatorBadge'),
    tokenizerInfoBadge: document.getElementById('tokenizerInfoBadge'),

    // Demo Actions
    loadSampleVerboseBtn: document.getElementById('loadSampleVerboseBtn'),
    loadSampleTechBtn: document.getElementById('loadSampleTechBtn'),

    // Budget Controls
    budgetChips: document.querySelectorAll('.btn-chip'),
    customBudgetInput: document.getElementById('customBudgetInput'),

    // Section A: Original Prompt
    originalPromptInput: document.getElementById('originalPromptInput'),
    clearBtn: document.getElementById('clearBtn'),
    origCharCount: document.getElementById('origCharCount'),
    origWordCount: document.getElementById('origWordCount'),
    origTokenCount: document.getElementById('origTokenCount'),
    analyzeBtn: document.getElementById('analyzeBtn'),
    optimizeBtn: document.getElementById('optimizeBtn'),

    // Section C: Optimized Prompt
    optimizedPromptOutput: document.getElementById('optimizedPromptOutput'),
    loadingOverlay: document.getElementById('loadingOverlay'),
    loadingText: document.getElementById('loadingText'),
    optCharCount: document.getElementById('optCharCount'),
    optWordCount: document.getElementById('optWordCount'),
    optTokenCount: document.getElementById('optTokenCount'),
    regenerateBtn: document.getElementById('regenerateBtn'),
    copyBtn: document.getElementById('copyBtn'),
    copyBtnText: document.getElementById('copyBtnText'),

    // Section B: Original Analysis Card
    detailCharCount: document.getElementById('detailCharCount'),
    detailWordCount: document.getElementById('detailWordCount'),
    detailTokenCount: document.getElementById('detailTokenCount'),
    tokenMethodLabel: document.getElementById('tokenMethodLabel'),
    budgetPercentageLabel: document.getElementById('budgetPercentageLabel'),
    budgetProgressFill: document.getElementById('budgetProgressFill'),
    budgetProgressTrack: document.getElementById('budgetProgressTrack'),
    budgetRatioText: document.getElementById('budgetRatioText'),

    // Section D: Comparison Card
    savingsBadge: document.getElementById('savingsBadge'),
    compTokenizerBadge: document.getElementById('compTokenizerBadge'),
    compOriginalWords: document.getElementById('compOriginalWords'),
    compOptimizedWords: document.getElementById('compOptimizedWords'),
    compOriginalTokens: document.getElementById('compOriginalTokens'),
    compOptimizedTokens: document.getElementById('compOptimizedTokens'),
    compOrigTokenLabel: document.getElementById('compOrigTokenLabel'),
    compOptTokenLabel: document.getElementById('compOptTokenLabel'),
    compOrigTokenSublabel: document.getElementById('compOrigTokenSublabel'),
    compOptTokenSublabel: document.getElementById('compOptTokenSublabel'),
    compTokensSaved: document.getElementById('compTokensSaved'),
    compReductionPct: document.getElementById('compReductionPct'),
    compSavedStatBox: document.getElementById('compSavedStatBox'),
    compReductionStatBox: document.getElementById('compReductionStatBox'),
    compBeforePrompt: document.getElementById('compBeforePrompt'),
    compAfterPrompt: document.getElementById('compAfterPrompt'),
    compBeforeWordsBadge: document.getElementById('compBeforeWordsBadge'),
    compBeforeTokensBadge: document.getElementById('compBeforeTokensBadge'),
    compAfterWordsBadge: document.getElementById('compAfterWordsBadge'),
    compAfterTokensBadge: document.getElementById('compAfterTokensBadge'),
    compProviderPill: document.getElementById('compProviderPill'),
    barOriginal: document.getElementById('barOriginal'),
    barOptimized: document.getElementById('barOptimized'),
    barOriginalCount: document.getElementById('barOriginalCount'),
    barOptimizedCount: document.getElementById('barOptimizedCount'),
    visualDeltaText: document.getElementById('visualDeltaText'),
    comparisonSummaryText: document.getElementById('comparisonSummaryText'),

    // Section E: ML Segment Analysis
    mlCard: document.getElementById('mlCard'),
    mlModelBadge: document.getElementById('mlModelBadge'),
    mlRedundantCount: document.getElementById('mlRedundantCount'),
    mlConstraintCount: document.getElementById('mlConstraintCount'),
    mlValidationStatus: document.getElementById('mlValidationStatus'),
    mlSegmentsList: document.getElementById('mlSegmentsList'),

    // Toast
    toast: document.getElementById('toast'),
    toastMessage: document.getElementById('toastMessage'),
  };

  // --- Utility Functions ---

  /**
   * Count exact characters and words locally; token counts are fetched exclusively
   * from the FastAPI /api/analyze endpoint (tiktoken cl100k_base).
   */
  function calculateTextStats(text) {
    if (!text || text.trim().length === 0) {
      return { chars: 0, words: 0, tokens: 0 };
    }

    const chars = text.length;
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    return { chars, words, tokens: state.stats.original.tokens || 0 };
  }

  function applyExactOriginalAnalysis(data) {
    state.stats.original = {
      chars: data.character_count,
      words: data.word_count,
      tokens: data.token_count,
    };

    dom.origCharCount.textContent = data.character_count.toLocaleString();
    dom.origWordCount.textContent = data.word_count.toLocaleString();
    dom.origTokenCount.textContent = data.token_count.toLocaleString();

    dom.detailCharCount.textContent = data.character_count.toLocaleString();
    dom.detailWordCount.textContent = data.word_count.toLocaleString();
    dom.detailTokenCount.textContent = data.token_count.toLocaleString();
    dom.tokenMethodLabel.textContent = data.tokenizer_name;
    if (dom.tokenizerInfoBadge) {
      dom.tokenizerInfoBadge.textContent = `Tokenizer: ${data.tokenizer_name}`;
    }
    if (dom.compBeforeTokensBadge) {
      dom.compBeforeTokensBadge.textContent = `${data.token_count.toLocaleString()} tokens`;
    }
    if (dom.compOriginalTokens) {
      dom.compOriginalTokens.textContent = data.token_count.toLocaleString();
    }

    updateBudgetGauge();
  }

  async function fetchBackendAnalysis(promptText, showFeedbackToast = false) {
    const seq = ++state.analyzeSeq;
    const response = await fetch(`${CONFIG.apiBase}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: promptText,
        context_budget: state.currentBudget,
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const errMsg = errData.message || errData.error || `HTTP ${response.status} ${response.statusText}`;
      throw new Error(errMsg);
    }

    const data = await response.json();
    if (seq !== state.analyzeSeq || dom.originalPromptInput.value !== promptText) {
      return data;
    }

    state.backendConnected = true;
    state.isDemoMode = false;
    applyExactOriginalAnalysis(data);
    if (showFeedbackToast) {
      showToast(`Analysis complete: ${data.token_count} tokens (${data.tokenizer_name}).`, 'success');
    }
    return data;
  }

  /**
   * Display floating toast notifications
   */
  let toastTimer = null;
  function showToast(message, type = 'info') {
    if (!dom.toast) return;

    if (toastTimer) clearTimeout(toastTimer);

    dom.toast.className = 'toast';
    if (type === 'success') dom.toast.classList.add('success');
    if (type === 'error') dom.toast.classList.add('error');

    dom.toastMessage.textContent = message;
    dom.toast.classList.add('show');

    toastTimer = setTimeout(() => {
      dom.toast.classList.remove('show');
    }, 3200);
  }

  // --- Budget Management ---

  function setBudget(newBudget) {
    const budgetNum = parseInt(newBudget, 10);
    if (isNaN(budgetNum) || budgetNum < 256) return;

    state.currentBudget = budgetNum;
    dom.customBudgetInput.value = budgetNum;

    // Update chip active classes
    dom.budgetChips.forEach((chip) => {
      if (parseInt(chip.getAttribute('data-budget'), 10) === budgetNum) {
        chip.classList.add('active');
      } else {
        chip.classList.remove('active');
      }
    });

    updateBudgetGauge();
  }

  function updateBudgetGauge() {
    const tokens = state.stats.original.tokens;
    const budget = state.currentBudget;
    const ratio = budget > 0 ? (tokens / budget) * 100 : 0;
    const clampedPct = Math.min(100, ratio).toFixed(2);

    dom.budgetPercentageLabel.textContent = `${clampedPct}%`;
    dom.budgetProgressFill.style.width = `${Math.min(100, ratio)}%`;
    dom.budgetProgressTrack.setAttribute('aria-valuenow', clampedPct);
    dom.budgetRatioText.textContent = `${tokens.toLocaleString()} / ${budget.toLocaleString()} tokens`;

    if (ratio > 90) {
      dom.budgetProgressFill.style.background = 'var(--danger)';
    } else if (ratio > 70) {
      dom.budgetProgressFill.style.background = 'var(--warning)';
    } else {
      dom.budgetProgressFill.style.background = 'linear-gradient(90deg, var(--blue-primary), var(--teal-primary))';
    }
  }

  // --- Real-time Input Counter Handlers ---

  function handlePromptInput() {
    state.originalText = dom.originalPromptInput.value;
    const hasText = state.originalText.trim().length > 0;
    const textStats = calculateTextStats(state.originalText);

    // Update immediate character/word counters
    dom.origCharCount.textContent = textStats.chars.toLocaleString();
    dom.origWordCount.textContent = textStats.words.toLocaleString();
    dom.detailCharCount.textContent = textStats.chars.toLocaleString();
    dom.detailWordCount.textContent = textStats.words.toLocaleString();

    if (state.analyzeTimerId) {
      clearTimeout(state.analyzeTimerId);
      state.analyzeTimerId = null;
    }

    if (!hasText) {
      state.analyzeSeq++;
      state.stats.original = { chars: 0, words: 0, tokens: 0 };
      dom.origTokenCount.textContent = '0';
      dom.detailTokenCount.textContent = '0';
      if (dom.compBeforeTokensBadge) dom.compBeforeTokensBadge.textContent = '0 tokens';
      if (dom.compOriginalTokens) dom.compOriginalTokens.textContent = '0';
      updateBudgetGauge();
    } else {
      dom.origTokenCount.textContent = '...';
      dom.detailTokenCount.textContent = '...';
      if (dom.compBeforeTokensBadge) dom.compBeforeTokensBadge.textContent = '... tokens';

      const snapshot = state.originalText;
      state.analyzeTimerId = setTimeout(() => {
        state.analyzeTimerId = null;
        fetchBackendAnalysis(snapshot, false).catch(() => {
          if (dom.originalPromptInput.value !== snapshot) return;
          state.stats.original = { chars: textStats.chars, words: textStats.words, tokens: 0 };
          dom.origTokenCount.textContent = '—';
          dom.detailTokenCount.textContent = '—';
          dom.tokenMethodLabel.textContent = 'Backend offline (exact tiktoken unavailable)';
          if (dom.tokenizerInfoBadge) {
            dom.tokenizerInfoBadge.textContent = 'Tokenizer: Backend Offline';
          }
          if (dom.compBeforeTokensBadge) dom.compBeforeTokensBadge.textContent = '— tokens';
          if (dom.compOriginalTokens) dom.compOriginalTokens.textContent = '—';
          updateBudgetGauge();
        });
      }, CONFIG.analyzeDebounceMs);
    }

    // Update Button Disabled States
    dom.clearBtn.disabled = !hasText || state.isProcessing;
    dom.analyzeBtn.disabled = !hasText || state.isProcessing;
    dom.optimizeBtn.disabled = !hasText || state.isProcessing;

    // Live update Section D Before pane while typing
    if (dom.compBeforePrompt) {
      dom.compBeforePrompt.textContent = hasText ? state.originalText : 'Awaiting prompt input...';
    }
    if (dom.compBeforeWordsBadge) {
      dom.compBeforeWordsBadge.textContent = `${textStats.words.toLocaleString()} words`;
    }
    if (dom.compOriginalWords) {
      dom.compOriginalWords.textContent = textStats.words.toLocaleString();
    }

    // Reset comparison visual if text is cleared
    if (!hasText) {
      resetComparisonMetrics();
    }
  }

  function resetComparisonMetrics() {
    if (dom.compOriginalWords) dom.compOriginalWords.textContent = '0';
    if (dom.compOptimizedWords) dom.compOptimizedWords.textContent = '0';
    if (dom.compOriginalTokens) dom.compOriginalTokens.textContent = '0';
    if (dom.compOptimizedTokens) dom.compOptimizedTokens.textContent = '0';
    if (dom.compTokensSaved) {
      dom.compTokensSaved.textContent = '0';
      dom.compTokensSaved.className = 'comp-val saved';
    }
    if (dom.compReductionPct) {
      dom.compReductionPct.textContent = '0.00%';
      dom.compReductionPct.className = 'comp-val reduction';
    }
    if (dom.compSavedStatBox) {
      dom.compSavedStatBox.className = 'comparison-stat-item highlight-saved';
    }
    if (dom.compReductionStatBox) {
      dom.compReductionStatBox.className = 'comparison-stat-item highlight-reduction';
    }

    if (dom.compBeforePrompt) dom.compBeforePrompt.textContent = 'Awaiting prompt input...';
    if (dom.compAfterPrompt) dom.compAfterPrompt.textContent = 'Awaiting optimization...';
    if (dom.compBeforeWordsBadge) dom.compBeforeWordsBadge.textContent = '0 words';
    if (dom.compBeforeTokensBadge) dom.compBeforeTokensBadge.textContent = '0 tokens';
    if (dom.compAfterWordsBadge) dom.compAfterWordsBadge.textContent = '0 words';
    if (dom.compAfterTokensBadge) dom.compAfterTokensBadge.textContent = '0 tokens';
    if (dom.compProviderPill) {
      dom.compProviderPill.textContent = 'Awaiting optimization';
      dom.compProviderPill.className = 'provider-pill';
    }

    if (dom.barOriginal) dom.barOriginal.style.width = '0%';
    if (dom.barOptimized) dom.barOptimized.style.width = '0%';
    if (dom.barOriginalCount) dom.barOriginalCount.textContent = '0';
    if (dom.barOptimizedCount) dom.barOptimizedCount.textContent = '0';

    if (dom.savingsBadge) {
      dom.savingsBadge.className = 'badge-neutral';
      dom.savingsBadge.textContent = 'Awaiting Optimization';
    }
    if (dom.visualDeltaText) dom.visualDeltaText.textContent = 'Awaiting comparison';
    if (dom.comparisonSummaryText) {
      dom.comparisonSummaryText.textContent = 'Enter a prompt and click Optimize Prompt to view side-by-side token reduction analytics.';
    }

    if (dom.sourceIndicatorBadge) {
      dom.sourceIndicatorBadge.textContent = 'Intent-Preserving';
      dom.sourceIndicatorBadge.className = 'intent-badge';
      dom.sourceIndicatorBadge.title = 'Optimization engine source';
    }

    if (dom.mlCard) {
      dom.mlCard.style.display = 'none';
    }
  }

  // --- Optimization Engine (Phase 1 Preview Simulator) ---

  function simulateOptimization(inputText) {
    // Check if input matches one of our demo samples
    const trimmed = inputText.trim();
    if (trimmed.includes('Python software architect') || trimmed.includes('FastAPI')) {
      return DEMO_OPTIMIZATIONS.verbose;
    }
    if (trimmed.includes('security vulnerability') || trimmed.includes('vulnerability_type')) {
      return DEMO_OPTIMIZATIONS.technical;
    }

    // Generic rule-based intent-preserving compression for custom text:
    // 1. Remove polite conversational filler
    let compressed = inputText
      .replace(/\b(hello\s+there|hey\s+there|hi\s+there|good\s+morning|good\s+afternoon|good\s+evening)[,!.]?\s*/gi, '')
      .replace(/\b(i\s+am\s+hoping\s+that\s+you\s+could\s+please|could\s+you\s+please|can\s+you\s+please|would\s+you\s+kindly)\s*/gi, '')
      .replace(/\b(thank\s+you\s+very\s+much|thanks\s+in\s+advance|i\s+really\s+appreciate\s+your\s+help)[.!]*\s*/gi, '')
      .replace(/\b(in\s+my\s+current\s+project,\s*)/gi, '')
      .replace(/\b(it\s+is\s+really\s+super\s+important\s+that)\s*/gi, 'Requirement: ')
      .replace(/\b(please\s+make\s+sure\s+that\s+you\s+do\s+not\s+forget\s+to)\s*/gi, 'Ensure you ')
      .replace(/\b(as\s+a\s+matter\s+of\s+fact|needless\s+to\s+say|at\s+the\s+end\s+of\s+the\s+day),\s*/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    // Ensure it's not empty
    if (!compressed) compressed = inputText.trim();

    return compressed;
  }

  async function handleAnalyzeClick() {
    if (!state.originalText.trim()) {
      showToast('Please enter a prompt to analyze.', 'error');
      return;
    }

    try {
      await fetchBackendAnalysis(state.originalText, true);
    } catch (err) {
      console.error('[API Error] Analyze request failed:', err.message || err);
      dom.tokenMethodLabel.textContent = 'Backend offline (exact tiktoken unavailable)';
      if (dom.tokenizerInfoBadge) {
        dom.tokenizerInfoBadge.textContent = 'Tokenizer: Backend Offline';
      }
      showToast(`Analysis failed: ${err.message || 'Cannot reach FastAPI on port 18001'}`, 'error');
    }
  }

  async function handleOptimizeClick() {
    const rawInput = dom.originalPromptInput.value;
    if (!rawInput.trim()) {
      showToast('Please enter a prompt before optimizing.', 'error');
      return;
    }

    state.isProcessing = true;
    toggleProcessingState(true);

    if (!state.isDemoMode) {
      try {
        console.log('[API Request] POST /api/optimize initiated', {
          endpoint: `${CONFIG.apiBase}/optimize`,
          promptLength: rawInput.length,
          budget: state.currentBudget,
          isDemoMode: state.isDemoMode,
        });

        const response = await fetch(`${CONFIG.apiBase}/optimize`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: rawInput,
            context_budget: state.currentBudget,
          }),
        });

        console.log('[API Response] Status:', response.status, response.statusText);

        if (response.ok) {
          const data = await response.json();
          console.log('[API Response] Payload received:', {
            model_used: data.model_used,
            tokens_saved: data.tokens_saved,
            reduction_percentage: data.reduction_percentage,
            original_tokens: data.original_metrics?.token_count,
            optimized_tokens: data.optimized_metrics?.token_count,
            tokenizer: data.original_metrics?.tokenizer_name,
            is_estimate: data.original_metrics?.is_estimate,
          });

          // 1. Display exact optimized prompt as received from backend
          state.optimizedText = data.optimized_prompt;
          dom.optimizedPromptOutput.value = data.optimized_prompt;

          // 2. Exact metrics from backend response
          const origTokens = data.original_metrics.token_count;
          const optTokens = data.optimized_metrics.token_count;
          const origWords = data.original_metrics.word_count;
          const optWords = data.optimized_metrics.word_count;
          const origChars = data.original_metrics.character_count;
          const optChars = data.optimized_metrics.character_count;
          const tokensSaved = data.tokens_saved;
          const reductionPct = data.reduction_percentage;
          const isOriginalRetained = Boolean(data.is_fallback);
          const fallbackReason = (data.ml_analysis && typeof data.ml_analysis.fallback_reason === 'string')
            ? data.ml_analysis.fallback_reason
            : '';

          state.stats.original = {
            chars: origChars,
            words: origWords,
            tokens: origTokens,
          };
          state.stats.optimized = {
            chars: optChars,
            words: optWords,
            tokens: optTokens,
          };
          state.stats.tokensSaved = tokensSaved;
          state.stats.reductionPct = reductionPct;
          state.lastOptimizationSource = 'backend';

          // 3. Update Section A Input Counters consistently from backend response
          dom.origCharCount.textContent = origChars.toLocaleString();
          dom.origWordCount.textContent = origWords.toLocaleString();
          dom.origTokenCount.textContent = origTokens.toLocaleString();

          // 4. Update Section B Detailed Analysis Card consistently from backend response
          dom.detailCharCount.textContent = origChars.toLocaleString();
          dom.detailWordCount.textContent = origWords.toLocaleString();
          dom.detailTokenCount.textContent = origTokens.toLocaleString();
          dom.tokenMethodLabel.textContent = data.original_metrics.tokenizer_name;
          if (dom.tokenizerInfoBadge) {
            dom.tokenizerInfoBadge.textContent = `Tokenizer: ${data.original_metrics.tokenizer_name}`;
          }
          updateBudgetGauge();

          // 5. Update Section C Optimized Prompt Counters consistently from backend response
          dom.optCharCount.textContent = optChars.toLocaleString();
          dom.optWordCount.textContent = optWords.toLocaleString();
          dom.optTokenCount.textContent = optTokens.toLocaleString();

          // 6. Update Source Indicator Badge
          if (dom.sourceIndicatorBadge) {
            if (isOriginalRetained) {
              dom.sourceIndicatorBadge.textContent = `Original Retained (${data.model_used})`;
              dom.sourceIndicatorBadge.className = 'intent-badge demo-source';
              dom.sourceIndicatorBadge.title = fallbackReason || 'Original prompt retained safely.';
            } else {
              dom.sourceIndicatorBadge.textContent = `Live LM Studio (${data.model_used})`;
              dom.sourceIndicatorBadge.className = 'intent-badge backend-source';
              dom.sourceIndicatorBadge.title = `Optimized via live LM Studio API using model '${data.model_used}'.`;
            }
          }

          // 7. Update Section D Comparison Metrics Card
          renderComparisonMetrics({
            origText: rawInput,
            optText: data.optimized_prompt,
            origTokens: origTokens,
            optTokens: optTokens,
            origWords: origWords,
            optWords: optWords,
            tokensSavedOverride: tokensSaved,
            reductionPctOverride: reductionPct,
            source: 'backend',
            modelName: data.model_used,
            isOriginalRetained: isOriginalRetained,
            fallbackReason: fallbackReason,
            tokenizerName: data.original_metrics?.tokenizer_name,
            isEstimate: data.original_metrics?.is_estimate,
          });

          // 8. Render ML Segment Analysis Card
          if (data.ml_analysis) {
            renderMlAnalysis(data.ml_analysis);
          } else if (dom.mlCard) {
            dom.mlCard.style.display = 'none';
          }

          // 9. Enable action buttons
          dom.copyBtn.disabled = false;
          dom.regenerateBtn.disabled = false;

          if (isOriginalRetained) {
            showToast(fallbackReason ? `Original prompt retained: ${fallbackReason}` : 'Original prompt retained: No shorter version found without losing requirements.', 'info');
          } else {
            showToast(`Optimized via LM Studio (${data.model_used})! Saved ${tokensSaved} tokens (${Number(reductionPct).toFixed(2)}%).`, 'success');
          }
          return;
        } else {
          // Explicit error from backend - DO NOT fall back to simulation!
          const errData = await response.json().catch(() => ({}));
          const errMsg = errData.message || errData.error || `HTTP ${response.status} ${response.statusText}`;
          const recMsg = errData.recommendation ? ` (${errData.recommendation})` : '';
          console.error('[API Error] Backend returned non-200:', { status: response.status, details: errMsg, recommendation: errData.recommendation });
          showToast(`Optimization failed: ${errMsg}${recMsg}`, 'error');
          return;
        }
      } catch (err) {
        // Explicit network error - DO NOT silently fall back to simulation!
        console.error('[API Error] Network or fetch error:', err.message || err);
        showToast(`Backend connection failed: ${err.message || 'Cannot reach API server'}. Check server and console.`, 'error');
        return;
      } finally {
        state.isProcessing = false;
        toggleProcessingState(false);
      }
    }

    // Only run when explicitly in Demo Mode (state.isDemoMode === true)
    console.log('[Demo Mode] Running client-side preview simulation');
    setTimeout(() => {
      try {
        const optimized = simulateOptimization(rawInput);
        state.optimizedText = optimized;
        dom.optimizedPromptOutput.value = optimized;
        state.lastOptimizationSource = 'demo';

        // Calculate character/word stats without fabricating exact token counts
        const origMetrics = calculateTextStats(rawInput);
        const optMetrics = calculateTextStats(optimized);
        const tokensSaved = origMetrics.tokens - optMetrics.tokens;
        const reductionPct = origMetrics.tokens > 0 ? parseFloat(((tokensSaved / origMetrics.tokens) * 100).toFixed(2)) : 0.0;

        state.stats.original = origMetrics;
        state.stats.optimized = optMetrics;

        // Update Section A Live Counters
        dom.origCharCount.textContent = origMetrics.chars.toLocaleString();
        dom.origWordCount.textContent = origMetrics.words.toLocaleString();
        dom.origTokenCount.textContent = origMetrics.tokens.toLocaleString();

        // Update Section B Detailed Analysis Card
        dom.detailCharCount.textContent = origMetrics.chars.toLocaleString();
        dom.detailWordCount.textContent = origMetrics.words.toLocaleString();
        dom.detailTokenCount.textContent = origMetrics.tokens.toLocaleString();
        updateBudgetGauge();

        // Update Section C Live Counters
        dom.optCharCount.textContent = optMetrics.chars.toLocaleString();
        dom.optWordCount.textContent = optMetrics.words.toLocaleString();
        dom.optTokenCount.textContent = optMetrics.tokens.toLocaleString();

        // Update Source Indicator Badge
        if (dom.sourceIndicatorBadge) {
          dom.sourceIndicatorBadge.textContent = 'Preview Simulation (Demo)';
          dom.sourceIndicatorBadge.className = 'intent-badge demo-source';
          dom.sourceIndicatorBadge.title = 'Client-side heuristic simulation. Connect FastAPI & LM Studio for real AI optimization.';
        }

        // Enable copy and regenerate
        dom.copyBtn.disabled = false;
        dom.regenerateBtn.disabled = false;

        const computedTokensSaved = origMetrics.tokens - optMetrics.tokens;
        const computedReductionPct = origMetrics.tokens > 0 ? parseFloat(((computedTokensSaved / origMetrics.tokens) * 100).toFixed(2)) : 0.0;

        // Update Section D Comparison Card
        renderComparisonMetrics({
          origText: rawInput,
          optText: optimized,
          origTokens: origMetrics.tokens,
          optTokens: optMetrics.tokens,
          origWords: origMetrics.words,
          optWords: optMetrics.words,
          tokensSavedOverride: computedTokensSaved,
          reductionPctOverride: computedReductionPct,
          source: 'demo',
          modelName: '',
          isOriginalRetained: false,
          tokenizerName: 'Standard Token Estimate (~4 chars/token)',
          isEstimate: true,
        });

        showToast('Prompt optimized via local simulation (Demo Mode).', 'info');
      } catch (err) {
        console.error('[Demo Error] Simulation error:', err);
        showToast('Failed to optimize prompt in demo mode.', 'error');
      } finally {
        state.isProcessing = false;
        toggleProcessingState(false);
      }
    }, 750);
  }

  function renderComparisonMetrics(options) {
    // Support both configuration object argument and legacy positional arguments
    let origText = '';
    let optText = '';
    let origTokens = 0;
    let optTokens = 0;
    let origWords = 0;
    let optWords = 0;
    let tokensSavedOverride = null;
    let reductionPctOverride = null;
    let source = 'backend';
    let modelName = '';
    let isOriginalRetained = false;
    let fallbackReason = '';
    let tokenizerName = '';
    let isEstimate = false;

    if (typeof options === 'object' && options !== null && !('nodeType' in options)) {
      origText = options.origText || state.originalText || '';
      optText = options.optText || state.optimizedText || '';
      origTokens = options.origTokens || 0;
      optTokens = options.optTokens || 0;
      origWords = options.origWords || 0;
      optWords = options.optWords || 0;
      tokensSavedOverride = options.tokensSavedOverride;
      reductionPctOverride = options.reductionPctOverride;
      source = options.source || 'backend';
      modelName = options.modelName || '';
      isOriginalRetained = Boolean(options.isOriginalRetained);
      fallbackReason = options.fallbackReason || '';
      tokenizerName = options.tokenizerName || '';
      isEstimate = Boolean(options.isEstimate);
    } else {
      // Positional args fallback
      origTokens = arguments[0] || 0;
      optTokens = arguments[1] || 0;
      origWords = arguments[2] || 0;
      optWords = arguments[3] || 0;
      tokensSavedOverride = arguments[4];
      reductionPctOverride = arguments[5];
      source = arguments[6] || 'backend';
      modelName = arguments[7] || '';
      isOriginalRetained = Boolean(arguments[8]);
      origText = state.originalText || '';
      optText = state.optimizedText || '';
    }

    const tokensSaved = typeof tokensSavedOverride === 'number'
      ? tokensSavedOverride
      : (origTokens - optTokens);

    const reductionPct = typeof reductionPctOverride === 'number'
      ? reductionPctOverride.toFixed(2)
      : (origTokens > 0 ? ((tokensSaved / origTokens) * 100).toFixed(2) : '0.00');

    state.stats.tokensSaved = tokensSaved;
    state.stats.reductionPct = parseFloat(reductionPct);

    // 1. Render Before and After Prompt Texts
    if (dom.compBeforePrompt) {
      dom.compBeforePrompt.textContent = origText || 'Awaiting prompt input...';
    }
    if (dom.compAfterPrompt) {
      dom.compAfterPrompt.textContent = optText || 'Awaiting optimization...';
    }

    if (dom.compBeforeWordsBadge) {
      dom.compBeforeWordsBadge.textContent = `${origWords.toLocaleString()} words`;
    }
    if (dom.compBeforeTokensBadge) {
      dom.compBeforeTokensBadge.textContent = `${origTokens.toLocaleString()} tokens${isEstimate ? ' (est.)' : ''}`;
    }
    if (dom.compAfterWordsBadge) {
      dom.compAfterWordsBadge.textContent = `${optWords.toLocaleString()} words`;
    }
    if (dom.compAfterTokensBadge) {
      dom.compAfterTokensBadge.textContent = `${optTokens.toLocaleString()} tokens${isEstimate ? ' (est.)' : ''}`;
    }

    // 2. Render Numerical Stats Grid
    if (dom.compOriginalWords) dom.compOriginalWords.textContent = origWords.toLocaleString();
    if (dom.compOptimizedWords) dom.compOptimizedWords.textContent = optWords.toLocaleString();
    if (dom.compOriginalTokens) dom.compOriginalTokens.textContent = origTokens.toLocaleString();
    if (dom.compOptimizedTokens) dom.compOptimizedTokens.textContent = optTokens.toLocaleString();

    // Tokenizer labels
    const methodText = tokenizerName || (isEstimate ? 'Standard Token Estimate (~4 chars/token)' : 'tiktoken (cl100k_base)');
    if (dom.compTokenizerBadge) {
      dom.compTokenizerBadge.textContent = `Tokenizer: ${methodText}`;
    }
    if (dom.compOrigTokenSublabel) {
      dom.compOrigTokenSublabel.textContent = isEstimate ? 'Est. (~4 chars/tok)' : 'cl100k_base BPE';
    }
    if (dom.compOptTokenSublabel) {
      dom.compOptTokenSublabel.textContent = isEstimate ? 'Est. (~4 chars/tok)' : 'cl100k_base BPE';
    }

    const isLive = source === 'backend';
    const effectiveModel = modelName || state.modelName || 'gemma-4-e4b-it-qat';
    let sourceTag = '';

    if (dom.compProviderPill) {
      if (isOriginalRetained) {
        dom.compProviderPill.textContent = 'Fallback: Retained';
        dom.compProviderPill.className = 'provider-pill fallback';
        sourceTag = ` [Fallback: ${effectiveModel}]`;
      } else if (isLive) {
        dom.compProviderPill.textContent = `LM Studio: ${effectiveModel}`;
        dom.compProviderPill.className = 'provider-pill live';
        sourceTag = ` [LM Studio: ${effectiveModel}]`;
      } else {
        dom.compProviderPill.textContent = 'Demo Simulation';
        dom.compProviderPill.className = 'provider-pill demo';
        sourceTag = ' [Demo Simulation]';
      }
    }

    // Format savings honestly without fabricating results
    if (isOriginalRetained) {
      dom.compTokensSaved.textContent = '0';
      dom.compTokensSaved.className = 'comp-val';
      dom.compTokensSaved.style.color = 'var(--text-muted)';
      dom.compReductionPct.textContent = '0.00%';
      dom.compReductionPct.className = 'comp-val';
      dom.compReductionPct.style.color = 'var(--text-muted)';

      if (dom.compSavedStatBox) dom.compSavedStatBox.className = 'comparison-stat-item';
      if (dom.compReductionStatBox) dom.compReductionStatBox.className = 'comparison-stat-item';

      dom.savingsBadge.className = 'badge-neutral';
      dom.savingsBadge.textContent = `Original Prompt Retained${sourceTag}`;
      dom.visualDeltaText.textContent = 'Original retained (0 saved)';
      dom.comparisonSummaryText.textContent = fallbackReason
        ? `Original prompt retained (${effectiveModel}): ${fallbackReason}`
        : `No shorter valid compression was achieved while preserving essential requirements. The original prompt (${origTokens} tokens) was retained.`;
    } else if (tokensSaved > 0) {
      dom.compTokensSaved.textContent = `+${tokensSaved.toLocaleString()}`;
      dom.compTokensSaved.className = 'comp-val saved';
      dom.compTokensSaved.style.color = 'var(--teal-primary)';
      dom.compReductionPct.textContent = `${reductionPct}%`;
      dom.compReductionPct.className = 'comp-val reduction';
      dom.compReductionPct.style.color = 'var(--success)';

      if (dom.compSavedStatBox) dom.compSavedStatBox.className = 'comparison-stat-item highlight-saved';
      if (dom.compReductionStatBox) dom.compReductionStatBox.className = 'comparison-stat-item highlight-reduction';

      dom.savingsBadge.className = 'badge-success';
      dom.savingsBadge.textContent = `${reductionPct}% Token Reduction${sourceTag}`;
      dom.visualDeltaText.textContent = `${tokensSaved} tokens freed`;
      dom.comparisonSummaryText.innerHTML = `Optimization reduced prompt size by <strong>${tokensSaved} tokens (${reductionPct}%)</strong> while retaining essential context. Word count decreased from ${origWords} to ${optWords}.${isLive ? ' Evaluated with exact <code>cl100k_base</code> tiktoken BPE.' : ''}`;
    } else if (tokensSaved === 0) {
      dom.compTokensSaved.textContent = '0';
      dom.compTokensSaved.className = 'comp-val';
      dom.compTokensSaved.style.color = 'var(--text-muted)';
      dom.compReductionPct.textContent = '0.00%';
      dom.compReductionPct.className = 'comp-val';
      dom.compReductionPct.style.color = 'var(--text-muted)';

      if (dom.compSavedStatBox) dom.compSavedStatBox.className = 'comparison-stat-item';
      if (dom.compReductionStatBox) dom.compReductionStatBox.className = 'comparison-stat-item';

      dom.savingsBadge.className = 'badge-neutral';
      dom.savingsBadge.textContent = `Zero Token Delta${sourceTag}`;
      dom.visualDeltaText.textContent = 'Identical token footprint';
      dom.comparisonSummaryText.textContent = `The prompt retained identical token count (${optTokens} tokens). No token reduction was produced.${isLive ? ' (Verified by exact BPE tokenizer)' : ''}`;
    } else {
      // Prompt increased in size (negative savings / expanded)
      dom.compTokensSaved.textContent = `${tokensSaved.toLocaleString()}`;
      dom.compTokensSaved.className = 'comp-val expanded';
      dom.compTokensSaved.style.color = 'var(--danger)';
      dom.compReductionPct.textContent = `${reductionPct}%`;
      dom.compReductionPct.className = 'comp-val expanded';
      dom.compReductionPct.style.color = 'var(--danger)';

      if (dom.compSavedStatBox) dom.compSavedStatBox.className = 'comparison-stat-item highlight-expanded';
      if (dom.compReductionStatBox) dom.compReductionStatBox.className = 'comparison-stat-item highlight-expanded';

      dom.savingsBadge.className = 'badge-danger';
      dom.savingsBadge.textContent = `Token Footprint Expanded${sourceTag}`;
      dom.visualDeltaText.textContent = `${Math.abs(tokensSaved)} additional tokens`;
      dom.comparisonSummaryText.textContent = `The optimized prompt expanded by ${Math.abs(tokensSaved)} tokens (${reductionPct}%) for disambiguation or explicit requirements.${isLive ? ' (Verified by exact BPE tokenizer)' : ''}`;
    }

    // Comparative Visual Progress Bar
    const maxBarTokens = Math.max(origTokens, optTokens, 1);
    const origWidth = Math.min(100, (origTokens / maxBarTokens) * 100);
    const optWidth = Math.min(100, (optTokens / maxBarTokens) * 100);

    dom.barOriginal.style.width = `${origWidth}%`;
    dom.barOptimized.style.width = `${optWidth}%`;
    dom.barOriginalCount.textContent = origTokens.toLocaleString();
    dom.barOptimizedCount.textContent = optTokens.toLocaleString();
  }

  function renderMlAnalysis(mlData) {
    if (!dom.mlCard) return;

    if (!mlData || !mlData.segments || mlData.segments.length === 0) {
      dom.mlCard.style.display = 'none';
      return;
    }

    dom.mlCard.style.display = 'block';

    const redCount = mlData.redundant_segments ? mlData.redundant_segments.length : 0;
    const constCount = mlData.essential_constraints ? mlData.essential_constraints.length : 0;
    const isValid = mlData.validation_passed;

    if (dom.mlRedundantCount) dom.mlRedundantCount.textContent = redCount;
    if (dom.mlConstraintCount) dom.mlConstraintCount.textContent = constCount;
    if (dom.mlValidationStatus) {
      if (isValid) {
        dom.mlValidationStatus.textContent = 'Mandatory Checks Passed';
        dom.mlValidationStatus.style.color = 'var(--success)';
        dom.mlValidationStatus.title = 'All structural constraints, formulas, numbers, error types, and identifiers preserved. Lightweight validator does not guarantee full semantic equivalence.';
      } else {
        dom.mlValidationStatus.textContent = 'Violated (Original Retained)';
        dom.mlValidationStatus.style.color = 'var(--danger)';
        const missingText = (mlData.missing_constraints && mlData.missing_constraints.length > 0)
          ? mlData.missing_constraints.join('; ')
          : 'Candidate omitted required technical constraints';
        dom.mlValidationStatus.title = `Validation failed: ${missingText}`;
      }
    }

    if (dom.mlModelBadge && mlData.classifier_metrics && mlData.classifier_metrics.accuracy) {
      const accPct = (mlData.classifier_metrics.accuracy * 100).toFixed(1);
      dom.mlModelBadge.textContent = `scikit-learn (TF-IDF + LogReg | Test Acc: ${accPct}%)`;
    }

    if (dom.mlSegmentsList) {
      dom.mlSegmentsList.innerHTML = '';
      mlData.segments.forEach((seg) => {
        const item = document.createElement('div');
        let typeClass = 'context';
        let badgeClass = 'context';
        let badgeLabel = 'Context';

        if (seg.is_redundant) {
          typeClass = 'redundant';
          badgeClass = 'redundant';
          badgeLabel = 'Redundant / Filler';
        } else if (seg.is_essential) {
          typeClass = 'essential';
          badgeClass = 'essential';
          badgeLabel = 'Essential Task';
        } else if (seg.is_constraint) {
          typeClass = 'constraint';
          badgeClass = 'constraint';
          badgeLabel = 'Constraint';
        }

        item.className = `ml-segment-item ${typeClass}`;
        const confPct = Math.round((seg.confidence || 0) * 100);

        item.innerHTML = `
          <div class="ml-segment-text">${escapeHtml(seg.segment)}</div>
          <span class="ml-segment-badge ${badgeClass}" title="${escapeHtml(seg.label_description || '')} (${confPct}% confidence)">${badgeLabel} (${confPct}%)</span>
        `;
        dom.mlSegmentsList.appendChild(item);
      });
    }
  }

  function escapeHtml(str) {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function toggleProcessingState(isBusy) {
    if (isBusy) {
      dom.loadingOverlay.classList.add('active');
      dom.analyzeBtn.disabled = true;
      dom.optimizeBtn.disabled = true;
      dom.clearBtn.disabled = true;
      dom.regenerateBtn.disabled = true;
      dom.copyBtn.disabled = true;
    } else {
      dom.loadingOverlay.classList.remove('active');
      const hasText = dom.originalPromptInput.value.trim().length > 0;
      dom.analyzeBtn.disabled = !hasText;
      dom.optimizeBtn.disabled = !hasText;
      dom.clearBtn.disabled = !hasText;
      dom.regenerateBtn.disabled = !dom.optimizedPromptOutput.value.trim();
      dom.copyBtn.disabled = !dom.optimizedPromptOutput.value.trim();
    }
  }

  // --- Copy to Clipboard Functionality ---

  async function handleCopyClick() {
    const textToCopy = dom.optimizedPromptOutput.value;
    if (!textToCopy.trim()) {
      showToast('No optimized prompt available to copy.', 'error');
      return;
    }

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        // Fallback for non-https or older environments
        dom.optimizedPromptOutput.select();
        document.execCommand('copy');
      }

      // Visual feedback on button
      const originalText = dom.copyBtnText.textContent;
      dom.copyBtnText.textContent = 'Copied to Clipboard!';
      dom.copyBtn.classList.remove('btn-teal');
      dom.copyBtn.classList.add('btn-primary');

      showToast('Optimized prompt copied to clipboard!', 'success');

      setTimeout(() => {
        dom.copyBtnText.textContent = originalText;
        dom.copyBtn.classList.remove('btn-primary');
        dom.copyBtn.classList.add('btn-teal');
      }, 2000);
    } catch (err) {
      console.error('Clipboard copy error:', err);
      showToast('Could not access clipboard. Please copy manually.', 'error');
    }
  }

  // --- Clear & Reset ---

  function handleClearClick() {
    dom.originalPromptInput.value = '';
    state.originalText = '';
    handlePromptInput();
    dom.originalPromptInput.focus();
    showToast('Input cleared.', 'info');
  }

  // --- Sample Prompt Loaders ---

  function loadSample(key) {
    const sampleText = SAMPLES[key];
    if (!sampleText) return;

    dom.originalPromptInput.value = sampleText;
    handlePromptInput();
    showToast(`Loaded ${key} sample prompt. Click "Optimize Prompt" to test!`, 'info');
  }

  // --- Optional Backend Health Check Ping ---

  async function checkBackendHealth() {
    try {
      console.log('[Health Check] Pinging backend at:', `${CONFIG.apiBase}/health`);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);

      const response = await fetch(`${CONFIG.apiBase}/health`, {
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      console.log('[Health Check] Status:', response.status);

      if (response.ok) {
        const data = await response.json();
        console.log('[Health Check] Health data received:', {
          status: data.status,
          backend: data.backend,
          lmstudio_available: data.lmstudio_available,
          configured_model: data.configured_model,
        });

        const isAiAvailable = Boolean(data.lmstudio_available || data.ollama_available);
        const modelName = data.configured_model || 'gemma-4-e4b-it-qat';
        state.modelName = modelName;
        state.backendConnected = true;

        if (isAiAvailable) {
          state.isDemoMode = false;
          dom.modeLabel.textContent = 'FastAPI Connected';
          dom.backendStatusBadge.querySelector('.status-dot').className = 'status-dot online';

          dom.ollamaLabel.textContent = `Online (${modelName})`;
          dom.ollamaStatusBadge.querySelector('.status-dot').className = 'status-dot online';

          if (dom.demoBanner) {
            dom.demoBanner.classList.add('connected');
            if (dom.demoBadge) dom.demoBadge.textContent = 'LIVE BACKEND ACTIVE';
            if (dom.demoBannerText) {
              dom.demoBannerText.innerHTML = `<strong>Backend Connected:</strong> Real-time LM Studio optimization (<code>${escapeHtml(modelName)}</code>) and exact tiktoken counting active.`;
            }
          }
        } else {
          // Backend is running, but LM Studio server or model is not ready
          state.isDemoMode = false;
          dom.modeLabel.textContent = 'FastAPI Connected';
          dom.backendStatusBadge.querySelector('.status-dot').className = 'status-dot online';

          dom.ollamaLabel.textContent = 'LM Studio Offline';
          dom.ollamaStatusBadge.querySelector('.status-dot').className = 'status-dot offline';

          if (dom.demoBanner) {
            dom.demoBanner.classList.remove('connected');
            if (dom.demoBadge) dom.demoBadge.textContent = 'AI ENGINE OFFLINE';
            if (dom.demoBannerText) {
              dom.demoBannerText.innerHTML = `<strong>LM Studio Offline:</strong> Start LM Studio on port 1234 to enable live optimization. Token analysis is operational.`;
            }
          }
        }
      } else {
        throw new Error(`Health check returned HTTP ${response.status}`);
      }
    } catch (err) {
      console.warn('[Health Check] Backend unreachable. Running in Preview Demo mode:', err.message || err);
      state.isDemoMode = true;
      state.backendConnected = false;
      dom.modeLabel.textContent = 'Preview Demo';
      dom.backendStatusBadge.querySelector('.status-dot').className = 'status-dot demo';
      dom.ollamaLabel.textContent = 'LM Studio (Standby)';
      dom.ollamaStatusBadge.querySelector('.status-dot').className = 'status-dot standby';

      if (dom.demoBanner) {
        dom.demoBanner.classList.remove('connected');
        if (dom.demoBadge) dom.demoBadge.textContent = 'PHASE 1 UI PREVIEW';
        if (dom.demoBannerText) {
          dom.demoBannerText.innerHTML = `<strong>Interactive Demo Mode Active:</strong> Backend offline. Using client-side simulation.`;
        }
      }
    }
  }

  // --- Event Listener Registration ---

  function registerEvents() {
    // Input events
    dom.originalPromptInput.addEventListener('input', handlePromptInput);

    // Button actions
    dom.analyzeBtn.addEventListener('click', handleAnalyzeClick);
    dom.optimizeBtn.addEventListener('click', handleOptimizeClick);
    dom.regenerateBtn.addEventListener('click', handleOptimizeClick);
    dom.clearBtn.addEventListener('click', handleClearClick);
    dom.copyBtn.addEventListener('click', handleCopyClick);

    // Demo samples
    dom.loadSampleVerboseBtn.addEventListener('click', () => loadSample('verbose'));
    dom.loadSampleTechBtn.addEventListener('click', () => loadSample('technical'));

    // Context budget chips
    dom.budgetChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        const budget = chip.getAttribute('data-budget');
        setBudget(budget);
      });
    });

    // Custom budget input
    dom.customBudgetInput.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      if (!isNaN(val) && val > 0) {
        state.currentBudget = val;
        dom.budgetChips.forEach((chip) => chip.classList.remove('active'));
        updateBudgetGauge();
      }
    });

    // Keyboard shortcut: Ctrl+Enter / Cmd+Enter to optimize
    dom.originalPromptInput.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (!dom.optimizeBtn.disabled) {
          handleOptimizeClick();
        }
      }
    });
  }

  // --- Initialization ---

  function init() {
    registerEvents();
    setBudget(CONFIG.defaultBudget);
    handlePromptInput();
    checkBackendHealth().then(() => {
      if (state.backendConnected && dom.originalPromptInput.value.trim()) {
        fetchBackendAnalysis(dom.originalPromptInput.value, false).catch(() => {});
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
