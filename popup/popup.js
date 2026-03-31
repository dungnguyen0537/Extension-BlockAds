document.addEventListener('DOMContentLoaded', () => {
  const $ = id => document.getElementById(id);

  const el = {
    qsTotal: $('qsTotal'),
    qsYoutube: $('qsYoutube'),
    qsSpotify: $('qsSpotify'),
    statusPill: $('statusPill'),
    statusText: $('statusText')
  };

  let isEnabled = true;

  // Init
  loadStatus();
  loadStats();
  setInterval(loadStats, 1500);

  el.statusPill.addEventListener('click', () => {
    isEnabled = !isEnabled;
    chrome.runtime.sendMessage({
      type: 'TOGGLE_GLOBAL',
      enabled: isEnabled
    }, () => {
      updateStatusUI();
      // Reload current tab to apply
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0] && tabs[0].url && !tabs[0].url.startsWith('chrome://') && !tabs[0].url.startsWith('edge://')) {
          try {
            chrome.tabs.reload(tabs[0].id, () => {
              const err = chrome.runtime.lastError; // clear error
            });
          } catch(e) {}
        }
      });
    });
  });

  function loadStatus() {
    chrome.runtime.sendMessage({ type: 'GET_STATUS' }, (response) => {
      if (chrome.runtime.lastError) return;
      if (response && response.globalEnabled !== undefined) {
        isEnabled = response.globalEnabled;
        updateStatusUI();
      }
    });
  }

  function updateStatusUI() {
    if (isEnabled) {
      el.statusPill.classList.remove('disabled');
      el.statusText.textContent = 'Đang bảo vệ';
    } else {
      el.statusPill.classList.add('disabled');
      el.statusText.textContent = 'Đã tạm dừng';
    }
  }

  function loadStats() {
    chrome.runtime.sendMessage({ type: 'GET_STATS' }, (response) => {
      if (chrome.runtime.lastError) return;
      if (!response) return;
      animateNum(el.qsTotal, response.total || 0);
      animateNum(el.qsYoutube, response.youtube || 0);
      animateNum(el.qsSpotify, response.spotify || 0);
    });
  }

  function animateNum(element, target) {
    if (!element) return;
    const current = parseInt(element.textContent) || 0;
    if (current === target) return;

    const diff = target - current;
    const steps = 15;
    const inc = diff / steps;
    let val = current;
    let step = 0;

    const timer = setInterval(() => {
      step++;
      val += inc;
      if (step >= steps) {
        element.textContent = Number((target).toFixed(0));
        clearInterval(timer);
      } else {
        element.textContent = Math.round(val);
      }
    }, 20);
  }
});
