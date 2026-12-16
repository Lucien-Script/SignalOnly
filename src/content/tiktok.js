/* SignalOnly adapter: TikTok web (For You feed and Explore grid).
   Feed items are covered (video paused) instead of removed, so TikTok's snap-scroll feed keeps working,
   and optionally auto-skipped. */
(() => {
  const txt = SignalOnly.text;
  const FEED_ITEM = '[data-e2e="recommend-list-item-container"]';
  const GRID_ITEM = '[data-e2e="explore-item"]';
  const ITEM_SEL = `${FEED_ITEM}, ${GRID_ITEM}, article:has(video)`;
  const DESC_SEL = '[data-e2e="video-desc"], [data-e2e="browse-video-desc"], [data-e2e="new-desc-span"]';
  const AD_RE = /^(Sponsored|Sponsorisé|Sponsorisée|Publicité|Ad|Anzeige|Gesponsert|Patrocinado|Promocionado|Sponsorizzato)$/i;

  let feedItems = [];         // ordered feed items from the last scan
  const visible = new Set();  // feed items currently ≥60% on screen
  let lastActiveIndex = -1;
  let lastSkip = 0;

  const isGrid = el => el.matches(GRID_ITEM);
  const isFeed = el => !isGrid(el); // feed containers may not have their <video> yet

  function topItems() {
    const set = new Set();
    for (const el of document.querySelectorAll(ITEM_SEL)) {
      set.add(el.closest(FEED_ITEM) || el.closest(GRID_ITEM) || el);
    }
    const arr = [...set];
    return arr.filter(el => !arr.some(o => o !== el && o.contains(el)));
  }

  function extract(el) {
    let desc = txt(el.querySelector(DESC_SEL));
    const tags = [...el.querySelectorAll('a[href*="/tag/"]')].map(txt).filter(Boolean);
    if (!desc) desc = tags.join(' ');
    if (!desc && isGrid(el)) {
      const img = el.querySelector('img[alt]');
      if (img && img.alt.length > 10) desc = img.alt;
    }
    let author = txt(el.querySelector('[data-e2e="video-author-uniqueid"]'));
    if (!author) {
      const a = el.querySelector('a[href*="/@"]');
      const m = a && (a.getAttribute('href') || '').match(/@([^/?#]+)/);
      if (m) author = m[1];
    }
    if (!desc && !author) return null; // not rendered yet
    const music = txt(el.querySelector('[data-e2e="video-music"], [data-e2e="browse-music"], a[href*="/music/"]'));
    const live = !!el.querySelector('[data-e2e*="live"]');
    return {
      author,
      community: '',
      text: desc.slice(0, 700),
      extra: [music && `sound: ${music}`, live && 'LIVE stream'].filter(Boolean).join(' | '),
      media: 'video'
    };
  }

  /* ---------- visibility tracking and auto-skip ---------- */
  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      const el = e.target;
      if (e.isIntersecting && e.intersectionRatio >= 0.6) {
        visible.add(el);
        const idx = feedItems.indexOf(el);
        if (el.classList.contains('so-tt-hidden')) maybeSkip(el, idx);
        else if (idx >= 0) lastActiveIndex = idx;
      } else {
        visible.delete(el);
      }
    }
  }, { threshold: [0, 0.6] });

  function maybeSkip(el, idx) {
    if (!SignalOnly.getSettings().tiktokAutoSkip) return;
    if (Date.now() - lastSkip < 600) return;
    lastSkip = Date.now();
    if (idx < 0) idx = feedItems.indexOf(el);
    const goingUp = idx >= 0 && lastActiveIndex >= 0 && idx < lastActiveIndex;
    const target = idx >= 0 ? feedItems[goingUp ? idx - 1 : idx + 1] : null;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      const key = goingUp ? 'ArrowUp' : 'ArrowDown';
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: goingUp ? 38 : 40, bubbles: true }));
    }
  }

  /* ---------- pause videos inside covered items ---------- */
  const guarded = new WeakSet();
  function pauseInside(el) {
    el.querySelectorAll('video').forEach(v => { try { v.pause(); } catch (e) { /* ignore */ } });
    if (guarded.has(el)) return;
    guarded.add(el);
    el.addEventListener('play', e => {
      if (el.classList.contains('so-tt-hidden') && e.target && e.target.tagName === 'VIDEO') e.target.pause();
    }, true);
  }

  SignalOnly.start({
    site: 'tiktok',

    isActivePage() {
      const p = location.pathname;
      return p === '/' || p.startsWith('/foryou') || p.startsWith('/explore') || /^\/[a-z]{2}(-[A-Z]{2})?\/?$/.test(p);
    },

    collect() {
      const out = [];
      const items = topItems();
      feedItems = items.filter(isFeed);
      for (const el of feedItems) io.observe(el);
      for (const el of items) {
        const post = extract(el);
        if (!post) continue;
        out.push({
          container: el,
          post,
          lazy: () => ({
            isAd: !!el.querySelector('[data-e2e*="ad-tag"], [data-e2e*="ad_tag"]') ||
              [...el.querySelectorAll('span, div')].some(s => s.childElementCount === 0 && AD_RE.test(s.textContent.trim()))
          })
        });
      }
      return out;
    },

    hide(c, d) {
      if (!isFeed(c)) return SignalOnly.defaultHide(c, d);
      if (getComputedStyle(c).position === 'static') c.style.position = 'relative';
      c.classList.add('so-tt-hidden');
      const cover = SignalOnly.makeBar(c, d, 'so-tt-cover');
      c.appendChild(cover);
      pauseInside(c);
      if (visible.has(c)) maybeSkip(c, feedItems.indexOf(c));
    },

    onReveal(c) {
      c.classList.remove('so-tt-hidden');
    }
  });
})();
