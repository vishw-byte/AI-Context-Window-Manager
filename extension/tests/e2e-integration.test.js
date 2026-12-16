/**
 * Phase 8 Persistent End-to-End Integration Suite
 * Covers:
 * - Background service worker sender checks, allowlisted message routing, and platform detection
 * - Shared BackendApiClient error mapping, timeouts, and schema validation
 * - Side Panel read -> analyze -> optimize -> fallback -> clipboard resilience
 * - Legacy Web Frontend (frontend/app.js) port 18001, exact /api/analyze tokens, .toFixed(2), and fallback_reason
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const http = require('http');

const ROOT = path.resolve(__dirname, '../..');
const apiMod = require(path.join(ROOT, 'extension/shared/api-client.js'));

function makeEl(id) {
  return {
    id, value: '', textContent: '', innerHTML: '', className: '', title: '',
    disabled: false, readOnly: false, style: {}, attributes: {}, listeners: {},
    classList: {
      set: new Set(),
      add(c) { this.set.add(c); },
      remove(c) { this.set.delete(c); },
      contains(c) { return this.set.has(c); }
    },
    setAttribute(k, v) { this.attributes[k] = v; },
    getAttribute(k) { return this.attributes[k]; },
    querySelector() { return { className: '' }; },
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
    dispatch(ev) { (this.listeners[ev] || []).forEach(fn => fn({ target: this })); },
    appendChild() {},
    focus() {},
    select() {}
  };
}

const SIDEPANEL_IDS = [
  'refreshStatusBtn','platformBadge','platformText','backendBadge','backendText',
  'loadingBanner','loadingText','errorBanner','errorText','dismissErrorBtn',
  'successBanner','successText','dismissSuccessBtn','placeholderNoticeText',
  'clearPromptBtn','originalTokenBadge','currentPromptInput','currentPromptMeta',
  'readPromptBtn','optimizeBtn','optimizeBtnText','optimizedTokenBadge',
  'optimizedPromptOutput','metricOriginalTokens','metricOptimizedTokens',
  'metricSavedCell','metricTokensSaved','metricReductionCell','metricReductionPct',
  'comparisonSummary','optimizedPromptMeta','copyBtn','copyBtnText'
];

const FRONTEND_IDS = [
  'backendStatusBadge','ollamaStatusBadge','modeLabel','ollamaLabel',
  'demoBanner','demoBadge','demoBannerText','sourceIndicatorBadge','tokenizerInfoBadge',
  'loadSampleVerboseBtn','loadSampleTechBtn','customBudgetInput',
  'originalPromptInput','clearBtn','origCharCount','origWordCount','origTokenCount',
  'analyzeBtn','optimizeBtn','optimizedPromptOutput','loadingOverlay','loadingText',
  'optCharCount','optWordCount','optTokenCount','regenerateBtn','copyBtn','copyBtnText',
  'detailCharCount','detailWordCount','detailTokenCount','tokenMethodLabel',
  'budgetPercentageLabel','budgetProgressFill','budgetProgressTrack','budgetRatioText',
  'savingsBadge','compTokenizerBadge','compOriginalWords','compOptimizedWords',
  'compOriginalTokens','compOptimizedTokens','compOrigTokenLabel','compOptTokenLabel',
  'compOrigTokenSublabel','compOptTokenSublabel','compTokensSaved','compReductionPct',
  'compSavedStatBox','compReductionStatBox','compBeforePrompt','compAfterPrompt',
  'compBeforeWordsBadge','compBeforeTokensBadge','compAfterWordsBadge','compAfterTokensBadge',
  'compProviderPill','barOriginal','barOptimized','barOriginalCount','barOptimizedCount',
  'visualDeltaText','comparisonSummaryText','mlCard','mlRedundantCount','mlConstraintCount',
  'mlValidationStatus','mlModelBadge','mlSegmentsList','toast','toastMessage'
];

async function testBackgroundWorker() {
  let bgHandler = null;
  const activeTab = { id: 42, url: 'https://claude.ai/new' };
  const bgSandbox = {
    console, URL, Set,
    chrome: {
      sidePanel: { setPanelBehavior: async () => {} },
      tabs: {
        query: (_q, cb) => cb([activeTab]),
        get: (_id, cb) => cb(activeTab),
        sendMessage: (_id, payload, cb) => cb({ ok: true, platform: 'claude', prompt: 'Hello', isEmpty: false, characterCount: 5, echoed: payload.type }),
        onActivated: { addListener: () => {} },
        onUpdated: { addListener: () => {} }
      },
      runtime: {
        id: 'our-ext-id',
        lastError: null,
        getManifest: () => ({ version: '0.1.0' }),
        sendMessage: () => {},
        onInstalled: { addListener: () => {} },
        onStartup: { addListener: () => {} },
        onMessage: { addListener: (fn) => { bgHandler = fn; } }
      }
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'extension/background.js'), 'utf8'), bgSandbox);

  let rogueCalled = false;
  assert.strictEqual(bgHandler({ type: 'GET_ACTIVE_PLATFORM' }, { id: 'rogue-id' }, () => { rogueCalled = true; }), false);
  assert.strictEqual(rogueCalled, false);

  const blocked = await new Promise((resolve) =>
    bgHandler({ type: 'ROUTE_ADAPTER_MESSAGE', tabId: 42, payload: { type: 'SUBMIT_PROMPT' } }, { id: 'our-ext-id' }, resolve)
  );
  assert.strictEqual(blocked.ok, false);
  assert.strictEqual(blocked.code, 'INVALID_MESSAGE_TYPE');

  const routed = await new Promise((resolve) =>
    bgHandler({ type: 'ROUTE_ADAPTER_MESSAGE', tabId: 42, payload: { type: 'READ_PROMPT' } }, { id: 'our-ext-id' }, resolve)
  );
  assert.strictEqual(routed.ok, true);
  assert.strictEqual(routed.platform, 'claude');

  const platformRes = await new Promise((resolve) =>
    bgHandler({ type: 'GET_ACTIVE_PLATFORM' }, { id: 'our-ext-id' }, resolve)
  );
  assert.strictEqual(platformRes.platform, 'claude');
  console.log('[PASS] Background service worker routing, allowlist, and sender validation');
}

async function testSidePanelAndApiClient() {
  let serverMode = 'ok';
  const server = http.createServer((req, res) => {
    if (req.url === '/api/health') {
      if (serverMode === 'html_500') {
        res.writeHead(500, { 'Content-Type': 'text/html' });
        res.end('<html>Traceback secret</html>');
        return;
      }
      if (serverMode === 'lm_offline') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'healthy', backend: 'online', lmstudio_available: false, configured_model: 'gemma-4-e4b-it-qat', message: 'offline' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'healthy', backend: 'online', lmstudio_available: true, configured_model: 'gemma-4-e4b-it-qat', message: 'ok' }));
      return;
    }
    if (req.url === '/api/analyze') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ character_count: 23, word_count: 3, token_count: 7, is_estimate: false, tokenizer_name: 'tiktoken (cl100k_base)', context_budget: 4096, budget_utilization_pct: 0.17 }));
      return;
    }
    if (req.url === '/api/optimize') {
      if (serverMode === 'lm_offline') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'LM Studio Unavailable', message: 'LM Studio is offline.', recommendation: 'Start LM Studio on port 1234.' }));
        return;
      }
      if (serverMode === 'model_404') {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Model Not Loaded', message: 'Model not loaded.', recommendation: 'Load gemma-4-e4b-it-qat.' }));
        return;
      }
      if (serverMode === 'timeout') {
        setTimeout(() => { res.writeHead(200); res.end('{}'); }, 300);
        return;
      }
      if (serverMode === 'fallback') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          original_prompt: 'Sort numbers ascending.',
          optimized_prompt: 'Sort numbers ascending.',
          original_metrics: { character_count: 23, word_count: 3, token_count: 4, is_estimate: false, tokenizer_name: 'tiktoken (cl100k_base)' },
          optimized_metrics: { character_count: 23, word_count: 3, token_count: 4, is_estimate: false, tokenizer_name: 'tiktoken (cl100k_base)' },
          tokens_saved: 0,
          reduction_percentage: 0.0,
          model_used: 'gemma-4-e4b-it-qat',
          is_fallback: true,
          optimization_status: 'original_retained_fallback',
          ml_analysis: { fallback_reason: "Validation rejected candidate (Instruction noun: 'numbers'.)" }
        }));
        return;
      }
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          original_prompt: 'Hello! Sort numbers ascending.',
          optimized_prompt: 'Sort numbers ascending.',
          original_metrics: { character_count: 30, word_count: 4, token_count: 7, is_estimate: false, tokenizer_name: 'tiktoken (cl100k_base)' },
          optimized_metrics: { character_count: 23, word_count: 3, token_count: 4, is_estimate: false, tokenizer_name: 'tiktoken (cl100k_base)' },
          tokens_saved: 3,
          reduction_percentage: 42.86,
          model_used: 'gemma-4-e4b-it-qat',
          is_fallback: false,
          optimization_status: 'optimized'
        }));
      }, 80);
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // ApiClient fault-injection tests
  const offClient = new apiMod.BackendApiClient({ baseUrl: 'http://127.0.0.1:18998' });
  await assert.rejects(() => offClient.checkHealth(), e => e.code === 'CONNECTION_REFUSED');

  const liveClient = new apiMod.BackendApiClient({ baseUrl, timeouts: { health: 500, analyze: 500, optimize: 120 } });
  await assert.rejects(() => liveClient.optimizePrompt('   '), e => e.code === 'VALIDATION_ERROR');
  await assert.rejects(() => liveClient.optimizePrompt('a'.repeat(100001)), e => e.code === 'VALIDATION_ERROR');

  serverMode = 'html_500';
  await assert.rejects(() => liveClient.checkHealth(), e => e.code === 'HTTP_ERROR' && !e.message.includes('Traceback'));

  serverMode = 'lm_offline';
  await assert.rejects(() => liveClient.optimizePrompt('Test'), e => e.code === 'LMSTUDIO_UNAVAILABLE');

  serverMode = 'model_404';
  await assert.rejects(() => liveClient.optimizePrompt('Test'), e => e.code === 'MODEL_NOT_LOADED');

  serverMode = 'timeout';
  await assert.rejects(() => liveClient.optimizePrompt('Test'), e => e.code === 'TIMEOUT');

  // SidePanel full E2E flow across ChatGPT -> Gemini -> Claude -> Fallback -> Clipboard denied
  serverMode = 'ok';
  const els = Object.fromEntries(SIDEPANEL_IDS.map(id => [id, makeEl(id)]));
  let activeUrl = 'https://example.com/';
  let runtimeListener = null;
  let clipboardAllow = true;
  let copiedBuffer = '';

  const spSandbox = {
    console, setTimeout, clearTimeout, URL, Set,
    window: { AICWMApiClient: { BackendApiClient: class extends apiMod.BackendApiClient { constructor() { super({ baseUrl, timeouts: { health: 500, analyze: 500, optimize: 1000 } }); } } } },
    document: { readyState: 'complete', getElementById: (id) => els[id], addEventListener: () => {}, execCommand: () => false },
    navigator: { clipboard: { writeText: async (txt) => { if (!clipboardAllow) throw new Error('Denied'); copiedBuffer = txt; } } },
    chrome: {
      runtime: {
        id: 'our-ext-id',
        lastError: null,
        onMessage: { addListener: (fn) => { runtimeListener = fn; } },
        sendMessage: (msg, cb) => {
          if (msg.type === 'ROUTE_ADAPTER_MESSAGE') {
            cb({ ok: true, platform: 'gemini', isEmpty: false, prompt: 'Hello! Sort numbers ascending.', characterCount: 30 });
          }
        }
      },
      tabs: { query: (_q, cb) => cb([{ id: 1, url: activeUrl }]) }
    }
  };
  spSandbox.window.window = spSandbox.window;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'extension/sidepanel.js'), 'utf8'), spSandbox);
  await new Promise(r => setTimeout(r, 30));

  assert.strictEqual(els.platformText.textContent, 'Unsupported Website');
  assert.strictEqual(els.readPromptBtn.disabled, true);

  activeUrl = 'https://gemini.google.com/app';
  runtimeListener({ type: 'ACTIVE_TAB_CHANGED' }, { id: 'our-ext-id' });
  await new Promise(r => setTimeout(r, 30));
  assert.strictEqual(els.platformText.textContent, 'Gemini');
  assert.strictEqual(els.readPromptBtn.disabled, false);

  els.readPromptBtn.dispatch('click');
  await new Promise(r => setTimeout(r, 40));
  assert.strictEqual(els.currentPromptInput.value, 'Hello! Sort numbers ascending.');
  assert.strictEqual(els.originalTokenBadge.textContent, '7 tokens');

  els.optimizeBtn.dispatch('click');
  assert.strictEqual(els.loadingBanner.classList.contains('hidden'), false);
  // Switch tab to Claude while optimization in flight
  activeUrl = 'https://claude.ai/new';
  runtimeListener({ type: 'ACTIVE_TAB_CHANGED' }, { id: 'our-ext-id' });
  await new Promise(r => setTimeout(r, 120));

  assert.strictEqual(els.platformText.textContent, 'Claude');
  assert.strictEqual(els.optimizedPromptOutput.value, 'Sort numbers ascending.');
  assert.strictEqual(els.metricTokensSaved.textContent, '+3');
  assert.strictEqual(els.metricReductionPct.textContent, '42.86%');

  els.copyBtn.dispatch('click');
  await new Promise(r => setTimeout(r, 20));
  assert.strictEqual(copiedBuffer, 'Sort numbers ascending.');

  // Fallback with explicit reason
  serverMode = 'fallback';
  els.optimizeBtn.dispatch('click');
  await new Promise(r => setTimeout(r, 40));
  assert.strictEqual(els.metricTokensSaved.textContent, '0');
  assert.strictEqual(els.metricReductionPct.textContent, '0.00%');
  assert.ok(els.comparisonSummary.textContent.includes('Original prompt retained'));
  assert.ok(els.comparisonSummary.textContent.includes("Instruction noun: 'numbers'."), els.comparisonSummary.textContent);

  // Clipboard denied keeps output safe
  clipboardAllow = false;
  els.copyBtn.dispatch('click');
  await new Promise(r => setTimeout(r, 20));
  assert.ok(els.errorText.textContent.includes('Clipboard access was denied'));
  assert.strictEqual(els.optimizedPromptOutput.value, 'Sort numbers ascending.');

  server.close();
  console.log('[PASS] SidePanel & ApiClient E2E scenarios (unsupported, Gemini/Claude switch, fallback reason, faults, clipboard)');
}

async function testLegacyFrontend() {
  const els = Object.fromEntries(FRONTEND_IDS.map(id => [id, makeEl(id)]));
  const urlsCalled = [];
  let optMode = 'ok';

  const sandbox = {
    console, setTimeout, clearTimeout, parseInt, parseFloat, isNaN, Math, JSON,
    AbortController: class { constructor() { this.signal = {}; } abort() {} },
    document: {
      readyState: 'complete',
      getElementById: (id) => els[id] || makeEl(id),
      querySelectorAll: () => [],
      addEventListener: () => {},
      createElement: () => makeEl('dyn'),
      execCommand: () => true
    },
    window: { isSecureContext: true },
    navigator: { clipboard: { writeText: async () => {} } },
    fetch: async (url) => {
      urlsCalled.push(url);
      if (url.endsWith('/api/health')) {
        return { ok: true, status: 200, json: async () => ({ status: 'healthy', backend: 'online', lmstudio_available: true, configured_model: 'gemma-4-e4b-it-qat' }) };
      }
      if (url.endsWith('/api/analyze')) {
        return { ok: true, status: 200, json: async () => ({ character_count: 23, word_count: 3, token_count: 4, is_estimate: false, tokenizer_name: 'tiktoken (cl100k_base)', budget_utilization_pct: 0.1 }) };
      }
      if (url.endsWith('/api/optimize')) {
        if (optMode === 'fallback') {
          return {
            ok: true, status: 200, statusText: 'OK',
            json: async () => ({
              original_prompt: 'Sort numbers ascending.',
              optimized_prompt: 'Sort numbers ascending.',
              original_metrics: { character_count: 23, word_count: 3, token_count: 4, is_estimate: false, tokenizer_name: 'tiktoken (cl100k_base)' },
              optimized_metrics: { character_count: 23, word_count: 3, token_count: 4, is_estimate: false, tokenizer_name: 'tiktoken (cl100k_base)' },
              tokens_saved: 0, reduction_percentage: 0.0, model_used: 'gemma-4-e4b-it-qat',
              is_fallback: true, ml_analysis: { fallback_reason: "Validation rejected candidate (Instruction noun: 'numbers'.)", segments: [] }
            })
          };
        }
        return {
          ok: true, status: 200, statusText: 'OK',
          json: async () => ({
            original_prompt: 'Hello! Sort numbers ascending.',
            optimized_prompt: 'Sort numbers ascending.',
            original_metrics: { character_count: 30, word_count: 4, token_count: 7, is_estimate: false, tokenizer_name: 'tiktoken (cl100k_base)' },
            optimized_metrics: { character_count: 23, word_count: 3, token_count: 4, is_estimate: false, tokenizer_name: 'tiktoken (cl100k_base)' },
            tokens_saved: 3, reduction_percentage: 42.86, model_used: 'gemma-4-e4b-it-qat',
            is_fallback: false, ml_analysis: { segments: [] }
          })
        };
      }
      throw new Error(`Unexpected URL ${url}`);
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'frontend/app.js'), 'utf8'), sandbox);
  await new Promise(r => setTimeout(r, 30));

  assert.ok(urlsCalled.includes('http://127.0.0.1:18001/api/health'));
  els.originalPromptInput.value = 'Sort numbers ascending.';
  els.originalPromptInput.dispatch('input');
  await new Promise(r => setTimeout(r, 340));
  assert.strictEqual(els.origTokenCount.textContent, '4');

  els.optimizeBtn.dispatch('click');
  await new Promise(r => setTimeout(r, 30));
  assert.strictEqual(els.compReductionPct.textContent, '42.86%');

  optMode = 'fallback';
  els.optimizeBtn.dispatch('click');
  await new Promise(r => setTimeout(r, 30));
  assert.strictEqual(els.compReductionPct.textContent, '0.00%');
  assert.ok(els.comparisonSummaryText.textContent.includes("Instruction noun: 'numbers'."));
  console.log('[PASS] Legacy frontend app.js E2E checks (18001, exact /api/analyze tokens, .toFixed(2), is_fallback + reason)');
}

(async () => {
  await testBackgroundWorker();
  await testSidePanelAndApiClient();
  await testLegacyFrontend();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
