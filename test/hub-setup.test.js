'use strict';
// Settings › Hub: picking a town really saves it, failures are reported as failures, and Blink codes can be sent again.
const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.setInterval = () => 0; // the Hub's pollers would keep the test running

const reply = (status, body = {}, headers = {}) => new Response(status === 204 ? null : typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
let blinkReply = () => reply(500), sent = [];
globalThis.fetch = async (url, o = {}) => {
  url = String(url);
  if (url.includes('geocoding-api')) {
    const q = new URL(url).searchParams.get('name');
    return reply(200, q === 'Dallas' ? { results: [{ name: 'Dallas', admin1: 'Texas', country_code: 'US', latitude: 32.78, longitude: -96.8 }, { name: 'Dallas', admin1: 'Oregon', country_code: 'US', latitude: 44.9, longitude: -123.3 }] } : {});
  }
  if (url.includes('/oauth/v2/authorize')) return reply(200, '');
  if (url.endsWith('/oauth/v2/signin') && o.method !== 'POST') return reply(200, '<script id="oauth-args">{"csrf-token":"tok"}</script>');
  if (url.includes('api.oauth.blink.com')) { sent.push({ url, body: String(o.body || ''), headers: o.headers }); return blinkReply(url, o); }
  throw new Error('offline');
};

const home = require('../src/home');
const calendar = require('../src/home/calendar');
const gone = [];
const merge = (a, b) => { const out = { ...a }; for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge(a?.[k] || {}, v) : v; return out; };
let cfg = { home: { enabled: false, people: [{ id: 'a', name: 'A', color: '#e0a35a', ip: '' }], tvs: [], ps4: { ip: '' }, hue: { ip: '' }, rooms: ['Living room'], cameraRooms: {}, weather: { place: null, units: 'f', alerts: true } } };
const secrets = {}, mem = {}, latest = {}, notify = {};
let pushes = 0;
home.init({
  config: { get: () => cfg, save: (p) => { cfg = merge(cfg, p); }, secret: (k) => secrets[k] || '', setSecrets: (p) => { for (const [k, v] of Object.entries(p)) { if (v == null) delete secrets[k]; else secrets[k] = v; } } },
  store: { get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; }, log: () => {} }, notify, latest, toHub: () => { pushes++; }, skin: () => 'classic', say: () => {}, onPersonRemoved: (id) => gone.push(id),
});
const settle = () => new Promise(r => setTimeout(r, 250));

test('weather: the town you pick is saved, even though the search box is empty by then', async () => {
  assert.equal((await home.setup({ op: 'place', q: 'Dallas, TX' })).places.length, 2);
  const r = await home.setup({ op: 'place', q: undefined, pick: 1 });
  assert.equal(r.ok, true);
  assert.equal(cfg.home.weather.place.name, 'Dallas, Oregon, US');
});
test('weather: picking something that was never found says so', async () => {
  assert.equal((await home.setup({ op: 'place', pick: 9 })).ok, false);
});
test('a saved setting reaches the Hub screen straight away', async () => {
  await settle(); const before = pushes;
  await home.setup({ op: 'save', patch: { view: 'everything' } }); await settle();
  assert.ok(pushes > before);
});

const SIGNIN = { op: 'blinkSignIn', email: 'me@example.com', password: 'x' };
test('blink: a refused sign-in is reported as a failure', async () => {
  blinkReply = () => reply(401, { error_cause: 'invalid_user_credentials' });
  const r = await home.setup(SIGNIN);
  assert.equal(r.ok, false); assert.match(r.msg, /email and password/);
});
test('blink: says where the code went, waits its turn, then sends again, and can switch to email', async () => {
  blinkReply = () => reply(412, { tsv_state: 'whatsapp', phone: '+15551234567', tsv_methods: ['whatsapp', 'email'], next_time_in_secs: 30 });
  let r = await home.setup(SIGNIN);
  assert.equal(r.ok, true); assert.match(r.msg, /WhatsApp/); assert.equal(r.blink.code.to, '•••67'); assert.deepEqual(r.blink.code.methods, ['whatsapp', 'email']);
  sent = []; r = await home.setup({ op: 'blinkResend' });
  assert.equal(r.ok, false); assert.equal(sent.length, 0, 'asking too soon never reaches Blink'); assert.match(r.msg, /seconds/);
  blinkReply = () => reply(200, { tsv_state: 'email', email: 'someone@example.com', next_time_in_secs: 0 });
  r = await home.setup({ op: 'blinkResend', method: 'email' });
  assert.equal(r.ok, true, 'another way does not wait for the first one'); assert.equal(r.blink.code.how, 'email');
});
test('blink: going back forgets the waiting code but stays the same phone to Blink', async () => {
  const hw = JSON.parse(secrets.blinkAuth).hw; assert.match(hw, /^[0-9A-F-]{36}$/);
  const r = await home.setup({ op: 'blinkCancel' });
  assert.equal(r.blink.need2fa, false); assert.equal(r.blink.code, null);
  blinkReply = () => reply(412, { tsv_state: 'sms', phone: '5551230000', tsv_methods: ['sms', 'email'], next_time_in_secs: 0 });
  await home.setup(SIGNIN); assert.equal(JSON.parse(secrets.blinkAuth).hw, hw);
  sent = []; blinkReply = () => reply(412, { tsv_state: 'sms', phone: '5551230000', next_time_in_secs: 0 });
  assert.equal((await home.setup({ op: 'blinkResend' })).ok, true);
  assert.ok(sent[0].url.endsWith('/2fa/resend')); assert.match(sent[0].body, /tsv_method=sms/);
  sent = []; blinkReply = () => reply(200, { tsv_state: 'email', email: 'someone@example.com', next_time_in_secs: 0 });
  const e = await home.setup({ op: 'blinkResend', method: 'email' });
  assert.equal(e.ok, true); assert.ok(sent[0].url.endsWith('/2fa/select')); assert.equal(sent[0].headers['CSRF-Token'], 'tok'); assert.equal(e.blink.code.to, 's•••@example.com');
  assert.equal((await home.setup({ op: 'blinkResend', method: 'pigeon' })).ok, false);
});
test('blink: a wrong code keeps the code box, and too many tries says to wait', async () => {
  blinkReply = () => reply(401, { error_cause: 'invalid_otp' });
  let r = await home.setup({ op: 'blink2fa', code: '000000' });
  assert.equal(r.ok, false); assert.equal(r.blink.need2fa, true);
  blinkReply = () => reply(429, { error_cause: '2fa_rate_limit_exceeded', next_time_in_secs: 600 });
  r = await home.setup({ op: 'blinkResend' });
  assert.equal(r.ok, false); assert.match(r.msg, /10 minutes/);
});

// ---------- people and calendars ----------
const ics = (title, h, extra = '') => { const d = new Date(), p = (n) => String(n).padStart(2, '0'), day = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`; return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${extra}BEGIN:VEVENT\r\nUID:${title}\r\nSUMMARY:${title}\r\nDTSTART:${day}T${p(h)}0000\r\nDTEND:${day}T${p(h + 1)}0000\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`; };
const feeds = {}, blocked = globalThis.fetch;
globalThis.fetch = async (url, o) => { const f = feeds[String(url)]; return f ? (typeof f === 'number' ? reply(f) : reply(200, f)) : blocked(url, o); };
const events = () => home.view().calendar.events.map(e => [e.title, e.who]);

test('calendars: a link saved before calendars had their own list keeps working, for the same person', async () => {
  cfg.home.people = [{ id: 'a', name: 'A', color: '#e0a35a', ip: '' }, { id: 'b', name: 'B', color: '#5fcf5f', ip: '' }, { id: 'c', name: 'C', color: '#4dd0c4', ip: '' }];
  feeds['https://cal.test/b.ics'] = ics('Dentist', 10); feeds['https://cal.test/c.ics'] = ics('Gym', 12); secrets['calUrl:b'] = 'https://cal.test/b.ics'; secrets['calUrl:c'] = 'webcal://cal.test/c.ics';
  assert.deepEqual(home.setupView().calendars.map(c => [c.id, c.who]), [['b', 'b'], ['c', 'c']]);
});
test('people: removing someone from the middle leaves everyone else their own calendar, name and rights', async () => {
  mem['home.chores'] = [{ id: 'x', text: 'Bins', who: 'b', repeat: 'daily' }]; mem['home.presence.mac'] = { b: { mac: '1' }, c: { mac: '2' } };
  assert.equal((await home.setup({ op: 'personRemove', id: 'a' })).ok, false, 'the first person runs the Hub');
  const r = await home.setup({ op: 'personRemove', id: 'b' });
  assert.equal(r.ok, true); assert.deepEqual(gone, ['b']);
  assert.deepEqual(cfg.home.people.map(p => p.id), ['a', 'c']); assert.deepEqual(r.calendars.map(c => [c.id, c.who]), [['c', 'c']]);
  assert.equal(secrets['calUrl:b'], undefined); assert.ok(secrets['calUrl:c']);
  assert.deepEqual(events(), [['Gym', 'c']]); assert.equal(mem['home.chores'][0].who, null); assert.deepEqual(mem['home.presence.mac'], { c: { mac: '2' } });
});
test('people: an old page saving its list cannot bring someone back, and a new person never gets an old id', async () => {
  await home.setup({ op: 'save', patch: { people: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'B' }, { id: 'c', name: 'Cy' }] } });
  assert.deepEqual(cfg.home.people.map(p => p.name), ['Ann', 'Cy']);
  assert.equal((await home.setup({ op: 'personAdd', name: '  ' })).ok, false);
  await home.setup({ op: 'personAdd', name: 'Bo' }); const bo = cfg.home.people[2];
  assert.ok(!['a', 'b', 'c'].includes(bo.id)); assert.equal(new Set(cfg.home.people.map(p => p.color)).size, 3);
  for (let i = 0; i < 9; i++) await home.setup({ op: 'personAdd', name: `P${i}` });
  assert.equal(cfg.home.people.length, 6);
});
test('calendars: shared and personal ones are added, moved and removed, and the link never leaves the engine', async () => {
  feeds['https://cal.test/s.ics'] = ics('Dinner', 18, 'X-WR-CALNAME:Family\r\n');
  let r = await home.setup({ op: 'calAdd', url: 'webcal://cal.test/s.ics', who: 'both' });
  assert.equal(r.ok, true); assert.equal(r.msg, 'Family added.'); assert.deepEqual(events(), [['Gym', 'c'], ['Dinner', 'both']]);
  assert.ok(!JSON.stringify(r).includes('cal.test')); assert.ok(!JSON.stringify(cfg).includes('cal.test'));
  assert.equal((await home.setup({ op: 'calAdd', url: 'https://cal.test/s.ics', who: 'a' })).ok, false, 'the same calendar twice');
  assert.equal((await home.setup({ op: 'calAdd', url: 'https://cal.test/s.ics', who: 'b' })).ok, false, 'someone who left');
  const id = r.calendars.find(c => c.name === 'Family').id;
  await home.setup({ op: 'calSet', id, who: 'a' }); assert.deepEqual(events()[1], ['Dinner', 'a']);
  await home.setup({ op: 'calRemove', id }); assert.deepEqual(events(), [['Gym', 'c']]); assert.equal(secrets[`calUrl:${id}`], undefined);
});
test('calendars: a link that does not work is not saved, and says what to copy instead', async () => {
  const before = JSON.stringify([cfg, secrets]);
  feeds['https://calendar.google.com/calendar/embed'] = '<html>'; feeds['https://p1-caldav.icloud.com/published/2/x'] = 404; feeds['https://calendar.proton.me/x'] = 400;
  for (const [url, msg] of [['https://calendar.google.com/calendar/embed', /Secret address/], ['webcal://p1-caldav.icloud.com/published/2/x', /Public Calendar/], ['https://calendar.proton.me/x', /Share with anyone/], ['https://nowhere.test/x', /reach/], ['notes', /https/], ['', /Paste/]]) {
    const r = await home.setup({ op: 'calAdd', url, who: 'both' }); assert.equal(r.ok, false); assert.match(r.msg, msg);
  }
  assert.equal(JSON.stringify([cfg, secrets]), before);
  assert.equal(calendar.tidy('https://outlook.live.com/owa/calendar/1/2/calendar.html'), 'https://outlook.live.com/owa/calendar/1/2/calendar.ics');
});

// What the server tile says: only what was looked at is good.
const seen = (services, problems = []) => { latest.services = services; notify.getProblems = () => problems; const h = home.view('a').health; delete notify.getProblems; delete latest.services; return h; };
const up = { id: 'x', name: 'Films', state: 'up' }, down = { id: 'y', name: 'Music', state: 'down' }, dark = { id: 'z', name: 'Boot tasks', state: 'unknown' };
test('server health: nothing checked yet is never "all good"', () => {
  for (const s of [undefined, [], [dark], { list: [dark] }]) { const h = seen(s); assert.equal(h.ok, false); assert.equal(h.known, false); assert.equal(h.count, 0); }
});
test('server health: what could not be checked is counted and named, and something down comes first', () => {
  let h = seen([up, dark]); assert.deepEqual([h.ok, h.known, h.count, h.unchecked, h.unsure], [false, true, 0, 1, ['Boot tasks: not checked']]);
  h = seen([up, dark, down]); assert.deepEqual([h.ok, h.count, h.unchecked, h.down], [false, 1, 1, ['Music']]);
  h = seen([up]); assert.deepEqual([h.ok, h.known, h.count, h.unchecked], [true, true, 0, 0]);
  h = seen([up, down], [{ key: 'svc:y', title: 'Music is down' }, { key: 'disk', title: 'The disk is full' }]); assert.deepEqual([h.count, h.down, h.problems], [2, ['Music'], ['The disk is full']], 'one service is one thing');
});
test('server health: without "Server details" the numbers are right and nothing is named', () => {
  latest.services = [up, dark, down, { ...down, id: 'w', name: 'Books' }]; const h = home.view('hub').health; delete latest.services;
  assert.equal(h.count, 2); assert.equal(h.unchecked, 1); assert.deepEqual([h.down, h.problems, h.unsure], [[], ['2 things on the server need a look'], ['1 thing not checked']]); assert.doesNotMatch(JSON.stringify(h), /Music|Boot tasks|Books/);
});
