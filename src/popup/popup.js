/* SignalOnly popup */
const $ = s => document.querySelector(s);

async function load() {
  const { settings: raw, stats, status } = await chrome.storage.local.get(['settings', 'stats', 'status']);
  const s = soMergeSettings(raw);

  $('#enabled').checked = s.enabled;
  document.querySelectorAll('[data-site]').forEach(cb => { cb.checked = s.sites[cb.dataset.site] !== false; });

  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const st = stats && stats.date === today ? stats : { kept: 0, hidden: 0, sites: {}, labels: {} };
  $('#hidden').textContent = st.hidden;
  $('#kept').textContent = st.kept;
  const names = { x: 'X', reddit: 'Reddit', tiktok: 'TikTok' };
  $('#perSite').textContent = Object.entries(st.sites)
    .map(([k, v]) => `${names[k] || k}: ${v.hidden} hidden / ${v.kept} shown`).join(' · ');
  const top = Object.entries(st.labels).sort((a, b) => b[1] - a[1]).slice(0, 6);
  $('#labels').replaceChildren(...top.map(([l, n]) => {
    const li = document.createElement('li');
    const b = document.createElement('b');
    b.textContent = l;
    li.append(b, document.createTextNode(String(n)));
    return li;
  }));

  const box = $('#status');
  if (!s.apiKey) {
    box.hidden = false;
    box.className = 'status warn';
    box.textContent = 'No Gemini API key: only your keyword rules apply. Add one in Settings.';
  } else if (status && status.error) {
    box.hidden = false;
    box.className = 'status';
    box.textContent = status.error;
  } else {
    box.hidden = true;
  }
}

async function patch(fn) {
  const { settings: raw } = await chrome.storage.local.get('settings');
  const s = soMergeSettings(raw);
  fn(s);
  await chrome.storage.local.set({ settings: s });
}

$('#enabled').addEventListener('change', e => patch(s => { s.enabled = e.target.checked; }));
document.querySelectorAll('[data-site]').forEach(cb => {
  cb.addEventListener('change', () => patch(s => { s.sites[cb.dataset.site] = cb.checked; }));
});
$('#openOptions').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('#clearCache').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'clearCache' });
  $('#clearCache').textContent = 'Cleared';
  setTimeout(() => { $('#clearCache').textContent = 'Clear cache'; }, 1200);
});

load();
