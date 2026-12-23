// LG TVs from 2014 on (webOS). The first time, the TV asks on its screen whether to allow the Hub and hands over a key.
// lg-manifest.json is the list of permissions every open-source LG remote sends (taken from lgtv2, MIT licence).
const { open, sleep } = require('./tvsocket');
const PORT = { wss: 3001, ws: 3000 };
const manifest = require('./lg-manifest.json');
const uri = (n) => `extInput:hdmi?port=${n}`;

async function socket(tv, c) { // newer TVs only take the secure door, older ones only the plain one; remember which
  const urls = [`wss://${tv.ip}:${PORT.wss}`, `ws://${tv.ip}:${PORT.ws}`]; if (c.plain) urls.reverse();
  try { return await open(urls[0]); } catch { const ws = await open(urls[1]); c.plain = !c.plain; return ws; }
}
function hello(ws, key, signed) {
  const { signatures: _s, signed: old, ...rest } = manifest;
  ws.send({ type: 'register', id: 'register_0', payload: { forcePairing: false, pairingType: 'PROMPT', ...(key ? { 'client-key': key } : {}), manifest: signed ? manifest : { ...rest, permissions: [...new Set([...rest.permissions, ...old.permissions])] } } });
}
async function connect(tv, x, pairing = false) {
  const key = x.key(); if (!key && !pairing) throw new Error('Press Pair, then pick Allow on the TV.');
  const ws = await socket(tv, x.c);
  try {
    hello(ws, key, !x.c.unsigned);
    for (;;) {
      const m = await ws.next(pairing ? 45e3 : 6e3);
      if (m.type === 'registered') { const k = m.payload?.['client-key']; if (k && k !== key) x.saveKey(k); break; }
      if (m.type === 'error') {
        if (!x.c.unsigned) { x.c.unsigned = true; hello(ws, key, false); continue; } // the newest TVs turn down the signed list
        x.c.unsigned = false; throw new Error(pairing ? `${tv.name} said no. Press Pair and pick Allow on the TV.` : `${tv.name} isn't ready yet.`);
      }
      // It is asking on its screen again, so it forgot us. Drop the key, or every check would put the question back up.
      if (m.payload?.pairingType === 'PROMPT' && !pairing) { x.saveKey(null); throw new Error(`${tv.name} forgot the Hub. Press Pair in Settings › Hub.`); }
    }
  } catch (e) { ws.close(); throw e; }
  let n = 0;
  return { close: ws.close, tell: (u) => ws.send({ type: 'request', id: `r${++n}`, uri: `ssap://${u}` }),
    ask: async (u, payload = {}) => {
      const id = `r${++n}`; ws.send({ type: 'request', id, uri: `ssap://${u}`, payload });
      for (;;) { const m = await ws.next(5000); if (m.id !== id) continue; if (m.type === 'error' || m.payload?.returnValue === false) throw new Error(`${tv.name}: ${m.error || m.payload?.errorText || 'didn\'t take that'}`); return m.payload || {}; }
    } };
}
async function using(tv, x, fn) { const t = await connect(tv, x); try { return await fn(t); } finally { t.close(); } }
async function isOn(t) {
  const p = await t.ask('com.webos.service.tvpower/power/getPowerState').catch(() => null);
  if (!p) return !!(await t.ask('com.webos.applicationManager/getForegroundAppInfo').catch(() => ({}))).appId; // older TVs don't have the question
  return !!p.state && !['Power Off', 'Suspend', 'Active Standby'].includes(p.state) && !/power off|active standby|suspend/i.test(p.processing || '');
}
async function lists(t, c) {
  if (!c.apps) try { c.apps = ((await t.ask('com.webos.applicationManager/listLaunchPoints')).launchPoints || []).map(a => ({ id: a.id, title: String(a.title || '') })); } catch {}
  if (!c.inputs) try { const l = ((await t.ask('tv/getExternalInputList')).devices || []).map(d => ({ id: d.id, n: (/^HDMI_(\d)$/.exec(d.id) || [])[1], title: d.label })).filter(d => d.n); c.inputs = l.length ? l.map(d => ({ uri: uri(d.n), title: d.title })) : null; } catch {}
  return c;
}
const status = (tv, x) => using(tv, x, async (t) => {
  if (!(await isOn(t))) return { power: 'standby' };
  await lists(t, x.c);
  const s = { power: 'on' }, id = (await t.ask('com.webos.applicationManager/getForegroundAppInfo').catch(() => ({}))).appId, n = (/^com\.webos\.app\.hdmi(\d)$/.exec(id || '') || [])[1];
  if (n) { s.input = uri(n); s.inputTitle = x.c.inputs?.find(i => i.uri === s.input)?.title || `HDMI ${n}`; } else s.app = x.c.apps?.find(a => a.id === id)?.title || null;
  try { const v = await t.ask('audio/getVolume'), w = v.volumeStatus || v; s.volume = w.volume >= 0 ? w.volume : null; s.mute = !!(w.muteStatus ?? w.muted ?? w.mute); } catch {}
  return s;
});
// Asking a sleeping LG to turn off can turn it on, so look first. It never answers this one.
async function power(tv, x, on) {
  try { await using(tv, x, async (t) => { const now = await isOn(t); if (on && !now) await x.wake(); if (!on && now) { t.tell('system/turnOff'); await sleep(300); } }); }
  catch (e) { if (!on || !x.key() || !(await x.wake())) throw e; }
}
const hdmi = (tv, x, n) => using(tv, x, t => t.ask('tv/switchInput', { inputId: `HDMI_${n}` }));
const app = (tv, x, name) => using(tv, x, async (t) => {
  const a = ((await lists(t, x.c)).apps || []).find(b => b.title.toLowerCase().includes(name.toLowerCase())); if (!a) return false;
  await t.ask('system.launcher/launch', { id: a.id }); return true;
});
const volume = (tv, x, v) => using(tv, x, async (t) => {
  if (!/^[+-]\d+$/.test(v)) return t.ask('audio/setVolume', { volume: Math.max(0, Math.min(100, Math.round(+v))) });
  for (let i = 0; i < Math.min(10, Math.abs(+v)); i++) await t.ask(`audio/volume${+v > 0 ? 'Up' : 'Down'}`); // step by step also works with a soundbar
});
const extra = async (tv, x, a) => { if (typeof a.mute !== 'boolean') throw new Error(`The Hub can't press that button on ${tv.name}.`); await using(tv, x, t => t.ask('audio/setMute', { mute: a.mute })); };
async function pair(tv, x) { (await connect(tv, x, true)).close(); }
const test = (tv, x) => using(tv, x, async (t) => (await t.ask('system/getSystemInfo').catch(() => ({}))).modelName);
module.exports = { status, power, hdmi, app, volume, extra, pair, test, quietWhenOff: true, wakeHint: 'On the TV, turn on "Turn on via Wi-Fi" (or "Mobile TV On") in its General settings.', PORT };
