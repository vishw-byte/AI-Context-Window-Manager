/**
 * Phase 8 Persistent Tests — ChatGPT Content Script Adapter
 * Verifies domain/route detection, ProseMirror & textarea extraction,
 * dynamic composer detection, sidebar exclusion, and sender validation.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ADAPTER_PATH = path.resolve(__dirname, '../content/chatgpt-adapter.js');

function createMockNode(tag, attrs = {}, opts = {}) {
  const node = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id: attrs.id || '',
    className: attrs.class || '',
    attributes: Object.assign({}, attrs),
    children: opts.children || [],
    textContent: opts.textContent || '',
    innerText: opts.innerText !== undefined ? opts.innerText : (opts.textContent || ''),
    value: opts.value !== undefined ? opts.value : '',
    isContentEditable: Boolean(opts.isContentEditable),
    isConnected: opts.isConnected !== undefined ? opts.isConnected : true,
    hidden: Boolean(opts.hidden),
    disabled: Boolean(opts.disabled),
    readOnly: Boolean(opts.readOnly),
    parentElement: null,
    style: opts.style || {},
    getAttribute(key) {
      return Object.prototype.hasOwnProperty.call(this.attributes, key) ? this.attributes[key] : null;
    },
    hasAttribute(key) {
      return Object.prototype.hasOwnProperty.call(this.attributes, key);
    },
    matches(selector) {
      if (selector === '#prompt-textarea' && this.id === 'prompt-textarea') return true;
      if (selector.includes('textarea[placeholder*="Message"') && this.tagName === 'TEXTAREA' && /message/i.test(this.attributes.placeholder || '')) {
        return true;
      }
      return false;
    },
    closest(selector) {
      let cur = this;
      while (cur) {
        if (selector.includes('nav') && (cur.tagName === 'NAV' || cur.tagName === 'ASIDE' || cur.attributes.role === 'navigation' || cur.attributes.role === 'dialog')) {
          return cur;
        }
        if (selector.includes('article') && (cur.tagName === 'ARTICLE' || (cur.attributes['data-testid'] || '').startsWith('conversation-turn'))) {
          return cur;
        }
        if (selector.includes('main') && (cur.tagName === 'MAIN' || cur.tagName === 'FORM')) {
          return cur;
        }
        if (selector === '[hidden]' && cur.hidden) {
          return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    },
    getBoundingClientRect() {
      return opts.rect || { width: 640, height: 64, top: 680, left: 320 };
    },
    querySelectorAll(selector) {
      const results = [];
      const walk = (n) => {
        for (const child of n.children || []) {
          if (selector === 'p, div, li, blockquote, pre' && ['P', 'DIV', 'LI', 'BLOCKQUOTE', 'PRE'].includes(child.tagName)) {
            results.push(child);
          }
          walk(child);
        }
      };
      walk(this);
      return results;
    },
    querySelector() {
      return null;
    }
  };
  for (const child of node.children) {
    child.parentElement = node;
  }
  return node;
}

function loadChatGptAdapter({ hostname = 'chatgpt.com', pathname = '/' } = {}) {
  let messageHandler = null;
  let activePromptEl = null;
  const sidebarAside = createMockNode('aside', { 'data-testid': 'sidebar' });
  const sidebarSearch = createMockNode('textarea', { id: 'search-chats', placeholder: 'Search' }, { value: 'Ignore sidebar' });
  sidebarAside.children.push(sidebarSearch);
  sidebarSearch.parentElement = sidebarAside;

  const doc = {
    body: null,
    activeElement: null,
    querySelector(selector) {
      if (selector === '#prompt-textarea' && activePromptEl && activePromptEl.id === 'prompt-textarea') {
        return activePromptEl;
      }
      if (selector.includes('textarea[placeholder*="Message"') && activePromptEl && activePromptEl.tagName === 'TEXTAREA') {
        return activePromptEl;
      }
      return null;
    },
    querySelectorAll(selector) {
      const found = [];
      if (activePromptEl && (selector.includes('prompt-textarea') || selector.includes('textarea') || selector.includes('contenteditable'))) {
        found.push(activePromptEl);
      }
      if (selector.includes('textarea')) {
        found.push(sidebarSearch);
      }
      return found;
    }
  };

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    window: {
      location: { hostname, pathname, href: `https://${hostname}${pathname}` },
      innerWidth: 1280,
      innerHeight: 800,
      getComputedStyle: (el) => ({ display: 'block', visibility: 'visible', opacity: '1', ...(el.style || {}) }),
      addEventListener: () => {}
    },
    history: { pushState: () => {}, replaceState: () => {} },
    MutationObserver: function () { return { observe: () => {}, disconnect: () => {} }; },
    document: doc,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    HTMLElement: Object,
    HTMLTextAreaElement: Object,
    HTMLInputElement: Object,
    chrome: {
      runtime: {
        id: 'our-ext-id',
        sendMessage: () => {},
        onMessage: { addListener: (fn) => { messageHandler = fn; } }
      }
    }
  };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(fs.readFileSync(ADAPTER_PATH, 'utf8'), sandbox);

  return {
    send(payload, sender = { id: 'our-ext-id' }) {
      let reply = null;
      const asyncResult = messageHandler(payload, sender, (res) => { reply = res; });
      return { asyncResult, reply };
    },
    setComposer(el) {
      activePromptEl = el;
    }
  };
}

function runTests() {
  // 1. Domain & route detection + missing composer
  const chat = loadChatGptAdapter();
  const missing = chat.send({ type: 'READ_PROMPT' });
  assert.strictEqual(missing.reply.ok, false);
  assert.strictEqual(missing.reply.code, 'COMPOSER_NOT_FOUND');
  console.log('[PASS] ChatGPT missing composer handled gracefully');

  // 2. Empty ProseMirror composer
  chat.setComposer(createMockNode('div', { id: 'prompt-textarea', contenteditable: 'true', class: 'ProseMirror' }, {
    isContentEditable: true,
    innerText: '\n',
    textContent: ''
  }));
  const emptyRes = chat.send({ type: 'READ_PROMPT' });
  assert.strictEqual(emptyRes.reply.ok, true);
  assert.strictEqual(emptyRes.reply.platform, 'chatgpt');
  assert.strictEqual(emptyRes.reply.isEmpty, true);
  assert.strictEqual(emptyRes.reply.prompt, '');
  console.log('[PASS] ChatGPT empty ProseMirror composer handled');

  // 3. Multiline ProseMirror prompt + blank lines + sidebar search exclusion
  const form = createMockNode('form');
  const main = createMockNode('main', {}, { children: [form] });
  const p1 = createMockNode('p', {}, { textContent: 'Act as a Python architect.' });
  const p2 = createMockNode('p', {}, { textContent: '' });
  const p3 = createMockNode('p', {}, { textContent: '- Enforce JWT auth & HTTP 401.' });
  const composer = createMockNode('div', { id: 'prompt-textarea', contenteditable: 'true', class: 'ProseMirror' }, {
    isContentEditable: true,
    children: [p1, p2, p3],
    innerText: 'Act as a Python architect.\n\n- Enforce JWT auth & HTTP 401.',
    textContent: 'Act as a Python architect.- Enforce JWT auth & HTTP 401.'
  });
  form.children.push(composer);
  composer.parentElement = form;
  void main;

  chat.setComposer(composer);
  const multiRes = chat.send({ type: 'READ_PROMPT' });
  assert.strictEqual(multiRes.reply.ok, true);
  assert.strictEqual(multiRes.reply.isEmpty, false);
  assert.ok(multiRes.reply.prompt.includes('Act as a Python architect.'));
  assert.ok(multiRes.reply.prompt.includes('- Enforce JWT auth & HTTP 401.'));
  assert.ok(!multiRes.reply.prompt.includes('Ignore sidebar'));
  console.log('[PASS] ChatGPT multiline prompt extraction & sidebar exclusion');

  // 4. Textarea fallback composer
  chat.setComposer(createMockNode('textarea', { placeholder: 'Message ChatGPT' }, {
    value: 'Explain SQL transactions clearly.'
  }));
  const taRes = chat.send({ type: 'READ_PROMPT' });
  assert.strictEqual(taRes.reply.ok, true);
  assert.strictEqual(taRes.reply.prompt, 'Explain SQL transactions clearly.');
  console.log('[PASS] ChatGPT textarea composer extraction');

  // 5. Unsupported route (/auth/login) and foreign sender rejection
  const authRoute = loadChatGptAdapter({ hostname: 'chatgpt.com', pathname: '/auth/login' });
  const authRes = authRoute.send({ type: 'READ_PROMPT' });
  assert.strictEqual(authRes.reply.ok, false);
  assert.strictEqual(authRes.reply.code, 'UNSUPPORTED_PAGE_STATE');

  const foreign = chat.send({ type: 'READ_PROMPT' }, { id: 'rogue-extension-id' });
  assert.strictEqual(foreign.asyncResult, false);
  assert.strictEqual(foreign.reply, null);
  console.log('[PASS] ChatGPT unsupported route & foreign sender rejection');
}

runTests();
