# Burrow Hub

Smart home screen (Electron 33, plain JS, no build step). Public repo: never add personal details (names,
addresses, device IPs, calendar links). Samples in `src/defaults.js` are generic; real values live in Settings.

- Run: `npm install`, `npm start`. `BURROW_USER_DATA=<folder>` uses a throwaway settings folder.
- Check: `npm test` (node:test; perms, audit, proof). Add a test for any change to who can do what, the activity log or proof.
- `src/main.js`: windows, tray and IPC (`hub:invoke` for the screen, `settings:invoke` with `home`, `homeSetup`, `hubGov`).
- `src/home/`: one module per device, plus perms.js, audit.js and proof.js. Settings, keys and notifications come from burrow-core.
- Look: colours, skins, buttons, cards and icons come from burrow-ui (`bu-*` classes, `--bu-*` colours). hub.css and settings.css hold layout only: don't name colours there.
- Rules: keys only through `config.setSecrets()`/`config.secret()`; device checks only read; every Hub action goes through `perms.cell` and is written to the activity log; never store camera images, PINs or addresses in the log or exports.
