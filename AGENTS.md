# Notes for automated coding tools

Read `CONTRIBUTING.md` first. Its rules apply to every change: no unrequested network
requests, no new permissions without a reason, settings from local files only, plain
English, and few dependencies.

## Where things are

- `src/background/start.js`: the background service worker. Every message a content
  script sends with `RUNTIME('name', ...)` is handled by `self.name` here.
- `src/background/chrome.js`, `src/background/firefox.js`: browser-specific parts.
- `src/content_scripts/common/default.js`: the default key mappings.
- `src/content_scripts/common/utils.js`: shared helpers. Reuse them rather than writing
  new ones (for example `createElementWithContent`, `setSanitizedContent`, `getTextRect`).
- `src/content_scripts/ui/`: the omnibar, editor and other on-screen tools, which run in
  an extension iframe.
- `config/webpack.config.js`: builds the extension and writes the manifest for each browser.

## Conventions

- Map keys with `mapkey` (normal mode), `vmapkey` (visual), `imapkey` (insert) and
  `cmapkey` (omnibar). Start the description with a `#N` group number, for example
  `'#7Copy current page URL'`.
- Any HTML built from page content or settings must go through `setSanitizedContent`.
- After editing a JS file, run `node --check <file>`, then `npm test`.
- Keep commit messages short: a subject line and one or two lines on why.
