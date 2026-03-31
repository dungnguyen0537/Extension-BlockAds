/**
 * ============================================
 * DShineeTools — Background Service Worker
 * uBlock Origin Architecture
 * ============================================
 *
 * Core responsibilities:
 * 1. Filter List Manager — Load, parse, compile filter lists
 * 2. DNR Rule Manager — Update declarativeNetRequest rules
 * 3. Cosmetic Dispatcher — Send compiled CSS/scriptlets to content scripts
 * 4. Per-tab Stats — Track blocked requests per tab
 * 5. Dynamic Rules — Per-site whitelist/blacklist
 * 6. State Management — Global on/off, stats, storage
 */

// Import engine modules (paths relative to extension root in MV3)
importScripts(
  'engine/filter-engine.js',
  'engine/rule-compiler.js',
  'engine/cosmetic-engine.js'
);

// ==========================================
// STATE
// ==========================================
const state = {
  // Global
  globalEnabled: true,
  youtubeEnabled: true,
  spotifyEnabled: true,
  dnsEnabled: false,
  
  // Stats
  totalAdsBlocked: 0,
  youtubeAdsBlocked: 0,
  spotifyAdsBlocked: 0,
  networkBlocked: 0,
  cosmeticBlocked: 0,
  installDate: null,
  
  // Per-tab stats
  tabStats: {}, // { tabId: { blocked: 0, domain: '' } }
  
  // Filter system
  filterLists: {},   // { listName: { enabled, content, parsed } }
  compiledCosmetics: [], // All compiled cosmetic rules
  compiledScriptlets: [], // All compiled scriptlets
  compiledNetworkRules: [], // For reference
  
  // Whitelist
  whitelistedSites: [],
  
  // Ready flag
  loaded: false,
  
  // Custom links
  customFilterLinks: []
};

// ==========================================
// FILTER LIST DEFINITIONS
// ==========================================
const FILTER_LIST_DEFS = {
  'youtube': {
    title: 'YouTube Filters',
    path: 'filters/youtube-filters.txt',
    enabled: true,
    group: 'site-specific'
  },
  'spotify': {
    title: 'Spotify Filters',
    path: 'filters/spotify-filters.txt',
    enabled: true,
    group: 'site-specific'
  },
  'general-ads': {
    title: 'General Ad Blocking',
    path: 'filters/general-ads.txt',
    enabled: true,
    group: 'ads'
  },
  'tracking': {
    title: 'Tracking Protection',
    path: 'filters/tracking.txt',
    enabled: true,
    group: 'privacy'
  },
  'custom': {
    title: 'My Custom Filters',
    path: 'filters/custom-filters.txt',
    enabled: true,
    group: 'custom'
  }
};

// ==========================================
// INITIALIZATION
// ==========================================
async function initialize() {
  if (state.loaded) return;
  
  // Load saved state
  const data = await chrome.storage.local.get(null);
  
  state.globalEnabled = data.globalEnabled !== false;
  state.youtubeEnabled = data.youtubeEnabled !== false;
  state.spotifyEnabled = data.spotifyEnabled !== false;
  state.dnsEnabled = data.dnsEnabled || false;
  state.totalAdsBlocked = data.totalAdsBlocked || 0;
  state.youtubeAdsBlocked = data.youtubeAdsBlocked || 0;
  state.spotifyAdsBlocked = data.spotifyAdsBlocked || 0;
  state.networkBlocked = data.networkBlocked || 0;
  state.cosmeticBlocked = data.cosmeticBlocked || 0;
  state.installDate = data.installDate || Date.now();
  state.whitelistedSites = data.whitelistedSites || [];
  state.customFilterLinks = data.customFilterLinks || [];
  
  // Load filter list enable states
  if (data.filterListStates) {
    for (const [name, enabled] of Object.entries(data.filterListStates)) {
      if (FILTER_LIST_DEFS[name]) {
        FILTER_LIST_DEFS[name].enabled = enabled;
      }
    }
  }

  // Load and compile filter lists
  await loadAllFilterLists();
  
  // Restore badge
  if (state.totalAdsBlocked > 0) {
    updateBadge(state.totalAdsBlocked);
  }
  
  state.loaded = true;
  console.log('[DShineeTools] Engine initialized. Filters compiled.');
}

initialize();

// ==========================================
// INSTALLATION
// ==========================================
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    const defaults = {
      globalEnabled: true,
      youtubeEnabled: true,
      spotifyEnabled: true,
      dnsEnabled: false,
      totalAdsBlocked: 0,
      youtubeAdsBlocked: 0,
      spotifyAdsBlocked: 0,
      networkBlocked: 0,
      cosmeticBlocked: 0,
      installDate: Date.now(),
      whitelistedSites: [],
      customFilterLinks: [],
      dnsServerUrl: 'https://dshineedns.duckdns.org/dns-query'
    };
    await chrome.storage.local.set(defaults);
    Object.assign(state, defaults);
  }
  
  // Always recompile on install/update
  await loadAllFilterLists();
  state.loaded = true;
});

// ==========================================
// FILTER LIST LOADER
// ==========================================
async function loadAllFilterLists() {
  state.filterLists = {}; // Xóa list cũ để tránh đọng rác
  
  let allNetworkFilters = [];
  let allCosmeticFilters = [];
  let allScriptlets = [];
  let allExceptions = [];
  let totalParsed = 0;

  for (const [name, def] of Object.entries(FILTER_LIST_DEFS)) {
    if (!def.enabled) continue;

    try {
      const url = chrome.runtime.getURL(def.path);
      const response = await fetch(url);
      const text = await response.text();
      
      // Parse using filter engine
      const parsed = FilterEngine.parseFilterList(text);
      
      // Store parsed data
      state.filterLists[name] = {
        ...def,
        parsed,
        ruleCount: parsed.totalParsed
      };

      allNetworkFilters.push(...parsed.networkBlocks);
      allCosmeticFilters.push(...parsed.cosmeticHides);
      allScriptlets.push(...parsed.scriptlets);
      allExceptions.push(...parsed.networkExceptions);
      totalParsed += parsed.totalParsed;

    } catch (e) {
      console.warn(`[DShineeTools] Failed to load filter list: ${name}`, e);
    }
  }

  // Load external custom links
  for (const link of state.customFilterLinks) {
    if (!link.enabled) continue;
    try {
      const response = await fetch(link.url);
      const text = await response.text();
      const parsed = FilterEngine.parseFilterList(text);
      
      state.filterLists[link.url] = {
        title: link.title || link.url,
        enabled: link.enabled,
        group: 'custom',
        isExternal: true,
        parsed,
        ruleCount: parsed.totalParsed
      };

      allNetworkFilters.push(...parsed.networkBlocks);
      allCosmeticFilters.push(...parsed.cosmeticHides);
      allScriptlets.push(...parsed.scriptlets);
      allExceptions.push(...parsed.networkExceptions);
      totalParsed += parsed.totalParsed;
    } catch (e) {
      console.warn(`[DShineeTools] Failed to load external filter: ${link.url}`, e);
    }
  }

  // Also load custom filters from storage
  try {
    const data = await chrome.storage.local.get('customFiltersText');
    if (data.customFiltersText) {
      const parsed = FilterEngine.parseFilterList(data.customFiltersText);
      allNetworkFilters.push(...parsed.networkBlocks);
      allCosmeticFilters.push(...parsed.cosmeticHides);
      allScriptlets.push(...parsed.scriptlets);
      allExceptions.push(...parsed.networkExceptions);
      totalParsed += parsed.totalParsed;
    }
  } catch (e) { /* ignore */ }

  // Store compiled data
  state.compiledCosmetics = allCosmeticFilters;
  state.compiledScriptlets = allScriptlets;

  // Compile network rules to DNR format
  const blockRules = RuleCompiler.compileAll(allNetworkFilters, 1);
  const exceptionRules = RuleCompiler.compileAll(allExceptions, blockRules.length + 1);
  state.compiledNetworkRules = RuleCompiler.mergeRuleSets(blockRules, exceptionRules);

  // Update dynamic DNR rules
  await updateDynamicNetworkRules(state.compiledNetworkRules);

  console.log(`[DShineeTools] Compiled: ${totalParsed} total rules, ` +
              `${allNetworkFilters.length} network, ${allCosmeticFilters.length} cosmetic, ` +
              `${allScriptlets.length} scriptlets`);
}

// ==========================================
// DYNAMIC DNR RULE MANAGER
// ==========================================
async function updateDynamicNetworkRules(rules) {
  try {
    // Get existing dynamic rule IDs
    const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
    const removeIds = existingRules.map(r => r.id);

    // Chrome MV3 allows up to 30,000 dynamic rules
    // Trim if needed
    const maxRules = 5000; // Stay well under limit
    const trimmedRules = rules.slice(0, maxRules);

    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: removeIds,
      addRules: trimmedRules
    });

    console.log(`[DShineeTools] Updated ${trimmedRules.length} dynamic DNR rules`);
  } catch (e) {
    console.error('[DShineeTools] Failed to update DNR rules:', e);
  }
}

// ==========================================
// MESSAGE HANDLING
// ==========================================
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!state.loaded) {
    initialize().then(() => handleMessage(message, sender, sendResponse));
    return true;
  }
  return handleMessage(message, sender, sendResponse);
});

function handleMessage(message, sender, sendResponse) {
  switch (message.type) {
    // --- Cosmetic rules request (from content-script.js) ---
    case 'GET_COSMETIC_RULES': {
      const domain = message.domain || '';
      const css = CosmeticEngine.compileForDomain(state.compiledCosmetics, domain);
      const scriptlets = CosmeticEngine.compileScriptletsForDomain(state.compiledScriptlets, domain);
      
      // Extract selectors for dynamic observer
      const applicableRules = FilterEngine.getCosmeticRulesForDomain(state.compiledCosmetics, domain);
      const selectors = applicableRules.map(r => r.selector).filter(Boolean);

      sendResponse({ css, scriptlets, selectors });
      return false;
    }

    // --- Ad blocked report ---
    case 'AD_BLOCKED':
      handleAdBlocked(message, sender);
      sendResponse({ success: true });
      return false;

    // --- Stats ---
    case 'GET_STATS':
      sendResponse({
        youtube: state.youtubeAdsBlocked || 0,
        spotify: state.spotifyAdsBlocked || 0,
        total: state.totalAdsBlocked || 0,
        network: state.networkBlocked || 0,
        cosmetic: state.cosmeticBlocked || 0,
        installDate: state.installDate || Date.now(),
        daysActive: Math.max(1, Math.floor(
          (Date.now() - (state.installDate || Date.now())) / 86400000
        ))
      });
      return false;

    // --- Status ---
    case 'GET_STATUS':
      sendResponse({
        globalEnabled: state.globalEnabled !== false,
        youtube: state.youtubeEnabled !== false,
        spotify: state.spotifyEnabled !== false,
        dns: state.dnsEnabled || false
      });
      return false;

    // --- Per-tab stats ---
    case 'GET_TAB_STATS': {
      const tabId = message.tabId || sender?.tab?.id;
      const tabData = state.tabStats[tabId] || { blocked: 0, domain: '' };
      sendResponse(tabData);
      return false;
    }

    // --- Filter list info ---
    case 'GET_FILTER_LISTS': {
      const lists = {};
      for (const [name, def] of Object.entries(FILTER_LIST_DEFS)) {
        lists[name] = {
          title: def.title,
          enabled: def.enabled,
          group: def.group,
          ruleCount: state.filterLists[name]?.ruleCount || 0
        };
      }
      for (const link of state.customFilterLinks) {
        lists[link.url] = {
          title: link.title || link.url,
          enabled: link.enabled,
          group: 'custom',
          isExternal: true,
          ruleCount: state.filterLists[link.url]?.ruleCount || 0
        };
      }
      sendResponse({ lists, totalRules: getTotalRuleCount() });
      return false;
    }

    // --- Toggle filter list ---
    case 'TOGGLE_FILTER_LIST': {
      const { listName, enabled } = message;
      if (FILTER_LIST_DEFS[listName]) {
        FILTER_LIST_DEFS[listName].enabled = enabled;
        saveFilterListStates();
        // Recompile
        loadAllFilterLists().then(() => {
          sendResponse({ success: true });
        });
        return true;
      }
      
      const link = state.customFilterLinks.find(l => l.url === listName);
      if (link) {
        link.enabled = enabled;
        chrome.storage.local.set({ customFilterLinks: state.customFilterLinks });
        loadAllFilterLists().then(() => sendResponse({ success: true }));
        return true;
      }
      
      sendResponse({ error: 'Unknown filter list' });
      return false;
    }

    // --- Add custom link ---
    case 'ADD_CUSTOM_FILTER_LINK': {
      const { url } = message;
      if (state.customFilterLinks.some(l => l.url === url)) {
        sendResponse({ error: 'Link đã tồn tại' });
        return false;
      }
      try {
        const urlObj = new URL(url);
        state.customFilterLinks.push({
          url,
          title: urlObj.hostname,
          enabled: true
        });
        chrome.storage.local.set({ customFilterLinks: state.customFilterLinks });
        
        loadAllFilterLists().then(() => {
          sendResponse({ success: true });
        });
        return true;
      } catch (e) {
        sendResponse({ error: 'URL không hợp lệ' });
        return false;
      }
    }

    // --- Save custom filters ---
    case 'SAVE_CUSTOM_FILTERS': {
      chrome.storage.local.set({ customFiltersText: message.text });
      loadAllFilterLists().then(() => {
        sendResponse({ success: true });
      });
      return true;
    }

    // --- Get custom filters text ---
    case 'GET_CUSTOM_FILTERS': {
      chrome.storage.local.get('customFiltersText', (data) => {
        sendResponse({ text: data.customFiltersText || '' });
      });
      return true;
    }

    // --- Toggles ---
    case 'TOGGLE_GLOBAL':
      state.globalEnabled = message.enabled;
      chrome.storage.local.set({ globalEnabled: message.enabled });
      sendResponse({ success: true });
      return false;

    case 'TOGGLE_YOUTUBE':
      state.youtubeEnabled = message.enabled;
      chrome.storage.local.set({ youtubeEnabled: message.enabled });
      sendResponse({ success: true });
      return false;

    case 'TOGGLE_SPOTIFY':
      state.spotifyEnabled = message.enabled;
      chrome.storage.local.set({ spotifyEnabled: message.enabled });
      sendResponse({ success: true });
      return false;

    case 'TOGGLE_DNS':
      state.dnsEnabled = message.enabled;
      chrome.storage.local.set({ dnsEnabled: message.enabled });
      sendResponse({ success: true });
      return false;

    // --- Whitelist ---
    case 'TOGGLE_SITE_WHITELIST': {
      const site = message.domain;
      const idx = state.whitelistedSites.indexOf(site);
      if (idx === -1) {
        state.whitelistedSites.push(site);
      } else {
        state.whitelistedSites.splice(idx, 1);
      }
      chrome.storage.local.set({ whitelistedSites: state.whitelistedSites });
      sendResponse({ 
        success: true, 
        whitelisted: state.whitelistedSites.includes(site) 
      });
      return false;
    }

    case 'IS_SITE_WHITELISTED': {
      const whitelisted = state.whitelistedSites.includes(message.domain);
      sendResponse({ whitelisted });
      return false;
    }

    // --- Reset ---
    case 'RESET_STATS':
      state.totalAdsBlocked = 0;
      state.youtubeAdsBlocked = 0;
      state.spotifyAdsBlocked = 0;
      state.networkBlocked = 0;
      state.cosmeticBlocked = 0;
      state.tabStats = {};
      chrome.storage.local.set({
        totalAdsBlocked: 0, youtubeAdsBlocked: 0, spotifyAdsBlocked: 0,
        networkBlocked: 0, cosmeticBlocked: 0
      });
      chrome.action.setBadgeText({ text: '' });
      sendResponse({ success: true });
      return false;

    // --- DNS ---
    case 'CHECK_DNS':
      checkDnsStatus().then(s => sendResponse(s));
      return true;

    case 'OPEN_DNS_SETTINGS':
      chrome.tabs.create({ url: 'chrome://settings/security' });
      sendResponse({ success: true });
      return false;

    default:
      sendResponse({ error: 'Unknown message type' });
      return false;
  }
}

// ==========================================
// AD BLOCKED HANDLER (batched)
// ==========================================
let adBlockWriteTimer = null;

function handleAdBlocked(message, sender) {
  const { source, count, domain } = message;
  const tabId = sender?.tab?.id;

  // Update in-memory stats
  state.totalAdsBlocked = (state.totalAdsBlocked || 0) + 1;

  if (source === 'youtube') {
    state.youtubeAdsBlocked = count || ((state.youtubeAdsBlocked || 0) + 1);
  } else if (source === 'spotify') {
    state.spotifyAdsBlocked = count || ((state.spotifyAdsBlocked || 0) + 1);
  } else if (source === 'cosmetic') {
    state.cosmeticBlocked = (state.cosmeticBlocked || 0) + 1;
  }

  // Per-tab stats
  if (tabId) {
    if (!state.tabStats[tabId]) {
      state.tabStats[tabId] = { blocked: 0, domain: domain || '' };
    }
    state.tabStats[tabId].blocked++;
    state.tabStats[tabId].domain = domain || state.tabStats[tabId].domain;
    
    // Update badge for this tab
    updateTabBadge(tabId, state.tabStats[tabId].blocked);
  } else {
    updateBadge(state.totalAdsBlocked);
  }

  // Debounced storage write
  if (!adBlockWriteTimer) {
    adBlockWriteTimer = setTimeout(() => {
      adBlockWriteTimer = null;
      chrome.storage.local.set({
        totalAdsBlocked: state.totalAdsBlocked,
        youtubeAdsBlocked: state.youtubeAdsBlocked,
        spotifyAdsBlocked: state.spotifyAdsBlocked,
        networkBlocked: state.networkBlocked,
        cosmeticBlocked: state.cosmeticBlocked
      });
    }, 5000);
  }
}

// ==========================================
// BADGE (per-tab like uBO)
// ==========================================
function updateBadge(count) {
  const text = count > 999 ? `${Math.floor(count / 1000)}k` : String(count || '');
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color: '#6C5CE7' });
}

function updateTabBadge(tabId, count) {
  const text = count > 999 ? `${Math.floor(count / 1000)}k` : String(count || '');
  chrome.action.setBadgeText({ text, tabId });
  chrome.action.setBadgeBackgroundColor({ color: '#6C5CE7', tabId });
}

// ==========================================
// TAB TRACKING
// ==========================================
chrome.tabs.onRemoved.addListener((tabId) => {
  delete state.tabStats[tabId];
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    // Reset per-tab stats on navigation
    state.tabStats[tabId] = { blocked: 0, domain: '' };
    chrome.action.setBadgeText({ text: '', tabId });
  }
});

// Track network-level blocks via declarativeNetRequest
chrome.declarativeNetRequest.onRuleMatchedDebug?.addListener((info) => {
  const tabId = info.request.tabId;
  if (tabId > 0) {
    if (!state.tabStats[tabId]) {
      state.tabStats[tabId] = { blocked: 0, domain: '' };
    }
    state.tabStats[tabId].blocked++;
    state.networkBlocked++;
    state.totalAdsBlocked++;
    updateTabBadge(tabId, state.tabStats[tabId].blocked);
  }
});

// ==========================================
// DNS CHECK
// ==========================================
async function checkDnsStatus() {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    await fetch('https://dshineedns.duckdns.org/dns-query?name=example.com&type=A', {
      method: 'HEAD',
      mode: 'no-cors',
      signal: controller.signal
    });

    clearTimeout(timeoutId);
    return { status: 'connected', message: 'DNS Server đang hoạt động' };
  } catch (e) {
    return e.name === 'AbortError'
      ? { status: 'error', message: 'DNS Server phản hồi quá chậm' }
      : { status: 'offline', message: 'Không thể kết nối DNS Server' };
  }
}

// ==========================================
// HELPERS
// ==========================================
function getTotalRuleCount() {
  let total = 0;
  for (const list of Object.values(state.filterLists)) {
    if (list.ruleCount) total += list.ruleCount;
  }
  return total;
}

function saveFilterListStates() {
  const states = {};
  for (const [name, def] of Object.entries(FILTER_LIST_DEFS)) {
    states[name] = def.enabled;
  }
  chrome.storage.local.set({ filterListStates: states });
}
