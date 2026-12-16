/* SignalOnly: default settings. Classic script, loaded in the service worker,
   content scripts, popup and options page. */
(function (g) {
  const SO_DEFAULTS = {
    enabled: true,
    sites: { x: true, reddit: true, tiktok: true },

    // Gemini
    apiKey: '',
    model: 'gemini-3.5-flash-lite',
    apiBase: 'https://generativelanguage.googleapis.com/v1beta',

    // What you want to see (whitelist) and what you never want
    allowedTopics: [
      'AI and machine learning (research, models, tools, engineering)',
      'Software engineering and programming',
      'Science (physics, chemistry, biology, mathematics)',
      'Photonics, optics and lasers',
      'Semiconductors and the chip industry',
      'Robotics and humanoids',
      'Hardware, electronics and mechanical engineering',
      'Space and aerospace',
      'Startups, tech business and venture capital',
      'Energy and climate tech'
    ],
    blockedTopics: [
      'Music, concerts and artists',
      'Art and illustration',
      'Sports and athletes',
      'Video games and gaming',
      'Humor, memes, jokes and skits',
      'Anti-AI content and AI outrage',
      'Brainrot and low-effort viral content',
      'Crash, accident and injury footage',
      'Fights, rage bait and outrage footage',
      'Personal vlogs and day-in-my-life videos',
      'Fashion, beauty and outfits',
      'Entertainment: movies, TV, celebrities and gossip',
      'Gender debates and culture war',
      'Lifestyle, food, travel and fitness influencers',
      'Relationship and dating drama'
    ],

    // strict: hide when unsure | balanced | lenient: keep when unsure
    strictness: 'balanced',
    // collapse: thin bar with a Show button | remove: gone entirely
    hideStyle: 'collapse',
    // blur: blur posts until classified | show: show them meanwhile
    pendingStyle: 'blur',
    tiktokAutoSkip: true,
    hideAds: true,
    hideNoText: false,
    debug: false,

    // Deterministic rules, applied before the AI (one entry per line in options)
    rules: {
      blockKeywords: [],
      allowKeywords: [],
      blockAuthors: [],
      allowAuthors: [],
      blockSubreddits: [],
      allowSubreddits: []
    }
  };

  function soMergeSettings(stored) {
    const s = JSON.parse(JSON.stringify(SO_DEFAULTS));
    if (!stored || typeof stored !== 'object') return s;
    for (const k of Object.keys(stored)) {
      const v = stored[k];
      const isObj = o => o && typeof o === 'object' && !Array.isArray(o);
      if (isObj(v) && isObj(s[k])) s[k] = Object.assign(s[k], v);
      else if (v !== undefined) s[k] = v;
    }
    return s;
  }

  g.SO_DEFAULTS = SO_DEFAULTS;
  g.soMergeSettings = soMergeSettings;
  if (typeof module !== 'undefined' && module.exports) module.exports = { SO_DEFAULTS, soMergeSettings };
})(typeof globalThis !== 'undefined' ? globalThis : self);
