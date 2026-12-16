/**
 * AI Context Window Manager — Gemini Content Script Adapter
 * Phase 5: Detects Google Gemini (gemini.google.com), locates the active
 * rich-text prompt composer across dynamic DOM / SPA transitions, and reads
 * prompt text ONLY when explicitly requested by the user.
 *
 * Strictly read-only: never inserts, modifies, or submits prompts.
 */

(function () {
  'use strict';

  if (window.__aicwmGeminiAdapterLoaded) {
    return;
  }
  window.__aicwmGeminiAdapterLoaded = true;

  const PLATFORM_ID = 'gemini';
  const EDITABLE_SELECTOR = '[contenteditable]:not([contenteditable="false"])';

  // Prioritized selectors for Gemini's rich-textarea / Quill composer
  const COMPOSER_SELECTORS = [
    `rich-textarea .ql-editor${EDITABLE_SELECTOR}`,
    `rich-textarea ${EDITABLE_SELECTOR}[role="textbox"]`,
    `rich-textarea ${EDITABLE_SELECTOR}`,
    `.input-area-container .ql-editor${EDITABLE_SELECTOR}`,
    `input-area-v2 ${EDITABLE_SELECTOR}`,
    `div.ql-editor${EDITABLE_SELECTOR}[role="textbox"]`,
    `div.ql-editor${EDITABLE_SELECTOR}`,
    `div${EDITABLE_SELECTOR}[aria-label*="prompt" i]`,
    `div${EDITABLE_SELECTOR}[aria-label*="Gemini" i]`,
    `div${EDITABLE_SELECTOR}[data-placeholder*="Ask Gemini" i]`,
    `div${EDITABLE_SELECTOR}[role="textbox"]`,
    'rich-textarea textarea'
  ];

  const UNRELATED_CONTAINER_SELECTOR = [
    'nav',
    'aside',
    'bard-sidenav',
    'mat-sidenav',
    '[role="navigation"]',
    '[role="dialog"]',
    '[aria-modal="true"]',
    '[data-testid*="sidebar" i]',
    '[data-testid*="sidenav" i]',
    '[data-testid*="history" i]',
    '[data-testid*="search" i]',
    'user-query'
  ].join(', ');

  const COMPOSER_HINT_REGEX = /prompt|gemini|ask|message|enter a prompt/i;
  const UNRELATED_HINT_REGEX = /search|filter|rename|title/i;

  let lastKnownUrl = window.location.href;
  let domObserver = null;
  let mutationTimerId = null;

  /**
   * Verify the current page is hosted on gemini.google.com.
   */
  function isGeminiDomain() {
    const host = window.location.hostname.toLowerCase();
    return host === 'gemini.google.com';
  }

  /**
   * Detect Gemini routes that do not expose an active chat composer.
   */
  function isUnsupportedRoute() {
    const path = window.location.pathname.toLowerCase();
    return (
      path.startsWith('/faq') ||
      path.startsWith('/updates') ||
      path.startsWith('/advanced') ||
      path.startsWith('/share/')
    );
  }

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
      el.className && typeof el.className === 'string' ? el.className : '',
      el.getAttribute('data-testid') || '',
      placeholderNode ? (placeholderNode.getAttribute('data-placeholder') || '') : ''
    ].join(' ').trim();
  }

  function isUnrelatedEditable(el) {
    if (!el || !el.closest) {
      return true;
    }

    const tag = el.tagName ? el.tagName.toUpperCase() : '';
    if (tag === 'INPUT') {
      return true;
    }

    // Inline message edit boxes inside past user queries should not override the main composer unless focused
    if (el.closest(UNRELATED_CONTAINER_SELECTOR) && el !== document.activeElement) {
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

    const rect = el.getBoundingClientRect();
    return rect.width >= 20 && rect.height >= 16;
  }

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
   * Search inside open Shadow DOMs of rich-textarea custom elements if needed.
   */
  function findComposerInShadowRoots() {
    const hosts = document.querySelectorAll('rich-textarea, input-area-v2');
    for (const host of hosts) {
      if (!host.shadowRoot) {
        continue;
      }
      const candidates = host.shadowRoot.querySelectorAll(`textarea, ${EDITABLE_SELECTOR}`);
      for (const candidate of candidates) {
        if (isComposerUsable(candidate) && !isUnrelatedEditable(candidate)) {
          return candidate;
        }
      }
    }
    return null;
  }

  /**
   * Safe fallback if Gemini updates classes around its bottom prompt composer.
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
      const inRichTextarea = Boolean(candidate.closest('rich-textarea, input-area-v2, .input-area-container'));
      const inMainOrForm = Boolean(candidate.closest('main, form'));
      const hintText = getElementHintText(candidate);
      const hasComposerHint = COMPOSER_HINT_REGEX.test(hintText);
      const isTextboxRole = (candidate.getAttribute('role') || '').toLowerCase() === 'textbox';
      const inLowerViewport = rect.top >= window.innerHeight * 0.4 && rect.width >= 150;

      if (!inRichTextarea && !inMainOrForm && !hasComposerHint && !isTextboxRole && !inLowerViewport) {
        continue;
      }

      let score = 0;
      if (inRichTextarea) score += 60;
      if (candidate.classList.contains('ql-editor')) score += 35;
      if (isTextboxRole) score += 25;
      if (hasComposerHint) score += 25;
      if (inMainOrForm) score += 20;
      if (inLowerViewport) score += 15;
      if (rect.width >= 200) score += 10;

      if (score > bestScore) {
        bestScore = score;
        bestCandidate = candidate;
      }
    }

    return bestCandidate;
  }

  /**
   * Locate Gemini's currently active prompt composer dynamically in the live DOM.
   */
  function findActiveComposer() {
    if (!isGeminiDomain()) {
      return null;
    }

    const activeEl = document.activeElement;
    if (
      activeEl &&
      matchesComposerSelector(activeEl) &&
      isComposerUsable(activeEl) &&
      !isUnrelatedEditable(activeEl)
    ) {
      return activeEl;
    }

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

    const shadowCandidate = findComposerInShadowRoots();
    if (shadowCandidate) {
      return shadowCandidate;
    }

    return findFallbackComposer();
  }

  function cleanEditorArtifacts(text) {
    return text.replace(/[\u200B\uFEFF]/g, '').replace(/\r\n/g, '\n');
  }

  function isElementHiddenNode(node) {
    if (!node || node.nodeType !== 1) {
      return false;
    }
    if (node.hidden || (node.getAttribute && node.getAttribute('aria-hidden') === 'true')) {
      return true;
    }
    if (node.classList && node.classList.contains('ql-ui')) {
      return true;
    }
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      try {
        const style = window.getComputedStyle(node);
        if (style && (style.display === 'none' || style.visibility === 'hidden')) {
          return true;
        }
      } catch (_err) {
        // Ignore nodes not attached to layout/computed style in test stubs.
      }
    }
    return false;
  }

  function getQuillIndentLevel(el) {
    if (!el || !el.className || typeof el.className !== 'string') {
      return 0;
    }
    const match = el.className.match(/\bql-indent-(\d+)\b/);
    return match ? parseInt(match[1], 10) : 0;
  }

  function extractInlineText(node, skipListContainers = false) {
    if (!node) {
      return '';
    }
    if (node.nodeType === 3) {
      return cleanEditorArtifacts(node.nodeValue || '');
    }
    if (node.nodeType !== 1 || isElementHiddenNode(node)) {
      return '';
    }

    const tag = node.tagName ? node.tagName.toUpperCase() : '';
    if (tag === 'BR') {
      return '\n';
    }
    if (skipListContainers && (tag === 'UL' || tag === 'OL')) {
      return '';
    }

    const childNodes = node.childNodes && node.childNodes.length > 0
      ? Array.from(node.childNodes)
      : (node.children ? Array.from(node.children) : []);

    if (childNodes.length === 0) {
      return cleanEditorArtifacts(
        typeof node.textContent === 'string' ? node.textContent : (node.innerText || '')
      );
    }

    let out = '';
    for (const child of childNodes) {
      out += extractInlineText(child, skipListContainers);
    }
    return out;
  }

  function serializeListElement(listEl, listDepth = 0) {
    const tag = listEl.tagName ? listEl.tagName.toUpperCase() : '';
    const isOrdered = tag === 'OL';
    const startAttr = isOrdered && listEl.getAttribute ? parseInt(listEl.getAttribute('start') || '1', 10) : 1;
    let counter = Number.isNaN(startAttr) ? 1 : startAttr;

    const lines = [];
    const children = listEl.children ? Array.from(listEl.children) : [];

    for (const child of children) {
      const childTag = child.tagName ? child.tagName.toUpperCase() : '';
      if (childTag === 'UL' || childTag === 'OL') {
        lines.push(...serializeListElement(child, listDepth + 1));
        continue;
      }

      if (childTag !== 'LI') {
        lines.push(...serializeComposerChildren(child, listDepth));
        continue;
      }

      const qlIndent = getQuillIndentLevel(child);
      const indent = '  '.repeat(listDepth + qlIndent);
      const itemText = cleanEditorArtifacts(extractInlineText(child, true)).replace(/\n$/, '');

      const hasBulletPrefix = /^\s*(?:[-*•]\s+)/.test(itemText);
      const hasNumberPrefix = /^\s*\d+[.)]\s+/.test(itemText);
      const prefix = isOrdered ? `${counter}. ` : '- ';

      if (isOrdered) {
        counter += 1;
      }

      if (!itemText.trim()) {
        lines.push(`${indent}${prefix}`.trimEnd());
      } else if ((isOrdered && hasNumberPrefix) || (!isOrdered && hasBulletPrefix)) {
        lines.push(`${indent}${itemText.replace(/^\s+/, '')}`);
      } else {
        lines.push(`${indent}${prefix}${itemText}`);
      }

      // Handle nested <ul> / <ol> inside an <li>
      const nestedChildren = child.children ? Array.from(child.children) : [];
      for (const nested of nestedChildren) {
        const nestedTag = nested.tagName ? nested.tagName.toUpperCase() : '';
        if (nestedTag === 'UL' || nestedTag === 'OL') {
          lines.push(...serializeListElement(nested, listDepth + 1));
        }
      }
    }

    return lines;
  }

  const BLOCK_TAGS = new Set([
    'P', 'DIV', 'PRE', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SECTION', 'ARTICLE'
  ]);

  function serializeComposerChildren(containerEl, listDepth = 0) {
    if (!containerEl || isElementHiddenNode(containerEl)) {
      return [];
    }

    const childNodes = containerEl.childNodes && containerEl.childNodes.length > 0
      ? Array.from(containerEl.childNodes)
      : (containerEl.children ? Array.from(containerEl.children) : []);

    if (childNodes.length === 0) {
      const leafText = cleanEditorArtifacts(
        typeof containerEl.textContent === 'string'
          ? containerEl.textContent
          : (containerEl.innerText || '')
      ).replace(/\n$/, '');
      return leafText ? [leafText] : [];
    }

    const lines = [];
    let inlineBuffer = '';

    const flushInlineBuffer = () => {
      if (inlineBuffer) {
        const cleaned = cleanEditorArtifacts(inlineBuffer).replace(/\n$/, '');
        if (cleaned) {
          lines.push(cleaned);
        }
        inlineBuffer = '';
      }
    };

    for (const node of childNodes) {
      if (node.nodeType === 3) {
        inlineBuffer += cleanEditorArtifacts(node.nodeValue || '');
        continue;
      }
      if (node.nodeType !== 1 || isElementHiddenNode(node)) {
        continue;
      }

      const tag = node.tagName ? node.tagName.toUpperCase() : '';
      if (tag === 'UL' || tag === 'OL') {
        flushInlineBuffer();
        lines.push(...serializeListElement(node, listDepth));
        continue;
      }

      if (tag === 'BR') {
        inlineBuffer += '\n';
        continue;
      }

      if (BLOCK_TAGS.has(tag)) {
        flushInlineBuffer();

        // Check if this block wraps child blocks/lists (e.g. ql-code-block-container or wrapper divs)
        const subElements = node.children ? Array.from(node.children) : [];
        const hasNestedBlocksOrLists = subElements.some((sub) => {
          const subTag = sub.tagName ? sub.tagName.toUpperCase() : '';
          return subTag === 'UL' || subTag === 'OL' || BLOCK_TAGS.has(subTag);
        });

        if (hasNestedBlocksOrLists) {
          lines.push(...serializeComposerChildren(node, listDepth));
        } else {
          const indentPrefix = '  '.repeat(getQuillIndentLevel(node));
          const blockText = cleanEditorArtifacts(extractInlineText(node, false)).replace(/\n$/, '');
          if (!blockText) {
            lines.push('');
          } else {
            lines.push(`${indentPrefix}${blockText}`);
          }
        }
        continue;
      }

      // Inline or unrecognized wrapper element
      const subElements = node.children ? Array.from(node.children) : [];
      const hasBlockDescendants = subElements.some((sub) => {
        const subTag = sub.tagName ? sub.tagName.toUpperCase() : '';
        return subTag === 'UL' || subTag === 'OL' || BLOCK_TAGS.has(subTag);
      });

      if (hasBlockDescendants) {
        flushInlineBuffer();
        lines.push(...serializeComposerChildren(node, listDepth));
      } else {
        inlineBuffer += extractInlineText(node, false);
      }
    }

    flushInlineBuffer();
    return lines;
  }

  /**
   * Reliably read single-line and multiline prompt text from Gemini's Quill /
   * contenteditable composer while preserving lists (<ul>/<ol>/<li>), blank lines,
   * indentation, and special characters.
   */
  function readComposerText(composerEl) {
    if (!composerEl) {
      return '';
    }

    const tag = composerEl.tagName ? composerEl.tagName.toUpperCase() : '';
    if (tag === 'TEXTAREA' || tag === 'INPUT') {
      return cleanEditorArtifacts(composerEl.value || '');
    }

    const fallbackText = cleanEditorArtifacts(
      composerEl.innerText || composerEl.textContent || ''
    );
    if (composerEl.classList && composerEl.classList.contains('ql-blank') && !fallbackText.trim()) {
      return '';
    }

    const lines = serializeComposerChildren(composerEl, 0);
    if (lines.length > 0) {
      const joined = lines.join('\n');
      return joined.trim() ? joined : '';
    }

    return fallbackText.trim() ? fallbackText : '';
  }

  function getPlatformState() {
    const isGemini = isGeminiDomain();
    const unsupportedRoute = isUnsupportedRoute();
    const composer = isGemini && !unsupportedRoute ? findActiveComposer() : null;

    return {
      ok: true,
      platform: isGemini ? PLATFORM_ID : 'unsupported',
      supported: isGemini,
      unsupportedRoute,
      composerFound: Boolean(composer),
      url: window.location.href
    };
  }

  function handleReadPromptRequest() {
    if (!isGeminiDomain()) {
      return {
        ok: false,
        platform: 'unsupported',
        code: 'UNSUPPORTED_WEBSITE',
        error: 'Current page is not gemini.google.com.'
      };
    }

    if (isUnsupportedRoute()) {
      return {
        ok: false,
        platform: PLATFORM_ID,
        code: 'UNSUPPORTED_PAGE_STATE',
        error: 'This Gemini page does not have an active chat prompt box.'
      };
    }

    const composer = findActiveComposer();
    if (!composer) {
      return {
        ok: false,
        platform: PLATFORM_ID,
        code: 'COMPOSER_NOT_FOUND',
        error: 'No active Gemini prompt composer found. Open or start a chat and try again.'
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

  function notifyUrlTransitionIfChanged() {
    const currentUrl = window.location.href;
    if (currentUrl !== lastKnownUrl) {
      lastKnownUrl = currentUrl;
      try {
        chrome.runtime.sendMessage(
          {
            type: 'GEMINI_NAVIGATION_CHANGED',
            state: getPlatformState()
          },
          () => {
            void chrome.runtime.lastError;
          }
        );
      } catch (_err) {
        // Ignore if extension context was invalidated after reload.
      }
    }
  }

  /**
   * Watch SPA route transitions with low-overhead debouncing so streaming Gemini
   * responses do not cause excessive DOM work or ever auto-read prompt text.
   */
  function setupSpaAndDomWatchers() {
    window.addEventListener('popstate', notifyUrlTransitionIfChanged);

    if (document.body && typeof MutationObserver !== 'undefined') {
      domObserver = new MutationObserver(() => {
        if (mutationTimerId !== null) {
          return;
        }
        mutationTimerId = window.setTimeout(() => {
          mutationTimerId = null;
          notifyUrlTransitionIfChanged();
        }, 250);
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
