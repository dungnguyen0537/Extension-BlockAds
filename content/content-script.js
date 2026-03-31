/**
 * ============================================
 * DShineeTools — Generic Content Script
 * Cosmetic Filter Injector (uBlock Origin style)
 * ============================================
 *
 * Chạy trên TẤT CẢ matched websites.
 * Nhận compiled cosmetic rules từ background service worker
 * và inject CSS + scriptlets vào page.
 */

(function() {
  'use strict';

  const INJECTED_STYLE_ID = 'dshinee-cosmetic-css';
  const INJECTED_SCRIPT_ID = 'dshinee-scriptlet';

  let isEnabled = true;
  let cosmeticCSS = '';
  let scriptlets = [];
  let observer = null;
  let dynamicSelectors = [];

  // ==========================================
  // INIT: Request cosmetic rules for this domain
  // ==========================================
  const currentDomain = location.hostname;

  // Check if blocking is enabled
  chrome.storage.local.get(['globalEnabled', 'whitelistedSites'], (data) => {
    const globalEnabled = data.globalEnabled !== false;
    const whitelist = data.whitelistedSites || [];
    
    if (!globalEnabled || whitelist.includes(currentDomain)) {
      isEnabled = false;
      return;
    }

    // Request cosmetic rules from background
    requestCosmeticRules();
  });

  // Listen for toggle changes
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.globalEnabled) {
      isEnabled = changes.globalEnabled.newValue !== false;
      if (isEnabled) {
        requestCosmeticRules();
      } else {
        removeInjectedStyles();
      }
    }
    if (changes.whitelistedSites) {
      const whitelist = changes.whitelistedSites.newValue || [];
      if (whitelist.includes(currentDomain)) {
        isEnabled = false;
        removeInjectedStyles();
      } else {
        isEnabled = true;
        requestCosmeticRules();
      }
    }
  });

  // ==========================================
  // REQUEST COSMETIC RULES FROM BACKGROUND
  // ==========================================
  function requestCosmeticRules() {
    try {
      chrome.runtime.sendMessage({
        type: 'GET_COSMETIC_RULES',
        domain: currentDomain,
        url: location.href
      }, (response) => {
        if (chrome.runtime.lastError) return;
        if (!response) return;

        if (response.css) {
          cosmeticCSS = response.css;
          injectCSS(cosmeticCSS);
        }

        if (response.scriptlets && response.scriptlets.length > 0) {
          scriptlets = response.scriptlets;
          injectScriptlets(scriptlets);
        }

        if (response.selectors && response.selectors.length > 0) {
          dynamicSelectors = response.selectors;
          startDynamicObserver();
        }
      });
    } catch (e) {
      // Context invalidated
    }
  }

  // ==========================================
  // CSS INJECTION
  // ==========================================
  function injectCSS(css) {
    if (!css) return;

    // Remove existing
    const existing = document.getElementById(INJECTED_STYLE_ID);
    if (existing) existing.remove();

    const style = document.createElement('style');
    style.id = INJECTED_STYLE_ID;
    style.textContent = css;
    
    // Inject as early as possible
    const target = document.head || document.documentElement;
    if (target) {
      target.appendChild(style);
    } else {
      // If head doesn't exist yet, wait
      document.addEventListener('DOMContentLoaded', () => {
        (document.head || document.documentElement).appendChild(style);
      }, { once: true });
    }
  }

  function removeInjectedStyles() {
    const style = document.getElementById(INJECTED_STYLE_ID);
    if (style) style.remove();
    const script = document.getElementById(INJECTED_SCRIPT_ID);
    if (script) script.remove();
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  // ==========================================
  // SCRIPTLET INJECTION
  // ==========================================
  function injectScriptlets(scripts) {
    if (!scripts || scripts.length === 0) return;

    const code = scripts.join('\n');
    
    // Inject via inline script element to run in page context
    const script = document.createElement('script');
    script.id = INJECTED_SCRIPT_ID;
    script.textContent = code;
    
    const target = document.head || document.documentElement;
    if (target) {
      target.appendChild(script);
      // Clean up immediately after execution
      script.remove();
    }
  }

  // ==========================================
  // DYNAMIC OBSERVER
  // Watches for new DOM elements and hides matching ones
  // ==========================================
  function startDynamicObserver() {
    if (observer) return;
    if (!dynamicSelectors || dynamicSelectors.length === 0) return;

    const selectorStr = dynamicSelectors.join(',');
    const processed = new WeakSet();

    // Initial sweep
    hideMatchingElements(selectorStr, processed);

    // Observe mutations
    observer = new MutationObserver((mutations) => {
      if (!isEnabled) return;

      let needsCheck = false;
      for (const m of mutations) {
        if (m.addedNodes.length > 0) {
          needsCheck = true;
          break;
        }
      }

      if (needsCheck) {
        hideMatchingElements(selectorStr, processed);
      }
    });

    const target = document.body || document.documentElement;
    if (target) {
      observer.observe(target, {
        childList: true,
        subtree: true
      });
    }
  }

  function hideMatchingElements(selectorStr, processed) {
    try {
      const elements = document.querySelectorAll(selectorStr);
      for (const el of elements) {
        if (!processed.has(el)) {
          processed.add(el);
          el.style.setProperty('display', 'none', 'important');
          el.style.setProperty('visibility', 'hidden', 'important');
          el.style.setProperty('height', '0', 'important');
          el.style.setProperty('overflow', 'hidden', 'important');

          // Report blocked
          reportBlocked('cosmetic');
        }
      }
    } catch (e) {
      // Invalid selector
    }
  }

  // ==========================================
  // REPORT BLOCKED TO BACKGROUND
  // ==========================================
  let blockedCount = 0;
  let reportTimer = null;

  function reportBlocked(source) {
    blockedCount++;
    if (!reportTimer) {
      reportTimer = setTimeout(() => {
        reportTimer = null;
        try {
          chrome.runtime.sendMessage({
            type: 'AD_BLOCKED',
            source: source || 'cosmetic',
            domain: currentDomain,
            count: blockedCount
          });
        } catch (e) { /* context invalidated */ }
      }, 3000);
    }
  }

  // Cleanup
  window.addEventListener('beforeunload', () => {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  });

})();
