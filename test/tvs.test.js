'use strict';
// The TVs, against stand-ins that answer the way each brand does. Nothing leaves this PC.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http'), https = require('node:https'), dgram = require('node:dgram'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { WebSocketServer } = require('ws');
globalThis.setInterval = () => 0;

const woken = []; let onWake = () => {};
dgram.createSocket = () => ({ on() {}, bind(f) { f(); }, setBroadcast() {}, close() {}, send(pkt, port, to, cb) { woken.push({ mac: pkt.subarray(6, 12).toString('hex'), port, to }); onWake(); cb(null); } });
let sony = { on: true, calls: [], key: 'k1' }; const realFetch = globalThis.fetch;
globalThis.fetch = async (url, o = {}) => {
  if (!String(url).includes('/sony/')) return realFetch(url, o);
  if (!sony) throw new TypeError('fetch failed');
  if (o.headers['X-Auth-PSK'] !== sony.key) return new Response('{}', { status: 403 });
  const { method, params } = JSON.parse(o.body); sony.calls.push([method, params[0]]);
  if (method === 'setPowerStatus') sony.on = params[0].status;
  const out = { getPowerStatus: [{ status: sony.on ? 'active' : 'standby' }], getSystemInformation: [{ model: 'XR-55', macAddr: 'aa:bb:cc:dd:ee:01' }], getPlayingContentInfo: [{ uri: 'extInput:hdmi?port=2', title: 'HDMI 2' }],
    getVolumeInformation: [[{ target: 'speaker', volume: 12, mute: false }]], getApplicationList: [[{ title: 'Jellyfin', uri: 'app://jf' }]], getCurrentExternalInputsStatus: [[{ uri: 'extInput:hdmi?port=1', title: 'HDMI 1' }]] }[method] || [];
  return new Response(JSON.stringify({ result: out }));
};

const home = require('../src/home'), tvs = require('../src/home/tvs'), jf = require('../src/home/jellyfin');
const samsung = require('../src/home/samsung'), lg = require('../src/home/lg'), roku = require('../src/home/roku');
tvs._test.timing.wakeStep = 20; tvs._test.timing.wakeTries = 4;
const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge(a?.[k] || {}, v) : v; return o; };
let cfg = { home: { people: [{ id: 'a', name: 'A', color: '#e0a35a', ip: '' }], tvs: [{ id: 'living', name: 'Sony one', room: 'Living room', ip: '127.0.0.2', jfDevice: '' }], ps4: { ip: '' }, hue: { ip: '' }, rooms: ['Living room', 'Bedroom'], cameraRooms: {}, weather: { place: null } } };
const secrets = { 'sonyPsk:living': 'k1' }, mem = {};
home.init({ config: { get: () => cfg, save: (p) => { cfg = merge(cfg, p); }, secret: (k) => secrets[k] || '', setSecrets: (p) => { for (const [k, v] of Object.entries(p)) { if (v == null) delete secrets[k]; else secrets[k] = v; } } },
  store: { get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; }, log() {} }, notify: {}, latest: {}, toHub() {}, skin: () => 'classic', say() {} });
const seen = async (id) => { await tvs.refresh(); return tvs.view().find(t => t.id === id); };
const add = async (brand, name, ip) => { const r = await home.setup({ op: 'tvAdd', brand, name, ip, room: 'Bedroom' }); assert.equal(r.ok, true, r.msg); return cfg.home.tvs.at(-1).id; };
const servers = [], listen = (s, ip) => new Promise(r => { servers.push(s); s.listen(0, ip, () => r(s.address().port)); });
test.after(() => { for (const s of servers) { s.closeAllConnections?.(); s.close(); } });

// a certificate for the secure doors, made here and thrown away
let tls = null; try { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tvs-')), k = path.join(d, 'k.pem'), c = path.join(d, 'c.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=tv', '-keyout', k, '-out', c], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1', MSYS2_ARG_CONV_EXCL: '*' } });
  tls = { key: fs.readFileSync(k), cert: fs.readFileSync(c) }; fs.rmSync(d, { recursive: true }); } catch {}
const secure = { skip: !tls && 'needs openssl' };

test('a Sony saved before there were brands keeps working', async () => {
  const s = await seen('living');
  assert.deepEqual([s.ok, s.power, s.brandName, s.volume, s.input, s.keySet], [true, 'on', 'Sony', 12, 'extInput:hdmi?port=2', true]);
  assert.deepEqual(await tvs.op('living', { input: 'Jellyfin' }), { ok: true });
  await tvs.op('living', { volume: '+2' }); await tvs.op('living', { input: 'hdmi3' });
  for (const want of [['setActiveApp', { uri: 'app://jf', data: '' }], ['setAudioVolume', { target: 'speaker', volume: '+2' }], ['setPlayContent', { uri: 'extInput:hdmi?port=3' }]]) assert.ok(sony.calls.some(c => JSON.stringify(c) === JSON.stringify(want)), want[0]);
  await tvs.op('living', { power: false }); assert.equal((await seen('living')).power, 'standby');
  sony.key = 'other'; assert.match((await seen('living')).error, /turned down the key/); sony.key = 'k1';
});

test('adding checks the brand, the name, the address and the room for one more', async () => {
  for (const [a, re] of [[{ brand: 'x' }, /brand/], [{ brand: 'lg' }, /name/], [{ brand: 'lg', name: 'L', ip: '192.168.1' }, /address/], [{ brand: 'lg', name: 'L', ip: '127.0.0.2' }, /already/]]) { const r = await home.setup({ op: 'tvAdd', ...a }); assert.equal(r.ok, false); assert.match(r.msg, re); }
  for (const n of [11, 12, 13]) await add('roku', `R${n}`, `127.0.0.${n}`);
  assert.match((await home.setup({ op: 'tvAdd', brand: 'lg', name: 'Five', ip: '127.0.0.14' })).msg, /room for 4/);
  const [, a, b, c] = cfg.home.tvs; await home.setup({ op: 'tvRemove', id: a.id });
  await home.setup({ op: 'save', patch: { tvs: [{ ...c, name: 'Renamed' }] } });
  assert.deepEqual(cfg.home.tvs.map(t => t.name), ['Sony one', 'R12', 'Renamed'], 'names go by TV, not by place in the list');
  await home.setup({ op: 'tvRemove', id: b.id }); await home.setup({ op: 'tvRemove', id: c.id });
});

test('Roku: what is on, inputs, apps, volume, and the setting that blocks buttons', async () => {
  const tv = { mode: 'PowerOn', app: '<app id="tvinput.hdmi1" type="tvin">Xbox &amp; co</app>', posts: [], locked: false };
  roku.PORT.http = await listen(http.createServer((q, r) => {
    if (q.method === 'POST') { tv.posts.push(q.url); if (tv.locked) { r.statusCode = 403; return r.end(); } if (q.url === '/keypress/PowerOff') tv.mode = 'Ready'; if (q.url === '/keypress/PowerOn') tv.mode = 'PowerOn'; return r.end(); }
    r.end({ '/query/device-info': `<device-info><model-name>55R6</model-name><power-mode>${tv.mode}</power-mode></device-info>`, '/query/active-app': `<active-app>${tv.app}</active-app>`,
      '/query/apps': '<apps><app id="tvinput.hdmi1" type="tvin">Xbox &amp; co</app><app id="837" type="appl" version="1">YouTube</app><app id="592369">Jellyfin</app></apps>' }[q.url]);
  }), '127.0.0.3');
  const id = await add('roku', 'Den', '127.0.0.3'); let s = await seen(id);
  assert.deepEqual([s.power, s.input, s.inputTitle, s.steps, s.apps], ['on', 'extInput:hdmi?port=1', 'Xbox & co', true, ['YouTube', 'Jellyfin']]);
  tv.app = '<app id="837" type="appl">YouTube</app>'; s = await seen(id); assert.deepEqual([s.app, s.input], ['YouTube', null]);
  await tvs.op(id, { input: 'Jellyfin' }); await tvs.op(id, { input: 'hdmi1' }); await tvs.op(id, { volume: '-2' });
  assert.deepEqual(tv.posts, ['/launch/592369', '/launch/tvinput.hdmi1', '/keypress/VolumeDown', '/keypress/VolumeDown']);
  assert.match((await tvs.op(id, { input: 'Plex' })).msg, /isn't installed/); assert.match((await tvs.op(id, { volume: 30 })).msg, /up or down/);
  await tvs.op(id, { power: false }); assert.equal((await seen(id)).power, 'standby'); assert.equal((await tvs.op(id, { power: true })).ok, true);
  tv.locked = true; assert.match((await tvs.op(id, { volume: '+2' })).msg, /Control by mobile apps/);
  await home.setup({ op: 'tvRemove', id });
});

test('Samsung: pairs on the TV, presses buttons, and never turns a sleeping TV on by asking it to sleep', secure, async () => {
  const tv = { state: 'on', keys: [], answer: 'allow', launched: [] };
  const web = http.createServer((q, r) => {
    if (!q.url.startsWith('/api/v2/applications/')) return r.end(JSON.stringify({ device: { modelName: 'QN55', PowerState: tv.state, TokenAuthSupport: 'true' } }));
    if (!q.url.endsWith('111299001912')) { r.statusCode = 404; return r.end('{}'); }
    if (q.method === 'POST') tv.launched.push(q.url); r.end(JSON.stringify({ id: '111299001912', visible: true }));
  });
  const box = https.createServer(tls); new WebSocketServer({ server: box }).on('connection', (ws, q) => {
    const token = new URL(q.url, 'http://x').searchParams.get('token'), say = (event, data) => ws.send(JSON.stringify({ event, data }));
    say('ed.edenTV.update', {});
    if (token === '777') say('ms.channel.connect', {}); else if (token || tv.answer === 'deny') say('ms.channel.unauthorized'); else setTimeout(() => say('ms.channel.connect', { token: '777' }), 50);
    ws.on('message', (m) => { const k = JSON.parse(m).params.DataOfCmd; tv.keys.push(k); if (k === 'KEY_POWER') tv.state = tv.state === 'on' ? 'standby' : 'on'; });
  });
  samsung.PORT.http = await listen(web, '127.0.0.4'); samsung.PORT.wss = await listen(box, '127.0.0.4');
  const id = await add('samsung', 'Frame', '127.0.0.4');
  assert.match((await seen(id)).error, /Press Pair/); assert.match((await tvs.op(id, { volume: '+2' })).msg, /Press Pair/);
  tv.answer = 'deny'; assert.match((await home.setup({ op: 'tvPair', id })).msg, /said no/); tv.answer = 'allow';
  const r = await home.setup({ op: 'tvPair', id }); assert.equal(r.ok, true, r.msg); assert.equal(secrets[`tvKey:${id}`], '777');
  assert.ok(!JSON.stringify(r).includes('777'), 'the key never reaches the page');
  const s = await seen(id); assert.deepEqual([s.power, s.app, s.apps, s.steps], ['on', 'YouTube', ['YouTube'], true]);
  await tvs.op(id, { volume: '-2' }); await tvs.op(id, { input: 'hdmi2' }); await tvs.op(id, { power: true });
  assert.deepEqual(tv.keys, ['KEY_VOLDOWN', 'KEY_VOLDOWN', 'KEY_HDMI2'], 'already on: the power button stays alone');
  assert.equal((await tvs.op(id, { input: 'YouTube' })).ok, true); assert.equal(tv.launched.length, 1); assert.match((await tvs.op(id, { input: 'Jellyfin' })).msg, /isn't installed/);
  await tvs.op(id, { power: false }); await tvs.op(id, { power: false }); assert.equal(tv.state, 'standby'); assert.equal(tv.keys.filter(k => k === 'KEY_POWER').length, 1);
  // off the network, as after a while in standby: woken by its hardware address
  const port = samsung.PORT.http; samsung.PORT.http = 1; const off = await seen(id); assert.deepEqual([off.ok, off.power], [null, 'standby']);
  assert.match((await tvs.op(id, { power: true })).msg, /off, or not on the network/, 'no address noted yet');
  mem['home.tv.mac'] = { [id]: { ip: '127.0.0.4', mac: 'aa:bb:cc:dd:ee:04' } }; onWake = () => { samsung.PORT.http = port; tv.state = 'on'; };
  assert.equal((await tvs.op(id, { power: true })).ok, true); onWake = () => {};
  assert.deepEqual(woken.map(w => [w.mac, w.port, w.to]), [['aabbccddee04', 9, '255.255.255.255'], ['aabbccddee04', 9, '127.0.0.255']]);
  await home.setup({ op: 'save', patch: { tvs: cfg.home.tvs.map(t => (t.id === id ? { ...t, brand: 'lg' } : t)) } }); assert.equal(secrets[`tvKey:${id}`], undefined, 'another brand never gets the old key');
  await home.setup({ op: 'tvRemove', id }); assert.equal(mem['home.tv.mac'][id], undefined);
});

for (const door of ['secure', 'plain']) test(`LG over the ${door} door: pairs, reads, controls, and stops asking when it was forgotten`, door === 'secure' ? secure : {}, async () => {
  const tv = { state: 'Active', key: null, asked: [], prompts: 0, newest: door === 'secure' }, box = door === 'secure' ? https.createServer(tls) : http.createServer();
  new WebSocketServer({ server: box }).on('connection', (ws) => ws.on('message', (raw) => {
    const m = JSON.parse(raw), say = (type, payload, error) => ws.send(JSON.stringify({ type, id: m.id, payload, error }));
    if (m.type === 'register') {
      if (tv.newest && m.payload.manifest.signatures) return say('error', {}, '403 bad signature');
      if (m.payload['client-key'] && m.payload['client-key'] === tv.key) return say('registered', { 'client-key': tv.key });
      tv.prompts++; say('response', { pairingType: 'PROMPT', returnValue: true }); tv.key = `K${tv.prompts}`; return setTimeout(() => ws.readyState === 1 && say('registered', { 'client-key': tv.key }), 30);
    }
    const u = m.uri.replace('ssap://', ''); tv.asked.push([u, m.payload]);
    if (u === 'system/turnOff') { tv.state = 'Active Standby'; return; }
    say('response', { returnValue: true, ...{ 'com.webos.service.tvpower/power/getPowerState': { state: tv.state }, 'com.webos.applicationManager/getForegroundAppInfo': { appId: 'com.webos.app.hdmi2' }, 'com.webos.applicationManager/listLaunchPoints': { launchPoints: [{ id: 'org.jellyfin.webos', title: 'Jellyfin' }] },
      'tv/getExternalInputList': { devices: [{ id: 'HDMI_2', label: 'PS5' }, { id: 'AV_1', label: 'AV' }] }, 'audio/getVolume': { volumeStatus: { volume: 9, muteStatus: false } }, 'system/getSystemInfo': { modelName: 'OLED55' } }[u] });
  }));
  const port = await listen(box, '127.0.0.5'); Object.assign(lg.PORT, { wss: 1, ws: 1 }, door === 'secure' ? { wss: port } : { ws: port });
  const id = await add('lg', 'Oled', '127.0.0.5');
  assert.match((await seen(id)).error, /Press Pair/); assert.equal(tv.prompts, 0, 'only Pair may put a question on the TV');
  assert.equal((await home.setup({ op: 'tvPair', id })).ok, true); assert.equal(secrets[`tvKey:${id}`], 'K1');
  const s = await seen(id); assert.deepEqual([s.power, s.input, s.inputTitle, s.volume, s.apps, s.inputs.length], ['on', 'extInput:hdmi?port=2', 'PS5', 9, ['Jellyfin'], 1]);
  assert.match((await home.setup({ op: 'tvTest', id })).msg, /OLED55/); tv.asked = [];
  await tvs.op(id, { volume: '+2' }); await tvs.op(id, { input: 'Jellyfin' }); await tvs.op(id, { input: 'hdmi2' });
  const did = tv.asked.filter(([u]) => !/get|list/.test(u)); assert.deepEqual(did, [['audio/volumeUp', {}], ['audio/volumeUp', {}], ['system.launcher/launch', { id: 'org.jellyfin.webos' }], ['tv/switchInput', { inputId: 'HDMI_2' }]]);
  await tvs.op(id, { power: false }); await tvs.op(id, { power: false }); assert.equal((await seen(id)).power, 'standby'); assert.equal(tv.asked.filter(([u]) => u === 'system/turnOff').length, 1);
  tv.key = 'reset'; tv.prompts = 0; assert.match((await seen(id)).error, /forgot the Hub/); await seen(id); await seen(id); assert.equal(tv.prompts, 1);
  await home.setup({ op: 'tvRemove', id });
});

test('removing every TV leaves a working Hub, and takes the keys along', async () => {
  await home.setup({ op: 'tvRemove', id: 'living' });
  assert.deepEqual(cfg.home.tvs, []); assert.equal(secrets['sonyPsk:living'], undefined); assert.deepEqual(home.view().tvs, []);
  assert.equal((await home.op({ op: 'play', id: 'x' }, 'Panel')).ok, false);
});

test('Jellyfin: each TV finds its own screen, not another brand\'s', () => {
  const list = [{ DeviceName: 'BRAVIA 4K', SupportsRemoteControl: true }, { DeviceName: 'Samsung Smart TV', SupportsRemoteControl: true }], at = (tv) => jf._test.onTv(list, tv)?.DeviceName;
  assert.equal(at({ name: 'Bedroom', brand: 'samsung' }), 'Samsung Smart TV'); assert.equal(at({ name: 'Living room' }), 'BRAVIA 4K'); assert.equal(at({ name: 'Den', brand: 'roku' }), undefined);
});

test('Find TVs: keeps the four brands and leaves speakers, routers and PlayStations out', () => {
  const { read } = require('../src/home/tvfind')._test, x = (m, f) => read(`<root><device><friendlyName>${f}</friendlyName><manufacturer>${m}</manufacturer><modelName>M1</modelName></device></root>`, '192.168.1.9');
  assert.deepEqual(x('Samsung Electronics', 'Den &amp; TV'), { ip: '192.168.1.9', brand: 'samsung', name: 'Den & TV', model: 'M1' });
  assert.deepEqual(['LG Electronics.', 'Roku', 'Sony Corporation', 'Sony', 'Sony Interactive Entertainment Inc.', 'Sonos, Inc.', 'Netgear'].map(m => x(m, 'n')?.brand), ['lg', 'roku', 'sony', 'sony', undefined, undefined, undefined]);
});
