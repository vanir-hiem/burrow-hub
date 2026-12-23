'use strict';
// Moving and resizing the Hub's panels: nothing overlaps or gets lost, and only a layout that fits is saved.
const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.setInterval = () => 0; // the Hub's pollers would keep the test running
const L = require('../src/hub/layout');
const home = require('../src/home');
const { createConfig, plainCipher } = require('burrow-core');
const U = L.USUAL;

test('moving: panels slide along, same sizes swap', () => {
  let r = L.move(U, 'cal', 0, 14, 'list');
  assert.deepEqual([r.cal, r.rooms, r.list], [[0, 14, 24, 18], [0, 0, 6, 11], [3, 11, 10, 14]]);
  r = L.move(U, 'rooms', 18, 4, 'screens');
  assert.deepEqual([r.rooms, r.screens], [U.screens, U.rooms]);
  r = L.move(U, 'server', 6, 15, 'list');
  assert.deepEqual([r.server, r.list], [[7, 15, 10, 18], [0, 15, 7, 18]]);
});

test('resizing: neighbours give way to their smallest size, and follow back', () => {
  const r = L.pull(U, 'cams', 0, 2);
  assert.deepEqual([r.cams[0], r.rooms], [5, [0, 4, 5, 15]]);
  assert.deepEqual(L.pull(L.pull(U, 'cal', 3, 7), 'cal', 3, 4), U);
  assert.equal(L.pull(U, 'rooms', 2, 5).cams[0], 5);
});

test('taking a panel off and putting it back restores the layout', () => {
  for (const id in U) assert.deepEqual(L.show(L.hide(U, id), id, U[id]), U, id);
});

test('thousands of random changes never overlap, leave the screen or lose a panel', () => {
  let s = 7, l = L.copy(U), did = 0; const rnd = (k) => (s = (s * 16807) % 2147483647) % k, ids = Object.keys(U);
  for (let i = 0; i < 20000; i++) {
    const id = ids[rnd(ids.length)], k = rnd(10), n = Object.keys(l).length; let v = null, want = n;
    if (!l[id]) { v = L.show(l, id); want = n + 1; }
    else if (k < 5) v = L.move(l, id, rnd(24), rnd(18), Object.keys(l)[rnd(n)]);
    else if (k < 9) v = L.pull(l, id, rnd(4), rnd(25));
    else if (n > 3) { v = L.hide(l, id); want = n - 1; }
    if (v) { assert.ok(L.ok(v) && Object.keys(v).length === want, JSON.stringify([id, k, l, v])); did++; l = v; }
    if (i % 500 === 0) l = L.copy(U);
  }
  assert.ok(did > 5000);
});

test('unpack: only a layout that fits', () => {
  const good = L.pack(U);
  assert.deepEqual(L.unpack(good), { lay: U, was: {} });
  const bad = (id, p) => good.map(x => (x.id === id ? { ...x, ...p } : x));
  for (const x of [null, 'x', {}, [], good.map(p => ({ ...p, off: true })), bad('rooms', { at: [0, 0, 6, 11] }), bad('cal', { at: [0, 0, 24, 2] }), bad('cal', { at: [0, 0, 30, 4] }), bad('cal', { at: ['0', 0, 24, 4] }), bad('cal', { at: null })]) assert.equal(L.unpack(x), null, JSON.stringify(x));
  const r = L.unpack([...good.slice(0, 7), { id: 'constructor', at: [0, 0, 1, 1] }]);
  assert.ok(!r.lay.buddy && !Object.hasOwn(r.lay, 'constructor'));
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
