/**
 * ============================================
 * DShineeTools — YouTube Root Interceptor
 * Injected into MAIN world to bypass CSP
 * ============================================
 */

(function() {
  'use strict';
  
  // Guard against duplicate injection
  if (window.__dshinee_yt_injected) return;
  window.__dshinee_yt_injected = true;

  // --- 1. PROXY HTML5 VIDEO PLAY ---
  const _play = HTMLVideoElement.prototype.play;
  HTMLVideoElement.prototype.play = function() {
    const player = this.closest ? this.closest('.html5-video-player') : null;
    const isAd = (player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'))) ||
                 this.classList.contains('video-ads') || this.classList.contains('ytp-ad-video');
    
    if (isAd) {
      try {
        this.muted = true;
        this.playbackRate = 16;
        this.currentTime = this.duration && isFinite(this.duration) ? this.duration : 9999;
        
        // Find and click skip button silently
        setTimeout(() => {
          const skipBtn = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button');
          if (skipBtn) skipBtn.click();
        }, 10);

        // Dispatch ended event natively to trick YT player
        this.dispatchEvent(new Event('ended'));
        
        // Report blocked to content script
        window.dispatchEvent(new CustomEvent('DShineeTools_AdBlocked_YT'));
        
        return Promise.resolve();
      } catch(e) {}
    }
    return _play.apply(this, arguments);
  };

  // --- 2. INTERCEPT DATA OBJECTS ---
  let initResp;
  Object.defineProperty(window, 'ytInitialPlayerResponse', {
    get: () => initResp,
    set: (val) => {
      if (val) {
        if (val.adPlacements) { delete val.adPlacements; window.dispatchEvent(new CustomEvent('DShineeTools_AdBlocked_YT')); }
        if (val.playerAds) delete val.playerAds;
        if (val.adSlots) delete val.adSlots;
      }
      initResp = val;
    },
    configurable: true
  });

  // --- 3. INTERCEPT FETCH API ---
  const _fetch = window.fetch;
  window.fetch = async function(...args) {
    const response = await _fetch.apply(this, args);
    const url = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
    
    if (url.includes('youtubei/v1/player') || url.includes('/v1/next')) {
      const cloned = response.clone();
      try {
        const text = await cloned.text();
        const json = JSON.parse(text);
        let modified = false;
        
        if (json.adPlacements) { delete json.adPlacements; modified = true; }
        if (json.playerAds) { delete json.playerAds; modified = true; }
        if (json.adSlots) { delete json.adSlots; modified = true; }
        
        if (modified) {
          window.dispatchEvent(new CustomEvent('DShineeTools_AdBlocked_YT'));
          return new Response(JSON.stringify(json), {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers
          });
        }
      } catch(e) {}
    }
    return response;
  };

  // --- 4. INTERCEPT XHR ---
  const _XHR = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url) {
    if (typeof url === 'string' && (url.includes('youtubei/v1/player') || url.includes('/v1/next'))) {
      this.addEventListener('readystatechange', function() {
        if (this.readyState === 4) {
          try {
            const json = JSON.parse(this.responseText);
            if (json.adPlacements || json.playerAds) {
              delete json.adPlacements;
              delete json.playerAds;
              delete json.adSlots;
              Object.defineProperty(this, 'responseText', { get: () => JSON.stringify(json) });
              window.dispatchEvent(new CustomEvent('DShineeTools_AdBlocked_YT'));
            }
          } catch(e) {}
        }
      });
    }
    _XHR.apply(this, arguments);
  };
})();
