/**
 * ============================================
 * DShineeTools — YouTube Site-Specific Script 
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
        chrome.storage.local.set({ youtubeAdsBlocked: adsBlocked });
        try {
          chrome.runtime.sendMessage({
            type: 'AD_BLOCKED',
            source: 'youtube',
            domain: 'youtube.com',
            count: adsBlocked
          }, () => {
            const err = chrome.runtime.lastError;
          });
        } catch (e) {}
      }, 3000);
    }
  }

  // ==========================================
  // INIT
  // ==========================================
  chrome.storage.local.get(['globalEnabled'], (result) => {
    isEnabled = result.globalEnabled !== false;
    if (isEnabled) {
      window.addEventListener('DShineeTools_AdBlocked_YT', incrementBlocked);
    }
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.globalEnabled) {
      isEnabled = changes.globalEnabled.newValue;
      if (!isEnabled) {
        window.removeEventListener('DShineeTools_AdBlocked_YT', incrementBlocked);
      } else {
        window.addEventListener('DShineeTools_AdBlocked_YT', incrementBlocked);
      }
    }
  });

})();
