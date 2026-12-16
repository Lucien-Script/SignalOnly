/* SignalOnly options page */
const $ = s => document.querySelector(s);
const LIST_FIELDS = ['allowedTopics', 'blockedTopics'];
const RULE_FIELDS = ['blockKeywords', 'allowKeywords', 'blockAuthors', 'allowAuthors', 'blockSubreddits', 'allowSubreddits'];
const TEXT_FIELDS = ['apiKey', 'model'];
const SELECT_FIELDS = ['strictness', 'hideStyle', 'pendingStyle'];
const CHECK_FIELDS = ['tiktokAutoSkip', 'hideAds', 'hideNoText', 'debug'];

const toLines = v => v.split('\n').map(x => x.trim()).filter(Boolean);

function fill(s) {
  TEXT_FIELDS.forEach(k => { $('#' + k).value = s[k] || ''; });
  LIST_FIELDS.forEach(k => { $('#' + k).value = (s[k] || []).join('\n'); });
  RULE_FIELDS.forEach(k => { $('#' + k).value = (s.rules[k] || []).join('\n'); });
  SELECT_FIELDS.forEach(k => { $('#' + k).value = s[k]; });
  CHECK_FIELDS.forEach(k => { $('#' + k).checked = !!s[k]; });
}

async function read() {
  const { settings } = await chrome.storage.local.get('settings');
  return soMergeSettings(settings);
}

async function save() {
  const s = await read();
  TEXT_FIELDS.forEach(k => { s[k] = $('#' + k).value.trim(); });
  if (!s.model) s.model = SO_DEFAULTS.model;
  LIST_FIELDS.forEach(k => { s[k] = toLines($('#' + k).value); });
  RULE_FIELDS.forEach(k => { s.rules[k] = toLines($('#' + k).value); });
  SELECT_FIELDS.forEach(k => { s[k] = $('#' + k).value; });
  CHECK_FIELDS.forEach(k => { s[k] = $('#' + k).checked; });
  await chrome.storage.local.set({ settings: s });
  flash('Saved. Open feeds update automatically.');
}

let flashTimer;
function flash(msg) {
  $('#saved').textContent = msg;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { $('#saved').textContent = ''; }, 3000);
}

$('#save').addEventListener('click', save);
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
});

$('#reset').addEventListener('click', async () => {
  if (!confirm('Restore default topics, rules and display options? Your API key is kept.')) return;
  const cur = await read();
  const s = soMergeSettings({ apiKey: cur.apiKey, model: cur.model });
  await chrome.storage.local.set({ settings: s });
  fill(s);
  flash('Defaults restored.');
});

$('#toggleKey').addEventListener('click', () => {
  const i = $('#apiKey');
  i.type = i.type === 'password' ? 'text' : 'password';
  $('#toggleKey').textContent = i.type === 'password' ? 'Show' : 'Hide';
});

$('#testKey').addEventListener('click', async () => {
  const out = $('#testResult');
  out.className = 'muted';
  out.textContent = 'Testing…';
  await save();
  const r = await chrome.runtime.sendMessage({ type: 'testKey' });
  if (r && r.ok) {
    const a = r.result.t1, b = r.result.t2;
    out.className = 'ok';
    out.textContent = `Works. ML paper → ${a && a.keep ? 'shown' : 'hidden'} (${a ? a.label : '?'}), cat meme → ${b && b.keep ? 'shown' : 'hidden'} (${b ? b.label : '?'})`;
  } else {
    out.className = 'err';
    out.textContent = (r && r.error) || 'Failed.';
  }
});

read().then(fill);
