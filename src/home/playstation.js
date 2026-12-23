// PS4 and PS5, over the home network.
// - Status (awake / rest mode, and on a PS4 which game is running) is a plain UDP question, no login needed.
// - Wake and rest mode need a one-time pairing; the playactor library does the talking.
//   PS4: 1. Open the "PS4 Second Screen" app on a phone on the same Wi-Fi and pick "Burrow Buddy" from its list
//           (the app hands over its sign-in, like it would to a real PS4).
//        2. Type the 8-digit code from PS4 Settings › Mobile App Connection Settings › Add Device.
//   PS5: 1. Sign in on Sony's own page in the browser and paste the address it ends on. That gives the account's number;
//           the password never comes here and the sign-in itself isn't kept.
//        2. Type the 8-digit code from PS5 Settings › System › Remote Play › Link Device.
// The pairing is stored encrypted with the console's own key.
const dgram = require('dgram');
const { ask, shout } = require('./lan');

const PORT = { ps4: 987, ps5: 9302 }, VERSION = { ps4: '00020020', ps5: '00030010' }, NAME = { ps4: 'PS4', ps5: 'PS5' };
const REDIRECT = 'https://remoteplay.dl.playstation.net/remoteplay/redirect';
const timing = { rest: 15e3, link: 40e3 };
const pairing = {}; // console id -> { step: 'app' | 'address' | 'pin' | 'failed', msg }
const sony = {}; // console id -> { give(address), account: Promise }
let sink = null; // the one PS4 pairing that can wait for the phone app at a time

const question = (type) => Buffer.from(`SRCH * HTTP/1.1\ndevice-discovery-protocol-version:${VERSION[type]}\n`);
function read(m, ip) {
  const lines = m.toString('utf8').split('\n'), head = lines[0] || '', data = {};
  for (const l of lines.slice(1)) { const i = l.indexOf(':'); if (i > 0) data[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  return /^HTTP\S* (200|620)\b/.test(head) ? { ip, awake: / 200\b/.test(head), data } : null;
}
const search = (c, ms) => ask(PORT[c.type], question(c.type), c.ip, (m, from) => (from === c.ip ? read(m, from) : null), { ms });

async function status(c) {
  const r = await search(c) || await search(c, 4000);
  if (!r) return { ok: false, power: 'off' }; // fully off, or unplugged
  return { ok: true, power: r.awake ? 'on' : 'rest', game: r.awake ? r.data['running-app-name'] || null : null };
}

// ---------- wake / rest (playactor) ----------
function device(c, x) {
  let P; try { P = require('playactor/dist/device/pending'); } catch { throw new Error('The PlayStation part of this app is missing. Reinstall it.'); }
  const { CredentialManager } = require('playactor/dist/credentials');
  const storage = { read: async () => { try { return JSON.parse(x.key()); } catch { return null; } }, write: async (_id, v) => x.saveKey(JSON.stringify(v)) };
  const reject = { requestForDevice: async () => { throw new Error(`Pair ${c.name} in Settings › Hub first.`); } };
  return new P.PendingDevice(`with address ${c.ip}`, d => d.address.address === c.ip, {}, { deviceIp: c.ip, deviceType: NAME[c.type], timeoutMillis: 15000 }, undefined, new CredentialManager(reject, storage));
}
const HINT = { ps4: 'On the PS4: Settings › Power Save Settings › Set Features Available in Rest Mode, and turn on Stay Connected to the Internet and Enable Turning On PS4 from Network.',
  ps5: 'On the PS5: Settings › System › Power Saving › Features Available in Rest Mode, and turn on Stay Connected to the Internet and Enable Turning On PS5 from Network.' };
const plain = (c, e) => (/credential/i.test(e.message) ? `${c.name}'s pairing ran out. Pair it again in Settings › Hub.` : /already in use/i.test(e.message) ? `${c.name} is busy with someone else's Remote Play.` : /didn't wake|unable to locate/i.test(e.message) ? `${c.name} didn't answer. ${HINT[c.type]}` : /403|Invalid PSN/i.test(e.message) ? `${c.name} turned the pairing down. Pair it again in Settings › Hub, and check Remote Play is turned on.` : e.message);
async function ready(c, x) {
  if (!x.key()) throw new Error(`Pair ${c.name} in Settings › Hub first.`);
  const r = await search(c) || await search(c, 4000);
  if (!r) throw new Error(`${c.name} isn't answering. If it's fully off, not in rest mode, turn it on by hand.`);
  return r;
}
async function wake(c, x) {
  if ((await ready(c, x)).awake) return `${c.name} is already on.`;
  try { await device(c, x).wake(); } catch (e) { throw new Error(plain(c, e)); }
  return `Waking ${c.name}.`;
}
async function rest(c, x) {
  if (!(await ready(c, x)).awake) return `${c.name} is already in rest mode.`;
  try {
    const link = await device(c, x).openConnection(c.type === 'ps5' ? { intent: 0 } : {}); // 0: only to put it to rest, so no PS5 user has to log in
    let t; try { await Promise.race([link.standby(), new Promise(r => { t = setTimeout(r, timing.rest); })]); } finally { clearTimeout(t); await link.close().catch(() => {}); }
  } catch (e) { throw new Error(plain(c, e)); }
  return `${c.name} is going to rest mode.`;
}

// ---------- pairing ----------
const failed = (id, msg) => { pairing[id] = { step: 'failed', msg }; };
async function pair(c, x) {
  if (!c.ip) return { ok: false, msg: 'Type the console\'s address first.' };
  const r = await search(c); if (!r?.awake) return { ok: false, msg: `Turn ${c.name} on (not rest mode) first.` };
  return c.type === 'ps4' ? pairPs4(c, x, r) : pairPs5(c);
}
// PS4: pretend to be a PS4 called "Burrow Buddy" until the Second Screen app connects (3 minutes max)
function pairPs4(c, x, r) {
  if (sink) return { ok: true, msg: 'Already waiting for the Second Screen app.' };
  const { MimCredentialRequester } = require('playactor/dist/credentials/mim-requester');
  const { StandardPS4DiscoveryNetworkFactory } = require('playactor/dist/discovery/standard');
  const dev = { address: { address: c.ip, port: 997, family: 'IPv4' }, hostRequestPort: 997, extras: {}, discoveryVersion: VERSION.ps4, systemVersion: r.data['system-version'] || '', id: r.data['host-id'] || 'ps4', name: r.data['host-name'] || 'PS4', status: 'AWAKE', type: 'PS4' };
  const io = { logError: () => {}, logInfo: () => {}, logResult: () => {}, prompt: async () => '' };
  pairing[c.id] = { step: 'app' };
  sink = new MimCredentialRequester(StandardPS4DiscoveryNetworkFactory, {}, io, { hostName: 'Burrow Buddy', hostId: '0123456789AB' }).requestForDevice(dev);
  let t; const timeout = new Promise((_r, j) => { t = setTimeout(() => j(new Error('Nothing connected in 3 minutes.')), 180e3); });
  Promise.race([sink, timeout]).then((v) => { if (pairing[c.id]?.step === 'app') { x.saveKey(JSON.stringify(v)); pairing[c.id] = { step: 'pin' }; } }, (e) => { if (pairing[c.id]?.step === 'app') failed(c.id, e.message); })
    .finally(() => { clearTimeout(t); sink = null; x.changed(); });
  return { ok: true, msg: 'Open the PS4 Second Screen app on your phone and pick "Burrow Buddy".' };
}
// PS5, step 1: Sony's sign-in page opens in the browser; `address` brings back where it ended
function pairPs5(c) {
  const { OauthCredentialRequester } = require('playactor/dist/credentials/oauth/requester');
  const s = sony[c.id] = {}; let url;
  const req = new OauthCredentialRequester({ logInfo() {}, prompt: async () => '' }, { performLogin: (u) => { url = u; return new Promise((give) => { s.give = give; }); } });
  s.account = req.performOauth(); s.account.catch(() => {});
  pairing[c.id] = { step: 'address' };
  return { ok: true, url, msg: 'Sign in on Sony\'s page, then copy the address you end on.' };
}
async function address(c, given) {
  const s = sony[c.id], a = String(given || '').trim(); if (!s?.give) return { ok: false, msg: 'Press Pair first.' };
  let u = null; try { u = new URL(a); } catch {}
  if (!u || `${u.origin}${u.pathname}` !== REDIRECT || !u.searchParams.get('code')) return { ok: false, msg: 'Paste the whole address of the page Sony left you on. It starts with https://remoteplay.dl.playstation.net and has "code=" in it.' };
  s.give(a); s.give = null; let t;
  try { s.id = await Promise.race([s.account, new Promise((_r, j) => { t = setTimeout(() => j(new Error('slow')), timing.link); })]); }
  catch { delete sony[c.id]; failed(c.id, 'Sony didn\'t take that address. They run out quickly: press Pair and try again.'); return { ok: false, msg: pairing[c.id].msg }; }
  finally { clearTimeout(t); }
  if (sony[c.id] !== s) return { ok: false, msg: 'That pairing was stopped.' };
  pairing[c.id] = { step: 'pin' };
  return { ok: true, msg: 'Signed in. Now the code from the PS5.' };
}
// the library listens on this port and can't say so when something else (Sony's own Remote Play) has it
const free = (port) => new Promise((r) => { const s = dgram.createSocket('udp4'); s.on('error', () => { try { s.close(); } catch {} r(false); }); s.bind(port, () => s.close(() => r(true))); });
async function pin(c, x, code) {
  code = String(code || '').replace(/\D/g, ''); if (code.length !== 8) return { ok: false, msg: 'The code is 8 numbers.' };
  if (pairing[c.id]?.step !== 'pin') return { ok: false, msg: 'Press Pair first.' };
  try {
    if (c.type === 'ps4') { const l = await device(c, x).openConnection({ login: { pinCode: code } }); await l.close().catch(() => {}); }
    else {
      const s = sony[c.id], r = await search(c); if (!r?.awake) return { ok: false, msg: `${c.name} isn't answering. Is it still on?` };
      if (!await free(9295)) return { ok: false, msg: 'Close Sony\'s Remote Play app on this PC, then try again.' };
      const { RemotePlayRegistration } = require('playactor/dist/remoteplay/registration'), { registKeyToCredential } = require('playactor/dist/credentials/oauth/requester');
      const registration = await new RemotePlayRegistration().register({ type: 'PS5', address: { address: c.ip }, systemVersion: r.data['system-version'] || '' }, { accountId: s.id, pin: code });
      const key = registration['PS5-RegistKey']; if (!key) throw new Error('no key came back');
      if (sony[c.id] !== s) return { ok: false, msg: 'That pairing was stopped.' };
      x.saveKey(JSON.stringify({ 'app-type': 'r', 'auth-type': 'R', 'client-type': 'vr', model: 'w', 'user-credential': registKeyToCredential(key), accountId: s.id, registration }));
    }
    delete pairing[c.id]; delete sony[c.id];
    return { ok: true, msg: `${c.name} is paired.` };
  } catch (e) {
    return { ok: false, msg: c.type === 'ps4' ? `The PS4 didn't take it: ${e.message}` : `The PS5 didn't take it. Its code changes every few minutes: open Link Device again, type the new one, and check you signed in with the account that uses this PS5.` };
  }
}
function forget(id) { delete pairing[id]; delete sony[id]; }
async function find() {
  const all = await Promise.all(['ps4', 'ps5'].map(async type => (await shout(PORT[type], question(type), read)).map(r => ({ ip: r.ip, type, name: String(r.data['host-name'] || NAME[type]).slice(0, 30) }))));
  return all.flat();
}
// a PS4 is only really paired after the second step, so a half-done one doesn't count
const paired = (c, x) => !!x.key() && pairing[c.id]?.step !== 'pin';
module.exports = { status, wake, rest, pair, address, pin, forget, find, paired, pairing: (id) => pairing[id] || null, _test: { PORT, timing } };
