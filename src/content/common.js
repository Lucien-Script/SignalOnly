/* SignalOnly: shared content-script engine. Site adapters call SignalOnly.start(adapter).
   Adapter: { site, isActivePage(), collect() -> [{container, post, lazy?}], hide?(c, d), onReveal?(c), onScan?() } */
const SignalOnly = (() => {
  let settings = soMergeSettings(null);
  let adapter = null;
  let alive = true;
  let seq = 0;
  let queue = [];
  let scanTimer = null;
  let flushTimer = null;
  let observer = null;
  const pendingById = new Map(); // id -> {container, post}
  const BATCH = 12;
  const PENDING_TIMEOUT = 9000;

  const log = (...a) => { if (settings.debug) console.log('[SignalOnly]', ...a); };
  const siteOn = () => settings.enabled && settings.sites[adapter.site] !== false && adapter.isActivePage();

  function safeSend(msg) {
    try {
      const p = chrome.runtime.sendMessage(msg);
      if (p && p.catch) p.catch(onSendError);
      return p;
    } catch (e) {
      onSendError(e);
      return Promise.resolve(null);
    }
  }
  function onSendError(e) {
    if (/context invalidated/i.test(String(e && e.message || e))) shutdown();
    return null;
  }

  function scheduleScan() {
    if (scanTimer || !alive) return;
    scanTimer = setTimeout(() => { scanTimer = null; scan(); }, 200);
  }

  function signature(p) {
    return soHash([p.author, p.community, p.text, p.extra].join('|'));
  }

  function scan() {
    if (!alive || !adapter) return;
    if (!siteOn()) return;
    adapter.onScan && adapter.onScan();
    for (const item of adapter.collect()) {
      const { container, post } = item;
      if (!container || !post) continue;
      const sig = signature(post);
      if (container.dataset.soSig === sig) continue; // already handled, same content
      // New element, or one the site recycled with different content
      resetContainer(container);
      if (item.lazy) Object.assign(post, item.lazy());
      const id = `${adapter.site}-${++seq}`;
      container.dataset.soSig = sig;
      container.dataset.soId = id;
      container.dataset.soState = 'pending';
      if (settings.pendingStyle === 'blur') container.classList.add('so-pending');
      post.id = id;
      post.site = adapter.site;
      pendingById.set(id, { container, post });
      queue.push(post);
      setTimeout(() => {
        if (container.dataset.soId === id && container.dataset.soState === 'pending') container.classList.remove('so-pending');
      }, PENDING_TIMEOUT);
    }
    if (queue.length) scheduleFlush();
  }

  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      while (queue.length) send(queue.splice(0, BATCH));
    }, 150);
  }

  async function send(batch) {
    let res = null;
    try {
      res = await safeSend({ type: 'classify', posts: batch });
    } catch (e) {
      res = null;
    }
    if (!alive) return;
    const decisions = (res && res.ok && res.decisions) || {};
    for (const p of batch) apply(p.id, decisions[p.id] || { keep: true, label: '', source: 'error' });
  }

  function apply(id, d) {
    const it = pendingById.get(id);
    pendingById.delete(id);
    if (!it) return;
    const c = it.container;
    if (c.dataset.soId !== id) return; // element was recycled meanwhile
    c.classList.remove('so-pending');
    c.dataset.soState = d.keep ? 'kept' : 'hidden';
    c.dataset.soLabel = d.label || '';
    if (settings.debug) {
      c.classList.add(d.keep ? 'so-debug-keep' : 'so-debug-hide');
      c.title = `SignalOnly: ${d.keep ? 'keep' : 'hide'} · ${d.label || '?'} · ${d.source || ''}`;
      log(d.keep ? 'KEEP' : 'HIDE', d.label, d.source, it.post);
    }
    if (!d.keep) (adapter.hide || defaultHide)(c, d);
    if (d.source !== 'error' && d.source !== 'nokey') safeSend({ type: 'stat', site: adapter.site, hidden: !d.keep, label: d.label });
  }

  function makeBar(c, d, className) {
    const bar = document.createElement('div');
    bar.className = className;
    const span = document.createElement('span');
    span.textContent = 'Hidden by SignalOnly' + (d.label ? ` · ${d.label}` : '');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Show';
    const stop = e => { e.preventDefault(); e.stopPropagation(); };
    bar.addEventListener('click', stop);
    btn.addEventListener('click', e => { stop(e); reveal(c); });
    bar.append(span, btn);
    return bar;
  }

  function defaultHide(c, d) {
    if (settings.hideStyle === 'remove') {
      c.classList.add('so-removed');
      return;
    }
    c.classList.add('so-collapsed');
    c.prepend(makeBar(c, d, 'so-bar'));
  }

  function reveal(c) {
    c.classList.remove('so-collapsed', 'so-removed', 'so-tt-hidden');
    c.querySelectorAll(':scope > .so-bar, :scope > .so-tt-cover').forEach(n => n.remove());
    c.dataset.soState = 'revealed';
    adapter.onReveal && adapter.onReveal(c);
  }

  function resetContainer(c) {
    c.classList.remove('so-pending', 'so-collapsed', 'so-removed', 'so-tt-hidden', 'so-debug-keep', 'so-debug-hide');
    c.querySelectorAll(':scope > .so-bar, :scope > .so-tt-cover').forEach(n => n.remove());
    delete c.dataset.soState;
    delete c.dataset.soLabel;
  }

  function resetAll() {
    document.querySelectorAll('[data-so-id]').forEach(c => {
      resetContainer(c);
      delete c.dataset.soSig;
      delete c.dataset.soId;
      adapter.onReveal && adapter.onReveal(c);
    });
    pendingById.clear();
    queue = [];
  }

  function shutdown() {
    if (!alive) return;
    alive = false;
    if (observer) observer.disconnect();
  }

  async function start(a) {
    adapter = a;
    try {
      const { settings: s } = await chrome.storage.local.get('settings');
      settings = soMergeSettings(s);
    } catch (e) { /* keep defaults */ }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.settings) return;
      settings = soMergeSettings(changes.settings.newValue);
      resetAll();
      scheduleScan();
    });

    observer = new MutationObserver(scheduleScan);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    setInterval(scheduleScan, 1500); // catches attribute-only updates and SPA route changes
    scheduleScan();
  }

  return {
    start,
    defaultHide,
    reveal,
    makeBar,
    getSettings: () => settings,
    text: el => (el ? el.textContent : '').replace(/\s+/g, ' ').trim()
  };
})();
