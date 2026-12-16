/* SignalOnly: service worker. Rules, cache, Gemini classification, stats. */
importScripts('shared/defaults.js', 'shared/rules.js');

/* ---------- settings ---------- */
let settingsCache = null;
async function getSettings() {
  if (!settingsCache) {
    const { settings } = await chrome.storage.local.get('settings');
    settingsCache = soMergeSettings(settings);
  }
  return settingsCache;
}

const fingerprint = s => JSON.stringify([s.allowedTopics, s.blockedTopics, s.strictness, s.model]);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  const before = soMergeSettings(changes.settings.oldValue);
  settingsCache = soMergeSettings(changes.settings.newValue);
  if (fingerprint(before) !== fingerprint(settingsCache)) clearCache();
});

/* ---------- cache (key -> {k: keep, l: label}) ---------- */
const CACHE_MAX = 4000;
let cache = null;
let cacheTimer = null;

async function loadCache() {
  if (!cache) {
    const { cache: stored } = await chrome.storage.local.get('cache');
    if (!cache) cache = new Map(stored ? Object.entries(stored) : []);
  }
  return cache;
}
function scheduleCacheSave() {
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(async () => {
    if (!cache) return;
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    await chrome.storage.local.set({ cache: Object.fromEntries(cache) });
  }, 1500);
}
async function clearCache() {
  cache = new Map();
  inflight.clear();
  await chrome.storage.local.remove('cache');
}

/* ---------- status (last API error) ---------- */
let lastStatus = null;
async function setStatus(error) {
  const key = error || '';
  if (lastStatus === key) return;
  lastStatus = key;
  await chrome.storage.local.set({ status: { error: key, at: Date.now() } });
}

/* ---------- Gemini ---------- */
const STRICTNESS = {
  strict: 'If you are unsure, or the post is too short to judge, set keep=false.',
  balanced: 'If you are unsure, set keep=false unless the post plausibly belongs to an allowed topic.',
  lenient: 'If you are unsure, set keep=true. Set keep=false only for posts that clearly match an unwanted topic or are clearly off-topic.'
};

const SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      id: { type: 'STRING' },
      keep: { type: 'BOOLEAN' },
      label: { type: 'STRING' }
    },
    required: ['id', 'keep', 'label']
  }
};

function systemPrompt(s) {
  const list = a => (a || []).filter(x => x && x.trim()).map(x => '- ' + x.trim()).join('\n') || '- (none)';
  return `You filter a social media feed (X/Twitter, Reddit, TikTok) for one user.

The user ONLY wants posts whose main subject is one of these topics:
${list(s.allowedTopics)}

The user never wants posts about:
${list(s.blockedTopics)}

Rules:
- keep=true only if the post is substantively about an allowed topic. A passing mention or a hashtag is not enough.
- Memes, jokes, reaction clips, engagement bait, rage bait, gossip and low-effort viral content get keep=false even if they touch an allowed topic.
- ${STRICTNESS[s.strictness] || STRICTNESS.balanced}
- Posts can be in any language. Judge the content, not the language.
- label: 1 to 3 lowercase English words naming the post's actual topic (e.g. "llm research", "football", "meme").
Return exactly one entry per input post, using its id.`;
}

const trunc = (s, n) => (s && s.length > n ? s.slice(0, n) + '…' : s || undefined);

function parseDecisions(text) {
  const clean = (text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const parsed = JSON.parse(clean);
  const arr = Array.isArray(parsed) ? parsed : (parsed.posts || parsed.results || []);
  const out = {};
  for (const d of arr) {
    if (d && d.id != null) out[String(d.id)] = { keep: d.keep !== false, label: String(d.label || '').toLowerCase().slice(0, 40) };
  }
  return out;
}

async function callGemini(posts, s, { useSchema = true } = {}) {
  const payload = posts.map(p => ({
    id: p.id,
    platform: p.site,
    author: p.author || undefined,
    community: p.community || undefined,
    text: trunc(p.text, 700),
    extra: trunc(p.extra, 300),
    media: p.media || undefined,
    ad: p.isAd || undefined
  }));
  const generationConfig = { temperature: 0, responseMimeType: 'application/json' };
  if (useSchema) generationConfig.responseSchema = SCHEMA;
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt(s) }] },
    contents: [{ role: 'user', parts: [{ text: 'Classify these posts:\n' + JSON.stringify(payload) }] }],
    generationConfig
  };
  const url = `${s.apiBase.replace(/\/+$/, '')}/models/${encodeURIComponent(s.model)}:generateContent`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.apiKey },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    const err = new Error(`Gemini ${res.status}: ${t.replace(/\s+/g, ' ').slice(0, 240)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const text = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  return parseDecisions(text);
}

async function callGeminiRobust(posts, s) {
  try {
    return await callGemini(posts, s);
  } catch (e) {
    if (e.status === 400 && !/API key/i.test(e.message)) return callGemini(posts, s, { useSchema: false });
    if (e.status === 429 || e.status >= 500 || e.name === 'AbortError') {
      await new Promise(r => setTimeout(r, 1500));
      return callGemini(posts, s);
    }
    throw e;
  }
}

/* concurrency limiter */
const MAX_CONCURRENT = 3;
let active = 0;
const slotQueue = [];
async function withSlot(fn) {
  if (active >= MAX_CONCURRENT) await new Promise(r => slotQueue.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    const next = slotQueue.shift();
    if (next) next();
  }
}

/* ---------- classification pipeline ---------- */
const CHUNK = 12;
const inflight = new Map(); // cacheKey -> Promise<decision|null>

async function classifyPosts(posts) {
  const s = await getSettings();
  const c = await loadCache();
  const out = {};
  const waits = [];
  const toLLM = [];

  for (const p of posts) {
    const ruled = soApplyRules(p, s);
    if (ruled) { out[p.id] = ruled; continue; }
    const key = soCacheKey(p);
    const hit = c.get(key);
    if (hit) { out[p.id] = { keep: hit.k, label: hit.l, source: 'cache' }; continue; }
    if (inflight.has(key)) { waits.push([p.id, inflight.get(key)]); continue; }
    toLLM.push([p, key]);
  }

  if (toLLM.length && !s.apiKey) {
    for (const [p] of toLLM) out[p.id] = { keep: true, label: '', source: 'nokey' };
  } else {
    for (let i = 0; i < toLLM.length; i += CHUNK) {
      const chunk = toLLM.slice(i, i + CHUNK);
      const req = withSlot(() => callGeminiRobust(chunk.map(([p]) => p), s))
        .then(m => { setStatus(''); return m; })
        .catch(e => { setStatus(String(e.message || e)); return null; });
      for (const [p, key] of chunk) {
        const one = req.then(m => {
          const d = m && m[p.id];
          if (d) {
            c.set(key, { k: d.keep, l: d.label });
            scheduleCacheSave();
          }
          inflight.delete(key);
          return d || null;
        });
        inflight.set(key, one);
        waits.push([p.id, one]);
      }
    }
  }

  await Promise.all(waits.map(async ([id, pr]) => {
    const d = await pr;
    out[id] = d ? { ...d, source: d.source || 'ai' } : { keep: true, label: '', source: 'error' };
  }));
  return out;
}

/* ---------- stats ---------- */
let stats = null;
let statsLoading = null;
let statsTimer = null;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
async function loadStats() {
  if (!stats) {
    statsLoading = statsLoading || chrome.storage.local.get('stats').then(r => r.stats || null);
    stats = (await statsLoading) || stats;
    statsLoading = null;
  }
  if (!stats || stats.date !== today()) stats = { date: today(), kept: 0, hidden: 0, sites: {}, labels: {} };
  return stats;
}
async function recordStat({ site, hidden, label }) {
  const st = await loadStats();
  const ss = st.sites[site] || (st.sites[site] = { kept: 0, hidden: 0 });
  if (hidden) {
    st.hidden++; ss.hidden++;
    if (label) st.labels[label] = (st.labels[label] || 0) + 1;
  } else {
    st.kept++; ss.kept++;
  }
  clearTimeout(statsTimer);
  statsTimer = setTimeout(() => {
    chrome.storage.local.set({ stats: st });
    const n = st.hidden;
    chrome.action.setBadgeText({ text: n ? (n > 999 ? '999+' : String(n)) : '' });
    chrome.action.setBadgeBackgroundColor({ color: '#334155' });
  }, 500);
}

/* ---------- key test ---------- */
async function testKey() {
  const s = await getSettings();
  if (!s.apiKey) return { ok: false, error: 'No API key saved.' };
  const sample = [
    { id: 't1', site: 'x', author: 'karpathy', text: 'New paper: scaling laws for sparse mixture-of-experts transformers, with code.' },
    { id: 't2', site: 'tiktok', author: 'funnyclips', text: 'when your cat sees a cucumber 😂😂 #fyp #funny', media: 'video' }
  ];
  try {
    const m = await callGeminiRobust(sample, s);
    await setStatus('');
    return { ok: true, result: m };
  } catch (e) {
    await setStatus(String(e.message || e));
    return { ok: false, error: String(e.message || e) };
  }
}

/* ---------- messaging ---------- */
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;
  if (msg.type === 'classify') {
    classifyPosts(msg.posts || [])
      .then(decisions => sendResponse({ ok: true, decisions }))
      .catch(e => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (msg.type === 'stat') {
    recordStat(msg);
    return false;
  }
  if (msg.type === 'testKey') {
    testKey().then(sendResponse);
    return true;
  }
  if (msg.type === 'clearCache') {
    clearCache().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === 'resetStats') {
    stats = { date: today(), kept: 0, hidden: 0, sites: {}, labels: {} };
    chrome.storage.local.set({ stats }).then(() => {
      chrome.action.setBadgeText({ text: '' });
      sendResponse({ ok: true });
    });
    return true;
  }
  return false;
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') chrome.runtime.openOptionsPage();
});
