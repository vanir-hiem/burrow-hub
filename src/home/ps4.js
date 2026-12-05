// PS4: PlayStation's "second screen" LAN protocol.
// - Status (awake / rest mode, and which game is running) is a plain UDP question on port 987, no login needed.
// - Wake, rest mode and starting a game need a one-time pairing (the playactor library does the talking):
//   1. Open the "PS4 Second Screen" app on a phone on the same Wi-Fi and pick "Burrow Buddy" from its list
//      (the app hands Burrow Buddy its sign-in, like it would to a real PS4).
//   2. Type the 8-digit code from PS4 Settings › Mobile App Connection Settings › Add Device.
// The sign-in is stored encrypted as the 'ps4Cred' secret.
const dgram = require('dgram');

let cfg = () => ({}), secret = () => '', setSecret = () => {}, onChange = () => {}, store = null;
const st = { ok: false, power: 'unknown', game: null, titleId: null, name: null, error: null, at: 0, paired: false, pairing: null };
let pollT = null, pairSink = null;

// ---------- status (no login) ----------
function search(ip, timeout = 2500) {
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4'); let done = false;
    const end = (v) => { if (done) return; done = true; try { s.close(); } catch {} resolve(v); };
    s.on('message', (m) => {
      const lines = m.toString('utf8').split('\n'), head = lines[0] || '', data = {};
      for (const l of lines.slice(1)) { const i = l.indexOf(':'); if (i > 0) data[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
      end({ awake: /\b200\b/.test(head), standby: /\b620\b/.test(head), data });
    });
    s.on('error', () => end(null));
    s.bind(() => s.send(Buffer.from('SRCH * HTTP/1.1\ndevice-discovery-protocol-version:00020020\n'), 987, ip, (e) => e && end(null)));
    setTimeout(() => end(null), timeout);
  });
}
const today = () => new Date().toISOString().slice(0, 10);
async function refresh() {
  const ip = cfg().ip; st.paired = !!secret();
  if (!ip) { Object.assign(st, { ok: false, power: 'unknown', error: null }); return st; }
  const r = await search(ip) || await search(ip, 4000);
  const was = st.power;
  if (!r) Object.assign(st, { ok: false, power: 'off', game: null, titleId: null, error: null }); // fully off, or unplugged
  else Object.assign(st, { ok: true, power: r.awake ? 'on' : 'rest', name: r.data['host-name'] || st.name, game: r.awake ? (r.data['running-app-name'] || null) : null, titleId: r.awake ? (r.data['running-app-titleid'] || null) : null, error: null });
  st.at = Date.now();
  // play time today, per game (a minute each poll while a game runs)
  if (store) {
    const t = store.get('home.ps4.time', {}); if (t.day !== today()) { t.day = today(); t.games = {}; t.first = null; }
    if (st.game) { t.games[st.game] = (t.games[st.game] || 0) + 1; if (!t.first) t.first = Date.now(); }
    store.set('home.ps4.time', t); st.today = { mins: Object.values(t.games).reduce((a, b) => a + b, 0), games: t.games, last: st.game || store.get('home.ps4.lastGame', null) };
    if (st.game) store.set('home.ps4.lastGame', st.game);
  }
  if (was !== st.power) onChange(st, { from: was });
  return st;
}

// ---------- wake / rest / start (playactor) ----------
function lib() { try { return require('playactor/dist/device/pending'); } catch { return null; } }
function creds() {
  const { CredentialManager } = require('playactor/dist/credentials');
  const storage = { read: async () => { try { return JSON.parse(secret()); } catch { return null; } }, write: async (_id, c) => setSecret(JSON.stringify(c)) };
  const reject = { requestForDevice: async () => { throw new Error('Pair the PS4 in Settings › Hub first.'); } };
  return new CredentialManager(reject, storage);
}
function device() {
  const P = lib(); if (!P) throw new Error('The PS4 part of Burrow Buddy is missing. Reinstall the app.');
  const ip = cfg().ip; if (!ip) throw new Error('Add the PS4\'s address in Settings › Hub.');
  return new P.PendingDevice(`with address ${ip}`, d => d.address.address === ip, {}, { deviceIp: ip, deviceType: 'PS4', timeoutMillis: 15000 }, undefined, creds());
}
async function op(a = {}) {
  try {
    if (!secret()) return { ok: false, msg: 'Pair the PS4 in Settings › Hub first.' };
    const d = device();
    if (a.wake) { await d.wake(); }
    if (a.rest) { const c = await d.openConnection(); await c.standby(); await c.close().catch(() => {}); }
    if (a.start) { const c = await d.openConnection(); if (!c.startTitleId) throw new Error('Can\'t start games on this PS4.'); await c.startTitleId(String(a.start), { autoQuitExisting: true }); await c.close().catch(() => {}); }
    setTimeout(() => refresh().then(() => onChange(st)), 8000);
    return { ok: true, msg: a.wake ? 'Waking the PS4.' : a.rest ? 'PS4 going to rest mode.' : 'Starting it on the PS4.' };
  } catch (e) { return { ok: false, msg: /credential/i.test(e.message) ? 'The PS4 pairing ran out. Pair it again in Settings › Hub.' : e.message }; }
}

// Pairing step 1: pretend to be a PS4 called "Burrow Buddy" until the Second Screen app connects (3 minutes max).
async function pairStart() {
  if (pairSink) return { ok: true, msg: 'Already waiting for the Second Screen app.' };
  const ip = cfg().ip; if (!ip) return { ok: false, msg: 'Add the PS4\'s address first.' };
  const r = await search(ip); if (!r?.awake) return { ok: false, msg: 'Turn the PS4 on (not rest mode) first.' };
  const { MimCredentialRequester } = require('playactor/dist/credentials/mim-requester');
  const { StandardPS4DiscoveryNetworkFactory } = require('playactor/dist/discovery/standard');
  const dev = { address: { address: ip, port: 997, family: 'IPv4' }, hostRequestPort: 997, extras: {}, discoveryVersion: '00020020', systemVersion: r.data['system-version'] || '', id: r.data['host-id'] || 'ps4', name: r.data['host-name'] || 'PS4', status: 'AWAKE', type: 'PS4' };
  const io = { logError: () => {}, logInfo: () => {}, logResult: () => {}, prompt: async () => '' };
  const req = new MimCredentialRequester(StandardPS4DiscoveryNetworkFactory, {}, io, { hostName: 'Burrow Buddy', hostId: '0123456789AB' });
  st.pairing = { step: 'app', until: Date.now() + 180e3 }; onChange(st);
  pairSink = req.requestForDevice(dev);
  const timeout = new Promise((_r, j) => setTimeout(() => j(new Error('Nothing connected in 3 minutes.')), 180e3));
  Promise.race([pairSink, timeout]).then((c) => { setSecret(JSON.stringify(c)); st.pairing = { step: 'pin' }; })
    .catch((e) => { st.pairing = { step: 'failed', msg: e.message }; })
    .finally(() => { pairSink = null; onChange(st); });
  return { ok: true, msg: 'Open the PS4 Second Screen app on your phone and pick "Burrow Buddy".' };
}
// Pairing step 2: the 8-digit code the PS4 shows under Mobile App Connection Settings › Add Device.
async function pairPin(pin) {
  pin = String(pin || '').replace(/\D/g, ''); if (pin.length !== 8) return { ok: false, msg: 'The code is 8 numbers.' };
  try { const c = await device().openConnection({ login: { pinCode: pin } }); await c.close().catch(() => {}); st.pairing = null; st.paired = true; onChange(st); return { ok: true, msg: 'PS4 paired.' }; }
  catch (e) { return { ok: false, msg: `The PS4 didn't take it: ${e.message}` }; }
}
function forget() { setSecret(null); st.paired = false; st.pairing = null; onChange(st); return { ok: true }; }
function start(c) { cfg = c.cfg; secret = c.secret; setSecret = c.setSecret; onChange = c.onChange || onChange; store = c.store; clearInterval(pollT); refresh().then(() => onChange(st)); pollT = setInterval(() => refresh().then(() => onChange(st)), 60e3); }
function stop() { clearInterval(pollT); }
module.exports = { start, stop, refresh, op, pairStart, pairPin, forget, search, view: () => ({ ...st, paired: !!secret() }) };
