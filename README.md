# Surfingkeys Hardened

A browser extension that lets you control the web with your keyboard, in the style of
the vim editor. Follow links, scroll, switch tabs, search and edit text without
touching the mouse.

This is a fork of [Surfingkeys](https://github.com/brookhong/Surfingkeys) by brook hong.
It keeps the keyboard features and removes everything that talks to the internet or to
other programs by itself. The goal is an extension you can read and trust.

## What is different from the original

The short version: **this extension does not send anything anywhere unless you ask it
to.** It has no telemetry, no analytics, no tracking and no keylogging.

| Area | Original Surfingkeys | This fork |
|:-----|:---------------------|:----------|
| AI chat, AI translation, AI grammar check | Sends page text and your typing to AI services (Ollama, Amazon Bedrock, others) | Removed |
| Neovim editor bridge | Talks to a helper program on your computer through "native messaging" and a local network socket | Removed, with the `nativeMessaging` permission |
| Proxy control | Can route all your browsing through a proxy server | Removed, with the `proxy` permission |
| Uninstall page | Opens the author's web page when you uninstall | Removed |
| Markdown preview | Can upload your text to GitHub to render it | Always rendered on your computer |
| Loading settings | From a local file **or any web address** | From a local file only. Web addresses are refused, because settings are code that runs on every page |
| Search suggestions | On by default: what you type after a search alias is sent to the search engine as you type | **Off by default.** Turn on with `settings.omnibarSuggestion = true` |
| Default search engine | Google | DuckDuckGo (change with `settings.defaultSearchEngine`) |
| Typed history (find, omnibar, commands) | Saved on your computer and copied to browser sync | Saved on your computer only |
| "Report issue" links | Open a GitHub page filled in with your browser details and the current web address | Removed. Errors are shown on screen only |
| Languages | English, Chinese, Korean and others | English only |
| Baidu search engine, Chinese "next page" words | Built in | Removed |
| Safari build | Included (needs a helper app) | Removed. Chrome and Firefox only |
| Other extensions loading its internal files | Allowed for every extension | Not allowed. Only web pages can load the files the on-screen interface needs |
| Site icon cache | Any website could look up icons, which can reveal sites you visited | Only the extension's own pages can |
| Hidden frame on the markdown page | Loaded `file:///` (your disk) in an invisible frame | Removed |

Every change is listed in [CHANGES.md](CHANGES.md).

## When does it use the network?

Only in these cases, and only because you did something:

1. **You search.** Using the omnibar (for example `od` or `og`) or "search selected with"
   opens the search engine's page, the same as typing in the address bar.
2. **You turned on search suggestions.** Only if you set `settings.omnibarSuggestion = true`.
   Then the text you type after a search alias is sent to that engine to get suggestions.
3. **You open a link or a web address.** The extension opens it like any other link.
4. **Your own settings code asks for it.** If you write settings that call a web service
   (for example a dictionary through `Front.registerInlineQuery`), that code runs.

Nothing else. There are no background requests and no analytics. The background part of
the extension contains no web addresses at all.

## What the permissions are for

Browsers show a list of permissions when you install an extension. Here is what each
one is used for.

| Permission | Why it is needed |
|:-----------|:-----------------|
| Read and change all your data on all websites (`<all_urls>`) | To listen for your shortcut keys and to draw link hints, the omnibar and the other on-screen tools on every page. Nothing is collected or sent. |
| `tabs` | Switch, move, close, pin and list tabs. |
| `tabGroups` | Group and ungroup tabs. |
| `history` | Search your history in the omnibar (`t`, `oh`). |
| `bookmarks` | Search and add bookmarks in the omnibar (`b`, `ab`). |
| `topSites` | Show your most visited sites on the start page. |
| `sessions` | Reopen closed tabs (`X`). |
| `downloads`, `downloads.shelf` | List downloads and close the download bar (Chrome). |
| `storage` | Save your settings, marks and history on your computer. |
| `scripting`, `userScripts` | Run your own settings code in Advanced mode (Chrome). |
| `clipboardRead`, `clipboardWrite` | Copy and paste with shortcuts, for example `yy` copies the page address. |
| `tts` | Read text aloud (`gr`, Chrome). |
| `favicon` | Show site icons in the omnibar. The icons come from the browser's own cache, and websites cannot query it. |
| `cookies`, `contextualIdentities` (Firefox only) | Open links in Firefox containers. Cookie values are never read. |

## Install

There is no store listing. Either download a ready-made build from the
[Releases page](https://github.com/DevelopmentIntensified/surfingkeys-hardened/releases)
(built by GitHub from the published source, with SHA-256 checksums), or build it
yourself as shown below.

### 1. Build

You need [Node.js](https://nodejs.org/) version 22 or newer.

```sh
npm ci                                  # installs the exact versions in package-lock.json
npm run build:prod                      # Chrome, Edge, Brave and other Chromium browsers
browser=firefox npm run build:prod      # Firefox
```

The built extension is in `dist/production/chrome/` or `dist/production/firefox/`.

### 2. Load it in Chrome, Edge or Brave

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode** in the top right corner.
3. Click **Load unpacked** and choose the `dist/production/chrome` folder.
4. If the original Surfingkeys is also installed, turn it off so the two do not fight
   over the same keys.

### 3. Load it in Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and choose `dist/production/firefox/manifest.json`.

Firefox removes temporary add-ons when it restarts. To keep it installed for good, the
add-on has to be signed by Mozilla.

## Quick start

Open any web page and press `?` to see every shortcut. Press `Esc` to close the list.

| Key | What it does |
|:----|:-------------|
| `f` | Put a letter on every link. Type the letters to click that link. |
| `e` / `d` | Scroll up / down half a page. |
| `j` / `k` | Scroll down / up a little. |
| `gg` / `G` | Go to the top / bottom of the page. |
| `S` / `D` | Go back / forward in history. |
| `E` / `R` | Go to the tab on the left / right. |
| `T` | Choose a tab. |
| `t` | Open a page from your history or bookmarks. |
| `od` / `og` | Search with DuckDuckGo / Google. |
| `/` | Find text on the page. |
| `v` | Select text with the keyboard (visual mode). |
| `X` | Reopen the last closed tab. |
| `;e` | Open the settings page. |
| `Alt-s` | Turn the extension off or on for this site. |

The full guide is in [docs/USER_GUIDE.md](docs/USER_GUIDE.md). Every function you can
use in your own settings is listed in [docs/API.md](docs/API.md).

## Your own settings

Open the settings page with `;e`. Turn on **Advanced mode** to write your settings in
JavaScript. For example:

```js
// Press Ctrl-y to show a message
api.mapkey('<Ctrl-y>', 'Show a message', function() {
    api.Front.showPopup('Hello!');
});

// Use Google instead of DuckDuckGo as the default search engine
settings.defaultSearchEngine = 'g';
```

On Chrome, Advanced mode also needs **Developer mode** turned on in `chrome://extensions`
and **Allow User Scripts** turned on in this extension's details.

To keep your settings in a file instead, see
[Load settings from a local file](docs/USER_GUIDE.md#load-settings-from-a-local-file).

## Run the tests

```sh
npm test
```

## Credits and license

Surfingkeys was created by brook hong and its contributors. This fork keeps their
keyboard features and their MIT license. See [LICENSE](LICENSE).
