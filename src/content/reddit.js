/* SignalOnly adapter: Reddit (new "shreddit" UI and old.reddit.com) */
(() => {
  const txt = SignalOnly.text;

  SignalOnly.start({
    site: 'reddit',

    isActivePage() {
      const p = location.pathname;
      return !/\/comments\//.test(p) && !/^\/(settings|message|chat|submit|prefs)/.test(p);
    },

    collect() {
      const out = [];

      // New Reddit: <shreddit-post> carries clean attributes
      for (const el of document.querySelectorAll('shreddit-post')) {
        const title = el.getAttribute('post-title') || txt(el.querySelector('[slot="title"]'));
        if (!title) continue;
        const type = el.getAttribute('post-type') || '';
        const flair = txt(el.querySelector('shreddit-post-flair'));
        const domain = el.getAttribute('domain') || '';
        const body = txt(el.querySelector('[slot="text-body"]')).slice(0, 500);
        out.push({
          container: el.closest('article') || el,
          post: {
            author: el.getAttribute('author') || '',
            community: el.getAttribute('subreddit-prefixed-name') || el.getAttribute('subreddit-name') || '',
            text: [title, body].filter(Boolean).join('\n'),
            extra: [flair && `flair: ${flair}`, domain && !domain.startsWith('self.') && `link: ${domain}`].filter(Boolean).join(' | '),
            media: /video/.test(type) ? 'video' : /image|gallery/.test(type) ? 'image' : '',
            isAd: false
          }
        });
      }

      // New Reddit ads
      for (const el of document.querySelectorAll('shreddit-ad-post')) {
        out.push({
          container: el.closest('article') || el,
          post: {
            author: el.getAttribute('author') || '',
            community: '',
            text: el.getAttribute('post-title') || 'sponsored post',
            extra: '',
            media: '',
            isAd: true
          }
        });
      }

      // Old Reddit
      for (const el of document.querySelectorAll('#siteTable > .thing.link')) {
        const title = txt(el.querySelector('a.title'));
        if (!title) continue;
        const flair = txt(el.querySelector('.linkflairlabel'));
        const domain = el.getAttribute('data-domain') || '';
        out.push({
          container: el,
          post: {
            author: el.getAttribute('data-author') || '',
            community: el.getAttribute('data-subreddit') || '',
            text: title,
            extra: [flair && `flair: ${flair}`, domain && !domain.startsWith('self.') && `link: ${domain}`].filter(Boolean).join(' | '),
            media: /v\.redd\.it|youtube|youtu\.be/.test(domain) ? 'video' : /i\.redd\.it|imgur/.test(domain) ? 'image' : '',
            isAd: el.classList.contains('promoted') || el.getAttribute('data-promoted') === 'true'
          }
        });
      }

      return out;
    }
  });
})();
