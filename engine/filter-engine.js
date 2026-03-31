/**
 * ============================================
 * DShineeTools — Filter Engine Core
 * Parser & Compiler cho ABP/uBO filter syntax
 * ============================================
 *
 * Hỗ trợ:
 * - Network blocking rules:   ||domain.com^
 * - Cosmetic hiding rules:    domain##.selector
 * - Exception rules:          @@||domain.com^
 * - Filter options:           $script,image,third-party
 * - Scriptlet injection:      ##+js(scriptlet, arg)
 * - Comments:                 ! comment
 */

const FilterEngine = (() => {
  'use strict';

  // ==========================================
  // FILTER TYPES
  // ==========================================
  const FILTER_TYPE = {
    NETWORK_BLOCK: 'network_block',
    NETWORK_EXCEPTION: 'network_exception',
    COSMETIC_HIDE: 'cosmetic_hide',
    COSMETIC_EXCEPTION: 'cosmetic_exception',
    SCRIPTLET: 'scriptlet',
    COMMENT: 'comment',
    UNKNOWN: 'unknown'
  };

  // Resource type mapping: ABP option → Chrome DNR type
  const RESOURCE_TYPE_MAP = {
    'script': 'script',
    'image': 'image',
    'stylesheet': 'stylesheet',
    'font': 'font',
    'xmlhttprequest': 'xmlhttprequest',
    'xhr': 'xmlhttprequest',
    'sub_frame': 'sub_frame',
    'subdocument': 'sub_frame',
    'media': 'media',
    'websocket': 'websocket',
    'ping': 'ping',
    'other': 'other',
    'object': 'object',
    'main_frame': 'main_frame'
  };

  // ==========================================
  // PARSER
  // ==========================================

  /**
   * Parse a single filter line into a structured object
   * @param {string} line - Raw filter line
   * @returns {object} Parsed filter
   */
  function parseLine(line) {
    line = line.trim();

    // Empty or comment
    if (!line || line.startsWith('!') || line.startsWith('[')) {
      return { type: FILTER_TYPE.COMMENT, raw: line };
    }

    // Exception rule: @@
    if (line.startsWith('@@')) {
      const inner = line.slice(2);
      // Network exception
      if (!inner.includes('##') && !inner.includes('#@#')) {
        return parseNetworkFilter(inner, true);
      }
    }

    // Cosmetic exception: #@#
    if (line.includes('#@#')) {
      return parseCosmeticFilter(line, true);
    }

    // Scriptlet injection: ##+js(
    if (line.includes('##+js(')) {
      return parseScriptlet(line);
    }

    // Cosmetic hiding: ##
    if (line.includes('##') && !line.startsWith('||') && !line.startsWith('|') && !line.startsWith('*')) {
      // Check it's actually a cosmetic filter, not a URL with ##
      const idx = line.indexOf('##');
      const beforeHash = line.substring(0, idx);
      // If before ## looks like domain(s) or is empty, it's cosmetic
      if (!beforeHash || /^[a-zA-Z0-9.*,~|-]+$/.test(beforeHash)) {
        return parseCosmeticFilter(line, false);
      }
    }

    // Generic cosmetic: starts with ##
    if (line.startsWith('##')) {
      return parseCosmeticFilter(line, false);
    }

    // Network filter (default)
    return parseNetworkFilter(line, false);
  }

  /**
   * Parse a network blocking/exception filter
   */
  function parseNetworkFilter(line, isException) {
    const filter = {
      type: isException ? FILTER_TYPE.NETWORK_EXCEPTION : FILTER_TYPE.NETWORK_BLOCK,
      raw: isException ? '@@' + line : line,
      pattern: '',
      domains: [],
      excludeDomains: [],
      resourceTypes: [],
      thirdParty: null, // null = any, true = third-party only, false = first-party only
      matchCase: false
    };

    let pattern = line;

    // Extract options after $
    const dollarIdx = findOptionsSeparator(pattern);
    if (dollarIdx !== -1) {
      const optionsStr = pattern.slice(dollarIdx + 1);
      pattern = pattern.slice(0, dollarIdx);
      parseOptions(optionsStr, filter);
    }

    filter.pattern = pattern;
    return filter;
  }

  /**
   * Find the $ that separates filter pattern from options
   * (skip $ inside regex patterns)
   */
  function findOptionsSeparator(text) {
    // Simple approach: last $ that's not inside a regex
    const idx = text.lastIndexOf('$');
    if (idx <= 0) return -1;

    // Check if what comes after looks like options
    const after = text.slice(idx + 1);
    const optionLike = /^[a-zA-Z~,=|_-]+$/.test(after);
    return optionLike ? idx : -1;
  }

  /**
   * Parse filter options (after $)
   */
  function parseOptions(optionsStr, filter) {
    const options = optionsStr.split(',');

    for (const opt of options) {
      const trimmed = opt.trim();
      const negated = trimmed.startsWith('~');
      const name = negated ? trimmed.slice(1) : trimmed;

      if (name === 'third-party' || name === '3p') {
        filter.thirdParty = !negated;
      } else if (name === 'first-party' || name === '1p') {
        filter.thirdParty = negated;
      } else if (name === 'match-case') {
        filter.matchCase = true;
      } else if (name.startsWith('domain=')) {
        const domains = name.slice(7).split('|');
        for (const d of domains) {
          if (d.startsWith('~')) {
            filter.excludeDomains.push(d.slice(1));
          } else {
            filter.domains.push(d);
          }
        }
      } else if (RESOURCE_TYPE_MAP[name]) {
        if (!negated) {
          filter.resourceTypes.push(RESOURCE_TYPE_MAP[name]);
        }
      }
    }
  }

  /**
   * Parse a cosmetic hiding filter
   */
  function parseCosmeticFilter(line, isException) {
    const separator = isException ? '#@#' : '##';
    const idx = line.indexOf(separator);

    const domainsStr = idx > 0 ? line.substring(0, idx) : '';
    const selector = line.substring(idx + separator.length);

    const domains = [];
    const excludeDomains = [];

    if (domainsStr) {
      domainsStr.split(',').forEach(d => {
        const trimmed = d.trim();
        if (trimmed.startsWith('~')) {
          excludeDomains.push(trimmed.slice(1));
        } else {
          domains.push(trimmed);
        }
      });
    }

    return {
      type: isException ? FILTER_TYPE.COSMETIC_EXCEPTION : FILTER_TYPE.COSMETIC_HIDE,
      raw: line,
      selector: selector.trim(),
      domains,
      excludeDomains,
      isGeneric: domains.length === 0 && excludeDomains.length === 0
    };
  }

  /**
   * Parse a scriptlet injection filter
   */
  function parseScriptlet(line) {
    const idx = line.indexOf('##+js(');
    const domainsStr = line.substring(0, idx);
    const scriptletStr = line.substring(idx + 5); // skip ##+js
    
    // Remove trailing )
    const scriptletContent = scriptletStr.endsWith(')')
      ? scriptletStr.slice(1, -1)
      : scriptletStr.slice(1);

    const parts = scriptletContent.split(',').map(s => s.trim());
    const scriptletName = parts[0];
    const args = parts.slice(1);

    const domains = [];
    if (domainsStr) {
      domainsStr.split(',').forEach(d => {
        const trimmed = d.trim();
        if (trimmed && !trimmed.startsWith('~')) {
          domains.push(trimmed);
        }
      });
    }

    return {
      type: FILTER_TYPE.SCRIPTLET,
      raw: line,
      scriptletName,
      args,
      domains
    };
  }

  // ==========================================
  // BULK PARSER
  // ==========================================

  /**
   * Parse a complete filter list text
   * @param {string} text - Full filter list content
   * @returns {object} Categorized filters
   */
  function parseFilterList(text) {
    const lines = text.split('\n');
    const result = {
      networkBlocks: [],
      networkExceptions: [],
      cosmeticHides: [],
      cosmeticExceptions: [],
      scriptlets: [],
      totalParsed: 0,
      totalSkipped: 0
    };

    for (const line of lines) {
      const parsed = parseLine(line);

      switch (parsed.type) {
        case FILTER_TYPE.NETWORK_BLOCK:
          result.networkBlocks.push(parsed);
          break;
        case FILTER_TYPE.NETWORK_EXCEPTION:
          result.networkExceptions.push(parsed);
          break;
        case FILTER_TYPE.COSMETIC_HIDE:
          result.cosmeticHides.push(parsed);
          break;
        case FILTER_TYPE.COSMETIC_EXCEPTION:
          result.cosmeticExceptions.push(parsed);
          break;
        case FILTER_TYPE.SCRIPTLET:
          result.scriptlets.push(parsed);
          break;
        case FILTER_TYPE.COMMENT:
          result.totalSkipped++;
          continue;
        default:
          result.totalSkipped++;
          continue;
      }
      result.totalParsed++;
    }

    return result;
  }

  // ==========================================
  // DOMAIN MATCHER
  // ==========================================
  
  /**
   * Check if a domain matches a filter domain pattern
   */
  function domainMatches(pageDomain, filterDomain) {
    if (filterDomain === pageDomain) return true;
    if (pageDomain.endsWith('.' + filterDomain)) return true;
    // Wildcard
    if (filterDomain.startsWith('*.')) {
      const base = filterDomain.slice(2);
      return pageDomain === base || pageDomain.endsWith('.' + base);
    }
    return false;
  }

  /**
   * Get cosmetic rules applicable to a specific domain
   */
  function getCosmeticRulesForDomain(allCosmetics, domain) {
    const applicable = [];

    for (const rule of allCosmetics) {
      if (rule.isGeneric) {
        applicable.push(rule);
        continue;
      }

      // Check include domains
      if (rule.domains.length > 0) {
        const matches = rule.domains.some(d => domainMatches(domain, d));
        if (!matches) continue;
      }

      // Check exclude domains
      if (rule.excludeDomains.length > 0) {
        const excluded = rule.excludeDomains.some(d => domainMatches(domain, d));
        if (excluded) continue;
      }

      applicable.push(rule);
    }

    return applicable;
  }

  /**
   * Get scriptlets applicable to a specific domain
   */
  function getScriptletsForDomain(allScriptlets, domain) {
    return allScriptlets.filter(s => {
      if (s.domains.length === 0) return true;
      return s.domains.some(d => domainMatches(domain, d));
    });
  }

  // ==========================================
  // PUBLIC API
  // ==========================================
  return {
    FILTER_TYPE,
    RESOURCE_TYPE_MAP,
    parseLine,
    parseFilterList,
    getCosmeticRulesForDomain,
    getScriptletsForDomain,
    domainMatches
  };
})();

// Export for service worker
if (typeof self !== 'undefined') {
  self.FilterEngine = FilterEngine;
}
