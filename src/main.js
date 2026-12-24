'use strict';
// Burrow Hub: a smart home screen for a TV or second monitor. One borderless window fills the chosen display;
// a small settings window pairs the devices and sets who can do what. Settings, encrypted keys and the activity
// log come from burrow-core. The Hub logic itself lives in src/home (devices, scenes, permissions, audit).
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, shell, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const core = require('burrow-core');
const home = require('./home');
const DEFAULTS = require('./defaults');
const { FRESH } = require('./home/look');

// BURROW_USER_DATA points the app at another settings folder (tests, demos).
app.setPath('userData', process.env.BURROW_USER_DATA || path.join(app.getPath('appData'), 'burrow-hub'));
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

let ctx, updater, hubWin = null, hubGuard = null, settingsWin = null, tray = null;
const logErr = (label, err) => { try { ctx?.errlog.record(label, err); } catch { /* never throw from logging */ } };
process.on('uncaughtException', (e) => logErr('uncaughtException', e));
process.on('unhandledRejection', (e) => logErr('unhandledRejection', e));

// ---------- the Hub window ----------
// focusable:false keeps it from coming to the front when clicked (Windows: WS_EX_NOACTIVATE), so it sits under
// whatever you drag onto that screen but still takes clicks. Win+D minimizes it, so a guard puts it back.
function hubDisplay() {
  const id = ctx.config.get().home?.display, all = screen.getAllDisplays(), primary = screen.getPrimaryDisplay();
  return all.find(d => String(d.id) === String(id)) || all.find(d => d.id !== primary.id) || primary;
}
function placeHub() { if (hubWin && !hubWin.isDestroyed()) hubWin.setBounds(hubDisplay().bounds); }
function syncHub() {
  const want = !!ctx.config.get().home?.enabled && ctx.store.get('hub.hidden') !== true;
  if (!want) { clearInterval(hubGuard); hubGuard = null; if (hubWin && !hubWin.isDestroyed()) hubWin.close(); hubWin = null; refreshTray(); return; }
  if (hubWin && !hubWin.isDestroyed()) { placeHub(); return; }
  hubWin = new BrowserWindow({
    ...hubDisplay().bounds, frame: false, resizable: false, movable: false, minimizable: true, maximizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: false, show: false, backgroundColor: '#14100d', title: 'Burrow Hub', hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'hub', 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  hubWin.loadFile(path.join(__dirname, 'hub', 'hub.html'));
  hubWin.webContents.once('did-finish-load', () => { if (!hubWin) return; hubWin.showInactive(); hubWin.webContents.send('hub:data', 'home', home.view()); });
  hubWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  hubWin.webContents.on('will-navigate', (e) => e.preventDefault());
  hubWin.on('closed', () => { hubWin = null; refreshTray(); });
  clearInterval(hubGuard);
  hubGuard = setInterval(() => {
    if (!hubWin || hubWin.isDestroyed()) return;
    if (hubWin.isMinimized()) { hubWin.restore(); hubWin.showInactive(); } else if (!hubWin.isVisible()) hubWin.showInactive();
    const b = hubWin.getBounds(), d = hubDisplay().bounds; if (b.x !== d.x || b.y !== d.y || b.width !== d.width) placeHub();
  }, 1500);
  refreshTray();
}
function send(topic, v) {
  if (hubWin && !hubWin.isDestroyed()) hubWin.webContents.send('hub:data', topic, v);
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('settings:data', topic, v);
}

// The Hub window gets a narrow bridge: Hub actions, its data, and a keyboard-focus switch for typing in the list.
ipcMain.handle('hub:typing', (_e, on) => {
  if (!hubWin || hubWin.isDestroyed()) return false;
  hubWin.setFocusable(!!on); if (on) hubWin.focus(); else hubWin.blur();
  return true;
});
ipcMain.handle('hub:brand', () => {
  try { const f = path.join(app.getPath('userData'), 'brand.png'); return fs.existsSync(f) ? `data:image/png;base64,${fs.readFileSync(f).toString('base64')}` : null; } catch { return null; }
});
ipcMain.handle('hub:invoke', async (_e, a) => {
  try {
    if (a?.op === 'hide') { ctx.store.set('hub.hidden', true); syncHub(); return { ok: true }; }
    if (a?.op === 'panel') { openSettings(); return { ok: true }; }
    // Ask "Leaving?" only when the Hub screen may run it at all (home.op logs a blocked try).
    if (a?.op === 'scene' && home.SCENES[a.id]?.pin && !a.confirmed && home.perms.cell(ctx.config.get().home, 'hub', 'leaving') === 'yes') return { ok: false, confirm: true };
    return await home.op(a, 'Hub');
  } catch (err) { logErr('Hub', err); return { ok: false, msg: err.message }; }
});

// ---------- the settings window ----------
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({
    width: 900, height: 820, minWidth: 640, minHeight: 480, title: 'Burrow Hub settings', backgroundColor: '#1c1512', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'settings', 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  settingsWin.loadFile(path.join(__dirname, 'settings', 'settings.html'));
  settingsWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  settingsWin.webContents.on('will-navigate', (e) => e.preventDefault());
  settingsWin.on('closed', () => { settingsWin = null; });
}

// Settings screens call api.invoke(name, arg). Only these four names exist.
ipcMain.handle('settings:invoke', async (_e, name, arg) => {
  try {
    if (name === 'home') return await home.op(arg || {}, 'Settings');
    if (name === 'homeSetup') {
      if (arg?.op === 'displays') {
        const primary = screen.getPrimaryDisplay();
        return { ok: true, list: screen.getAllDisplays().map((d, i) => ({ id: String(d.id), name: `Screen ${i + 1}${d.id === primary.id ? ' (main)' : ''}`, size: `${d.size.width} × ${d.size.height}` })), current: String(hubDisplay().id), shown: !!hubWin };
      }
      if (arg?.op === 'show') { ctx.store.set('hub.hidden', !arg.on); syncHub(); return { ok: true, shown: !!hubWin }; }
      const r = await home.setup(arg || {}); if (arg?.op === 'save') placeHub(); return r;
    }
    if (name === 'hubGov') {
      const a = arg || {};
      if (a.op === 'activityCsv') {
        const f = path.join(app.getPath('downloads'), `burrow-hub-activity-${new Date().toLocaleDateString('en-CA')}.csv`);
        fs.writeFileSync(f, home.audit.csv());
        shell.showItemInFolder(f); return { ok: true, msg: `Saved ${path.basename(f)} to Downloads.` };
      }
      return home.setup({ ...a, op: ['perm', 'check'].includes(a.op) ? a.op : 'gov' });
    }
    if (name === 'updates') {
      if (arg?.op === 'check') return await updater.check();
      if (arg?.op === 'install') return await updater.install({ quit: () => app.quit() });
      if (arg?.op === 'page') { shell.openExternal(updater.view().page); return { ok: true }; }
      return updater.view();
    }
    return { ok: false, msg: `Unknown action: ${name}` };
  } catch (err) { logErr(`Settings: ${name}`, err); return { ok: false, msg: err.message }; }
});

// ---------- tray ----------
function refreshTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: hubWin ? 'Hide the Hub' : 'Show the Hub', enabled: !!ctx.config.get().home?.enabled, click: () => { ctx.store.set('hub.hidden', !!hubWin); syncHub(); } },
    { label: 'Settings…', click: openSettings },
    ...(updater.view().latest ? [{ label: `Update to ${updater.view().latest}…`, click: openSettings }] : []),
    { type: 'separator' },
    { label: 'Quit Burrow Hub', click: () => app.quit() },
  ]));
}

app.whenReady().then(() => {
  const fresh = !fs.existsSync(path.join(app.getPath('userData'), 'settings.json'));
  ctx = core.createApp({
    dir: app.getPath('userData'), defaults: DEFAULTS, cipher: core.electronCipher(safeStorage),
    transports: [(e) => { if (e.kind === 'say' || e.kind === 'problem') send('say', { msg: `${e.title}: ${e.message}`, actions: e.actions || [], at: Date.now() }); }],
  }).init();
  if (fresh) ctx.config.save({ home: FRESH });
  ctx.errlog.watch(() => {});
  updater = core.createUpdater({
    repo: 'vanir-hiem/burrow-hub', version: require('../package.json').version, dir: app.getPath('userData'), asset: /^Burrow-Hub-Setup-[\d.]+\.exe$/, onError: logErr,
    onChange: (v) => { if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('settings:data', 'updates', v); if (v.state !== 'downloading') refreshTray(); },
  });
  setTimeout(() => { updater.tidy(); updater.check(); }, 30e3); setInterval(() => updater.check(), 6 * 36e5);

  home.init({
    config: ctx.config, store: ctx.store, notify: ctx.notify,
    latest: {}, // burrow-buddy fills this with clan events and media; on its own the Hub shows only its own devices
    toHub: send,
    say: (msg, actions) => send('say', { msg, actions: actions || [], at: Date.now() }),
    motion: (m) => send('say', { msg: `${m.camera}: ${m.ding ? 'someone rang the bell' : 'motion'}. Tap the camera for a fresh look.`, actions: [], at: Date.now() }),
    onEnabled: () => syncHub(),
    hubState: () => { const d = hubDisplay(); return { shown: !!hubWin && !hubWin.isDestroyed(), display: `${d.size.width}×${d.size.height}` }; },
  });

  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'hub', 'img', 'tray.png')).resize({ width: 16, height: 16 }));
  tray.setToolTip('Burrow Hub');
  tray.on('click', openSettings);
  refreshTray();
  syncHub();
  screen.on('display-added', placeHub); screen.on('display-removed', placeHub); screen.on('display-metrics-changed', placeHub);
  if (!ctx.config.get().home?.enabled || process.argv.includes('--settings')) openSettings();
});
app.on('second-instance', () => openSettings());
app.on('window-all-closed', () => { /* stay in the tray */ });
app.on('before-quit', () => { try { ctx?.store.flush(); } catch { /* best effort */ } });
