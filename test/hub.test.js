'use strict';
// Tests for the governance parts of the Hub: who can do what, the activity log, and the proof numbers.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const perms = require('../src/home/perms');
const audit = require('../src/home/audit');
const proof = require('../src/home/proof');

const home = { people: [{ id: 'alex', name: 'Alex' }, { id: 'sam', name: 'Sam' }], perms: {} };

test('perms: roles come from position (first person is the owner) and the shared screen', () => {
  assert.equal(perms.role(home, 'alex'), 'owner');
  assert.equal(perms.role(home, 'sam'), 'household');
  assert.equal(perms.role(home, 'hub'), 'hub');
});

test('perms: defaults are least privilege for the household and the shared screen', () => {
  assert.equal(perms.cell(home, 'sam', 'server'), 'no');
  assert.equal(perms.cell(home, 'sam', 'arm'), 'pin');
  assert.equal(perms.cell(home, 'hub', 'arm'), 'no');
  assert.equal(perms.cell(home, 'hub', 'leaving'), 'no');
  assert.equal(perms.cell(home, 'alex', 'leaving'), 'pin');
});

test('perms: settings and the owner\'s server details are locked', () => {
  assert.equal(perms.setCell(home, 'sam', 'settings', 'yes'), null);
  assert.equal(perms.setCell(home, 'alex', 'server', 'no'), null);
});

test('perms: the shared screen has no keypad, so "needs PIN" becomes "not allowed"', () => {
  const patch = perms.setCell(home, 'hub', 'snap', 'pin');
  assert.equal(patch.hub.snap, 'no');
  assert.equal(perms.cell({ ...home, perms: { hub: { snap: 'pin' } } }, 'hub', 'snap'), 'no');
});

test('perms: unknown people, actions and values are refused', () => {
  assert.equal(perms.setCell(home, 'mallory', 'lights', 'yes'), null);
  assert.equal(perms.setCell(home, 'sam', 'launch', 'yes'), null);
  assert.equal(perms.setCell(home, 'sam', 'lights', 'maybe'), null);
});

test('perms: every operation maps to an action, and harmless ones to none', () => {
  assert.equal(perms.actionOf({ op: 'light' }), 'lights');
  assert.equal(perms.actionOf({ op: 'scene', id: 'leaving' }), 'leaving');
  assert.equal(perms.actionOf({ op: 'scene', id: 'movie' }), 'scenes');
  assert.equal(perms.actionOf({ op: 'arm' }), 'arm');
  assert.equal(perms.actionOf({ op: 'view' }), null);
});

test('perms: grid has one row per action and one column per person plus the screen', () => {
  const g = perms.grid(home);
  assert.equal(g.cols.length, 3);
  assert.equal(g.rows.length, perms.ACTIONS.length);
});

test('audit: records blocked actions and never stores addresses', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-audit-'));
  audit.init(dir);
  audit.record({ who: 'sam', whoName: 'Sam', from: 'Phone', action: 'Disarm', on: 'Front door 192.168.1.40', result: 'blocked' });
  audit.record({ who: 'hub', from: 'Hub', action: 'Lights', on: 'Living room', result: 'done' });
  const rows = audit.read();
  assert.equal(rows.length, 2);
  assert.equal(rows[1].result, 'blocked');
  assert.ok(!rows[1].on.includes('192.168'), 'IP addresses are blanked');
  assert.equal(audit.read({ result: 'blocked' }).length, 1);
  const csv = audit.csv();
  assert.match(csv.split('\r\n')[0], /^time,who,from,device,action,on,result,note$/);
});

test('audit: rows older than 90 days are trimmed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-audit-'));
  const old = { t: Date.now() - 91 * 864e5, who: 'x', action: 'old', result: 'done' };
  fs.writeFileSync(path.join(dir, 'hub-activity.jsonl'), `${JSON.stringify(old)}\n`);
  audit.init(dir);
  assert.equal(audit.read().length, 0);
});

test('proof: counts uptime and runs, and the summary has numbers only', () => {
  const mem = {}; const store = { get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; } };
  proof.init({ store, devices: () => [{ id: 'hue', name: 'Hue bridge', check: 'light list', up: true }, { id: 'tv1', name: 'Living room TV', check: 'power', up: false }] });
  proof.tick(); proof.tick();
  proof.run('scene:bedtime'); proof.run('timerDone'); proof.run('not-a-run');
  const v = proof.view({ 'scene:bedtime': 5 });
  const runs = Object.fromEntries(v.runs.map(r => [r.id, r]));
  assert.equal(runs['scene:bedtime'].n, 1);
  assert.equal(runs['scene:bedtime'].total, 5, 'uses the owner\'s minutes');
  const devs = Object.fromEntries(v.devices.map(d => [d.id, d]));
  assert.equal(devs.hue.up, 100);
  assert.equal(devs.tv1.up, 0);
  assert.ok(!/Hue|Living|TV/.test(v.summary), 'summary leaves out device and room names');
});

test('proof: minutes per item are clamped to 0..120', () => {
  const m = proof.minutesFor({ 'scene:bedtime': 999, 'scene:movie': -3 });
  assert.equal(m['scene:bedtime'], 120);
  assert.equal(m['scene:movie'], 0);
});

test('look: any burrow-ui skin, and an old or unknown choice still gives a real one', () => {
  const { LOOKS, lookOf } = require('../src/home/look');
  assert.ok(LOOKS.includes('classic') && LOOKS.includes('glass'));
  assert.equal(lookOf('midnight'), 'midnight');
  assert.equal(lookOf('clear'), 'glass');
  assert.equal(lookOf('toString'), 'classic');
  assert.equal(lookOf(undefined), 'classic');
});

test('the pages load burrow-ui from where npm puts it', () => {
  for (const page of ['hub/hub.html', 'settings/settings.html']) {
    const file = path.join(__dirname, '../src', page);
    for (const [, src] of fs.readFileSync(file, 'utf8').matchAll(/(?:href|src)="([^"]+)"/g)) assert.ok(fs.existsSync(path.join(path.dirname(file), src)), `${page}: ${src}`);
  }
});
