# Working on Surfingkeys Hardened

## Build

```sh
npm install
npm run build:prod                      # Chrome and other Chromium browsers
browser=firefox npm run build:prod      # Firefox
npm run build:dev                       # development build (not minified)
```

The output goes to `dist/<production|development>/<chrome|firefox>/`.

## Test

```sh
npm test
```

## Rules for changes

These keep the fork true to its purpose.

1. **No network requests that the user did not ask for.** No analytics, telemetry,
   update checks, error reporting or remote configuration.
2. **No new permissions** unless a feature truly needs one. Explain it in the
   permissions table in `README.md`.
3. **No code from the network.** Settings load from local files only.
4. **Plain English** in the interface, comments and documentation.
5. **Few dependencies.** Prefer a few lines of local code over a new package.
6. List every user-visible change in `CHANGES.md`.
