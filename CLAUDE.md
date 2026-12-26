# Burrow Hub

Smart home screen (Electron 45, plain JS, no build step). Public repo: never add personal details (names,
addresses, device IPs, calendar links). Samples in `src/defaults.js` are generic; real values live in Settings.

- Run: `npm install`, `npm start`. `BURROW_USER_DATA=<folder>` uses a throwaway settings folder.
- Check: `npm test` (node:test; perms, audit, setup). Add a test for any change to who can do what or the activity log.
- npm no longer downloads Electron on install: `npm start` does it the first time, or run `node node_modules/electron/install.js`.
- Before Electron 46: burrow-core's `electronCipher` uses `safeStorage` calls that are removed there, and saved keys depend on it.
- `src/main.js`: windows, tray and IPC (`hub:invoke` for the screen, `settings:invoke` with `home`, `homeSetup`, `hubGov`, `updates`).
- `src/home/`: one module per device, plus perms.js and audit.js. Updates come from burrow-core's `createUpdater`. Settings, keys and notifications come from burrow-core.
- Panels: `src/hub/layout.js` holds the Hub's panels on a 24 x 18 grid (used by the page and by `home/index.js` to check what it saves), the rules for moving them are burrow-ui's `layout.js`, `src/hub/panels.js` the dragging. Saved as a list in `home.panels`, null for the usual layout.
- Look: colours, skins and parts come from burrow-ui (`bu-*` classes, `--bu-*` colours; its README lists them). No boxes around content and no pills; `test/ui.test.js` checks. hub.css and settings.css hold layout only: don't name colours there, except the night screen's own dim ones. The TV page stays open for weeks: no listener or timer per repaint. Text on it is 18px or more.
- Rules: keys only through `config.setSecrets()`/`config.secret()`; device checks only read; every Hub action goes through `perms.cell` and is written to the activity log; never store camera images, PINs or addresses in the log or exports.
