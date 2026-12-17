# Changes from the original Surfingkeys

This fork starts from Surfingkeys version 1.19.5
(upstream commit `3d60dd5`, 12 December 2026). Below is every change, grouped by reason.

## 1. Removed: features that send your data to other services

- **AI chat, AI translation and AI grammar check.** These sent page text, selected text
  and what you typed to AI services (Ollama, Amazon Bedrock, or any service you set up).
  The chat could also read other tabs, open pages and search the web by itself.
  Removed files: `src/background/llm.js`, `src/content_scripts/ui/llmchat.js`,
  `src/content_scripts/ui/llmtools.js`, `src/content_scripts/common/pageMarkdown.js`,
  `docs/LLM.md`. Removed shortcuts: `A`, `;t`, `;lt`, `t` in visual mode, `Ctrl-g` in
  insert mode, `l` in regional hints mode.
- **Uninstall page.** The original opened the author's web page when you uninstalled.
  Removed from `src/background/start.js`.
- **GitHub markdown rendering.** The markdown preview could upload your text to GitHub's
  API. It now always renders on your computer (`src/content_scripts/markdown.js`).
- **"Report issue" links.** These opened a GitHub page filled in with your browser
  version and the address of the page you were on. Errors now show on screen only and
  are logged to the browser console (`reportIssue` in `src/content_scripts/common/utils.js`,
  `src/pages/popup.js`, `src/pages/popup.html`).
- **Links to the original author's pages** in the help screen, settings page and start
  page, and the donation box.

## 2. Removed: features that reach outside the browser

- **Neovim bridge.** It used the `nativeMessaging` permission to start a helper program
  on your computer and connected to it over a local network socket. Removed `src/nvim/`,
  `src/background/nvim.js`, `src/pages/neovim.*`, the `;v` and `Ctrl-Alt-i` shortcuts,
  and the `nativeMessaging` permission.
- **Reading `~/.surfingkeys.js` through a native helper** (the `<native>` setting). This
  needed the same helper program. You can still load settings from a local file (see
  below).
- **Proxy control.** It used the `proxy` permission to route all your browsing through a
  proxy server that the settings chose. Removed the permission, the proxy section of the
  settings page, `firefox_pac.js`, the `setProxy` and `setProxyMode` commands and the
  `cp`, `;cp`, `;ap`, `;pa`, `;pb`, `;pc`, `;pd`, `;ps` shortcuts.
- **Safari build.** It depended on a separate helper app for the clipboard, settings and
  reopening tabs. Removed `src/background/safari.js` and the Safari build option.
- **Dictorium integration.** Code for a custom build of Chromium that passed selected
  words and the page address to the page through `window.postMessage`. Removed from
  `src/content_scripts/front.js`.

## 3. Security hardening

- **Settings can only be loaded from a local file** (`file:///...`). The original also
  accepted `http://` and `https://` addresses. A settings file is JavaScript that runs on
  every page you visit, so whoever controls that address could run code in all your
  tabs. Web addresses are now refused (`isAllowedSettingsPath` in
  `src/background/start.js`), and tests check this.
- **Other extensions can no longer load this extension's internal pages.** The original
  manifest allowed every extension (`"extension_ids": ["*"]`). Removed in
  `config/webpack.config.js`.
- **The fixed development key was removed** from the Chrome development build, so a
  development build no longer pretends to be the original extension's development ID.
- **Typed history is never uploaded through browser sync.** Find history, omnibar
  history and command history (`findHistory`, `cmdHistory`, `OmniQueryHistory`) stay in
  local storage on your computer (`_save` in `src/background/start.js`).
- **Search suggestions are off by default.** With them on, every key you type after a
  search alias is sent to the search engine. Set `settings.omnibarSuggestion = true` to
  turn them back on.
- **Default search engine is DuckDuckGo** instead of Google.
- **Removed a debugging helper that used `eval`** (`src/content_scripts/common/debug_utils.js`,
  which nothing used).
- **Removed unused code that rewrote the `User-Agent` header** of requests.
- **A message from any web page could switch the extension's active frame** through the
  Dictorium message. That handler is gone.

## 3b. Second pass: anything that looked suspicious

- **Hidden iframe that loaded your file system.** The markdown preview page contained an
  invisible frame pointed at `file:///` (the root of your disk). It was used to pass
  dictionary lookups around. Removed, together with the message handler that served it
  (`src/pages/markdown.html`, `src/content_scripts/front.js`).
- **Site icon lookups were open to every website.** The browser's icon cache
  (`_favicon/*`) was listed as a resource any web page could load. A website could use
  that to test which other sites you had visited. Only the extension's own pages can use
  it now (`config/webpack.config.js`).
- **Background requests are limited to web addresses.** The background page fetches
  pages for search suggestions and images. It now refuses anything that is not
  `http://` or `https://`, so it can never be asked to read `file://` or browser pages
  (`isWebUrl` in `src/background/start.js`).
- **PDF viewer address check.** The PDF viewer (PDF.js 4.8.69 from Mozilla, checked
  line by line against Mozilla's official release; the only differences are clearly
  marked "customized for Surfingkeys") had its own address check turned off. It now
  accepts only `http://`, `https://` and `file://` addresses. JavaScript inside PDFs stays
  turned off.
- **Removed `.gitattributes`.** It hid every `.md` file and the PDF viewer page from
  source downloads, and still mentioned old files that are no longer in the project,
  including `ga.js` (a Google Analytics script from an older version).

What was checked and kept, and why:
- `new Function(...)` in `src/content_scripts/content.js` and the `'unsafe-eval'` rule
  for the user-script world in `src/background/start.js`. These run **your own**
  settings code from the settings page, and nothing else. Without them, custom settings
  cannot work.
- Every image (5 icons, 66 PDF viewer icons, 1 loading animation) is a plain image. None
  of the SVG files contain scripts or links.
- No code is minified, packed or obfuscated in the source. The only large file is the
  PDF.js viewer, which is readable and matches Mozilla's release.

## 4. English only and easier to read

- Removed the Chinese, Korean and other translations (`src/pages/l10n.json`) and
  `README_CN.md`. The interface is English only.
- Removed the Baidu search engine, the Chinese words used to find "next page" and
  "previous page" links, and the `thunder://` link type (a Chinese download manager).
- Rewrote `README.md` in plain English, added `docs/USER_GUIDE.md` (the original guide
  with removed features taken out) and this file.
- Rewrote the help text on the settings page.
- Renamed the extension to "Surfingkeys Hardened" so it is easy to tell apart from the
  original.

## 5. Dependencies

Removed packages that are no longer needed:

| Package | What it was for |
|:--------|:----------------|
| `aws4fetch` | Signing requests to Amazon Bedrock (AI chat) |
| `@msgpack/msgpack` | Talking to Neovim |
| `js-base64` | Sending text to Neovim |
| `lodash` | One `debounce` function, replaced by a few lines of local code |
| `puppeteer`, `jest-image-snapshot`, `@types/jest-image-snapshot` | Screenshot tests for the Neovim screen |
| `typescript`, `ts-loader`, `ts-jest`, `@babel/preset-typescript`, `@types/*` | Only the Neovim code was TypeScript |
| `documentation` | Generating `docs/API.md` (the file is kept) |
| `npm-run-all` | Running build steps, replaced by plain `npm run` |
| `strict-event-emitter-types` | Neovim types |
| `style-loader`, `file-loader`, `babel-plugin-module-resolver` | Nothing used them |

What is left in the shipped extension: `ace-builds` (the text editor), `dompurify`
(cleans HTML before it is shown), `marked` (markdown preview) and `pdfjs-dist` (the PDF
viewer on Chrome).

## 6. Repository housekeeping

- Removed the GitHub funding file, the issue template (it linked to Chinese pages) and
  the workflow that closed old issues.
- Removed the image file `sk.xcf` and the test pages that only the removed screenshot
  tests used.
- Removed `.gitattributes` (see section 3b).
- `package-lock.json` is now committed, so every build installs exactly the same
  dependency versions. Use `npm ci` to install from it.
