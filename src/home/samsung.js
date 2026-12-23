// Samsung TVs from 2016 on (Tizen). Asking how it is needs no permission; pressing its buttons does: the first time, the
// TV asks "Allow?" on its screen and hands over a token. The TV can't say how loud it is, only go up and down.
const { open, sleep } = require('./tvsocket');
const PORT = { http: 8001, wss: 8002 };
const APPS = [{ title: 'Jellyfin', id: 'AprZAARz4r.Jellyfin' }, { title: 'YouTube', id: '111299001912' }]; // the TV won't list its apps, but it answers about one by id

async function rest(tv, path = '', method = 'GET') {
  const r = await fetch(`http://${tv.ip}:${PORT.http}/api/v2/${path}`, { method, signal: AbortSignal.timeout(4000) });
  return r.ok ? r.json().catch(() => ({})) : null;
}
async function device(tv) {
  const d = (await rest(tv))?.device; if (!d) throw new Error(`${tv.name} doesn't answer like a Samsung TV from 2016 or later.`);
  return d;
}
const isOn = (d) => (d.PowerState || 'on') === 'on'; // older ones don't say, and leave the network when they're off
async function remote(tv, x, d, pairing = false) {
  const key = pairing ? '' : x.key(), token = d.TokenAuthSupport === 'true';
  if (!key && !pairing) throw new Error(`Press Pair for ${tv.name} in Settings › Hub.`);
  const q = `/api/v2/channels/samsung.remote.control?name=${encodeURIComponent(Buffer.from('Burrow Hub').toString('base64'))}`;
  const ws = await open(token ? `wss://${tv.ip}:${PORT.wss}${q}${key ? `&token=${encodeURIComponent(key)}` : ''}` : `ws://${tv.ip}:${PORT.http}${q}`);
  try {
    const until = Date.now() + (pairing ? 45e3 : 6e3);
    for (;;) {
      const m = await ws.next(Math.max(1, until - Date.now()));
      if (m.event === 'ms.channel.connect') { const k = m.data?.token ? String(m.data.token) : token ? key : 'allowed'; if (k && k !== key) x.saveKey(k); return ws; }
      if (m.event === 'ms.channel.unauthorized') throw new Error(`${tv.name} said no. On the TV, open its Device Connection Manager, allow Burrow Hub, then press Pair.`);
      if (m.event === 'ms.channel.timeOut') throw Object.assign(new Error(`${tv.name} is waiting for someone to pick Allow. Press Pair in Settings › Hub.`), { slow: true });
    }
  } catch (e) { ws.close(); throw e; }
}
async function press(tv, x, d, keys) {
  const ws = await remote(tv, x, d);
  try { for (const k of keys) { ws.send({ method: 'ms.remote.control', params: { Cmd: 'Click', DataOfCmd: k, Option: 'false', TypeOfRemote: 'SendRemoteKey' } }); await sleep(250); } }
  finally { ws.close(); }
}
async function status(tv, x) {
  const d = await device(tv); if (!x.key()) throw new Error('Press Pair, then pick Allow on the TV.');
  if (!isOn(d)) return { power: 'standby' };
  const seen = await Promise.all(APPS.map(a => rest(tv, `applications/${a.id}`).catch(() => null)));
  x.c.apps = APPS.filter((_, i) => seen[i]);
  return { power: 'on', app: APPS.find((_, i) => seen[i]?.visible)?.title || null };
}
// The power button is one button for on and off, so look before pressing it.
async function power(tv, x, on) {
  let d; try { d = await device(tv); } catch (e) { if (on && await x.wake()) return; if (!on) return; throw e; }
  if (isOn(d) === on) return;
  try { await press(tv, x, d, ['KEY_POWER']); } catch (e) { if (!on || !(await x.wake())) throw e; }
}
const hdmi = async (tv, x, n) => press(tv, x, await device(tv), [`KEY_HDMI${n}`]);
async function app(tv, x, name) {
  const a = APPS.find(b => b.title.toLowerCase() === name.toLowerCase());
  return !!a && !!(await rest(tv, `applications/${a.id}`, 'POST'));
}
async function volume(tv, x, v) {
  if (!/^[+-]\d+$/.test(v)) throw new Error(`${tv.name} can only turn the volume up or down.`);
  await press(tv, x, await device(tv), Array(Math.min(10, Math.abs(+v))).fill(+v > 0 ? 'KEY_VOLUP' : 'KEY_VOLDOWN'));
}
async function pair(tv, x) { (await remote(tv, x, await device(tv), true)).close(); }
const test = async (tv) => (await device(tv)).modelName;
module.exports = { status, power, hdmi, app, volume, pair, test, steps: true, quietWhenOff: true, wakeHint: 'On the TV, turn on "Power On with Mobile" under Network › Expert Settings.', PORT };
