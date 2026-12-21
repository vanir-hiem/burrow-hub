'use strict';
// Share what's on: only the channel name, show title, times and a picture are posted, never anything from the server,
// and every post or failure lands in the activity log.
const test = require('node:test');
const assert = require('node:assert/strict');
const onair = require('../src/home/onair');
const { pick, card, plain } = onair._test;

const SECRET = 'jf-key-123', BASE = 'http://media.local:8096';
function setup(over = {}) {
  const cfg = { jellyfin: { base: BASE }, home: { onair: { enabled: true, channel: 'retro tv', repo: 'someone/site', branch: 'now-playing', frame: false, ...over } } };
  const secrets = { jellyfin: SECRET, onairGithub: 'gh-token' }, logs = [];
  onair.init({ config: { get: () => cfg, secret: (k) => secrets[k] }, log: (...a) => logs.push(a) });
  Object.assign(onair._test.state, { id: null, at: 0, title: null, error: null, tryAt: 0, live: null });
  return { logs };
}
function fakeFetch(calls, { fail } = {}) {
  return async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method || 'GET', body: opts.body });
    const ok = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j), arrayBuffer: async () => new ArrayBuffer(0) });
    if (url.startsWith(BASE + '/Users')) return ok([{ Id: 'u1', Policy: { IsAdministrator: true } }]);
    if (url.startsWith(BASE + '/LiveTv/Channels')) return ok({ Items: [{ Id: 'chan-guid', Name: 'Retro TV 24/7', CurrentProgram: { Id: 'prog-guid', Name: 'Some <b>Show</b>', EpisodeTitle: 'Pilot', StartDate: '2026-01-01T10:00:00Z', EndDate: '2026-01-01T10:30:00Z' } }] });
    if (url.startsWith(BASE)) return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
    if (fail) return { ok: false, status: 403, json: async () => ({}) };
    if (url.includes('/git/refs/heads/')) return { ok: false, status: 422, json: async () => ({}) };
    return ok({ sha: 'sha' + calls.length });
  };
}

test('onair: picks the channel by exact name first, then by part of it', () => {
  const items = [{ Name: 'Retro TV 24/7' }, { Name: 'Retro TV' }];
  assert.equal(pick(items, 'retro tv').Name, 'Retro TV');
  assert.equal(pick(items, '24/7').Name, 'Retro TV 24/7');
  assert.equal(pick(items, ''), null);
});

test('onair: the card is plain text and carries no Jellyfin ids', () => {
  const c = card({ Id: 'chan-guid', Name: 'Ch' }, { Id: 'prog-guid', Name: 'A <script>\n', StartDate: 's' });
  assert.equal(c.title, 'A script');
  assert.ok(!JSON.stringify(c).includes('guid'));
  assert.equal(plain('x'.repeat(500)).length, 120);
});

test('onair: posts one fresh commit with only now.json, and never the server address or key', async () => {
  const { logs } = setup(), calls = [], real = global.fetch; global.fetch = fakeFetch(calls);
  try {
    const r = await onair.tick();
    assert.equal(r.ok, true);
    const gh = calls.filter(c => c.url.startsWith('https://api.github.com'));
    for (const c of gh) { assert.ok(!String(c.body).includes(SECRET)); assert.ok(!String(c.body).includes('media.local')); assert.ok(!String(c.body).includes('guid')); }
    const commit = gh.find(c => c.url.endsWith('/git/commits')); assert.deepEqual(JSON.parse(commit.body).parents, []);
    const tree = JSON.parse(gh.find(c => c.url.endsWith('/git/trees')).body).tree; assert.deepEqual(tree.map(t => t.path), ['now.json']);
    assert.ok(gh.some(c => c.url.endsWith('/git/refs') && c.method === 'POST'), 'creates the branch when it is missing');
    assert.deepEqual(logs.map(l => [l[0], l[1], l[2]]), [['Website now playing', 'Some b Show /b', 'done']]);
    assert.equal(await onair.tick(), null, 'same show, no picture due: nothing posted');
  } finally { global.fetch = real; }
});

test('onair: a refused token is reported in words and logged once', async () => {
  const { logs } = setup(), calls = [], real = global.fetch; global.fetch = fakeFetch(calls, { fail: true });
  try {
    const r = await onair.tick(true);
    assert.equal(r.ok, false); assert.match(r.msg, /token/);
    assert.equal(logs.length, 1); assert.equal(logs[0][2], 'failed');
  } finally { global.fetch = real; }
});

test('onair: off by default and does nothing until turned on', async () => {
  setup({ enabled: false }); const calls = [], real = global.fetch; global.fetch = fakeFetch(calls);
  try { assert.equal(await onair.tick(), null); assert.equal(calls.length, 0); } finally { global.fetch = real; }
  assert.equal(require('../src/defaults').home.onair.enabled, false);
});
