// The TVs. This file keeps their state, asks each one every 30 seconds and wakes them; one small file per brand
// (sony, samsung, lg, roku) knows how to talk to that brand. Everything stays on the home network.
// Keys are stored encrypted: 'sonyPsk:<tv id>' is the key typed on a Sony, 'tvKey:<tv id>' is what a Samsung or LG hands
// over when someone picks Allow on it. Roku has no key.
const dgram = require('dgram');
const { arpTable } = require('./presence');
const { sleep } = require('./tvsocket');

const BRANDS = { sony: require('./sony'), samsung: require('./samsung'), lg: require('./lg'), roku: require('./roku') };
const NAMES = { sony: 'Sony', samsung: 'Samsung', lg: 'LG', roku: 'Roku' };
const timing = { wakeStep: 2500, wakeTries: 10 };

let tvs = () => [], secret = () => '', setSecret = () => {}, store = null, onChange = () => {};
const st = {}; // id -> { ok, power, input, app, volume, mute, error, at }. ok: true answered, false trouble, null asleep
const cache = {}; // id -> { apps, inputs, ... } whatever a brand wants to keep between questions
let pollT = null;

const brandOf = (tv) => (BRANDS[tv.brand] ? tv.brand : 'sony'); // TVs added before there were brands are Sonys
const keyName = (tv, brand = brandOf(tv)) => `${brand === 'sony' ? 'sonyPsk' : 'tvKey'}:${tv.id}`;
const isOff = (e) => e.off || e.name === 'TimeoutError' || e.message === 'fetch failed' || /handshake has timed out/.test(e.message) || ['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'EHOSTDOWN', 'ENETUNREACH', 'ETIMEDOUT'].includes(e.code);

// what a brand file gets to work with
function kit(tv) {
  const c = cache[tv.id] = cache[tv.id] || {};
  return { c, key: () => secret(keyName(tv)), saveKey: (v) => setSecret(keyName(tv), v), wake: () => wol(tv) };
}
// A sleeping TV can only be woken by its hardware address, so note it down while the TV is awake.
async function learnMac(tv, c) {
  const known = store?.get('home.tv.mac', {}) || {};
  if (!store || known[tv.id]?.ip === tv.ip || c.macTried === tv.ip) return;
  c.macTried = tv.ip;
  for (const [mac, ip] of await arpTable().catch(() => new Map())) if (ip === tv.ip) store.set('home.tv.mac', { ...store.get('home.tv.mac', {}), [tv.id]: { ip, mac } });
}
function wol(tv) {
  const m = Buffer.from(String(store?.get('home.tv.mac', {})?.[tv.id]?.mac || cache[tv.id]?.mac || '').replace(/[^0-9a-f]/gi, ''), 'hex');
  if (m.length !== 6) return Promise.resolve(false);
  const pkt = Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(m)]);
  // the home network's own broadcast address too: with Docker or a VPN on the PC, the general one can leave by the wrong door
  const to = ['255.255.255.255', tv.ip.replace(/\d+$/, '255')];
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4'); let left = to.length, sent = false;
    s.on('error', () => { try { s.close(); } catch {} resolve(false); });
    s.bind(() => { s.setBroadcast(true); for (const a of to) s.send(pkt, 9, a, (e) => { sent = sent || !e; if (!--left) { s.close(); resolve(sent); } }); });
  });
}
const offMsg = (tv) => BRANDS[brandOf(tv)].offMsg?.(tv) || `${tv.name} is off, or not on the network.`;
async function status(tv) {
  const s = st[tv.id] = st[tv.id] || {}, d = BRANDS[brandOf(tv)], x = kit(tv);
  try {
    const now = await d.status(tv, x);
    Object.assign(s, { input: null, inputTitle: null, app: null }, now, { ok: true, error: null, at: Date.now() });
    await learnMac(tv, x.c);
  } catch (e) {
    const off = isOff(e), asleep = off && d.quietWhenOff && !!x.key();
    Object.assign(s, { ok: asleep ? null : false, power: s.power === 'on' ? 'unknown' : asleep ? 'standby' : (s.power || 'unknown'), error: off ? offMsg(tv) : e.message });
  }
  return s;
}
async function op(id, a = {}) {
  const tv = tvs().find(t => t.id === id); if (!tv) return { ok: false, msg: 'Unknown TV.' };
  const d = BRANDS[brandOf(tv)], x = kit(tv);
  try {
    if (a.power === true) {
      await d.power(tv, x, true);
      let on = false;
      for (let i = 0; i < timing.wakeTries && !on; i++) { if (i) await sleep(timing.wakeStep); on = (await status(tv)).power === 'on'; }
      if (!on) { onChange(view()); return { ok: false, msg: `${tv.name} didn't wake up. ${d.wakeHint}` }; }
    }
    if (a.power === false) await d.power(tv, x, false);
    if (a.input) { // 'hdmi1'..'hdmi4' or an app name
      const m = /^hdmi([1-4])$/i.exec(a.input);
      if (m) await d.hdmi(tv, x, +m[1]);
      else if (!(await d.app(tv, x, String(a.input)))) return { ok: false, msg: `${a.input} isn't installed on ${tv.name}.` };
    }
    if (a.volume != null) await d.volume(tv, x, String(a.volume));
    if (typeof a.mute === 'boolean' || a.key) { if (!d.extra) return { ok: false, msg: `The Hub can't do that on ${tv.name}.` }; await d.extra(tv, x, a); }
    await status(tv); onChange(view());
    if (a.power === false) setTimeout(() => status(tv).then(() => onChange(view())), 6000).unref?.(); // TVs take a moment to say they're off
    return { ok: true };
  } catch (e) { return { ok: false, msg: isOff(e) ? offMsg(tv) : e.message }; }
}
async function test(tv) {
  if (!tv.ip) return { ok: false, msg: 'Type the TV\'s address first.' };
  try { const model = await BRANDS[brandOf(tv)].test(tv, kit(tv)); return { ok: true, msg: `${tv.name} answered${model ? ` (${model})` : ''}.` }; }
  catch (e) { return { ok: false, msg: isOff(e) ? `Nothing at ${tv.ip}. Check the address and that the TV is on.` : e.message }; }
}
// Samsung and LG: the TV asks "Allow?" on its screen, and the answer comes back here
async function pair(tv) {
  const d = BRANDS[brandOf(tv)];
  if (!d.pair) return { ok: false, msg: `${tv.name} doesn't need pairing.` };
  if (!tv.ip) return { ok: false, msg: 'Type the TV\'s address first.' };
  try { await d.pair(tv, kit(tv)); await status(tv); return { ok: true, msg: `${tv.name} is paired.` }; }
  catch (e) { return { ok: false, msg: isOff(e) ? `Nothing at ${tv.ip}. Turn the TV on and check the address.` : e.slow ? 'Nobody picked Allow on the TV. Press Pair to try again.' : e.message }; }
}
function forget(id, keepKeys = false) {
  delete st[id]; delete cache[id];
  if (keepKeys) return;
  for (const b of ['sony', 'lg']) setSecret(keyName({ id }, b), null); // the two kinds of key
  if (store) { const { [id]: _gone, ...rest } = store.get('home.tv.mac', {}); store.set('home.tv.mac', rest); }
}
async function refresh() { await Promise.all(tvs().filter(t => t.ip).map(status)); return view(); }
function view() {
  return tvs().map(t => { const b = brandOf(t); return { id: t.id, name: t.name, room: t.room, ...(st[t.id] || { ok: false, power: 'unknown' }), inputs: cache[t.id]?.inputs || null, apps: (cache[t.id]?.apps || []).map(a => a.title).slice(0, 40), keySet: !!secret(keyName(t)), brand: b, brandName: NAMES[b], steps: !!BRANDS[b].steps }; });
}
function start(c) { ({ tvs, secret, setSecret, store } = c); onChange = c.onChange || onChange; clearInterval(pollT); refresh().then(onChange); pollT = setInterval(() => refresh().then(onChange), 30e3); }
function stop() { clearInterval(pollT); }
module.exports = { start, stop, refresh, op, test, pair, forget, view, brandOf, NAMES, _test: { timing } };
