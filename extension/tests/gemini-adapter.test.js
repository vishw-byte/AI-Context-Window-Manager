/**
 * Regression & Unit Test Suite for extension/content/gemini-adapter.js
 * Covers Gemini detection, bullet/numbered lists, blank lines, indentation,
 * special characters, Shadow DOM, dynamic composers, and read-only safety.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ADAPTER_PATH = path.resolve(__dirname, '../content/gemini-adapter.js');

function textNode(text) {
  return { nodeType: 3, nodeValue: text };
}

function elNode(tag, opts = {}) {
  const classes = new Set(opts.classes || []);
  const attrs = Object.assign({}, opts.attrs || {});
  const childrenInput = opts.children || [];
  const childNodes = childrenInput.map((c) => (typeof c === 'string' ? textNode(c) : c));
  const elementChildren = childNodes.filter((c) => c.nodeType === 1);

  const node = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id: opts.id || '',
    isConnected: opts.isConnected !== false,
    isContentEditable: Boolean(opts.isContentEditable),
    hidden: Boolean(opts.hidden),
    disabled: Boolean(opts.disabled),
    readOnly: Boolean(opts.readOnly),
    value: opts.value || '',
    childNodes,
    children: elementChildren,
    parent: null,
    classList: { contains: (c) => classes.has(c) },
    get className() {
      return [...classes].join(' ');
    },
    get textContent() {
      return childNodes
        .map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent))
        .join('');
    },
    get innerText() {
      return this.textContent;
    },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    matches: (sel) => Boolean(opts.matchFn && opts.matchFn(sel)),
    closest: (sel) => {
      let cur = node;
      while (cur) {
        if (cur._closestMatch && cur._closestMatch(sel)) return cur;
        cur = cur.parent;
      }
      return null;
    },
    _closestMatch: opts.closestFn || null,
    querySelector: () => null,
    shadowRoot: opts.shadowRoot || null,
    getBoundingClientRect: () => opts.rect || { top: 600, width: 600, height: 60 }
  };

  for (const child of elementChildren) {
    child.parent = node;
  }
  return node;
}

function loadGeminiAdapter({ host = 'gemini.google.com', pathname = '/app', queryMapFn }) {
  let messageListener = null;
  let mutationCallback = null;

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    MutationObserver: class {
      constructor(cb) {
        mutationCallback = cb;
      }
      observe() {}
    },
    window: null,
    document: {
      readyState: 'complete',
      activeElement: null,
      body: {},
      addEventListener: () => {},
      querySelectorAll: (sel) => queryMapFn(sel) || []
    },
    chrome: {
      runtime: {
        lastError: null,
        sendMessage: () => {},
        onMessage: {
          addListener: (fn) => {
            messageListener = fn;
          }
        }
      }
    }
  };

  sandbox.window = {
    location: { hostname: host, pathname, href: `https://${host}${pathname}` },
    addEventListener: () => {},
    setTimeout,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' })
  };

  vm.runInNewContext(fs.readFileSync(ADAPTER_PATH, 'utf8'), sandbox);

  return {
    send(msg) {
      let res = null;
      messageListener(msg, {}, (r) => {
        res = r;
      });
      return res;
    },
    triggerMutation() {
      if (mutationCallback) mutationCallback();
    }
  };
}

// --- Regression Test 1: Exact user bug report prompt with bullet list in Quill <ul><li> ---
const calculatorEditor = elNode('div', {
  classes: ['ql-editor'],
  isContentEditable: true,
  attrs: { role: 'textbox', 'aria-label': 'Enter a prompt here' },
  children: [
    elNode('p', { children: ['Act as a Python developer.'] }),
    elNode('p', { children: [elNode('br')] }),
    elNode('p', { children: ['Create a simple calculator using Python.'] }),
    elNode('p', { children: [elNode('br')] }),
    elNode('p', { children: ['Requirements:'] }),
    elNode('ul', {
      children: [
        elNode('li', {
          children: [
            elNode('span', { classes: ['ql-ui'], attrs: { contenteditable: 'false' } }),
            'Addition, subtraction, multiplication and division.'
          ]
        }),
        elNode('li', { children: ['Handle division by zero.'] }),
        elNode('li', { children: ['Add comments to the code.'] })
      ]
    }),
    elNode('p', { children: [elNode('br')] }),
    elNode('p', { children: ['Explain the code step by step.'] })
  ]
});

const expectedCalculatorPrompt = [
  'Act as a Python developer.',
  '',
  'Create a simple calculator using Python.',
  '',
  'Requirements:',
  '- Addition, subtraction, multiplication and division.',
  '- Handle division by zero.',
  '- Add comments to the code.',
  '',
  'Explain the code step by step.'
].join('\n');

const adapterCalc = loadGeminiAdapter({
  queryMapFn: (sel) => (sel.includes('ql-editor') ? [calculatorEditor] : [])
});
const calcRes = adapterCalc.send({ type: 'READ_PROMPT' });
assert.strictEqual(calcRes.ok, true);
assert.strictEqual(calcRes.platform, 'gemini');
assert.strictEqual(calcRes.isEmpty, false);
assert.strictEqual(calcRes.prompt, expectedCalculatorPrompt);
console.log('[PASS] Regression: Exact calculator prompt preserves all 3 bullet items & blank lines');

// --- Test 2: Ordered lists, nested lists, ql-indent-1, indentation & special chars ---
const richFormattingEditor = elNode('div', {
  classes: ['ql-editor'],
  isContentEditable: true,
  children: [
    elNode('p', { children: ['Steps:'] }),
    elNode('ol', {
      children: [
        elNode('li', { children: ['Check ', elNode('code', { children: ['a / b'] }), ' when b == 0'] }),
        elNode('li', { classes: ['ql-indent-1'], children: ['Raise ValueError & log $err <tag>'] })
      ]
    }),
    elNode('div', {
      classes: ['ql-code-block-container'],
      children: [
        elNode('div', { classes: ['ql-code-block'], children: ['def div(a, b):'] }),
        elNode('div', { classes: ['ql-code-block'], children: ['    return a / b'] })
      ]
    })
  ]
});

const adapterRich = loadGeminiAdapter({
  queryMapFn: (sel) => (sel.includes('ql-editor') ? [richFormattingEditor] : [])
});
const richRes = adapterRich.send({ type: 'READ_PROMPT' });
assert.strictEqual(
  richRes.prompt,
  [
    'Steps:',
    '1. Check a / b when b == 0',
    '  2. Raise ValueError & log $err <tag>',
    'def div(a, b):',
    '    return a / b'
  ].join('\n')
);
console.log('[PASS] Numbered lists, ql-indent-1, code indentation & special chars preserved');

// --- Test 3: Empty ql-blank composer ---
const blankEditor = elNode('div', {
  classes: ['ql-editor', 'ql-blank'],
  isContentEditable: true,
  children: [elNode('p', { children: [elNode('br')] })]
});
const adapterBlank = loadGeminiAdapter({
  queryMapFn: (sel) => (sel.includes('ql-editor') ? [blankEditor] : [])
});
const blankRes = adapterBlank.send({ type: 'READ_PROMPT' });
assert.strictEqual(blankRes.ok, true);
assert.strictEqual(blankRes.isEmpty, true);
assert.strictEqual(blankRes.prompt, '');
console.log('[PASS] Empty ql-blank composer handled gracefully');

// --- Test 4: Shadow DOM host support ---
const shadowComposer = elNode('div', {
  classes: ['ql-editor'],
  isContentEditable: true,
  children: [elNode('p', { children: ['Inside shadow root'] })]
});
const richTextareaHost = elNode('rich-textarea', {
  shadowRoot: {
    querySelectorAll: () => [shadowComposer]
  }
});
const adapterShadow = loadGeminiAdapter({
  queryMapFn: (sel) => (sel === 'rich-textarea, input-area-v2' ? [richTextareaHost] : [])
});
const shadowRes = adapterShadow.send({ type: 'READ_PROMPT' });
assert.strictEqual(shadowRes.ok, true);
assert.strictEqual(shadowRes.prompt, 'Inside shadow root');
console.log('[PASS] Shadow DOM rich-textarea composer extraction works');

// --- Test 5: Dynamic composer replacement & unrelated sidebar ignored ---
let currentEditor = null;
const sidebarInput = elNode('input', {
  attrs: { role: 'searchbox', 'aria-label': 'Search' },
  closestFn: (s) => s.includes('bard-sidenav')
});
const adapterDynamic = loadGeminiAdapter({
  queryMapFn: (sel) => {
    if (sel.includes('ql-editor') && currentEditor) return [currentEditor];
    if (sel.startsWith('textarea,')) return [sidebarInput];
    return [];
  }
});
assert.strictEqual(adapterDynamic.send({ type: 'READ_PROMPT' }).code, 'COMPOSER_NOT_FOUND');
currentEditor = calculatorEditor;
assert.strictEqual(adapterDynamic.send({ type: 'READ_PROMPT' }).prompt, expectedCalculatorPrompt);
console.log('[PASS] Missing composer & dynamic mount handled while ignoring sidebar inputs');

// --- Test 6: Unsupported website rejected ---
const adapterUnsupported = loadGeminiAdapter({
  host: 'example.com',
  queryMapFn: () => [calculatorEditor]
});
assert.strictEqual(adapterUnsupported.send({ type: 'PING_ADAPTER' }).supported, false);
assert.strictEqual(adapterUnsupported.send({ type: 'READ_PROMPT' }).code, 'UNSUPPORTED_WEBSITE');
console.log('[PASS] Unsupported website rejected cleanly');
