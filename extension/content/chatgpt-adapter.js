/**
 * AI Context Window Manager — ChatGPT Content Script Adapter
 * Phase 2: Detects ChatGPT pages, locates the active prompt composer across
 * dynamic DOM / SPA changes, and reads prompt text ONLY when requested by the user.
 *
 * Strictly read-only: never inserts, modifies, or submits prompts.
 */

(function () {
  'use strict';

  if (window.__aicwmChatGPTAdapterLoaded) {
    return;
  }
  window.__aicwmChatGPTAdapterLoaded = true;

  const PLATFORM_ID = 'chatgpt';

  // Match contenteditable="true", contenteditable="", and contenteditable="plaintext-only"
  const EDITABLE_SELECTOR = '[contenteditable]:not([contenteditable="false"])';

  // Prioritized selectors for ChatGPT's composer (ProseMirror, plaintext-only, and textarea variants)
  const COMPOSER_SELECTORS = [
    '#prompt-textarea',
    `#prompt-textarea ${EDITABLE_SELECTOR}`,
    '#prompt-textarea textarea',
    `[data-testid*="composer" i] ${EDITABLE_SELECTOR}`,
    `[data-type="unified-composer"] ${EDITABLE_SELECTOR}`,
    `main form div.ProseMirror${EDITABLE_SELECTOR}`,
    `form div.ProseMirror${EDITABLE_SELECTOR}`,
    `div.ProseMirror${EDITABLE_SELECTOR}[role="textbox"]`,
    `div.ProseMirror${EDITABLE_SELECTOR}`,
    `main form ${EDITABLE_SELECTOR}[role="textbox"]`,
    `form ${EDITABLE_SELECTOR}`,
    `main ${EDITABLE_SELECTOR}[role="textbox"]`,
    'main form textarea',
    'textarea[name="prompt-textarea"]',
    'textarea[data-id]',
    'textarea[placeholder*="Message" i]',
    'textarea[placeholder*="Ask anything" i]'
  ];

  const UNRELATED_CONTAINER_SELECTOR = [
    'nav',
    'aside',
    '[role="navigation"]',
    '[role="dialog"]',
    '[aria-modal="true"]',
    '[data-testid*="sidebar" i]',
    '[data-testid*="history" i]',
    '[data-testid*="search" i]'
  ].join(', ');

  const COMPOSER_HINT_REGEX = /message|ask|prompt|chat|reply|anything/i;
  const UNRELATED_HINT_REGEX = /search|filter|rename|title/i;

  let lastKnownUrl = window.location.href;
  let domObserver = null;

  /**
   * Verify the current frame is hosted on chatgpt.com.
   */
  function isChatGPTDomain() {
    const host = window.location.hostname.toLowerCase();
    return host === 'chatgpt.com' || host.endsWith('.chatgpt.com');
  }

  /**
   * Check whether the current route is an unsupported non-chat page (e.g. auth or read-only share).
   */
  function isUnsupportedRoute() {
    const path = window.location.pathname.toLowerCase();
    return path.startsWith('/auth/') || path.startsWith('/share/');
  }

  /**
   * Read composer hint text from attributes or child placeholder elements.
   */
  function getElementHintText(el) {
    if (!el) {
      return '';
    }
    const placeholderNode = el.querySelector ? el.querySelector('[data-placeholder]') : null;
    return [
      el.getAttribute('aria-label') || '',
      el.getAttribute('placeholder') || '',
      el.getAttribute('data-placeholder') || '',
      el.getAttribute('name') || '',
      el.id || '',
      el.getAttribute('data-testid') || '',
      placeholderNode ? (placeholderNode.getAttribute('data-placeholder') || '') : ''
    ].join(' ').trim();
  }

  /**
   * Reject sidebar search boxes, dialogs, <input> fields, and inline past-message editors.
   */
  function isUnrelatedEditable(el) {
    if (!el || !el.closest) {
      return true;
    }

    const tag = el.tagName ? el.tagName.toUpperCase() : '';
    if (tag === 'INPUT') {
      return true;
    }

    if (el.closest(UNRELATED_CONTAINER_SELECTOR)) {
      return true;
    }

    // Inline message-edit boxes live inside conversation turn articles; exclude unless explicitly focused
    if (el.closest('article, [data-testid^="conversation-turn"]') && el !== document.activeElement) {
      return true;
    }

    const role = (el.getAttribute('role') || '').toLowerCase();
    if (role === 'searchbox') {
      return true;
    }

    const hintText = getElementHintText(el);
    if (hintText && UNRELATED_HINT_REGEX.test(hintText) && !COMPOSER_HINT_REGEX.test(hintText)) {
      return true;
    }

    return false;
  }

  /**
   * Confirm an element is connected, visible, reasonably sized, and editable.
   */
  function isComposerUsable(el) {
    if (!el || !el.isConnected) {
      return false;
    }

    if (el.hidden || el.getAttribute('aria-hidden') === 'true' || el.closest('[hidden]')) {
      return false;
    }

    const tag = el.tagName ? el.tagName.toUpperCase() : '';
    if (tag === 'TEXTAREA') {
      if (el.disabled || el.readOnly) {
        return false;
      }
    } else if (tag === 'INPUT') {
      return false;
    } else if (!el.isContentEditable) {
      return false;
    }

    const style = window.getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      parseFloat(style.opacity) === 0
    ) {
      return false;
    }

    // Ignore 0px or 1px screen-reader / hidden fallback elements
    const rect = el.getBoundingClientRect();
    return rect.width >= 20 && rect.height >= 16;
  }

  /**
   * Check whether an element matches any known ChatGPT composer pattern.
   */
  function matchesComposerSelector(el) {
    if (!el || typeof el.matches !== 'function') {
      return false;
    }
    return COMPOSER_SELECTORS.some((selector) => {
      try {
        return el.matches(selector);
      } catch (_err) {
        return false;
      }
    });
  }

  /**
   * Fallback search for a visible bottom composer when exact selectors change.
   */
  function findFallbackComposer() {
    const candidates = document.querySelectorAll(`textarea, ${EDITABLE_SELECTOR}`);
    let bestCandidate = null;
    let bestScore = 0;

    for (const candidate of candidates) {
      if (!isComposerUsable(candidate) || isUnrelatedEditable(candidate)) {
        continue;
      }

      const rect = candidate.getBoundingClientRect();
      const inForm = Boolean(candidate.closest('form'));
      const inMainOrComposer = Boolean(
        candidate.closest('main, [data-testid*="composer" i], [data-type="unified-composer"]')
      );
      const hintText = getElementHintText(candidate);
      const hasComposerHint = COMPOSER_HINT_REGEX.test(hintText);
      const isTextboxRole = (candidate.getAttribute('role') || '').toLowerCase() === 'textbox';
      const inLowerViewport = rect.top >= window.innerHeight * 0.4 && rect.width >= 150;

      // Require at least one positive composer signal so arbitrary editable nodes are ignored
      if (!inForm && !inMainOrComposer && !hasComposerHint && !isTextboxRole && !inLowerViewport) {
        continue;
      }

      let score = 0;
      if (inForm) score += 50;
      if (inMainOrComposer) score += 30;
      if (candidate.isContentEditable && (candidate.classList.contains('ProseMirror') || isTextboxRole)) score += 30;
      if (hasComposerHint) score += 25;
      if (inLowerViewport) score += 20;
      if (rect.width >= 200) score += 10;

      if (score > bestScore) {
        bestScore = score;
        bestCandidate = candidate;
      }
    }

    return bestCandidate;
  }

  /**
   * Locate the currently active ChatGPT prompt composer dynamically in the live DOM.
   */
  function findActiveComposer() {
    if (!isChatGPTDomain()) {
      return null;
    }

    // 1. Prefer the currently focused element if it is a usable composer
    const activeEl = document.activeElement;
    if (
      activeEl &&
      matchesComposerSelector(activeEl) &&
      isComposerUsable(activeEl) &&
      !isUnrelatedEditable(activeEl)
    ) {
      return activeEl;
    }

    // 2. Check prioritized composer selectors
    for (const selector of COMPOSER_SELECTORS) {
      let candidates;
      try {
        candidates = document.querySelectorAll(selector);
      } catch (_err) {
        continue;
      }
      for (const candidate of candidates) {
        if (isComposerUsable(candidate) && !isUnrelatedEditable(candidate)) {
          return candidate;
        }
      }
    }

    // 3. Safe visible-composer fallback
    return findFallbackComposer();
  }

  /**
   * Remove zero-width characters sometimes injected by rich-text editors.
   */
  function cleanEditorArtifacts(text) {
    return text.replace(/[\u200B\uFEFF]/g, '').replace(/\r\n/g, '\n');
  }

  /**
   * Reliably read single-line or multiline prompt text from either a textarea or
   * ChatGPT's ProseMirror contenteditable element.
   */
  function readComposerText(composerEl) {
    if (!composerEl) {
      return '';
    }

    const tag = composerEl.tagName ? composerEl.tagName.toUpperCase() : '';
    if (tag === 'TEXTAREA' || tag === 'INPUT') {
      return cleanEditorArtifacts(composerEl.value || '');
    }

    // ProseMirror stores paragraphs inside block children (usually <p> tags).
    const rawInnerText = cleanEditorArtifacts(composerEl.innerText || '');
    if (!rawInnerText.trim()) {
      return '';
    }

    const blockChildren = Array.from(composerEl.children).filter((child) => {
      const childTag = child.tagName ? child.tagName.toUpperCase() : '';
      return ['P', 'DIV', 'PRE', 'BLOCKQUOTE', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'].includes(childTag);
    });

    if (blockChildren.length > 0) {
      const lines = blockChildren.map((block) => {
        // Strip a single trailing newline produced by ProseMirror-trailingBreak <br>
        const blockText = cleanEditorArtifacts(block.innerText || '');
        return blockText.replace(/\n$/, '');
      });
      const joined = lines.join('\n');
      return joined.trim() ? joined : '';
    }

    return rawInnerText;
  }

  /**
   * Build a standardized status payload for the Side Panel.
   */
  function getPlatformState() {
    const isChatGPT = isChatGPTDomain();
    const unsupportedRoute = isUnsupportedRoute();
    const composer = isChatGPT && !unsupportedRoute ? findActiveComposer() : null;

    return {
      ok: true,
      platform: isChatGPT ? PLATFORM_ID : 'unsupported',
      supported: isChatGPT,
      unsupportedRoute,
      composerFound: Boolean(composer),
      url: window.location.href
    };
  }

  /**
   * Read the current prompt on explicit user request.
   */
  function handleReadPromptRequest() {
    if (!isChatGPTDomain()) {
      return {
        ok: false,
        platform: 'unsupported',
        code: 'UNSUPPORTED_WEBSITE',
        error: 'Current page is not chatgpt.com.'
      };
    }

    if (isUnsupportedRoute()) {
      return {
        ok: false,
        platform: PLATFORM_ID,
        code: 'UNSUPPORTED_PAGE_STATE',
        error: 'This ChatGPT page does not have an active chat prompt box.'
      };
    }

    const composer = findActiveComposer();
    if (!composer) {
      return {
        ok: false,
        platform: PLATFORM_ID,
        code: 'COMPOSER_NOT_FOUND',
        error: 'No active ChatGPT prompt composer found. Open or start a chat and try again.'
      };
    }

    const promptText = readComposerText(composer);
    const isEmpty = promptText.trim().length === 0;

    return {
      ok: true,
      platform: PLATFORM_ID,
      prompt: isEmpty ? '' : promptText,
      isEmpty,
      characterCount: isEmpty ? 0 : promptText.length,
      url: window.location.href
    };
  }

  /**
   * Watch SPA navigation and dynamic DOM swaps so the Side Panel can stay aware
   * of page transitions without ever reading prompt text automatically.
   */
  function notifyUrlOrDomTransition() {
    const currentUrl = window.location.href;
    if (currentUrl !== lastKnownUrl) {
      lastKnownUrl = currentUrl;
      try {
        chrome.runtime.sendMessage({
          type: 'CHATGPT_NAVIGATION_CHANGED',
          state: getPlatformState()
        }, () => {
          // Ignore absence of a listening side panel when the panel is closed.
          void chrome.runtime.lastError;
        });
      } catch (_err) {
        // Extension context may be invalidated after reload.
      }
    }
  }

  function setupSpaAndDomWatchers() {
    window.addEventListener('popstate', notifyUrlOrDomTransition);

    // Observe body child mutations lightly to catch client-side route transitions
    // that replace <main> or update location without firing popstate.
    if (document.body && typeof MutationObserver !== 'undefined') {
      let checkScheduled = false;
      domObserver = new MutationObserver(() => {
        if (checkScheduled) {
          return;
        }
        checkScheduled = true;
        window.requestAnimationFrame(() => {
          checkScheduled = false;
          notifyUrlOrDomTransition();
        });
      });

      domObserver.observe(document.body, {
        childList: true,
        subtree: true
      });
    }
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (chrome.runtime && chrome.runtime.id && sender && sender.id && sender.id !== chrome.runtime.id) {
      return false;
    }
    if (!message || typeof message !== 'object') {
      return false;
    }

    if (message.type === 'PING_ADAPTER' || message.type === 'GET_PLATFORM_STATE') {
      sendResponse(getPlatformState());
      return false;
    }

    if (message.type === 'READ_PROMPT') {
      sendResponse(handleReadPromptRequest());
      return false;
    }

    return false;
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupSpaAndDomWatchers, { once: true });
  } else {
    setupSpaAndDomWatchers();
  }
})();
