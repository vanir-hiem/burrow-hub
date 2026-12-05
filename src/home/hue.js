// Philips Hue: the bridge's own local API (CLIP v2), on the home network only. Pair once by pressing the bridge
// button; the app key is stored encrypted as the 'hueKey' secret. Live changes (Hue app, Alexa, switches) come in
// through the bridge's event stream, so the Hub updates straight away.
const https = require('https');

let cfg = () => ({}), key = () => '', onChange = () => {};
const st = { ok: false, error: null, lights: [], rooms: [], scenes: [], bridge: null, at: 0 };
let stream = null, streamRetry = 0, pollT = null;

// The bridge has a certificate made by Signify for its own id, not a public one. Accept it only for the bridge's
// address, and when we know the bridge id, only if the certificate is for that bridge.
function req(method, path, body, { ip, appKey, timeout = 8000, raw = false } = {}) {
  ip = ip || cfg().ip; appKey = appKey ?? key();
  if (!ip) return Promise.reject(new Error('No Hue bridge address yet.'));
  const id = (cfg().id || '').toLowerCase();
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const r = https.request({ host: ip, port: 443, path, method, timeout, rejectUnauthorized: false,
      checkServerIdentity: (_h, cert) => (id && cert?.subject?.CN && cert.subject.CN.toLowerCase() !== id ? new Error('That is not your Hue bridge.') : undefined),
      headers: { ...(appKey ? { 'hue-application-key': appKey } : {}), ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...(raw ? { Accept: 'text/event-stream' } : {}) } }, (res) => {
      if (raw) return resolve(res);
      let s = ''; res.setEncoding('utf8'); res.on('data', c => { s += c; }); res.on('end', () => {
        let j = null; try { j = JSON.parse(s); } catch {}
        if (res.statusCode >= 400) { const e = new Error(j?.errors?.[0]?.description || `Hue bridge said ${res.statusCode}`); e.status = res.statusCode; return reject(e); }
        resolve(j);
      });
    });
    r.on('timeout', () => r.destroy(new Error('The Hue bridge didn\'t answer.'))); r.on('error', reject);
    if (data) r.write(data); r.end();
  });
}

async function discover() {
  const out = [];
  try { const r = await fetch('https://discovery.meethue.com/', { signal: AbortSignal.timeout(8000) }); if (r.ok) for (const b of await r.json()) out.push({ id: String(b.id || ''), ip: String(b.internalipaddress || '') }); } catch {}
  return out.filter(b => /^\d{1,3}(\.\d{1,3}){3}$/.test(b.ip));
}
// Press the round button on the bridge, then call this within 30 seconds.
async function pair(ip) {
  const r = await req('POST', '/api', { devicetype: 'burrow_buddy#hub', generateclientkey: true }, { ip, appKey: '' });
  const e = r?.[0]?.error, s = r?.[0]?.success;
  if (e?.type === 101) return { ok: false, msg: 'Press the round button on top of the Hue bridge, then press Pair again within 30 seconds.' };
  if (!s?.username) return { ok: false, msg: e?.description || 'The bridge didn\'t give a key.' };
  let id = '';
  try { const c = await req('GET', '/api/0/config', null, { ip, appKey: '' }); id = String(c?.bridgeid || '').toLowerCase(); } catch {}
  return { ok: true, key: s.username, id };
}

const pct = (n) => Math.max(0, Math.min(100, Math.round(n)));
async function refresh() {
  if (!cfg().ip || !key()) { Object.assign(st, { ok: false, error: null, lights: [], rooms: [], scenes: [] }); return st; }
  try {
    const [L, R, S, D] = await Promise.all(['light', 'room', 'scene', 'device'].map(t => req('GET', `/clip/v2/resource/${t}`)));
    const devRoom = new Map(); // device id -> room name
    for (const r of R?.data || []) for (const c of r.children || []) if (c.rtype === 'device') devRoom.set(c.rid, { id: r.id, name: r.metadata?.name || 'Room' });
    const devName = new Map((D?.data || []).map(d => [d.id, d.metadata?.name]));
    st.lights = (L?.data || []).map(l => ({ id: l.id, name: l.metadata?.name || devName.get(l.owner?.rid) || 'Light', on: !!l.on?.on, bri: pct(l.dimming?.brightness ?? 100),
      xy: l.color?.xy || null, mirek: l.color_temperature?.mirek ?? null, color: !!l.color, room: devRoom.get(l.owner?.rid)?.name || null, roomId: devRoom.get(l.owner?.rid)?.id || null, reachable: true }));
    st.rooms = (R?.data || []).map(r => ({ id: r.id, name: r.metadata?.name || 'Room' }));
    st.scenes = (S?.data || []).map(s => ({ id: s.id, name: s.metadata?.name || 'Scene', room: s.group?.rid || null }));
    Object.assign(st, { ok: true, error: null, at: Date.now() });
  } catch (e) { Object.assign(st, { ok: false, error: e.message }); }
  return st;
}
// Colours for the swatches: the Mourning's End crystals in the mock-up. Yellow is a warm white.
const COLORS = { warm: { mirek: 454 }, white: { mirek: 250 }, red: { xy: { x: 0.675, y: 0.322 } }, magenta: { xy: { x: 0.385, y: 0.155 } }, blue: { xy: { x: 0.167, y: 0.04 } },
  cyan: { xy: { x: 0.17, y: 0.34 } }, green: { xy: { x: 0.17, y: 0.7 } } };
async function set(id, p = {}) {
  const l = st.lights.find(x => x.id === id); if (!l) return { ok: false, msg: 'That light isn\'t on the bridge any more.' };
  const body = {};
  if (typeof p.on === 'boolean') body.on = { on: p.on };
  if (Number.isFinite(+p.bri)) { const b = pct(+p.bri); if (b <= 0) body.on = { on: false }; else { body.dimming = { brightness: b }; if (p.on !== false) body.on = { on: true }; } }
  const c = COLORS[p.color];
  if (c?.xy && l.color) body.color = { xy: c.xy }; else if (c?.mirek) body.color_temperature = { mirek: c.mirek };
  if (Number.isFinite(+p.mirek)) body.color_temperature = { mirek: Math.max(153, Math.min(500, Math.round(+p.mirek))) };
  if (!Object.keys(body).length) return { ok: true };
  try {
    await req('PUT', `/clip/v2/resource/light/${encodeURIComponent(id)}`, body);
    if (body.on) l.on = body.on.on; if (body.dimming) l.bri = body.dimming.brightness; if (body.color) l.xy = body.color.xy; if (body.color_temperature) l.mirek = body.color_temperature.mirek;
    onChange(st); return { ok: true };
  } catch (e) { return { ok: false, msg: e.message }; }
}
async function scene(id) { try { await req('PUT', `/clip/v2/resource/scene/${encodeURIComponent(id)}`, { recall: { action: 'active' } }); return { ok: true }; } catch (e) { return { ok: false, msg: e.message }; } }

// Event stream: one long request; each "data:" line is a JSON list of changes.
function listen() {
  if (stream || !cfg().ip || !key()) return;
  req('GET', '/eventstream/clip/v2', null, { raw: true, timeout: 0 }).then((res) => {
    if (res.statusCode !== 200) { res.resume(); throw new Error(`event stream ${res.statusCode}`); }
    stream = res; streamRetry = 0; let buf = '';
    res.setEncoding('utf8');
    res.on('data', (c) => {
      buf += c; let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const line = block.split('\n').find(l => l.startsWith('data:')); if (!line) continue;
        let evs = []; try { evs = JSON.parse(line.slice(5)); } catch { continue; }
        let changed = false;
        for (const ev of evs) for (const d of ev.data || []) {
          if (d.type !== 'light') { if (['room', 'device', 'scene'].includes(d.type) && ev.type !== 'update') changed = 'all'; continue; }
          const l = st.lights.find(x => x.id === d.id); if (!l) { changed = 'all'; continue; }
          if (d.on) l.on = !!d.on.on; if (d.dimming) l.bri = pct(d.dimming.brightness); if (d.color?.xy) l.xy = d.color.xy; if (d.color_temperature?.mirek != null) l.mirek = d.color_temperature.mirek;
          changed = changed || true;
        }
        if (changed === 'all') refresh().then(() => onChange(st)); else if (changed) onChange(st);
      }
    });
    const again = () => { stream = null; setTimeout(listen, Math.min(60e3, 2000 * 2 ** streamRetry++)); };
    res.on('end', again); res.on('error', again);
  }).catch(() => { stream = null; setTimeout(listen, Math.min(60e3, 2000 * 2 ** streamRetry++)); });
}
function stop() { try { stream?.destroy(); } catch {} stream = null; clearInterval(pollT); }
function start(c) {
  cfg = c.cfg; key = c.key; onChange = c.onChange || onChange;
  stop(); refresh().then(() => { onChange(st); listen(); });
  pollT = setInterval(() => refresh().then(() => onChange(st)), 5 * 60e3); // the stream covers changes; this catches new lights and a lost stream
}
module.exports = { start, stop, refresh, discover, pair, set, scene, view: () => st, COLORS };
