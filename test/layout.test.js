'use strict';
// The Hub's panels: an old layout still loads, and only a layout that fits is saved.
const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.setInterval = () => 0; // the Hub's pollers would keep the test running
const L = require('../src/hub/layout');
const home = require('../src/home');
const { createConfig, plainCipher } = require('burrow-core');
const U = L.USUAL;

// the rules themselves are tested in burrow-ui; this is the Hub's own layout, and what 0.11.0 saved
const SAVED = [{ id: 'cal', at: [0, 0, 24, 4] }, { id: 'rooms', at: [0, 4, 6, 15] }, { id: 'cams', at: [6, 4, 18, 15] }, { id: 'screens', at: [18, 4, 24, 15] },
  { id: 'server', at: [0, 15, 3, 18] }, { id: 'list', at: [3, 15, 13, 18] }, { id: 'chores', at: [13, 15, 24, 18] }, { id: 'buddy', at: [17, 15, 24, 18], off: true }];
test('a layout saved by 0.11.0 loads unchanged, hidden panel and all', () => {
  assert.ok(L.ok(U)); assert.deepEqual(Object.keys(L.NAMES), Object.keys(U));
  const p = L.unpack(SAVED);
  assert.deepEqual([p.lay.list, p.lay.chores, p.lay.buddy, p.was], [[3, 15, 13, 18], [13, 15, 24, 18], undefined, { buddy: [17, 15, 24, 18] }]);
  assert.deepEqual(L.pack(p.lay, p.was), SAVED);
  assert.equal(L.unpack(SAVED.map(x => (x.id === 'cal' ? { ...x, at: [0, 0, 30, 4] } : x))), null);
});

test('the Hub saves a layout, a hidden panel stays hidden, and the owner can stop the screen from arranging', async () => {
  const dir = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'hub-layout-'));
  const config = createConfig({ dir, cipher: plainCipher, allowPlain: true, defaults: { home: { people: [{ id: 'a', name: 'A', color: '#e0a35a', ip: '' }, { id: 'b', name: 'B', color: '#5fcf5f', ip: '' }], tvs: [], ps4: { ip: '' }, hue: { ip: '' }, rooms: [], weather: {}, dismissed: [] } } });
  config.init();
  home.init({ config, store: { get: (k, d) => d, set() {}, log() {} }, notify: {}, latest: {}, toHub() {}, skin: () => 'classic', say() {} });
  const v = () => { const x = home.view(); return { arrange: x.arrange, p: L.unpack(x.panels) }; };
  assert.deepEqual(v(), { arrange: true, p: null }); // nothing saved: the usual layout
  assert.equal((await home.op({ op: 'layout', panels: L.pack(U) }, 'Hub')).ok, true);
  const less = L.hide(U, 'buddy');
  assert.equal((await home.op({ op: 'layout', panels: L.pack(less, { buddy: U.buddy }) }, 'Hub')).ok, true);
  assert.deepEqual(v().p, { lay: less, was: { buddy: U.buddy } });
  config.init(); // as after a restart
  assert.deepEqual(v().p.lay, less);
  assert.equal((await home.op({ op: 'layout', panels: [{ id: 'cal', at: [0, 0, 99, 99] }] }, 'Hub')).ok, false);
  assert.deepEqual(v().p.lay, less);
  assert.equal((await home.op({ op: 'layout', panels: L.pack(U) }, 'Phone', { col: 'b' })).ok, false); // only the Hub screen arranges
  assert.equal((await home.op({ op: 'layout', panels: L.pack(U) }, 'Hub')).ok, true);
  assert.equal(v().p, null); // the usual layout isn't stored
  config.save({ home: { perms: { hub: { layout: 'no' } } } });
  assert.equal(v().arrange, false);
  assert.equal((await home.op({ op: 'layout', panels: L.pack(less) }, 'Hub')).blocked, true);
});
