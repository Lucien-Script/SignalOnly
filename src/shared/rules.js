/* SignalOnly: deterministic rules and hashing. Classic script, also usable from Node for tests. */
(function (g) {
  const WORD = '[\\p{L}\\p{N}_]';
  const reCache = new Map();

  function esc(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function kwRegex(kw) {
    const k = kw.trim().toLowerCase();
    let r = reCache.get(k);
    if (!r) {
      r = new RegExp(`(?<!${WORD})${esc(k)}(?!${WORD})`, 'iu');
      reCache.set(k, r);
    }
    return r;
  }

  function firstMatch(text, list) {
    if (!text || !Array.isArray(list)) return null;
    for (const kw of list) {
      if (!kw || !kw.trim()) continue;
      if (kwRegex(kw).test(text)) return kw.trim();
    }
    return null;
  }

  const normHandle = s => (s || '').trim().toLowerCase().replace(/^@/, '');
  const normSub = s => (s || '').trim().toLowerCase().replace(/^\/?r\//, '');

  function inList(value, list, norm) {
    const n = norm(value);
    if (!n || !Array.isArray(list)) return false;
    return list.some(x => norm(x) === n);
  }

  /* Returns {keep, label, source:'rule'} or null when the rules don't decide. */
  function soApplyRules(post, settings) {
    const r = settings.rules || {};
    const hay = [post.text, post.author, post.authorName, post.community, post.extra].filter(Boolean).join('\n');

    if (inList(post.author, r.allowAuthors, normHandle)) return { keep: true, label: 'allowed author', source: 'rule' };
    if (inList(post.community, r.allowSubreddits, normSub)) return { keep: true, label: 'allowed sub', source: 'rule' };
    if (inList(post.author, r.blockAuthors, normHandle)) return { keep: false, label: '@' + normHandle(post.author), source: 'rule' };
    if (inList(post.community, r.blockSubreddits, normSub)) return { keep: false, label: 'r/' + normSub(post.community), source: 'rule' };
    if (post.isAd && settings.hideAds) return { keep: false, label: 'ad', source: 'rule' };

    const blocked = firstMatch(hay, r.blockKeywords);
    if (blocked) return { keep: false, label: blocked, source: 'rule' };
    const allowed = firstMatch(hay, r.allowKeywords);
    if (allowed) return { keep: true, label: allowed, source: 'rule' };

    if (settings.hideNoText && !(post.text || '').trim() && !(post.extra || '').trim()) {
      return { keep: false, label: 'no text', source: 'rule' };
    }
    return null;
  }

  /* Two FNV-1a variants, concatenated: short, fast, low collision for cache keys. */
  function soHash(str) {
    let h1 = 0x811c9dc5, h2 = 0x9747b28c;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619);
      h2 = Math.imul(h2 ^ c, 2246822519);
    }
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
  }

  function soCacheKey(post) {
    return soHash([
      post.site || '',
      normHandle(post.author),
      normSub(post.community),
      (post.text || '').slice(0, 800),
      post.extra || ''
    ].join('|'));
  }

  g.soApplyRules = soApplyRules;
  g.soHash = soHash;
  g.soCacheKey = soCacheKey;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { soApplyRules, soHash, soCacheKey, firstMatch };
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
