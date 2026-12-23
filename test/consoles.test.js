'use strict';
// The game consoles, against stand-ins that answer the way each one does. Nothing leaves this PC.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto'), dgram = require('node:dgram'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), Module = require('node:module');
const { execFileSync } = require('node:child_process');
globalThis.setInterval = ((real) => (f, ms) => (ms > 5000 ? 0 : real(f, ms)))(globalThis.setInterval); // no minute-by-minute asking here
const opened = [], load = Module._load; Module._load = function (id, ...a) { return id === 'electron' ? { shell: { openExternal: async (u) => { opened.push(u); } } } : load.call(this, id, ...a); };

const home = require('../src/home'), consoles = require('../src/home/consoles'), playstation = require('../src/home/playstation'), xbox = require('../src/home/xbox');
const { keysFor, shared, plain, readHello, text, u16, u32, timing } = xbox._test;
Object.assign(timing, { answer: 250, talk: 800, wakeStep: 100, wakeTries: 5 }); playstation._test.timing.rest = 50;
const { PendingDevice } = require('playactor/dist/device/pending'), { OauthCredentialRequester } = require('playactor/dist/credentials/oauth/requester'), { RemotePlayRegistration } = require('playactor/dist/remoteplay/registration');
const asked = []; let link = { standby: async () => {}, close: async () => {} };
PendingDevice.prototype.wake = async () => { asked.push('wake'); };
PendingDevice.prototype.openConnection = async (o) => { asked.push(o); return link; };

const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge(a?.[k] || {}, v) : v; return o; };
let cfg = { home: { people: [{ id: 'a', name: 'A', color: '#e0a35a', ip: '' }], tvs: [], ps4: { ip: '127.0.0.41', room: 'Living room' }, hue: { ip: '' }, rooms: ['Living room', 'Bedroom'], cameraRooms: {}, lightRooms: {}, dismissed: [], auto: {}, scenes: {}, weather: { place: null } } };
const secrets = { ps4Cred: '{"old":"pairing"}' }, mem = {};
home.init({ config: { get: () => cfg, save: (p) => { cfg = merge(cfg, p); }, secret: (k) => secrets[k] || '', setSecrets: (p) => { for (const [k, v] of Object.entries(p)) { if (v == null) delete secrets[k]; else secrets[k] = v; } } },
  store: { get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; }, log() {} }, notify: {}, latest: {}, toHub() {}, skin: () => 'classic', say() {} });
const look = async (id) => { await consoles.refresh(); return consoles.view().find(c => c.id === id); };
const add = async (type, name, ip) => { const r = await home.setup({ op: 'consoleAdd', type, name, ip, room: 'Bedroom' }); assert.equal(r.ok, true, r.msg); return cfg.home.consoles.at(-1).id; };
const socks = [], bind = (ip, port, onMsg) => new Promise(r => { const s = dgram.createSocket('udp4'); socks.push(s); s.on('message', (m, from) => onMsg(m, (b) => s.send(b, from.port, from.address), from.port)); s.bind(port, ip, () => r(s.address().port)); });
test.after(() => { for (const s of socks) s.close(); });
const sony = (state) => (m, reply) => { if (state.on !== null && String(m).includes(`version:${state.version}\n`)) reply(`HTTP/1.1 ${state.on ? '200 Ok' : '620 Server Standby'}\nhost-name:Mine\nsystem-version:09000000\n${state.game ? `running-app-name:${state.game}\n` : ''}`); };
const ps4 = { on: true, version: '00020020', game: 'Bloodborne' }, ps5 = { on: true, version: '00030010' };
test.before(async () => { playstation._test.PORT.ps4 = await bind('127.0.0.41', 0, sony(ps4)); playstation._test.PORT.ps5 = await bind('127.0.0.42', 0, sony(ps5)); });

test('a PS4 saved before there was a list keeps its pairing, its room and its play time', async () => {
  mem['home.console.time'] = { day: '2000-01-01', mins: { ps4: 500 } };
  assert.deepEqual((({ id, name, room, power, game, can, mins }) => [id, name, room, power, game, can, mins])(await look('ps4')), ['ps4', 'PS4', 'Living room', 'on', 'Bloodborne', true, 0]);
  await consoles.refresh(true); await consoles.refresh(true); assert.equal(consoles.view()[0].mins, 2);
  assert.deepEqual(home.view().rooms[0].consoles, [{ name: 'PS4', power: 'on', game: 'Bloodborne' }]);
  assert.ok(!('ip' in home.view().consoles[0]) && !('pairing' in home.view().consoles[0]), 'the Hub screen gets no addresses');
  assert.match((await consoles.op('ps4', { wake: true })).msg, /already on/);
  assert.equal((await consoles.op('ps4', { rest: true })).ok, true); assert.deepEqual(asked.splice(0), [{}]);
  assert.deepEqual([(await home.setup({})).consoles.length, home.setupView().maxConsoles], [1, 6], 'the settings page opens');
  ps4.on = false; assert.equal((await look('ps4')).power, 'rest'); await consoles.op('ps4', { wake: true }); assert.deepEqual(asked.splice(0), ['wake']); ps4.on = true;
});

test('adding checks the kind, the name, the address and the room for one more', async () => {
  for (const [a, re] of [[{ type: 'wii' }, /which console/], [{ type: 'constructor' }, /which console/], [{ type: 'ps5' }, /name/], [{ type: 'ps5', name: 'P', ip: '192.168.1' }, /address/], [{ type: 'ps5', name: 'P', ip: '127.0.0.41' }, /already/]]) { const r = await home.setup({ op: 'consoleAdd', ...a }); assert.equal(r.ok, false); assert.match(r.msg, re); }
  const s = await add('switch', 'Handheld', '127.0.0.51'), s2 = await add('switch2', 'New one', '999.0.0.1');
  assert.deepEqual(cfg.home.consoles.map(c => c.id), ['ps4', s, s2], 'the old PS4 comes along');
  assert.equal((await look(s)).power, 'wifi'); assert.equal((await look(s2)).power, 'away');
  assert.match((await consoles.op(s, { rest: true })).msg, /Nintendo/);
  await home.setup({ op: 'save', patch: { consoles: [{ id: s2, name: 'Renamed', room: 'Bedroom', ip: '999.0.0.2', type: 'ps4' }, { id: 'zzz', name: 'Nobody' }] } });
  assert.deepEqual(cfg.home.consoles.map(c => [c.name, c.type]), [['PS4', 'ps4'], ['Handheld', 'switch'], ['Renamed', 'switch2']], 'by id, and the kind stays');
  for (const n of [1, 2, 3]) await add('switch', `S${n}`, `999.0.1.${n}`);
  assert.match((await home.setup({ op: 'consoleAdd', type: 'ps5', name: 'P', ip: '127.0.0.42' })).msg, /room for 6/);
  for (const c of cfg.home.consoles.slice(1)) await home.setup({ op: 'consoleRemove', id: c.id });
  assert.equal(cfg.home.consoles.length, 1);
});

test('a PS5 is paired with Sony\'s page and the code, then wakes and rests', async () => {
  const id = await add('ps5', 'PS5', '127.0.0.42'), pairing = () => consoles.view().find(c => c.id === id).pairing?.step;
  OauthCredentialRequester.prototype.performOauth = async function () { const u = new URL(await this.strategy.performLogin('https://sony.test/login')); if (u.searchParams.get('code') === 'old') throw new Error('expired'); return 'ACCOUNT'; };
  let took; RemotePlayRegistration.prototype.register = async (dev, o) => { took = [dev.address.address, o]; if (o.pin !== '12345678') throw new Error('403'); return { 'PS5-RegistKey': '6465616462656566' }; };
  assert.match((await consoles.op(id, { rest: true })).msg, /Pair PS5/);
  ps5.on = false; assert.match((await home.setup({ op: 'consolePair', id })).msg, /Turn PS5 on/); ps5.on = true;
  const page = 'https://remoteplay.dl.playstation.net/remoteplay/redirect?code=', pair = async () => { const r = await home.setup({ op: 'consolePair', id }); assert.equal(r.ok, true, r.msg); assert.equal(opened.pop(), 'https://sony.test/login'); };
  await pair();
  for (const bad of ['', 'hello', 'https://elsewhere.test/remoteplay/redirect?code=1', page]) assert.match((await home.setup({ op: 'consoleAddress', id, address: bad })).msg, /whole address/);
  assert.match((await home.setup({ op: 'consoleAddress', id, address: `${page}old` })).msg, /try again/); assert.equal(pairing(), 'failed');
  await pair(); assert.equal((await home.setup({ op: 'consoleAddress', id, address: `${page}new` })).ok, true); assert.equal(pairing(), 'pin');
  assert.match((await home.setup({ op: 'consolePin', id, pin: '123' })).msg, /8 numbers/);
  assert.match((await home.setup({ op: 'consolePin', id, pin: '87654321' })).msg, /didn't take it/); assert.equal(pairing(), 'pin', 'another try is possible');
  const r = await home.setup({ op: 'consolePin', id, pin: '1234 5678' }); assert.equal(r.ok, true, r.msg); assert.deepEqual(took, ['127.0.0.42', { accountId: 'ACCOUNT', pin: '12345678' }]);
  assert.equal(JSON.parse(secrets[`consoleAuth:${id}`])['user-credential'], '3735928559');
  asked.length = 0; link.standby = () => new Promise(() => {}); // a PS5 may never say goodbye
  assert.equal((await consoles.op(id, { rest: true })).ok, true); assert.deepEqual(asked.splice(0), [{ intent: 0 }]); link.standby = async () => {};
  ps5.on = null; assert.match((await consoles.op(id, { wake: true })).msg, /isn't answering/); ps5.on = true;
  await home.setup({ op: 'consoleRemove', id }); assert.ok(!(`consoleAuth:${id}` in secrets), 'its pairing goes with it');
});

// Recorded talks from the xbox-smartglass-core-node tests (MIT, Jim Kroon), made with this known key.
const REC = { key: '82bba514e6d19521114940bd65121af234c53654a8e67add7710b3725db44f7730ed8e3da7015a09fe0f08e9bef3853c0506327eb77c9951769d923d863a2f5e',
  on: 'dd020013000000104644303031313232333346464545363600',
  off: 'd00d00130000075a0000000000000002a0390000000000000000a6e1b4f3c46fd9d2d143d7c439fc563ffad9851617aac61e8b851df5136fb8233f10be19832ddff2dd046328ad1db509940b90e095c815fcf539d71999dc7cc0',
  ack: 'd00d0010000000010000001f00000000800110000000000000005973a54dc160ee0ae4fa582a3b21469c2ec5f3daad08fe45e88166198515a25d9b5b390591fa39517935331ca62a05be',
  status: 'd00d0070000000050000001f00000000a01e00000000000000007d8ab5980deb9277956b7081e7658a9b7105f7b7763d158e967192f3a4797dedd341008a1e13d187c72fd57511b8fe88345786f02be4b373e4f56c347f21e52cdf158762277cf500869a4009a62fb3b602e050c5c1af645dc6e867afc1452e6ffc6ea0526a64c68117657b4ea9f02ea8dea2fce146d2c677bc66ca5948b3bd882b122444c516ebdabc8bb26dfbc9bf02',
  hello: 'dd0102440002000000020001000758626f784f6e6500002444453330354435342d373542342d343331422d414442322d45423642394535343630313400000000000207308202033081eca003020102020101300d06092a864886f70d01010b0500300f310d300b06035504030c0452757374301e170d3137303933303135323534325a170d3138303933303135323534325a30163114301206035504030c0b46464646464646464646463059301306072a8648ce3d020106082a8648ce3d030107034200041815d5382df79bd792a8d8342fbc717eacef6a258f779279e5463573e06bf84c6a88fac904870bf3a26f856e65f483195c4323eef47a048f23a031da6bd0929da32f302d300b0603551d0f04040302030830130603551d25040c300a06082b0601050507030230090603551d2304023000300d06092a864886f70d01010b050003820101000358f27cfcf7b5e6957aaf8182c637a0d77be65476859bc794c9cfd96630df690705d8a809345d2deca92fb38bf98fd0c32e334b58cb784f104f1f37fa861aefd1976aa35f358bab8e4a5b85360dbc49d2bdb82a59ca955791af6161b76f38b78f2d429e0a697d938dec14cf8d204affda862c4ef5a0ec18b108a85bdd109da776773fff1f5ad46f4d58eec8ea55a4ed973e6b1bb0341ce487cd79c955afd284f38af19e90b4088d6e0e1b98f220eadb4148057518f79ae58dd7dc05cb601f1fe8771b4c65d2c346e653715809fe02f14fc87a32056d61ce622b0f4c0ff88b43b429995af94745bd29d30a38f38a47718ae031f9b5ae3493618b5e3b124c440e' };
test('Xbox messages match recorded ones byte for byte', () => {
  const k = keysFor(Buffer.from(REC.key, 'hex')), id = 'FD00112233FFEE66';
  assert.equal(plain(0xdd02, text(id)).toString('hex'), REC.on);
  assert.equal(k.message(0xa039, 1882, 0, 2, text(id)).toString('hex'), REC.off);
  assert.equal(k.message(0x8001, 1, 31, 0, Buffer.concat([u32(0), u32(1), u32(1), u32(0)])).toString('hex'), REC.ack);
  const s = k.read(Buffer.from(REC.status, 'hex')); assert.deepEqual([s.type, s.seq, s.body.readUInt16BE(19 + s.body.readUInt16BE(16))], [0x1e, 5, 1]);
  const bent = Buffer.from(REC.off, 'hex'); bent[30] ^= 1; assert.throws(() => k.read(bent), /signature/);
  const h = readHello(Buffer.from(REC.hello, 'hex'), '1.2.3.4'); assert.deepEqual([h.name, h.liveId, h.open], ['XboxOne', 'FFFFFFFFFFF', false]);
});

// a stand-in Xbox with its own certificate, made here and thrown away
let box = null; try { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'xbox-')), k = path.join(d, 'k.pem'), c = path.join(d, 'c.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=FD00AA11BB22CC33', '-keyout', k, '-out', c], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1', MSYS2_ARG_CONV_EXCL: '*' } });
  box = { key: crypto.createPrivateKey(fs.readFileSync(k)), cert: new crypto.X509Certificate(fs.readFileSync(c)).raw }; fs.rmSync(d, { recursive: true }); } catch {}
function xboxAt(s) { // s: { on, open, titles, turnedOff, wakes }
  const keys = {}; let seq = 1; // a key for each caller
  return (m, reply, who) => { const type = m.readUInt16BE(0);
    if (type === 0xdd02) { if (m.includes('FD00AA11BB22CC33') && ++s.wakes >= 2) s.on = true; return; }
    if (!s.on) return;
    if (type === 0xdd00) return reply(plain(0xdd01, Buffer.concat([u32(s.open ? 4 : 0), u16(1), text('Den Xbox'), text('DE305D54'), u32(0), u16(box.cert.length), box.cert])));
    if (type === 0xcc00) {
      const ecdh = crypto.createECDH('prime256v1'); ecdh.setPrivateKey(Buffer.from(box.key.export({ format: 'jwk' }).d, 'base64url'));
      const k = keys[who] = keysFor(shared(Buffer.concat([Buffer.from([4]), m.subarray(26, 90)]), ecdh)); assert.equal(k.open(m, 106, m.subarray(90, 106)).readUInt32BE(14), 1);
      const iv = crypto.randomBytes(16), head = Buffer.concat([u16(0xcc01), u16(16), u16(8), u16(2), iv]);
      return reply(k.sealed(head, Buffer.concat([u16(0), u16(0), u32(31)]), iv)); }
    const k = keys[who], x = k.read(m); s.heard.push(x.type);
    if (x.type === 3) { const t = Buffer.concat([u32(1), Buffer.alloc(34), text('App')]); reply(k.message(0xa01e, seq++, 31, 0, Buffer.concat([u32(0), u32(10), u32(0), u32(1), text('en-US'), u16(s.titles), ...Array(s.titles).fill(t)]))); }
    if (x.type === 0x39) { assert.ok(x.body.includes('FD00AA11BB22CC33')); s.turnedOff = true; s.on = false; reply(k.message(0x8001, seq++, 31, 0, Buffer.concat([u32(x.seq), u32(1), u32(x.seq), u32(0)]))); } };
}
test('an Xbox turns on and off, and says what to change when it won\'t', { skip: !box && 'needs openssl' }, async () => {
  const s = { on: false, open: true, titles: 1, wakes: 0, heard: [] }; xbox._test.PORT.xbox = await bind('127.0.0.43', 0, xboxAt(s));
  const id = await add('xbox', 'Xbox', '127.0.0.43');
  assert.match((await consoles.op(id, { wake: true })).msg, /by hand once/);
  s.on = true; assert.equal((await look(id)).power, 'on'); assert.equal(secrets[`consoleAuth:${id}`], 'FD00AA11BB22CC33');
  await new Promise(r => setTimeout(r, 50)); assert.ok(s.heard.includes(1), 'the status was acknowledged'); assert.ok(s.heard.includes(0x2a), 'and the talk was ended');
  s.titles = 0; assert.equal((await look(id)).power, 'rest', 'answers, with nothing on its screen'); s.titles = 1;
  assert.equal((await consoles.op(id, { rest: true })).ok, true); assert.equal(s.turnedOff, true); assert.equal((await look(id)).power, 'off');
  assert.equal((await consoles.op(id, { wake: true })).ok, true); assert.equal((await look(id)).power, 'on');
  s.open = false; const shut = await look(id); assert.deepEqual([shut.power, shut.locked], ['on', true]); assert.match((await consoles.op(id, { rest: true })).msg, /Allow connections/);
  s.open = true;
});

test('a slow old answer never replaces a newer one', async () => {
  const real = playstation.status; let late; playstation.status = () => new Promise(r => { late = r; }); const first = consoles.refresh();
  playstation.status = async () => ({ ok: true, power: 'on' }); await consoles.refresh(); late({ ok: false, power: 'off' }); await first; playstation.status = real;
  assert.equal(consoles.view().find(c => c.id === 'ps4').power, 'on');
});

test('Bedtime rests every console that is on, and removing the last one keeps it gone', async () => {
  asked.length = 0; await look('ps4'); await consoles.restAll('Attic'); assert.equal(asked.length, 0);
  for (const id of ['movie', 'bedtime', 'leaving']) { await home.SCENES[id].run(); assert.deepEqual(asked.splice(0), [{}], `${id} asked the PS4 to rest`); }
  for (const c of [...cfg.home.consoles]) await home.setup({ op: 'consoleRemove', id: c.id });
  assert.deepEqual([consoles.view(), cfg.home.ps4.ip, 'ps4Cred' in secrets], [[], '127.0.0.41', false], 'the old setting no longer counts');
});
