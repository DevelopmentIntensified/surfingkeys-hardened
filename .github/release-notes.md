First release of Surfingkeys Hardened: a privacy-focused fork of [Surfingkeys](https://github.com/brookhong/Surfingkeys) 1.19.5 with no telemetry and no network features.

## Downloads

- `surfingkeys-hardened-1.19.5-chrome.zip`: Chrome, Edge, Brave and other Chromium browsers
- `surfingkeys-hardened-1.19.5-firefox.zip`: Firefox
- `SHA256SUMS.txt`: checksums, so you can confirm the download is intact

## How to install

**Chrome, Edge, Brave:** unzip the file into a folder. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose that folder.

**Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and choose the zip file. Firefox removes temporary add-ons when it restarts. This build is not signed by Mozilla.

## What is different from the original

AI chat, the Neovim bridge, proxy control, the uninstall page, online markdown rendering and the Safari build are removed. Settings load only from local files. Search suggestions are off by default, and the default search engine is DuckDuckGo. Typed history stays on your computer. See [README.md](README.md) and [CHANGES.md](CHANGES.md) for the full list.
