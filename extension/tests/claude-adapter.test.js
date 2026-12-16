/**
 * Unit & Regression Test Suite for extension/content/claude-adapter.js
 * Covers Claude detection, ProseMirror multiline/bullet/numbered/code blocks,
 * blank lines, special characters, empty & missing composer, dynamic DOM,
 * sidebar/past-message exclusion, and unsupported route/website handling.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ADAPTER_PATH = path.resolve(__dirname, '../content/claude-adapter.js');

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
    getBoundingClientRect: () => opts.rect || { top: 600, width: 600, height: 60 }
  };

  for (const child of elementChildren) {
    child.parent = node;
  }
  return node;
}

function loadClaudeAdapter({ host = 'claude.ai', pathname = '/new', queryMapFn }) {
  let messageListener = null;

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    MutationObserver: class {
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
    }
  };
}

// 1. Claude detection & Empty ProseMirror composer
const emptyProseMirror = elNode('div', {
  classes: ['ProseMirror'],
  isContentEditable: true,
  attrs: { 'data-testid': 'chat-input', role: 'textbox' },
  children: [
    elNode('p', {
      classes: ['is-empty', 'is-editor-empty'],
      attrs: { 'data-placeholder': 'How can I help you today?' },
      children: [elNode('br', { classes: ['ProseMirror-trailingBreak'] })]
    })
  ]
});

const aEmpty = loadClaudeAdapter({
  queryMapFn: (sel) => (sel.includes('chat-input') ? [emptyProseMirror] : [])
});
assert.strictEqual(aEmpty.send({ type: 'PING_ADAPTER' }).platform, 'claude');
assert.strictEqual(aEmpty.send({ type: 'PING_ADAPTER' }).composerFound, true);
const rEmpty = aEmpty.send({ type: 'READ_PROMPT' });
assert.strictEqual(rEmpty.ok, true);
assert.strictEqual(rEmpty.isEmpty, true);
assert.strictEqual(rEmpty.prompt, '');
console.log('[PASS] Claude detection & empty ProseMirror composer handling');

// 2. Single-line prompt
const singleLineEditor = elNode('div', {
  classes: ['ProseMirror'],
  isContentEditable: true,
  children: [elNode('p', { children: ['Explain Python decorators clearly.'] })]
});
const aSingle = loadClaudeAdapter({
  queryMapFn: (sel) => (sel.includes('ProseMirror') ? [singleLineEditor] : [])
});
assert.strictEqual(aSingle.send({ type: 'READ_PROMPT' }).prompt, 'Explain Python decorators clearly.');
console.log('[PASS] Single-line prompt extraction');

// 3. Multiline, blank lines, bullet list, numbered list, code block & special chars
const richClaudeEditor = elNode('div', {
  classes: ['ProseMirror'],
  isContentEditable: true,
  attrs: { 'data-testid': 'chat-input', role: 'textbox' },
  children: [
    elNode('p', { children: ['Act as a Python developer.'] }),
    elNode('p', { children: [elNode('br', { classes: ['ProseMirror-trailingBreak'] })] }),
    elNode('p', { children: ['Requirements:'] }),
    elNode('ul', {
      children: [
        elNode('li', { children: [elNode('p', { children: ['Handle $100 & <tags> safely'] })] }),
        elNode('li', {
          children: [
            elNode('p', { children: ['Validate edge cases'] }),
            elNode('ul', {
              children: [
                elNode('li', { children: [elNode('p', { children: ['Raise ValueError on b == 0'] })] })
              ]
            })
          ]
        })
      ]
    }),
    elNode('ol', {
      children: [
        elNode('li', { children: [elNode('p', { children: ['Return ', elNode('code', { children: ['a / b'] })] })] })
      ]
    }),
    elNode('pre', {
      children: [elNode('code', { children: ['def div(a, b):\n    return a / b'] })]
    })
  ]
});

const expectedRich = [
  'Act as a Python developer.',
  '',
  'Requirements:',
  '- Handle $100 & <tags> safely',
  '- Validate edge cases',
  '  - Raise ValueError on b == 0',
  '1. Return a / b',
  'def div(a, b):\n    return a / b'
].join('\n');

const aRich = loadClaudeAdapter({
  queryMapFn: (sel) => (sel.includes('chat-input') ? [richClaudeEditor] : [])
});
const rRich = aRich.send({ type: 'READ_PROMPT' });
assert.strictEqual(rRich.ok, true);
assert.strictEqual(rRich.prompt, expectedRich);
console.log('[PASS] Multiline, blank lines, bullet/nested/ordered lists, code indentation & special chars');

// 4. Dynamic composer replacement & ignoring sidebar / past user-message editors
let dynamicEditor = null;
const pastUserMsgEditor = elNode('div', {
  classes: ['ProseMirror'],
  isContentEditable: true,
  closestFn: (s) => s.includes('user-message')
});
const sidebarSearch = elNode('input', {
  attrs: { role: 'searchbox', 'aria-label': 'Search chats' },
  closestFn: (s) => s.includes('aside')
});

const aDynamic = loadClaudeAdapter({
  queryMapFn: (sel) => {
    if (sel.includes('ProseMirror')) {
      return dynamicEditor ? [pastUserMsgEditor, dynamicEditor] : [pastUserMsgEditor];
    }
    if (sel.startsWith('textarea,')) return [sidebarSearch];
    return [];
  }
});
assert.strictEqual(aDynamic.send({ type: 'READ_PROMPT' }).code, 'COMPOSER_NOT_FOUND');
dynamicEditor = singleLineEditor;
assert.strictEqual(aDynamic.send({ type: 'READ_PROMPT' }).prompt, 'Explain Python decorators clearly.');
console.log('[PASS] Dynamic composer mounting & exclusion of sidebar/past-message editors');

// 5. Unsupported route & unsupported domain
const aLoginRoute = loadClaudeAdapter({
  pathname: '/login',
  queryMapFn: () => [singleLineEditor]
});
assert.strictEqual(aLoginRoute.send({ type: 'READ_PROMPT' }).code, 'UNSUPPORTED_PAGE_STATE');

const aWrongDomain = loadClaudeAdapter({
  host: 'example.com',
  queryMapFn: () => [singleLineEditor]
});
assert.strictEqual(aWrongDomain.send({ type: 'PING_ADAPTER' }).supported, false);
assert.strictEqual(aWrongDomain.send({ type: 'READ_PROMPT' }).code, 'UNSUPPORTED_WEBSITE');
console.log('[PASS] Unsupported route & unsupported website handling');
