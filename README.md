# SignalOnly

Chrome extension (Manifest V3) that only lets through posts about the topics you choose on **X**, **Reddit** (new and old) and **TikTok web**.

## Install (developer mode)
1. Clone or download this repo, then open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick the repo folder.
3. The settings page opens. Paste a Gemini API key (https://aistudio.google.com/apikey), click **Save and test key**.
4. Edit your topics if you like, then reload X / Reddit / TikTok.

## How it decides
1. **Rules** (instant, free): allow/block accounts, subreddits, keywords/hashtags, ads.
2. **Cache**: a post that was already judged is never sent again (4,000 entries, cleared when you change topics).
3. **Gemini** (default `gemini-3.5-flash-lite`): posts are sent in batches of up to 12, as text only (caption, author, subreddit, flair, link domain, image alt text), with your whitelist + blocklist.

If there's no key or the API fails, posts are shown (it fails open).

## What gets filtered
- X: Home, Explore, Search. Threads and profiles are left alone.
- Reddit: every feed except comment pages.
- TikTok: For You and Explore. Hidden feed videos get covered and paused, then auto-skipped (you can turn that off).

## Tips
- **Debug** mode outlines each post green or red and logs why to the console.
- If a site changes its HTML and filtering stops, the selectors are at the top of `src/content/x.js`, `reddit.js` and `tiktok.js`.

## Files
- `src/background.js`: rules, cache, Gemini calls, stats
- `src/content/common.js`: scanning, batching, hiding
- `src/content/{x,reddit,tiktok}.js`: one adapter per site
- `src/popup`, `src/options`: the UI

## License
MIT
