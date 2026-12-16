/* SignalOnly adapter: X / Twitter */
(() => {
  const txt = SignalOnly.text;
  const AD_RE = /^(Ad|Promoted|Sponsorisé|Sponsorisée|Publicité|Gesponsert|Anzeige|Patrocinado|Promocionado|Sponsorizzato)$/;
  const GENERIC_ALT = /^(image|imagen|bild|photo)$/i;

  SignalOnly.start({
    site: 'x',

    isActivePage() {
      const p = location.pathname;
      return p === '/' || p === '/home' || p.startsWith('/explore') || p.startsWith('/search');
    },

    collect() {
      const out = [];
      for (const cell of document.querySelectorAll('div[data-testid="cellInnerDiv"]')) {
        const art = cell.querySelector('article[data-testid="tweet"]');
        if (!art) continue; // "Who to follow", separators, etc.

        const texts = [...art.querySelectorAll('[data-testid="tweetText"]')].map(txt).filter(Boolean);
        let author = '';
        let authorName = '';
        const un = art.querySelector('[data-testid="User-Name"]');
        if (un) {
          const a = un.querySelector('a[href^="/"]');
          if (a) author = (a.getAttribute('href') || '').split('/')[1] || '';
          authorName = txt(un.querySelector('span'));
        }
        if (!author && !texts.length) continue; // not rendered yet

        const card = txt(art.querySelector('[data-testid="card.wrapper"]'));
        const alts = [...art.querySelectorAll('[data-testid="tweetPhoto"] img[alt]')]
          .map(i => i.getAttribute('alt'))
          .filter(a => a && !GENERIC_ALT.test(a));
        const media = art.querySelector('[data-testid="videoPlayer"], video') ? 'video'
          : art.querySelector('[data-testid="tweetPhoto"]') ? 'image' : '';

        out.push({
          container: cell,
          post: {
            author,
            authorName,
            community: '',
            text: texts.join('\n[quoted] '),
            extra: [card, alts.join(' | ')].filter(Boolean).join(' | ').slice(0, 400),
            media
          },
          lazy: () => ({
            isAd: [...art.querySelectorAll('span')].some(s => s.childElementCount === 0 && AD_RE.test(s.textContent.trim()))
          })
        });
      }
      return out;
    }
  });
})();
