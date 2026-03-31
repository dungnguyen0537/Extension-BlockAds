/**
 * ============================================
 * DShineeTools — Rule Compiler
 * Biên dịch parsed filters → Chrome DNR rules
 * ============================================
 */

const RuleCompiler = (() => {
  'use strict';

  let nextRuleId = 1;

  /**
   * Reset rule ID counter
   */
  function resetIdCounter(startId = 1) {
    nextRuleId = startId;
  }

  /**
   * Convert a parsed network filter to Chrome declarativeNetRequest rule
   * @param {object} filter - Parsed filter from FilterEngine
   * @returns {object|null} DNR rule or null if not convertible
   */
  function compileNetworkFilter(filter) {
    if (!filter.pattern) return null;

    const rule = {
      id: nextRuleId++,
      priority: 1,
      action: { type: filter.type === 'network_exception' ? 'allow' : 'block' },
      condition: {}
    };

    // Build URL filter
    const urlFilter = convertPatternToUrlFilter(filter.pattern);
    if (!urlFilter) return null;

    rule.condition.urlFilter = urlFilter;

    // Resource types
    if (filter.resourceTypes && filter.resourceTypes.length > 0) {
      rule.condition.resourceTypes = [...new Set(filter.resourceTypes)];
    } else {
      // Default: block common ad resource types
      rule.condition.resourceTypes = [
        'script', 'image', 'xmlhttprequest', 'sub_frame', 'media', 'other'
      ];
    }

    // Domain conditions
    if (filter.domains && filter.domains.length > 0) {
      rule.condition.initiatorDomains = filter.domains;
    }
    if (filter.excludeDomains && filter.excludeDomains.length > 0) {
      rule.condition.excludedInitiatorDomains = filter.excludeDomains;
    }

    // Third-party
    if (filter.thirdParty === true) {
      rule.condition.domainType = 'thirdParty';
    } else if (filter.thirdParty === false) {
      rule.condition.domainType = 'firstParty';
    }

    // Case sensitivity
    if (!filter.matchCase) {
      rule.condition.isUrlFilterCaseSensitive = false;
    }

    // Exception rules get higher priority
    if (filter.type === 'network_exception') {
      rule.priority = 2;
    }

    return rule;
  }

  /**
   * Convert ABP-style pattern to Chrome urlFilter format
   */
  function convertPatternToUrlFilter(pattern) {
    if (!pattern || pattern.length === 0) return null;

    let urlFilter = pattern;

    // Already in urlFilter format (||domain)
    if (urlFilter.startsWith('||') || urlFilter.startsWith('|')) {
      // Chrome DNR understands || and | natively
      // Replace ^ separator with Chrome's separator
      urlFilter = urlFilter.replace(/\^/g, '^');
      return urlFilter;
    }

    // Wildcard pattern
    if (urlFilter.includes('*')) {
      return urlFilter.replace(/\^/g, '^');
    }

    // Plain domain/path
    return urlFilter;
  }

  /**
   * Compile all parsed network filters to DNR rules
   * @param {Array} filters - Array of parsed network filters
   * @param {number} startId - Starting rule ID
   * @returns {Array} Array of DNR rules
   */
  function compileAll(filters, startId = 1) {
    resetIdCounter(startId);
    const rules = [];
    const seen = new Set(); // Deduplicate

    for (const filter of filters) {
      // Skip duplicates
      const key = filter.pattern + '|' + (filter.resourceTypes || []).join(',');
      if (seen.has(key)) continue;
      seen.add(key);

      const rule = compileNetworkFilter(filter);
      if (rule) {
        rules.push(rule);
      }
    }

    return rules;
  }

  /**
   * Merge an array of rule sets, reassigning IDs sequentially
   */
  function mergeRuleSets(...ruleSets) {
    const merged = [];
    let id = 1;
    const seen = new Set();

    for (const rules of ruleSets) {
      for (const rule of rules) {
        // Deduplicate by urlFilter + resourceTypes
        const key = rule.condition.urlFilter + '|' + 
                    (rule.condition.resourceTypes || []).join(',');
        if (seen.has(key)) continue;
        seen.add(key);

        merged.push({ ...rule, id: id++ });
      }
    }

    return merged;
  }

  /**
   * Validate a DNR rule object
   */
  function validateRule(rule) {
    if (!rule.id || typeof rule.id !== 'number') return false;
    if (!rule.action || !rule.action.type) return false;
    if (!rule.condition) return false;
    if (!rule.condition.urlFilter && !rule.condition.regexFilter) return false;
    return true;
  }

  return {
    compileNetworkFilter,
    compileAll,
    mergeRuleSets,
    validateRule,
    resetIdCounter,
    convertPatternToUrlFilter
  };
})();

if (typeof self !== 'undefined') {
  self.RuleCompiler = RuleCompiler;
}
