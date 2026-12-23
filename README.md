# ClearAgent desktop

The ClearAgent desktop app for macOS and Windows. It runs the **web app's own screens**
([clearagent.io](https://clearagent.io)) in a native window, so every web feature reaches desktop without a
second copy, and adds what a browser tab cannot: direct printing, notifications, a native menu and a Save
dialog for downloads. Use **npm** (not pnpm) in this folder.

## What it does now
- Opens the brand's URL (`brand/<id>.json`, default `clearagent`) in its own window. Window size and
  position are remembered, and only one copy runs at a time.
- Sends client headers on requests to the brand's own origin: `X-Client-Platform: desktop`,
  `X-Client-Version`, `X-Client-Brand`, and `X-Device-Id` (a random id stored in the app's data folder).
  The API does not read them yet.
- Links to other sites open in the normal browser. The window never navigates away from the brand's origin.
- Direct printing: the page can call `window.clearagentDesktop.print({ silent, deviceName })` and
  `window.clearagentDesktop.printers()`. The web app does not call it yet.
- Shows a local "no connection" page with a retry button when the site cannot load.
- Native menu (File, Edit, View, Window, Help): Print (Cmd/Ctrl+P), Home, Back/Forward, Reload, zoom, full screen.
- Notifications: the page can call `window.clearagentDesktop.notify({ title, body, url })`; a click brings
  the app forward and opens `url` (own site only).
- Downloads (invoice PDFs, Excel exports) go through a native Save dialog, defaulting to Downloads, with a
  "Download complete" notification that shows the file in Finder.
- App icon: `build/icon.png` (1024 px, made from the site's `icon.png`).
- Hardened: context isolation, sandbox, no Node in the page.

## Not yet
Offline store and sync, licence token, Microsoft Store build.

## Run
Needs Node 22+ (Electron 45): `export PATH=$HOME/.nvm/versions/node/v22.22.0/bin:$PATH`.
On a slow disk one launch can take minutes; raise the smoke-test limit with `SMOKE_TIMEOUT_MS=480000`.

    npm install
    npm start                      # opens clearagent.io
    CLEARAGENT_URL=http://localhost:3001/login npm start   # a local dev server
    npm test                       # smoke test against a local echo server

## Build (macOS)
    npx electron-builder --mac dir --arm64        # unsigned .app in dist/, for testing
    SMOKE_APP=dist/mac-arm64/ClearAgent.app/Contents/MacOS/ClearAgent npm test   # test the packaged app
    npm run dist:mas                              # Mac App Store .pkg (needs build/embedded.provisionprofile)

Sandbox entitlements: `build/entitlements.mas.plist` (network client, print, user-selected files, Downloads).
Provisioning profiles are not committed (`*.provisionprofile` is ignored). `scripts/asc.mjs` is a small App
Store Connect API client; it reads the key from a local file named in `~/.appstoreconnect/clearagent.json`,
never from the command line.

## White-label
Add `brand/<id>.json` (name, app id, URL, colours) and start with `CLEARAGENT_BRAND=<id>`. Store builds
will read the same file.
