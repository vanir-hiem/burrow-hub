'use strict';
// Ring (with its alarm), Reolink and Nest, against stand-ins that answer the way each one does. Nothing leaves this PC.
const test = require('node:test');
const assert = require('node:assert/strict');
const https = require('node:https'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { WebSocketServer } = require('ws');
globalThis.setInterval = () => 0;
const wait = (ms) => new Promise(r => setTimeout(r, ms)), until = async (f, why) => { for (let i = 0; i < 100; i++) { if (f()) return; await wait(20); } assert.fail(why); };
const J = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

// ---------- Ring's cloud ----------
const R = { calls: [], refresh: 0, tokens: 0, code: '123456', revoked: false, events: [], mode: 'home' };
function ringCloud(url, o) {
  R.calls.push([o.method || 'GET', url]); const b = o.body ? JSON.parse(o.body) : {};
  if (url.includes('oauth')) {
    if (b.grant_type === 'refresh_token') { R.refresh++; return R.revoked ? J({ error: 'invalid_grant' }, 401) : J({ access_token: `a${++R.tokens}`, refresh_token: `r${R.tokens}`, expires_in: 3600 }); }
    if (b.password !== 'right') return J({ error: 'access_denied' }, 401);
    if (!o.headers['2fa-code']) return J({ tsv_state: 'sms', phone: '+1xxxxxxx42' }, 412);
    if (o.headers['2fa-code'] !== R.code) return J({ error: 'Verification Code is invalid or expired' }, 400);
    return J({ access_token: `a${++R.tokens}`, refresh_token: `r${R.tokens}`, expires_in: 3600 });
  }
  if (url.endsWith('/session')) return J({ profile: {} });
  if (url.endsWith('/ring_devices')) return J({ doorbots: [{ id: 11, description: 'Front door', kind: 'doorbell_v4', location_id: 'L1', battery_life: '80', settings: { motion_detection_enabled: true } }], authorized_doorbots: [], stickup_cams: [{ id: 12, description: 'Bedroom cam', kind: 'stickup_cam', location_id: 'L1', settings: { motion_detection_enabled: true } }, { id: 13, description: 'Cabin', kind: 'stickup_cam', location_id: 'L2', settings: { motion_detection_enabled: false } }], base_stations: [{ location_id: 'L1' }], other: [] });
  if (url.endsWith('/locations')) return J({ user_locations: [{ location_id: 'L1', name: 'Home' }, { location_id: 'L2', name: 'Cabin' }] });
  if (url.includes('/mode/location/L2')) { if (b.mode) R.mode = b.mode; return J({ mode: R.mode, readOnly: false }); }
  if (url.includes('/clap/tickets')) return J({ host: 'x', ticket: 't', assets: [{ uuid: 'base', kind: 'base_station_v1' }] });
  if (url.includes('/snapshots/next/')) return new Response(Buffer.from('jpg'), { headers: { 'content-type': 'image/jpeg' } });
  if (url.includes('/L1/events')) return J({ events: R.events }); if (url.includes('/events')) return J({ events: [] });
  return J({}, 404);
}
// ---------- Google ----------
const G = { calls: [], bodies: [], revoked: false };
function google(url, o) {
  G.calls.push(url); G.bodies.push(String(o.body || ''));
  if (url.includes('oauth2')) return o.body.includes('grant_type=refresh') && G.revoked ? J({ error: 'invalid_grant' }, 400) : o.body.includes('code=bad') ? J({ error: 'invalid_grant' }, 400) : J({ access_token: 'ga', refresh_token: 'gr', expires_in: 3599 });
  if (url.endsWith('/devices')) return J({ devices: [{ name: 'enterprises/p/devices/one', traits: { 'sdm.devices.traits.Info': { customName: '' }, 'sdm.devices.traits.CameraLiveStream': { supportedProtocols: ['WEB_RTC'] } }, parentRelations: [{ displayName: 'Patio' }] }, { name: 'enterprises/p/devices/two', traits: { 'sdm.devices.traits.Info': { customName: 'Old one' }, 'sdm.devices.traits.CameraLiveStream': { supportedProtocols: ['RTSP'] } } }, { name: 'enterprises/p/devices/heat', traits: {} }] });
  return J(o.body.includes('Generate') ? { results: { answerSdp: 'their half', mediaSessionId: 'm1' } } : { results: {} });
}
globalThis.fetch = async (url, o = {}) => { url = String(url); if (/ring\.com|rings\.solutions/.test(url)) return ringCloud(url, o); if (/googleapis/.test(url)) return google(url, o); throw new TypeError('fetch failed'); };

const home = require('../src/home'), cams = require('../src/home/cams'), { Ring: ring, Reolink: reolink, Nest: nest } = cams.ALL;
const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge(a?.[k] || {}, v) : v; return o; };
let cfg = { home: { people: [{ id: 'a', name: 'A', color: '#e0a35a', ip: '' }, { id: 'b', name: 'B', color: '#5fcf5f', ip: '' }], tvs: [], ps4: { ip: '' }, hue: { ip: '' }, rooms: ['Patio', 'Bedroom'], cameraRooms: {}, weather: { place: null } } };
const secrets = {}, mem = {}, said = [], moved = [];
home.init({ config: { get: () => cfg, save: (p) => { cfg = merge(cfg, p); }, secret: (k) => secrets[k] || '', setSecrets: (p) => { for (const [k, v] of Object.entries(p)) { if (v == null) delete secrets[k]; else secrets[k] = v; } } },
  store: { get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; }, log() {} }, notify: {}, latest: {}, toHub() {}, skin: () => 'classic', say: (m) => said.push(m), motion: (m) => moved.push(m) });

// the alarm's base station
const base = { mode: 'none', state: null, open: true, sockets: new Set(), got: [], stuck: false }, srv = http.createServer(), wss = new WebSocketServer({ server: srv });
const panel = () => ({ general: { v2: { zid: 'p', name: 'Alarm', deviceType: 'security-panel' } }, device: { v1: { mode: base.mode, alarmInfo: base.state ? { state: base.state } : null } } });
const tell = (msg) => base.sockets.forEach(s => s.send(JSON.stringify({ channel: 'DataUpdate', msg })));
const update = () => tell({ datatype: 'DeviceInfoDocType', src: 'base', body: [panel(), { general: { v2: { zid: 'd', name: 'Back door', deviceType: 'sensor.contact', faulted: base.open } } }] });
wss.on('connection', (s) => { base.sockets.add(s); s.on('close', () => base.sockets.delete(s)); s.on('message', (raw) => { const { msg } = JSON.parse(raw); base.got.push(msg);
  if (msg.msg === 'DeviceInfoDocGetList') s.send(JSON.stringify({ channel: 'message', msg: { msg: 'DeviceInfoDocGetList', src: 'base', body: [panel(), { general: { v2: { zid: 'd', name: 'Back door', deviceType: 'sensor.contact', faulted: base.open } } }] } }));
  if (msg.msg === 'DeviceInfoSet' && !base.stuck) { const want = msg.body[0].command.v1[0].data.mode; if (want === 'none' || !base.open) { base.mode = want; if (want === 'none') base.state = null; } update(); } }); });
const alarm = () => ring.view().alarms.find(a => a.id === 'L1');
test.before(async () => { await new Promise(r => srv.listen(0, '127.0.0.1', r)); ring._test.URLS.socket = () => `ws://127.0.0.1:${srv.address().port}/ws`; Object.assign(ring._test.timing, { mode: 250, retry: 20 }); });
test.after(() => { ring.stop(); wss.clients.forEach(c => c.terminate()); srv.close(); reo?.close(); reo?.closeAllConnections(); });

test('Ring: password, code, cameras, and the password is never kept', async () => {
  assert.match((await home.setup({ op: 'ringSignIn', email: 'me@example.com', password: 'wrong' })).msg, /didn't accept/);
  let r = await home.setup({ op: 'ringSignIn', email: 'me@example.com', password: 'right' });
  assert.deepEqual([r.ok, r.ring.need2fa, r.ring.how], [true, true, 'a text to •••42']); assert.ok(!JSON.stringify(r).includes('right'));
  r = await home.setup({ op: 'ring2fa', code: '000000' }); assert.equal(r.ok, false); assert.equal(r.ring.need2fa, true, 'a wrong code keeps the code box');
  r = await home.setup({ op: 'ring2fa', code: '123456' }); assert.equal(r.ok, true, r.msg); assert.match(r.msg, /3 cameras and an alarm/);
  assert.ok(!JSON.stringify(secrets).includes('right')); assert.ok(!JSON.stringify(r).includes('"a1"'), 'no token reaches the page');
  const list = home.view().cameras.list; assert.deepEqual(list.map(c => [c.id, c.name, c.armed, c.room]), [['ring:11', 'Front door', true, null], ['ring:12', 'Bedroom cam', true, 'Bedroom'], ['ring:13', 'Cabin', false, null]]);
});
test('Ring: only wired cameras take pictures by themselves, a tap works for the rest', async () => {
  await until(() => ring.view().cameras[1].img, 'the wired camera got no picture');
  assert.equal(ring.view().cameras[0].img, null, 'the battery one waits for a tap');
  assert.equal((await home.op({ op: 'snap', id: 'ring:11' }, 'Panel')).ok, true); assert.match(ring.view().cameras[0].img, /^data:image\/jpeg/);
  assert.match((await home.op({ op: 'snap', id: 'ring:13' }, 'Panel')).msg, /motion detection is off/);
});
test('Ring: twenty things asking at once renew the sign-in once', async () => {
  secrets.ringAuth = JSON.stringify({ ...JSON.parse(secrets.ringAuth), exp: 0 }); R.refresh = 0;
  await Promise.all([ring.refresh(), ring.refresh(), ring._test.events()]); assert.equal(R.refresh, 1); assert.equal(JSON.parse(secrets.ringAuth).refresh, `r${R.tokens}`);
});
test('Ring: old motion is not news, a new ring at the door is, once', async () => {
  const at = () => new Date().toISOString(); R.events = [{ ding_id_str: '1', kind: 'motion', doorbot_id: 11, created_at: at() }]; await ring._test.events(); moved.length = 0;
  R.events.unshift({ ding_id_str: '2', kind: 'ding', doorbot_id: 11, created_at: at() }, { ding_id_str: '3', kind: 'on_demand', doorbot_id: 11, created_at: at() });
  await ring._test.events(); await ring._test.events(); assert.deepEqual(moved.map(m => [m.camera, m.ding]), [['Front door', true]]); assert.equal(home.view().cameras.events[0].ding, true);
});
test('Ring alarm: an open door is named and never skipped, then home, away and off', async () => {
  await until(() => alarm()?.mode === 'off', 'the alarm never answered'); assert.deepEqual(alarm().open, ['Back door']);
  let r = await home.op({ op: 'alarm', id: 'L1', mode: 'away' }, 'Panel'); assert.equal(r.ok, false); assert.match(r.msg, /Back door is open/); assert.equal(alarm().mode, 'off');
  assert.ok(!JSON.stringify(base.got).includes('bypass')); base.open = false; update(); await until(() => !alarm().open.length, 'the door stayed open');
  for (const [m, real] of [['home', 'some'], ['away', 'all'], ['off', 'none']]) { r = await home.op({ op: 'alarm', id: 'L1', mode: m }, 'Panel'); assert.equal(r.ok, true, r.msg); assert.deepEqual([alarm().mode, base.mode], [m, real]); }
  assert.equal((await home.op({ op: 'alarm', id: 'L1', mode: 'constructor' }, 'Panel')).ok, false);
  base.stuck = true; r = await home.op({ op: 'alarm', id: 'L1', mode: 'away' }, 'Panel'); base.stuck = false; assert.equal(r.ok, false); assert.match(r.msg, /didn't confirm/);
});
test('Ring alarm: going off is said once, and Off silences it', async () => {
  said.length = 0; base.mode = 'all'; base.state = 'burglar-alarm'; update(); update(); await until(() => alarm().sounding, 'nothing sounded'); await wait(40);
  assert.deepEqual(said, ['Ring alarm at Home: burglar alarm.']); assert.equal((await home.op({ op: 'alarm', id: 'L1', mode: 'off' }, 'Panel')).ok, true); assert.equal(alarm().sounding, null);
});
test('Ring alarm: a lost line never shows an old mode, and comes back', async () => {
  base.mode = 'all'; update(); await until(() => alarm().mode === 'away'); const real = globalThis.fetch; globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  base.sockets.forEach(s => s.terminate()); await until(() => !alarm().online, 'still online'); assert.equal(alarm().mode, null); assert.match((await home.op({ op: 'alarm', id: 'L1', mode: 'off' }, 'Panel')).msg, /isn't answering/);
  globalThis.fetch = real; await until(() => alarm().mode === 'away', 'never came back');
});
test('who may change the alarm: not the TV screen, a PIN on phones, and no scene touches it', async () => {
  const n = base.got.length; assert.equal((await home.op({ op: 'alarm', id: 'L1', mode: 'off' }, 'Hub')).blocked, true);
  assert.equal((await home.op({ op: 'alarm', id: 'L1', mode: 'off' }, 'Phone', { col: 'a' })).needPin, true); await home.op({ op: 'scene', id: 'bedtime' }, 'Panel'); await home.op({ op: 'scene', id: 'leaving', confirmed: true }, 'Panel');
  assert.equal(base.got.length, n); assert.equal(alarm().mode, 'away'); assert.equal((await home.op({ op: 'alarm', id: 'L1', mode: 'off' }, 'Phone', { col: 'a', pinOk: true })).ok, true);
});
test('Ring without an alarm: the cameras\' own mode', async () => { const r = await home.op({ op: 'alarm', id: 'L2', mode: 'away' }, 'Panel'); assert.equal(r.ok, true, r.msg); assert.equal(R.mode, 'away'); });
test('Ring: a cancelled sign-in on Ring\'s side signs the Hub out and says so', async () => {
  R.revoked = true; secrets.ringAuth = JSON.stringify({ ...JSON.parse(secrets.ringAuth), exp: 0 }); await ring.refresh(); const v = ring.view();
  assert.deepEqual([v.signedIn, v.cameras.length, v.alarms.length], [false, 0, 0]); assert.match(v.error, /signed you out/); assert.deepEqual(Object.keys(JSON.parse(secrets.ringAuth)), ['hw']); await until(() => !base.sockets.size, 'the alarm line stayed open');
});

// ---------- Reolink ----------
const cert = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cams-')), k = path.join(d, 'k.pem'), c = path.join(d, 'c.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=cam', '-keyout', k, '-out', c], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1', MSYS2_ARG_CONV_EXCL: '*' } });
  const out = { key: fs.readFileSync(k), cert: fs.readFileSync(c) }; fs.rmSync(d, { recursive: true }); return out; };
let tls = null, tls2 = null, reo = null; try { tls = cert(); tls2 = cert(); } catch {}
const secure = { skip: !tls && 'needs openssl' }, C = { logins: 0, snaps: 0, password: 'pw&"1', motion: 0, ai: 0, token: 0, live: '', type: 'IPC' };
const camera = (q, r) => { let b = ''; q.on('data', x => { b += x; }); q.on('end', () => {
  const u = new URL(q.url, 'https://x'), cmd = u.searchParams.get('cmd'), send = (j) => { r.setHeader('content-type', 'text/html'); r.end(JSON.stringify(j)); };
  if (cmd === 'Login') { C.logins++; const { userName, password } = JSON.parse(b)[0].param.User; if (userName !== 'admin' || password !== C.password) return send([{ cmd, code: 1, error: { detail: 'login failed', rspCode: -7 } }]); C.live = `t${++C.token}`; return send([{ cmd, code: 0, value: { Token: { leaseTime: 3600, name: C.live } } }]); }
  if (u.searchParams.get('token') !== C.live) return send([{ cmd, code: 1, error: { detail: 'please login first', rspCode: -6 } }]);
  if (cmd === 'Snap') { C.snaps++; r.setHeader('content-type', 'image/jpeg'); return r.end('jpg'); }
  send(JSON.parse(b).map(x => ({ cmd: x.cmd, code: 0, value: { GetDevInfo: { DevInfo: { type: C.type, exactType: C.type, model: 'RLC-810A', name: 'cam' } }, GetChannelstatus: C.type === 'IPC' ? { count: 1, status: [{ channel: 0, online: 1 }] } : { count: 8, status: [{ channel: 0, name: 'Gate', online: 1 }, { channel: 1, name: '', online: 0 }] }, GetMdState: { state: C.motion }, GetAiState: { channel: 0, people: { alarm_state: C.ai, support: 1 } } }[x.cmd] })));
}); };
test('Reolink: adding checks the boxes, the address and the password before saving', secure, async (t) => {
  reo = https.createServer(tls, camera); await new Promise(r => reo.listen(0, '127.0.0.21', r)); reolink._test.PORT.https = reo.address().port;
  const other = http.createServer(); await new Promise(r => other.listen(reo.address().port, '127.0.0.23', r)); t.after(() => { other.close(); other.closeAllConnections(); });
  const good = { op: 'reoAdd', name: 'Drive', ip: '127.0.0.21', user: 'admin', password: C.password };
  for (const [x, re] of [[{ name: '' }, /name/], [{ ip: 'cam.local' }, /address/], [{ password: '' }, /password/], [{ password: 'nope' }, /turned down/], [{ ip: '127.0.0.22' }, /HTTPS/], [{ ip: '127.0.0.23' }, /not the way a Reolink/]]) { const r = await home.setup({ ...good, ...x }); assert.equal(r.ok, false); assert.match(r.msg, re); }
  assert.ok(!cfg.home.reolink?.length); const r = await home.setup(good); assert.equal(r.ok, true, r.msg); assert.ok(!JSON.stringify([r, cfg]).includes('pw&'), 'the password stays in the encrypted file');
  const [c] = home.view().cameras.list; assert.deepEqual([c.name, c.brand, c.armed], ['Drive', 'Reolink', null]); assert.match(c.img, /^data:image/); assert.match((await home.setup(good)).msg, /already/);
});
test('Reolink: motion is news when it starts, by movement or by person, and an old sign-in renews itself', secure, async () => {
  moved.length = 0; await reolink._test.motion(); C.motion = 1; C.live = 'expired'; await reolink._test.motion(); await reolink._test.motion(); assert.equal(moved.length, 1); C.motion = 0; await reolink._test.motion(); C.ai = 1; await reolink._test.motion(); C.ai = 0; assert.equal(moved.length, 2);
  assert.equal(moved[0].camera, 'Drive');
});
test('Reolink: a changed password is asked about once, not over and over', secure, async () => {
  const pw = C.password; C.password = 'changed'; C.live = 'expired'; const n = C.logins; await reolink.refresh(); await reolink.refresh(); await reolink.refresh(); assert.equal(C.logins, n + 1); assert.match(home.view().cameras.error, /Drive: It turned down/); C.password = pw;
});
test('Reolink: another device at that address never gets the password', secure, async () => {
  const id = cfg.home.reolink[0].id, port = reo.address().port; reo.closeAllConnections(); await new Promise(r => reo.close(r)); reo = https.createServer(tls2, camera); await new Promise(r => reo.listen(port, '127.0.0.21', r));
  reolink._test.box.clear(); const n = C.logins; await reolink.refresh(); assert.equal(C.logins, n); assert.match(reolink.view().error, /different certificate/);
  const r = await home.setup({ op: 'reoRemove', id }); assert.equal(r.ok, true); assert.equal(secrets[`reoAuth:${id}`], undefined); assert.equal(cams.view().signedIn, false);
});
test('Reolink: battery cameras on a Home Hub only wake up for a tap', secure, async () => {
  C.type = 'HOMEHUB'; C.snaps = 0; const r = await home.setup({ op: 'reoAdd', name: 'Hub', ip: '127.0.0.21', user: 'admin', password: C.password }); assert.match(r.msg, /1 camera found/);
  const [c] = r.reolink.cameras; assert.equal(c.name, 'Gate'); await reolink._test.motion(); C.motion = 1; await reolink._test.motion(); C.motion = 0; assert.equal(C.snaps, 0); assert.equal((await home.op({ op: 'snap', id: c.id }, 'Panel')).ok, true); assert.equal(C.snaps, 1);
});

// ---------- Nest ----------
test('Nest: codes are checked, the pasted address connects it, a tap opens the live view and closes it', async () => {
  const project = '01234567-89ab-cdef-0123-456789abcdef', client = '123-abc.apps.googleusercontent.com';
  for (const [a, re] of [[{}, /project ID/], [{ project }, /client ID/], [{ project, client }, /secret/]]) assert.match((await home.setup({ op: 'nestLink', ...a })).msg, re);
  const l = nest.link({ project, client, key: 'shh' }), u = new URL(l.url); assert.equal(u.origin + u.pathname, `https://nestservices.google.com/partnerconnections/${project}/auth`); assert.equal(u.searchParams.get('access_type'), 'offline'); assert.ok(!l.url.includes('shh'));
  assert.match((await home.setup({ op: 'nestCode', address: 'https://www.google.com/' })).msg, /whole address/); assert.match((await home.setup({ op: 'nestCode', address: 'https://www.google.com/?code=bad' })).msg, /works once/);
  const r = await home.setup({ op: 'nestCode', address: 'https://www.google.com/?code=4/abc&scope=x' }); assert.equal(r.ok, true, r.msg); assert.deepEqual(r.nest.cameras.map(c => c.name), ['Patio', 'Old one']); assert.ok(!JSON.stringify(r).includes('shh'));
  let theirs; nest._test.grab(async (go) => { theirs = await go('our half'); return 'data:image/jpeg;base64,AA'; }); const [a, b] = r.nest.cameras; assert.ok(a.id.length <= 30, 'phones cut ids at 30');
  assert.equal((await home.op({ op: 'snap', id: a.id }, 'Panel')).ok, true); await wait(10); assert.equal(theirs, 'their half'); assert.match(G.bodies.at(-1), /StopWebRtcStream.*m1/); assert.equal(home.view().cameras.list.find(c => c.id === a.id).room, 'Patio');
  assert.match((await home.op({ op: 'snap', id: b.id }, 'Panel')).msg, /Google Home app/);
  G.revoked = true; secrets.nestAuth = JSON.stringify({ ...JSON.parse(secrets.nestAuth), exp: 0 }); await nest.refresh(); const v = nest.view(); assert.equal(v.signedIn, false); assert.match(v.error, /Publish app/); assert.deepEqual([v.project, v.client, v.keySet], [project, client, true]);
});
