/**
 * AI Context Window Manager — Claude Content Script Adapter
 * Phase 6: Detects Claude (claude.ai), locates the active ProseMirror / contenteditable
 * message composer across dynamic DOM / SPA transitions, and reads prompt text ONLY
 * when explicitly requested by the user.
 *
 * Strictly read-only: never inserts, modifies, or submits prompts.
 */

(function () {
  'use strict';

  if (window.__aicwmClaudeAdapterLoaded) {
    return;
  }
  window.__aicwmClaudeAdapterLoaded = true;

  const PLATFORM_ID = 'claude';
  const EDITABLE_SELECTOR = '[contenteditable]:not([contenteditable="false"])';

  // Prioritized selectors for Claude's ProseMirror / Tiptap composer
  const COMPOSER_SELECTORS = [
    `[data-testid="chat-input"]`,
    `[data-testid="chat-input"] ${EDITABLE_SELECTOR}`,
    `fieldset div.ProseMirror${EDITABLE_SELECTOR}`,
    `form div.ProseMirror${EDITABLE_SELECTOR}`,
    `div.ProseMirror${EDITABLE_SELECTOR}[role="textbox"]`,
    `div.ProseMirror${EDITABLE_SELECTOR}`,
    `fieldset ${EDITABLE_SELECTOR}[role="textbox"]`,
    `fieldset ${EDITABLE_SELECTOR}`,
    `main ${EDITABLE_SELECTOR}[role="textbox"]`,
    `div${EDITABLE_SELECTOR}[aria-label*="Claude" i]`,
    `div${EDITABLE_SELECTOR}[aria-label*="prompt" i]`,
    `div${EDITABLE_SELECTOR}[data-placeholder]`,
    'fieldset textarea',
    'main form textarea'
  ];

  const UNRELATED_CONTAINER_SELECTOR = [
    'nav',
    'aside',
    '[role="navigation"]',
    '[role="dialog"]',
    '[aria-modal="true"]',
    '[data-testid*="sidebar" i]',
    '[data-testid*="history" i]',
    '[data-testid*="search" i]',
    '[data-testid="user-message"]',
    'article'
  ].join(', ');

  const COMPOSER_HINT_REGEX = /claude|prompt|message|reply|write|ask|chat|help/i;
  const UNRELATED_HINT_REGEX = /search|filter|rename|title|project\s+name/i;

  let lastKnownUrl = window.location.href;
  let domObserver = null;
  let mutationTimerId = null;

  /**
   * Verify the current page is hosted on claude.ai.
   */
  function isClaudeDomain() {
    const host = window.location.hostname.toLowerCase();
    return host === 'claude.ai' || host.endsWith('.claude.ai');
  }

  /**
   * Detect Claude routes that do not expose an active chat composer.
   */
  function isUnsupportedRoute() {
    const path = window.location.pathname.toLowerCase();
    return (
      path.startsWith('/login') ||
      path.startsWith('/auth') ||
      path.startsWith('/settings') ||
      path.startsWith('/onboarding') ||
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

    // Ignore sidebar, modal dialogs, and past message edit boxes unless actively focused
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

  function findFallbackComposer() {
    const candidates = document.querySelectorAll(`textarea, ${EDITABLE_SELECTOR}`);
    let bestCandidate = null;
    let bestScore = 0;

    for (const candidate of candidates) {
      if (!isComposerUsable(candidate) || isUnrelatedEditable(candidate)) {
        continue;
      }

      const rect = candidate.getBoundingClientRect();
      const inComposerContainer = Boolean(
        candidate.closest('fieldset, form, [data-testid*="chat-input" i], [data-testid*="composer" i]')
      );
      const inMain = Boolean(candidate.closest('main'));
      const hintText = getElementHintText(candidate);
      const hasComposerHint = COMPOSER_HINT_REGEX.test(hintText);
      const isProseMirror = candidate.classList && candidate.classList.contains('ProseMirror');
      const isTextboxRole = (candidate.getAttribute('role') || '').toLowerCase() === 'textbox';
      const inLowerViewport = rect.top >= window.innerHeight * 0.4 && rect.width >= 150;

      if (!inComposerContainer && !inMain && !isProseMirror && !hasComposerHint && !isTextboxRole && !inLowerViewport) {
        continue;
      }

      let score = 0;
      if (inComposerContainer) score += 60;
      if (isProseMirror) score += 35;
      if (isTextboxRole) score += 25;
      if (hasComposerHint) score += 20;
      if (inMain) score += 15;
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
   * Locate Claude's currently active prompt composer dynamically in the live DOM.
   */
  function findActiveComposer() {
    if (!isClaudeDomain()) {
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
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      try {
        const style = window.getComputedStyle(node);
        if (style && (style.display === 'none' || style.visibility === 'hidden')) {
          return true;
        }
      } catch (_err) {
        // Ignore nodes without layout style in unit test environments.
      }
    }
    return false;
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

      const indent = '  '.repeat(listDepth);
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

        const subElements = node.children ? Array.from(node.children) : [];
        const hasNestedBlocksOrLists = subElements.some((sub) => {
          const subTag = sub.tagName ? sub.tagName.toUpperCase() : '';
          return subTag === 'UL' || subTag === 'OL' || BLOCK_TAGS.has(subTag);
        });

        if (hasNestedBlocksOrLists) {
          lines.push(...serializeComposerChildren(node, listDepth));
        } else {
          const blockText = cleanEditorArtifacts(extractInlineText(node, false)).replace(/\n$/, '');
          lines.push(blockText || '');
        }
        continue;
      }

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
   * Reliably read single-line and multiline prompt text from Claude's ProseMirror /
   * contenteditable composer while preserving lists, blank lines, indentation, code blocks,
   * and special characters.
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
    if (!fallbackText.trim()) {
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
    const isClaude = isClaudeDomain();
    const unsupportedRoute = isUnsupportedRoute();
    const composer = isClaude && !unsupportedRoute ? findActiveComposer() : null;

    return {
      ok: true,
      platform: isClaude ? PLATFORM_ID : 'unsupported',
      supported: isClaude,
      unsupportedRoute,
      composerFound: Boolean(composer),
      url: window.location.href
    };
  }

  function handleReadPromptRequest() {
    if (!isClaudeDomain()) {
      return {
        ok: false,
        platform: 'unsupported',
        code: 'UNSUPPORTED_WEBSITE',
        error: 'Current page is not claude.ai.'
      };
    }

    if (isUnsupportedRoute()) {
      return {
        ok: false,
        platform: PLATFORM_ID,
        code: 'UNSUPPORTED_PAGE_STATE',
        error: 'This Claude page does not have an active chat prompt box.'
      };
    }

    const composer = findActiveComposer();
    if (!composer) {
      return {
        ok: false,
        platform: PLATFORM_ID,
        code: 'COMPOSER_NOT_FOUND',
        error: 'No active Claude prompt composer found. Open or start a chat and try again.'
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
            type: 'CLAUDE_NAVIGATION_CHANGED',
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
