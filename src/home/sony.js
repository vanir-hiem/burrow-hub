// Sony Bravia TVs: Sony's own IP control (REST + IR over IP). On each TV turn on Settings › Network › Home network ›
// IP control › Authentication "Normal and Pre-Shared Key", set a key, and turn on Remote start. The key is stored
// encrypted as the 'sonyPsk:<id>' secret.
const dgram = require('dgram');

let tvs = () => [], psk = () => '', onChange = () => {};
const st = {}; // id -> { ok, power, input, app, volume, mute, error, at }
const cache = {}; // id -> { apps, ircc, mac, inputs }
let pollT = null;

async function rpc(tv, service, method, params = [], version = '1.0', timeout = 6000) {
  const key = psk(tv.id); if (!key) throw new Error('Add the TV\'s pre-shared key in Settings › Hub.');
  const r = await fetch(`http://${tv.ip}/sony/${service}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Auth-PSK': key },
    body: JSON.stringify({ method, id: 1, params, version }), signal: AbortSignal.timeout(timeout) });
  if (r.status === 403) throw new Error('The TV turned down the key. Check the pre-shared key on the TV.');
  const j = await r.json().catch(() => null);
  if (j?.error) { const e = new Error(`${tv.name}: ${j.error[1] || 'error ' + j.error[0]}`); e.code = j.error[0]; throw e; }
  return j?.result || [];
}
async function ircc(tv, code) {
  const body = `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:X_SendIRCC xmlns:u="urn:schemas-sony-com:service:IRCC:1"><IRCCCode>${code}</IRCCCode></u:X_SendIRCC></s:Body></s:Envelope>`;
  const r = await fetch(`http://${tv.ip}/sony/ircc`, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset=UTF-8', SOAPACTION: '"urn:schemas-sony-com:service:IRCC:1#X_SendIRCC"', 'X-Auth-PSK': psk(tv.id) }, body, signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`${tv.name} didn't take the button (${r.status}).`);
}
async function info(tv) {
  const c = cache[tv.id] = cache[tv.id] || {};
  if (!c.mac) try { const [s] = await rpc(tv, 'system', 'getSystemInformation'); c.mac = s?.macAddr || null; c.model = s?.model || null; } catch {}
  if (!c.ircc) try { const r = await rpc(tv, 'system', 'getRemoteControllerInfo'); c.ircc = Object.fromEntries((r[1] || []).map(x => [String(x.name).toLowerCase(), x.value])); } catch {}
  if (!c.apps) try { const [a] = await rpc(tv, 'appControl', 'getApplicationList'); c.apps = (a || []).map(x => ({ title: x.title, uri: x.uri })); } catch {}
  if (!c.inputs) try { const [i] = await rpc(tv, 'avContent', 'getCurrentExternalInputsStatus', [], '1.1'); c.inputs = (i || []).filter(x => /hdmi/i.test(x.uri)).map(x => ({ uri: x.uri, title: x.label || x.title })); } catch {}
  return c;
}
async function status(tv) {
  const s = st[tv.id] = st[tv.id] || {};
  try {
    const [p] = await rpc(tv, 'system', 'getPowerStatus');
    s.power = p?.status === 'active' ? 'on' : 'standby';
    s.input = null; s.app = null;
    if (s.power === 'on') {
      try { const [c] = await rpc(tv, 'avContent', 'getPlayingContentInfo'); s.input = c?.uri || null; s.inputTitle = c?.title || null; } catch (e) { if (e.code !== 7) throw e; } // 7 = an app is on, not an input
      try { const [v] = await rpc(tv, 'audio', 'getVolumeInformation'); const sp = (v || []).find(x => x.target === 'speaker') || (v || [])[0]; if (sp) { s.volume = sp.volume; s.mute = !!sp.mute; } } catch {}
      await info(tv);
    }
    Object.assign(s, { ok: true, error: null, at: Date.now() });
  } catch (e) { Object.assign(s, { ok: false, power: s.power === 'on' ? 'unknown' : (s.power || 'unknown'), error: e.name === 'TimeoutError' ? `${tv.name} isn't answering (off at the wall, or Remote start is off).` : e.message }); }
  return s;
}
function wol(mac) {
  if (!mac) return Promise.resolve(false);
  const m = Buffer.from(mac.replace(/[^0-9a-f]/gi, ''), 'hex'); if (m.length !== 6) return Promise.resolve(false);
  const pkt = Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(m)]);
  return new Promise((resolve) => { const s = dgram.createSocket('udp4'); s.bind(() => { s.setBroadcast(true); s.send(pkt, 9, '255.255.255.255', () => { s.close(); resolve(true); }); }); s.on('error', () => resolve(false)); });
}
const find = (id) => tvs().find(t => t.id === id);
async function op(id, a = {}) {
  const tv = find(id); if (!tv) return { ok: false, msg: 'Unknown TV.' };
  try {
    if (a.power === true) { try { await rpc(tv, 'system', 'setPowerStatus', [{ status: true }]); } catch (e) { if (!(await wol(cache[id]?.mac))) throw e; } }
    if (a.power === false) await rpc(tv, 'system', 'setPowerStatus', [{ status: false }]);
    if (a.input) { // 'hdmi1'..'hdmi4' or an app name
      const m = /^hdmi(\d)$/i.exec(a.input);
      if (m) await rpc(tv, 'avContent', 'setPlayContent', [{ uri: `extInput:hdmi?port=${m[1]}` }]);
      else { const c = await info(tv), app = (c.apps || []).find(x => x.title.toLowerCase().includes(String(a.input).toLowerCase())); if (!app) return { ok: false, msg: `${a.input} isn't installed on ${tv.name}.` }; await rpc(tv, 'appControl', 'setActiveApp', [{ uri: app.uri, data: '' }]); st[id].app = app.title; }
    }
    if (a.volume != null) { const v = String(a.volume); await rpc(tv, 'audio', 'setAudioVolume', [{ target: 'speaker', volume: /^[+-]/.test(v) ? v : String(Math.max(0, Math.min(100, Math.round(+v)))) }]); }
    if (typeof a.mute === 'boolean') await rpc(tv, 'audio', 'setAudioMute', [{ status: a.mute }]);
    if (a.key) { const c = await info(tv), code = c.ircc?.[String(a.key).toLowerCase()]; if (!code) return { ok: false, msg: `${tv.name} has no ${a.key} button.` }; await ircc(tv, code); }
    await status(tv); onChange(view()); return { ok: true };
  } catch (e) { return { ok: false, msg: e.message }; }
}
async function test(tv) { try { await rpc(tv, 'system', 'getPowerStatus'); const c = await info(tv); return { ok: true, msg: `${tv.name} answered${c.model ? ` (${c.model})` : ''}.` }; } catch (e) { return { ok: false, msg: e.name === 'TimeoutError' ? `Nothing at ${tv.ip}. Check the address and that the TV is on.` : e.message }; } }
async function refresh() { await Promise.all(tvs().filter(t => t.ip).map(status)); return view(); }
function view() { return tvs().map(t => ({ id: t.id, name: t.name, room: t.room, ...(st[t.id] || { ok: false, power: 'unknown' }), inputs: cache[t.id]?.inputs || null, apps: (cache[t.id]?.apps || []).map(a => a.title).slice(0, 40), keySet: !!psk(t.id) })); }
function start(c) { tvs = c.tvs; psk = c.psk; onChange = c.onChange || onChange; clearInterval(pollT); refresh().then(onChange); pollT = setInterval(() => refresh().then(onChange), 30e3); }
function stop() { clearInterval(pollT); }
module.exports = { start, stop, refresh, op, test, view };
