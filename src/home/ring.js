// Ring cameras, doorbells and the Ring alarm. Ring has no official API: this uses the same private one the Ring phone
// app uses (the way ring-client-api, MIT, does it, as of December 2026). Ring can change it at any time.
// - Sign in once with email, password and code. Only the tokens are kept (encrypted 'ringAuth' secret). Ring wants the
//   password again together with the code, so it waits in memory until then, ten minutes at most.
// - Battery cameras only take a picture when you tap; wired ones every ten minutes.
// - The alarm is set through its base station. This can switch it off, home and away. It never skips an open door
//   or window, and it has no way to sound the siren.
const crypto = require('crypto');
const WebSocket = require('ws');

const URLS = { token: 'https://oauth.ring.com/oauth/token', client: 'https://api.ring.com/clients_api/', device: 'https://api.ring.com/devices/v1/', app: 'https://prd-api-us.prd.rings.solutions/api/v1/', snap: 'https://app-snaps.ring.com/snapshots/next/', socket: (host) => `wss://${host}/ws` };
const UA = 'android:com.ringapp', timing = { mode: 10e3, retry: 5e3 };
const MODES = { off: ['none', 'disarmed'], home: ['some', 'home'], away: ['all', 'away'] }; // [alarm, cameras only]
const modeOf = (m) => Object.keys(MODES).find(k => MODES[k].includes(m)) || null;
const SOUNDING = { 'burglar-alarm': 'burglar alarm', 'entry-delay': 'a door opened, the alarm is counting down', 'fire-alarm': 'fire alarm', 'co-alarm': 'carbon monoxide alarm', panic: 'panic alarm', 'user-verified-burglar-alarm': 'burglar alarm', 'user-verified-co-or-fire-alarm': 'fire or carbon monoxide alarm', 'burglar-accelerated-alarm': 'burglar alarm', 'fire-accelerated-alarm': 'fire alarm' };

let secret = () => '', setSecret = () => {}, onChange = () => {}, onMotion = () => {}, onAlarm = () => {};
const st = { ok: false, signedIn: false, error: null, cameras: [], places: [], events: [], at: 0 };
const lines = new Map(); // location id -> the open line to its alarm
let pending = null, pendT = null, gen = 0, tokenRun = null, timers = [], seen = new Set(), first = true, picRun = false;

function auth() { try { return JSON.parse(secret() || 'null'); } catch { return null; } }
// one id for good: a new one every time looks to Ring like a new phone every time
function hwId() { const a = auth(); if (a?.hw) return a.hw; const hw = crypto.randomUUID(); setSecret(JSON.stringify({ hw })); return hw; }
const reply = async (r) => { const t = await r.text(); try { return JSON.parse(t) || {}; } catch { return {}; } };

// ---------- sign in ----------
async function token(grant, code) {
  const hw = hwId(), r = await fetch(URLS.token, { method: 'POST', signal: AbortSignal.timeout(20e3), headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA, '2fa-support': 'true', '2fa-code': code || '', hardware_id: hw },
    body: JSON.stringify({ client_id: 'ring_official_android', scope: 'client', ...grant }) });
  return { status: r.status, b: await reply(r), hw };
}
const keep = (t, hw) => setSecret(JSON.stringify({ hw, access: t.access_token, refresh: t.refresh_token, exp: Date.now() + (t.expires_in || 3600) * 1000 }));
function forget() { clearTimeout(pendT); pending = null; }
async function signIn(email, password) {
  if (!email || !password) return { ok: false, msg: 'Type your Ring email and password.' };
  forget(); return attempt({ email, password });
}
async function verify(code) {
  if (!pending) return { ok: false, msg: 'That sign-in ran out. Start again.' };
  if (!/^\d{4,8}$/.test(String(code || '').trim())) return { ok: false, msg: 'Type the code Ring sent.' };
  return attempt(pending, String(code).trim());
}
async function attempt(who, code) {
  try {
    const { status, b, hw } = await token({ grant_type: 'password', username: who.email, password: who.password }, code);
    if (status === 412) {
      forget(); pending = { email: who.email, password: who.password, how: b.tsv_state === 'totp' ? 'your authenticator app' : b.phone ? `a text to •••${String(b.phone).slice(-2)}` : 'a text or email from Ring' };
      pendT = setTimeout(() => { pending = null; onChange(); }, 10 * 60e3); pendT.unref?.();
      return { ok: true, need2fa: true, msg: `Your code comes from ${pending.how}.` };
    }
    if (status === 429 || /too many/i.test(b.error_description || '')) return { ok: false, msg: 'Ring says too many tries. Wait ten minutes, then try again.' };
    if (code && status === 400) return { ok: false, msg: 'That code didn\'t work. Check it and try again.' };
    if (status !== 200) return { ok: false, msg: status === 400 || status === 401 ? 'Ring didn\'t accept that email and password.' : `Ring said ${status}.` };
    if (!b.access_token || !b.refresh_token) return { ok: false, msg: 'Ring didn\'t hand over a sign-in token.' };
    if (code && !pending) return { ok: false, msg: 'That sign-in was cancelled.' };
    forget(); gen++; keep(b, hw); first = true; await session().catch(() => {}); await refresh();
    return st.ok ? { ok: true, msg: `Signed in. ${st.cameras.length} camera${st.cameras.length === 1 ? '' : 's'}${st.places.some(p => p.kind === 'alarm') ? ' and an alarm' : ''} found.` } : { ok: false, msg: `Signed in, but ${st.error}` };
  } catch (e) { return { ok: false, msg: `Couldn't reach Ring: ${e.message}` }; }
}
// Ring hands out a new refresh token each time and drops the old one, so only one may be asked for at a time.
function fresh() {
  const a = auth(); if (!a?.refresh) return Promise.reject(new Error('Sign in to Ring in Settings › Hub.'));
  if (a.access && a.exp - Date.now() > 60e3) return Promise.resolve(a);
  return tokenRun ||= (async () => {
    const g = gen, { status, b, hw } = await token({ grant_type: 'refresh_token', refresh_token: a.refresh });
    if (g !== gen) throw new Error('Signed out of Ring.');
    if (status === 200 && b.access_token && b.refresh_token) { keep(b, hw); return auth(); }
    if ([400, 401].includes(status) && b.error === 'invalid_grant') { signOut(); st.error = 'Ring signed you out. Sign in again in Settings › Hub.'; throw new Error(st.error); }
    throw new Error(`Ring said ${status}.`);
  })().finally(() => { tokenRun = null; });
}
async function api(url, { method = 'GET', json, raw = false, wait = 20e3, again = true } = {}) {
  const a = await fresh(), r = await fetch(url, { method, signal: AbortSignal.timeout(wait), headers: { Authorization: `Bearer ${a.access}`, hardware_id: a.hw, 'User-Agent': UA, Accept: raw ? 'image/jpeg' : 'application/json', ...(json ? { 'Content-Type': 'application/json' } : {}) }, body: json ? JSON.stringify(json) : undefined });
  if (r.ok) return raw ? r : reply(r);
  if (r.status === 401 && again) { const now = auth(); if (now?.access === a.access) setSecret(JSON.stringify({ ...now, access: null, exp: 0 })); return api(url, { method, json, raw, wait, again: false }); }
  if (r.status === 404 && again && (await r.text()).includes(a.hw)) { await session(); return api(url, { method, json, raw, wait, again: false }); } // Ring forgot this device
  throw new Error(r.status === 429 ? 'Ring says too many requests. It tries again by itself.' : `Ring said ${r.status}.`);
}
const session = () => api(`${URLS.client}session`, { method: 'POST', again: false, json: { device: { hardware_id: hwId(), metadata: { api_version: 11, device_model: 'Burrow Hub' }, os: 'android' } } });

// ---------- cameras ----------
async function refresh() {
  const g = gen; st.signedIn = !!auth()?.refresh; if (!st.signedIn) return view();
  try {
    const [d, l] = await Promise.all([api(`${URLS.client}ring_devices`), api(`${URLS.device}locations`)]);
    if (g !== gen) return view();
    const all = [...(d.doorbots || []), ...(d.authorized_doorbots || []), ...(d.stickup_cams || []), ...(d.other || []).filter(o => o.kind === 'onvif_camera')];
    st.cameras = all.map(c => { const id = `ring:${c.id}`, old = st.cameras.find(x => x.id === id) || {};
      return { id, rid: c.id, loc: c.location_id, name: c.description || 'Ring camera', online: c.alerts?.connection !== 'offline', battery: c.battery_life != null && c.settings?.power_mode !== 'wired', enabled: true, armed: c.settings?.motion_detection_enabled !== false, img: old.img || null, thumbAt: old.thumbAt || null, lastMotion: old.lastMotion || null }; });
    const hubs = new Set((d.base_stations || []).map(b => b.location_id)), places = [];
    for (const p of l.user_locations || []) {
      const id = p.location_id, old = st.places.find(x => x.id === id);
      if (hubs.has(id)) { places.push(old?.kind === 'alarm' ? Object.assign(old, { name: p.name }) : { id, name: p.name, kind: 'alarm', mode: null, online: false, sounding: null, open: [] }); continue; }
      if (!all.some(c => c.location_id === id)) continue;
      const m = await api(`${URLS.app}mode/location/${id}`).catch(() => null); // homes without an alarm can still have modes for their cameras
      if (m && !m.readOnly && modeOf(m.mode)) places.push({ id, name: p.name, kind: 'modes', mode: modeOf(m.mode), online: true, sounding: null, open: [] });
    }
    if (g !== gen) return view();
    st.places = places; Object.assign(st, { ok: true, error: null, at: Date.now() });
    for (const [id, x] of lines) if (!places.some(p => p.id === id && p.kind === 'alarm')) x.end();
    for (const p of places) if (p.kind === 'alarm' && !lines.has(p.id)) line(p.id);
    pictures(g);
  } catch (e) { if (g === gen) Object.assign(st, { ok: false, error: e.message }); }
  return view();
}
async function picture(c) {
  const r = await api(`${URLS.snap}${c.rid}?extras=force`, { raw: true });
  if (!/^image\//.test(r.headers.get('content-type') || '')) throw new Error('no picture');
  const now = st.cameras.find(x => x.id === c.id); if (now) { now.img = `data:image/jpeg;base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`; now.thumbAt = new Date().toISOString(); }
}
async function pictures(g) {
  if (picRun) return; picRun = true;
  try { for (const c of [...st.cameras]) if (g === gen && !c.battery && c.online && c.armed && !(Date.now() - Date.parse(c.thumbAt) < 9 * 60e3)) await picture(c).then(onChange, () => {}); } finally { picRun = false; }
}
async function snap(id) {
  const c = st.cameras.find(x => x.id === id); if (!c) return { ok: false, msg: 'Unknown camera.' };
  if (!c.online) return { ok: false, msg: `${c.name} is offline.` };
  if (!c.armed) return { ok: false, msg: `Ring gives no pictures while motion detection is off for ${c.name}. Its mode in the Ring app may do that.` };
  try { await picture(c); return { ok: true, msg: `New picture from ${c.name}.` }; } catch (e) { return { ok: false, msg: /^Ring/.test(e.message) ? e.message : `${c.name} didn't send a picture in time.` }; }
}
async function events() {
  const g = gen; if (!st.signedIn) return;
  try {
    const got = (await Promise.all([...new Set(st.cameras.map(c => c.loc))].map(l => api(`${URLS.client}locations/${l}/events?limit=20`)))).flatMap(r => r.events || []);
    if (g !== gen) return;
    const news = got.filter(e => ['motion', 'ding'].includes(e.kind)).map(e => ({ key: String(e.ding_id_str || e.ding_id), at: Date.parse(e.created_at), ding: e.kind === 'ding', c: st.cameras.find(c => c.rid === e.doorbot_id) })).filter(e => e.at && e.c && !seen.has(e.key)).sort((a, b) => a.at - b.at);
    for (const { key, at, ding, c } of news) {
      seen.add(key); const m = { at, camera: c.name, cameraId: c.id, ding }; st.events.unshift(m); c.lastMotion = Math.max(c.lastMotion || 0, at);
      if (!first) onMotion(m);
    }
    first = false; seen = new Set([...seen].slice(-500)); st.events = st.events.slice(0, 50); if (news.length) onChange();
  } catch (e) { if (g === gen) st.error = e.message; }
}

// ---------- the alarm ----------
function line(id) {
  const x = { devs: new Map(), ws: null, seq: 1, over: false, fails: 0, t: null, beat: null, end() { this.over = true; clearTimeout(this.t); clearInterval(this.beat); this.ws?.terminate(); lines.delete(id); } };
  lines.set(id, x); const place = () => st.places.find(p => p.id === id);
  const down = () => { clearInterval(x.beat); const p = place(); if (p) Object.assign(p, { online: false, mode: null }); onChange(); // never show a mode nobody can vouch for
    if (!x.over) { clearTimeout(x.t); x.t = setTimeout(open, Math.min(timing.retry * 2 ** x.fails++, 5 * 60e3)); x.t.unref?.(); } };
  const read = () => {
    const p = place(), all = [...x.devs.values()], panel = all.find(d => d.deviceType === 'security-panel'); if (!p || !panel) return;
    const was = p.sounding, s = panel.alarmInfo?.state;
    Object.assign(p, { online: !x.away?.has(panel.src), mode: modeOf(panel.mode), sounding: SOUNDING[s] || null, open: all.filter(d => d.faulted === true && /^sensor/.test(d.deviceType)).map(d => d.name).filter(Boolean) });
    if (p.sounding && p.sounding !== was) onAlarm({ name: p.name, what: p.sounding });
    x.woke?.(); onChange();
  };
  async function open() {
    let t; try { t = await api(`${URLS.app}clap/tickets?locationID=${id}&enableExtendedEmergencyCellUsage=true&requestedTransport=ws`); } catch { return x.over || down(); }
    if (x.over) return;
    const ws = x.ws = new WebSocket(`${URLS.socket(t.host)}?authcode=${encodeURIComponent(t.ticket)}&ack=false`, { handshakeTimeout: 15e3, maxPayload: 16 * 1024 * 1024 });
    x.devs.clear(); x.away = new Set(); let alive = true;
    x.say = (msg) => ws.send(JSON.stringify({ channel: 'message', msg: { ...msg, seq: x.seq++ } }));
    ws.on('open', () => { for (const a of t.assets || []) if (/^(base_station|beams_bridge)/.test(a.kind)) x.say({ msg: 'DeviceInfoDocGetList', dst: a.uuid }); x.beat = setInterval(() => { if (!alive) return ws.terminate(); alive = false; ws.ping(); }, 60e3); });
    ws.on('pong', () => { alive = true; });
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw).msg; } catch { return; } if (!m) return;
      if (m.datatype === 'HubDisconnectionEventType') return ws.close();
      if (m.msg === 'SessionInfo') { for (const s of m.body || []) x.away[s.connectionStatus === 'online' ? 'delete' : 'add'](s.assetUuid); return read(); }
      if (!Array.isArray(m.body) || (m.msg !== 'DeviceInfoDocGetList' && m.datatype !== 'DeviceInfoDocType')) return;
      for (const b of m.body) { const d = { ...b.general?.v2, ...b.device?.v1 }; if (d.zid) x.devs.set(d.zid, { ...x.devs.get(d.zid), ...d, ...(m.src ? { src: m.src } : {}) }); }
      x.fails = 0; read();
    });
    ws.on('error', () => {}); ws.on('close', down);
  }
  open();
}
async function setMode(id, mode) {
  const p = st.places.find(x => x.id === id); if (!p || !Object.hasOwn(MODES, mode)) return { ok: false, msg: 'Unknown Ring alarm.' };
  const said = { off: 'is off', home: 'is set to Home', away: 'is set to Away' }[mode];
  if (p.kind === 'modes') {
    try { const r = await api(`${URLS.app}mode/location/${id}`, { method: 'POST', json: { mode: MODES[mode][1] } }); p.mode = modeOf(r.mode); } catch (e) { return { ok: false, msg: e.message }; }
    return p.mode === mode ? { ok: true, msg: `Ring at ${p.name} ${said}.` } : { ok: false, msg: 'Ring didn\'t change the mode.' };
  }
  const x = lines.get(id), panel = [...(x?.devs.values() || [])].find(d => d.deviceType === 'security-panel');
  if (!panel || !p.online || x.ws.readyState !== WebSocket.OPEN) return { ok: false, msg: 'The Ring alarm isn\'t answering. Use the Ring app or the keypad.' };
  if (p.mode === mode && !p.sounding) return { ok: true, msg: `The Ring alarm ${said}.` };
  const there = () => p.online && p.mode === mode && (mode !== 'off' || !p.sounding);
  await new Promise((done) => {
    const t = setTimeout(done, timing.mode); x.woke = () => { if (there()) { clearTimeout(t); done(); } };
    x.say({ msg: 'DeviceInfoSet', datatype: 'DeviceInfoSetType', dst: panel.src, body: [{ zid: panel.zid, command: { v1: [{ commandType: 'security-panel.switch-mode', data: { mode: MODES[mode][0] } }] } }] });
  });
  x.woke = null;
  if (there()) return { ok: true, msg: `The Ring alarm ${said}.` };
  return { ok: false, msg: mode !== 'off' && p.open.length ? `The alarm didn't switch: ${p.open.slice(0, 3).join(', ')} ${p.open.length === 1 ? 'is' : 'are'} open. Close ${p.open.length === 1 ? 'it' : 'them'} and try again.` : 'The Ring alarm didn\'t confirm the change. Check it in the Ring app or on the keypad.' };
}

function signOut() {
  gen++; forget(); const hw = auth()?.hw; setSecret(hw ? JSON.stringify({ hw }) : null); for (const x of [...lines.values()]) x.end();
  seen = new Set(); Object.assign(st, { ok: false, signedIn: false, error: null, cameras: [], places: [], events: [] }); onChange(); return { ok: true };
}
const cancel = () => { forget(); return { ok: true }; };
function view() {
  return { ok: st.ok, signedIn: st.signedIn, error: st.error, need2fa: !!pending, how: pending?.how || null, alarms: st.places.map(p => ({ ...p })), cameras: st.cameras.map(({ rid, loc, ...c }) => ({ ...c, brand: 'Ring' })), events: st.events.slice(0, 20), at: st.at };
}
function start(c) {
  ({ secret, setSecret } = c); onChange = c.onChange || onChange; onMotion = c.onMotion || onMotion; onAlarm = c.onAlarm || onAlarm;
  stop(); refresh().then(() => { onChange(); events(); });
  timers = [setInterval(() => refresh().then(onChange), 10 * 60e3), setInterval(events, 60e3), setInterval(() => st.signedIn && session().catch(() => {}), 12 * 3600e3)];
}
function stop() { timers.forEach(clearInterval); for (const x of [...lines.values()]) x.end(); }
module.exports = { start, stop, refresh, signIn, verify, cancel, signOut, snap, setMode, view, _test: { URLS, timing, events } };
