/**
 * AI Context Window Manager — Manifest V3 Background Service Worker
 * Phase 6: Configures Side Panel behavior, detects supported tabs (ChatGPT, Gemini & Claude),
 * routes adapter messages cleanly, and notifies the Side Panel on tab updates.
 */

'use strict';

/**
 * Enable opening the side panel automatically when the user clicks the extension toolbar icon.
 */
async function configureSidePanelBehavior() {
  if (!chrome.sidePanel || !chrome.sidePanel.setPanelBehavior) {
    return;
  }

  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (error) {
    console.error('[AICWM Background] Failed to configure side panel behavior:', error);
  }
}

/**
 * Identify the supported AI platform for a given tab URL.
 */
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

function getTabById(tabId) {
  return new Promise((resolve, reject) => {
    if (!chrome.tabs || !chrome.tabs.get) {
      reject(new Error('Chrome tabs API is unavailable.'));
      return;
    }

    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(tab || null);
    });
  });
}

function sendMessageToTab(tabId, payload) {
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
 * Route an adapter message ('PING_ADAPTER' or 'READ_PROMPT') to the active or target
 * supported tab (ChatGPT, Gemini, or Claude) while rejecting unsupported websites cleanly.
 */
async function handleRouteAdapterMessage(message) {
  const ALLOWED_ADAPTER_MESSAGE_TYPES = new Set([
    'PING_ADAPTER',
    'GET_PLATFORM_STATE',
    'READ_PROMPT'
  ]);

  const targetTab = typeof message.tabId === 'number' && Number.isInteger(message.tabId) && message.tabId >= 0
    ? await getTabById(message.tabId)
    : await getActiveTab();

  if (!targetTab || typeof targetTab.id !== 'number') {
    return {
      ok: false,
      platform: 'unsupported',
      code: 'NO_ACTIVE_TAB',
      error: 'No active browser tab found.'
    };
  }

  const platform = detectPlatformFromUrl(targetTab.url);
  if (platform === 'unsupported') {
    return {
      ok: false,
      platform: 'unsupported',
      code: 'UNSUPPORTED_WEBSITE',
      error: 'Current website is not supported. Open ChatGPT, Google Gemini, or Claude.'
    };
  }

  const rawPayload = message.payload && typeof message.payload === 'object'
    ? message.payload
    : { type: 'PING_ADAPTER' };

  if (!ALLOWED_ADAPTER_MESSAGE_TYPES.has(rawPayload.type)) {
    return {
      ok: false,
      platform,
      code: 'INVALID_MESSAGE_TYPE',
      error: 'Unsupported adapter message type.'
    };
  }
  const payload = { type: rawPayload.type };

  try {
    const adapterResponse = await sendMessageToTab(targetTab.id, payload);
    return adapterResponse || {
      ok: false,
      platform,
      code: 'EMPTY_ADAPTER_RESPONSE',
      error: `No response received from the ${platform} adapter.`
    };
  } catch (err) {
    return {
      ok: false,
      platform,
      code: 'ADAPTER_UNREACHABLE',
      needsRefresh: true,
      error: err && err.message ? err.message : `Unable to reach ${platform} adapter.`
    };
  }
}

chrome.runtime.onInstalled.addListener(() => {
  configureSidePanelBehavior();
});

chrome.runtime.onStartup.addListener(() => {
  configureSidePanelBehavior();
});

configureSidePanelBehavior();

/**
 * Notify an open Side Panel when the active tab changes or completes navigation
 * so the platform indicator stays accurate without reading prompts automatically.
 */
function notifySidePanelTabChanged(tabId) {
  try {
    chrome.runtime.sendMessage(
      {
        type: 'ACTIVE_TAB_CHANGED',
        tabId
      },
      () => {
        // Suppress expected error when Side Panel is not currently open.
        void chrome.runtime.lastError;
      }
    );
  } catch (_err) {
    // Ignore runtime unavailability during service worker shutdown.
  }
}

if (chrome.tabs && chrome.tabs.onActivated) {
  chrome.tabs.onActivated.addListener((activeInfo) => {
    notifySidePanelTabChanged(activeInfo.tabId);
  });
}

if (chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (tab && tab.active && (changeInfo.status === 'complete' || typeof changeInfo.url === 'string')) {
      notifySidePanelTabChanged(tabId);
    }
  });
}

// Single runtime message listener for status checks and adapter routing.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (chrome.runtime && chrome.runtime.id && sender && sender.id && sender.id !== chrome.runtime.id) {
    return false;
  }
  if (!message || typeof message !== 'object') {
    return false;
  }

  if (message.type === 'GET_PHASE1_STATUS' || message.type === 'GET_EXTENSION_STATUS') {
    const manifest = chrome.runtime.getManifest();
    sendResponse({
      ok: true,
      phase: 6,
      version: manifest.version,
      supportedPlatforms: ['chatgpt', 'gemini', 'claude'],
      message: 'Extension foundation, ChatGPT, Gemini, and Claude adapters ready.'
    });
    return false;
  }

  if (message.type === 'GET_ACTIVE_PLATFORM') {
    getActiveTab()
      .then((tab) => {
        if (!tab || typeof tab.id !== 'number') {
          sendResponse({ ok: true, tabId: null, platform: 'unsupported', supported: false });
          return;
        }
        const platform = detectPlatformFromUrl(tab.url);
        sendResponse({
          ok: true,
          tabId: tab.id,
          platform,
          supported: platform !== 'unsupported'
        });
      })
      .catch((err) => {
        sendResponse({
          ok: false,
          platform: 'unsupported',
          supported: false,
          error: err && err.message ? err.message : 'Unable to query active tab.'
        });
      });
    return true;
  }

  if (message.type === 'ROUTE_ADAPTER_MESSAGE') {
    handleRouteAdapterMessage(message)
      .then((res) => sendResponse(res))
      .catch((err) => {
        sendResponse({
          ok: false,
          platform: 'unsupported',
          code: 'ROUTING_ERROR',
          error: err && err.message ? err.message : 'Failed to route message to website adapter.'
        });
      });
    return true;
  }

  return false;
});
