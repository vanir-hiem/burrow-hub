// The game consoles. This file keeps the list, asks each one every minute and counts today's play time; playstation.js and
// xbox.js know how to talk to theirs. A Switch has nothing to talk to: the Hub only sees whether it's on the Wi-Fi.
// Keys are stored encrypted as 'consoleAuth:<id>': a PlayStation's pairing, an Xbox's Live ID. The PS4 from before there was
// a list keeps its own name for it, 'ps4Cred'.
const playstation = require('./playstation'), xbox = require('./xbox');
const { ping } = require('./presence');

const NAMES = { ps4: 'PS4', ps5: 'PS5', xbox: 'Xbox', switch: 'Switch', switch2: 'Switch 2' };
const wifi = { status: async (c) => { const here = await ping(c.ip) || await ping(c.ip); return { ok: here || null, power: here ? 'wifi' : 'away' }; } };
const KIND = { ps4: playstation, ps5: playstation, xbox, switch: wifi, switch2: wifi };

let list = () => [], secret = () => '', setSecret = () => {}, store = null, onChange = () => {}, pollT = null;
const st = {}, asks = {}, busy = new Set(); // st: id -> { ok, power: on | rest | off | wifi | away | unknown, game, at }
const listOf = (h) => h.consoles || (h.ps4?.ip ? [{ id: 'ps4', type: 'ps4', name: 'PS4', room: h.ps4.room, ip: h.ps4.ip }] : []);
const keyName = (id) => (id === 'ps4' ? 'ps4Cred' : `consoleAuth:${id}`);
const kit = (c) => ({ key: () => secret(keyName(c.id)), saveKey: (v) => { if (list().some(x => x.id === c.id)) setSecret(keyName(c.id), v); }, changed: () => onChange() });
const day = () => new Date().toLocaleDateString('en-CA');

async function status(c, count = false) {
  const turn = asks[c.id] = (asks[c.id] || 0) + 1; let now; try { now = await KIND[c.type].status(c, kit(c)); } catch { now = { ok: false, power: 'unknown' }; }
  if (turn !== asks[c.id] || !list().some(x => x.id === c.id && x.ip === c.ip)) return; // asked again, removed or moved meanwhile
  st[c.id] = { game: null, ...now, at: Date.now() };
  if (!count || !store || !st[c.id].game) return;
  const saved = store.get('home.console.time', {}), t = saved.day === day() ? saved : { day: day(), mins: {} };
  store.set('home.console.time', { day: t.day, mins: { ...t.mins, [c.id]: (t.mins[c.id] || 0) + 1 } }); // a minute each poll while a game runs
}
async function refresh(count) { await Promise.all(list().filter(c => c.ip).map(c => status(c, count === true))); return view(); }
async function op(id, a = {}) {
  const c = list().find(x => x.id === id), d = c && KIND[c.type]; if (!c) return { ok: false, msg: 'Unknown console.' };
  if (!d.wake) return { ok: false, msg: `Nintendo doesn't let other apps turn ${c.name} on or off.` };
  if (!a.wake && !a.rest) return { ok: false };
  if (!c.ip) return { ok: false, msg: `Add ${c.name}'s address in Settings › Hub.` };
  if (busy.has(id)) return { ok: false, msg: `${c.name} is still busy with the last one.` };
  busy.add(id);
  try { const msg = await (a.wake ? d.wake : d.rest)(c, kit(c)); setTimeout(() => status(c).then(() => onChange()), 8000).unref?.(); await status(c); return { ok: true, msg }; }
  catch (e) { return { ok: false, msg: e.message }; }
  finally { busy.delete(id); }
}
const restAll = (room) => Promise.all(view().filter(c => c.power === 'on' && c.can && (!room || c.room === room)).map(c => op(c.id, { rest: true })));
async function pairing(id, step, given) { // step: pair, address or pin
  const c = list().find(x => x.id === id); if (!c || KIND[c.type] !== playstation) return { ok: false, msg: 'That console doesn\'t need pairing.' };
  return step === 'pair' ? playstation.pair(c, kit(c)) : step === 'address' ? playstation.address(c, given) : playstation.pin(c, kit(c), given);
}
function unpair(id) { playstation.forget(id); setSecret(keyName(id), null); }
function forget(id, keepKey = false) { delete st[id]; if (!keepKey) unpair(id); }
async function find() { const seen = new Map(); for (const f of (await Promise.all([playstation.find(), xbox.find()])).flat()) if (!seen.has(f.ip)) seen.set(f.ip, f); return [...seen.values()].slice(0, 12); }
function view() {
  const t = store?.get('home.console.time', {}) || {};
  return list().map(c => { const ps = KIND[c.type] === playstation, paired = ps ? playstation.paired(c, kit(c)) : c.type === 'xbox' ? !!kit(c).key() : null;
    return { id: c.id, type: c.type, typeName: NAMES[c.type], name: c.name, room: c.room, ip: c.ip, ok: null, power: 'unknown', game: null, ...st[c.id], paired, can: !!KIND[c.type].wake && !!paired, needsPairing: ps, pairing: ps ? playstation.pairing(c.id) : null, mins: t.day === day() ? t.mins[c.id] || 0 : 0 }; });
}
function start(c) { ({ list, secret, setSecret, store } = c); onChange = c.onChange || onChange; clearInterval(pollT); refresh().then(() => onChange()); pollT = setInterval(() => refresh(true).then(() => onChange()), 60e3); }
module.exports = { start, refresh, op, restAll, pairing, unpair, forget, find, view, listOf, NAMES };
