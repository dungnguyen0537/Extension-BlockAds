/**
 * ============================================
 * DShineeTools — Spotify Site-Specific Script
 * (Stats listener)
 * ============================================
 */

(function() {
  'use strict';

  // ==========================================
  // STATE & STATS
  // ==========================================
  let isEnabled = true;
  let adsBlocked = 0;
  let storageWriteTimer = null;

  function incrementBlocked() {
    adsBlocked++;
    if (!storageWriteTimer) {
      storageWriteTimer = setTimeout(() => {
        storageWriteTimer = null;
        chrome.storage.local.set({ spotifyAdsBlocked: adsBlocked });
        try {
          chrome.runtime.sendMessage({
            type: 'AD_BLOCKED',
            source: 'spotify',
            domain: 'spotify.com',
            count: adsBlocked
          }, () => {
            const err = chrome.runtime.lastError;
          });
        } catch (e) {}
      }, 5000);
    }
  }

  // ==========================================
  // INIT
  // ==========================================
  chrome.storage.local.get(['globalEnabled'], (result) => {
    isEnabled = result.globalEnabled !== false;
    if (isEnabled) {
      window.addEventListener('DShineeTools_AdBlocked_SP', incrementBlocked);
    }
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.globalEnabled) {
      isEnabled = changes.globalEnabled.newValue;
      if (!isEnabled) {
        window.removeEventListener('DShineeTools_AdBlocked_SP', incrementBlocked);
      } else {
        window.addEventListener('DShineeTools_AdBlocked_SP', incrementBlocked);
      }
    }
  });

})();
