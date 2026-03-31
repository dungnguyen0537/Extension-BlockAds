/**
 * ============================================
 * DShineeTools — Cosmetic Engine
 * Xử lý cosmetic filtering: CSS injection + scriptlets
 * ============================================
 */

const CosmeticEngine = (() => {
  'use strict';

  /**
   * Compile cosmetic hide rules into a CSS stylesheet string
   * @param {Array} rules - Array of cosmetic hide filter objects
   * @returns {string} CSS stylesheet text
   */
  function compileToCSS(rules) {
    if (!rules || rules.length === 0) return '';

    const selectors = [];
    for (const rule of rules) {
      if (rule.selector && rule.type === 'cosmetic_hide') {
        // Validate selector (basic check)
        if (isValidSelector(rule.selector)) {
          selectors.push(rule.selector);
        }
      }
    }

    if (selectors.length === 0) return '';

    // Batch selectors in groups of 20 for performance
    const groups = [];
    for (let i = 0; i < selectors.length; i += 20) {
      const batch = selectors.slice(i, i + 20);
      groups.push(
        batch.join(',\n') + 
        ' {\n  display: none !important;\n  visibility: hidden !important;\n  height: 0 !important;\n  overflow: hidden !important;\n}\n'
      );
    }

    return `/* DShineeTools — Auto-compiled cosmetic rules */\n/* Total: ${selectors.length} rules */\n\n` + 
           groups.join('\n');
  }

  /**
   * Compile cosmetic rules for a specific domain
   */
  function compileForDomain(allRules, domain) {
    // Use FilterEngine's domain matcher
    const applicable = [];
    for (const rule of allRules) {
      if (shouldApply(rule, domain)) {
        applicable.push(rule);
      }
    }
    return compileToCSS(applicable);
  }

  /**
   * Check if a cosmetic rule should apply to a domain
   */
  function shouldApply(rule, domain) {
    // Generic rules apply everywhere
    if (rule.isGeneric) return true;

    // Check include domains
    if (rule.domains && rule.domains.length > 0) {
      const matches = rule.domains.some(d => {
        if (d === domain) return true;
        if (domain.endsWith('.' + d)) return true;
        if (d.startsWith('*.')) {
          const base = d.slice(2);
          return domain === base || domain.endsWith('.' + base);
        }
        return false;
      });
      if (!matches) return false;
    }

    // Check exclude domains
    if (rule.excludeDomains && rule.excludeDomains.length > 0) {
      const excluded = rule.excludeDomains.some(d => {
        if (d === domain) return true;
        if (domain.endsWith('.' + d)) return true;
        return false;
      });
      if (excluded) return false;
    }

    return true;
  }

  /**
   * Basic CSS selector validation
   */
  function isValidSelector(selector) {
    if (!selector || selector.length === 0) return false;
    if (selector.length > 500) return false; // Too long
    // Reject some dangerous patterns
    if (selector.includes('javascript:')) return false;
    if (selector.includes('expression(')) return false;
    return true;
  }

  /**
   * Built-in scriptlet library matching uBO scriptlets
   * These are safe, common patterns
   */
  const SCRIPTLETS = {
    'set': (prop, value) => {
      // Resolve value to a JS expression string
      let valueExpr;
      switch(value) {
        case 'undefined': valueExpr = 'undefined'; break;
        case 'null': valueExpr = 'null'; break;
        case 'true': valueExpr = 'true'; break;
        case 'false': valueExpr = 'false'; break;
        case '[]': valueExpr = '[]'; break;
        case '{}': valueExpr = '{}'; break;
        case '0': valueExpr = '0'; break;
        case '1': valueExpr = '1'; break;
        case "''": case '""': valueExpr = "''"; break;
        case 'noopFunc': valueExpr = '(function(){})'; break;
        case 'trueFunc': valueExpr = '(function(){return true})'; break;
        case 'falseFunc': valueExpr = '(function(){return false})'; break;
        default: valueExpr = JSON.stringify(value || ''); break;
      }
      return `
        (function() {
          try {
            const parts = '${prop}'.split('.');
            let obj = window;
            for (let i = 0; i < parts.length - 1; i++) {
              if (obj[parts[i]] === undefined) obj[parts[i]] = {};
              obj = obj[parts[i]];
            }
            Object.defineProperty(obj, parts[parts.length - 1], {
              get: () => ${valueExpr},
              set: () => {},
              configurable: true
            });
          } catch(e) {}
        })();`;
    },

    'abort-on-property-read': (prop) => {
      return `
        (function() {
          try {
            const parts = '${prop}'.split('.');
            let obj = window;
            for (let i = 0; i < parts.length - 1; i++) {
              if (!obj[parts[i]]) obj[parts[i]] = {};
              obj = obj[parts[i]];
            }
            Object.defineProperty(obj, parts[parts.length - 1], {
              get: () => { throw new ReferenceError('Blocked by DShineeTools'); },
              set: () => {},
              configurable: true
            });
          } catch(e) {}
        })();`;
    },

    'abort-on-property-write': (prop) => {
      return `
        (function() {
          try {
            const parts = '${prop}'.split('.');
            let obj = window;
            for (let i = 0; i < parts.length - 1; i++) {
              if (!obj[parts[i]]) obj[parts[i]] = {};
              obj = obj[parts[i]];
            }
            const desc = Object.getOwnPropertyDescriptor(obj, parts[parts.length - 1]) || { value: obj[parts[parts.length - 1]] };
            Object.defineProperty(obj, parts[parts.length - 1], {
              get: () => desc.value,
              set: () => { throw new ReferenceError('Blocked by DShineeTools'); },
              configurable: true
            });
          } catch(e) {}
        })();`;
    },

    'no-setTimeout-if': (needle) => {
      return `
        (function() {
          const _setTimeout = window.setTimeout;
          window.setTimeout = function(fn, delay) {
            const s = typeof fn === 'function' ? fn.toString() : String(fn);
            if (s.includes('${needle}')) return;
            return _setTimeout.apply(this, arguments);
          };
        })();`;
    },

    'no-setInterval-if': (needle) => {
      return `
        (function() {
          const _setInterval = window.setInterval;
          window.setInterval = function(fn, delay) {
            const s = typeof fn === 'function' ? fn.toString() : String(fn);
            if (s.includes('${needle}')) return;
            return _setInterval.apply(this, arguments);
          };
        })();`;
    },

    'remove-class': (className, selector) => {
      return `
        (function() {
          const sel = '${selector || '.' + className}';
          const cls = '${className}';
          const remove = () => {
            document.querySelectorAll(sel).forEach(el => el.classList.remove(cls));
          };
          remove();
          new MutationObserver(remove).observe(document.documentElement, {
            childList: true, subtree: true, attributes: true, attributeFilter: ['class']
          });
        })();`;
    },

    'remove-attr': (attr, selector) => {
      return `
        (function() {
          const sel = '${selector || '[' + attr + ']'}';
          const remove = () => {
            document.querySelectorAll(sel).forEach(el => el.removeAttribute('${attr}'));
          };
          remove();
          new MutationObserver(remove).observe(document.documentElement, {
            childList: true, subtree: true, attributes: true
          });
        })();`;
    },

    'noopFunc': () => 'void 0;',

    'json-prune': (props) => {
      return `
        (function() {
          const _parse = JSON.parse;
          const prune = '${props}'.split(' ');
          JSON.parse = function() {
            let r = _parse.apply(this, arguments);
            if (r && typeof r === 'object') {
              for (const p of prune) {
                const parts = p.split('.');
                let obj = r;
                for (let i = 0; i < parts.length - 1; i++) {
                  if (!obj[parts[i]]) break;
                  obj = obj[parts[i]];
                }
                delete obj[parts[parts.length - 1]];
              }
            }
            return r;
          };
        })();`;
    }
  };

  /**
   * Compile a scriptlet filter into executable JS code
   */
  function compileScriptlet(scriptletFilter) {
    const { scriptletName, args } = scriptletFilter;
    const fn = SCRIPTLETS[scriptletName];
    if (!fn) return null;

    try {
      return fn(...args);
    } catch (e) {
      return null;
    }
  }

  /**
   * Compile all scriptlets for a domain
   */
  function compileScriptletsForDomain(allScriptlets, domain) {
    const scripts = [];
    for (const s of allScriptlets) {
      if (s.domains.length === 0 || s.domains.some(d => {
        if (d === domain) return true;
        if (domain.endsWith('.' + d)) return true;
        return false;
      })) {
        const code = compileScriptlet(s);
        if (code) scripts.push(code);
      }
    }
    return scripts;
  }

  return {
    compileToCSS,
    compileForDomain,
    compileScriptlet,
    compileScriptletsForDomain,
    shouldApply,
    isValidSelector,
    SCRIPTLETS
  };
})();

if (typeof self !== 'undefined') {
  self.CosmeticEngine = CosmeticEngine;
}
