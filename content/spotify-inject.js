/**
 * ============================================
 * DShineeTools — Spotify Root Interceptor
 * Injected into MAIN world to bypass CSP
 * ============================================
 */

(function() {
  'use strict';
  
  // Guard against duplicate injection
  if (window.__dshinee_sp_injected) return;
  window.__dshinee_sp_injected = true;

  // --- 1. PROXY HTML5 AUDIO & VIDEO PLAY ---
  function checkAndSkipAd(mediaElement) {
    const widget = document.querySelector('[data-testid="now-playing-widget"]') ||
                   document.querySelector('[data-testid="CoverSlotCollapsed__container"]');
    let isAd = false;
    if (widget) {
      const text = widget.textContent.toLowerCase();
      isAd = text.includes('advertisement') || text.includes('quảng cáo') || 
             text.includes('sponsored') || text.includes('spotify premium');
    }
    if (!isAd) isAd = !!document.querySelector('[data-testid="now-playing-ad"], [class*="NowPlayingAd"], [data-testid="ad-slot"]');

    if (isAd) {
      try {
        mediaElement.muted = true;
        mediaElement.playbackRate = 16;
        if (mediaElement.duration && isFinite(mediaElement.duration)) {
          mediaElement.currentTime = mediaElement.duration - 0.1;
        }
        
        // Report blocked to content script
        window.dispatchEvent(new CustomEvent('DShineeTools_AdBlocked_SP'));
        
        // Click skip forward button if it is an ad and bypass is possible
        setTimeout(() => {
          const nextBtn = document.querySelector('[data-testid="control-button-skip-forward"]');
          if (nextBtn && !nextBtn.disabled) nextBtn.click();
        }, 50);

        return Promise.resolve();
      } catch(e) {}
    }
    return null;
  }

  const _audioPlay = HTMLAudioElement.prototype.play;
  HTMLAudioElement.prototype.play = function() {
    const blocked = checkAndSkipAd(this);
    if (blocked) return blocked;
    return _audioPlay.apply(this, arguments);
  };

  const _videoPlay = HTMLVideoElement.prototype.play;
  HTMLVideoElement.prototype.play = function() {
    const blocked = checkAndSkipAd(this);
    if (blocked) return blocked;
    return _videoPlay.apply(this, arguments);
  };

  // --- 2. INTERCEPT FETCH API ---
  const _fetch = window.fetch;
  window.fetch = async function(...args) {
    const url = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
    if (url.includes('/ad-logic/') || url.includes('/ads/') || url.includes('/v1/ads')) {
      window.dispatchEvent(new CustomEvent('DShineeTools_AdBlocked_SP'));
      return new Response('{}', { status: 200 });
    }
    return _fetch.apply(this, args);
  };
})();
