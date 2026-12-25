'use strict';
// The look: no old shapes in the app's own files, and an update keeps what someone chose.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
globalThis.setInterval = () => 0; // the Hub's pollers would keep the test running
const { createConfig, plainCipher } = require('burrow-core');
const check = require('burrow-ui/check.js');
const DEFAULTS = require('../src/defaults');
const { FRESH } = require('../src/home/look');
const home = require('../src/home');

test('no old shapes, and no part burrow-ui does not have', () => {
  const src = path.join(__dirname, '../src'), texts = {};
  for (const f of fs.readdirSync(src, { recursive: true })) if (/\.(css|js|html)$/.test(f)) texts[f.replaceAll('\\', '/')] = fs.readFileSync(path.join(src, f), 'utf8');
  assert.deepEqual(check.files(texts, fs.readFileSync(require.resolve('burrow-ui/burrow-ui.css'), 'utf8')), []);
});

test('no real computer is named in the app', () => {
  const src = path.join(__dirname, '../src'), name = new RegExp('home' + 'base', 'i'); // in two parts, so it is not here either
  assert.deepEqual(fs.readdirSync(src, { recursive: true }).filter(f => name.test(f) || (fs.statSync(path.join(src, f)).isFile() && name.test(fs.readFileSync(path.join(src, f), 'latin1')))), []);
});

const start = (saved) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-look-'));
  if (saved) fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(saved));
  const config = createConfig({ dir, cipher: plainCipher, allowPlain: true, defaults: DEFAULTS }); config.init();
  if (!saved) config.save({ home: FRESH });
  home.init({ config, store: { get: (k, d) => d, set() {}, log() {} }, notify: {}, latest: {}, toHub() {}, say() {} });
  return home.setupView().home;
};

test('an update keeps the look, the colour and the pull someone chose', async () => {
  const h = start({ home: { look: 'sunrise', colour: '#ff4fd8', magnetic: true, wave: false, ripple: true } });
  assert.deepEqual([h.look, h.colour, h.magnetic, h.wave], ['sunrise', '#ff4fd8', true, false]);
  assert.deepEqual([home.view().look, home.view().colour, home.view().calm], ['sunrise', '#ff4fd8', false]); // and the TV wears it too
  await home.setup({ op: 'save', patch: { calm: true, colour: 'red' } });
  assert.deepEqual([home.view().calm, home.view().colour], [true, '#ff4fd8']);
  await home.setup({ op: 'save', patch: { colour: '' } });
  assert.equal(home.view().colour, '');
});

test('settings from before there were looks keep the look and the pull they had', () => {
  const h = start({ home: { enabled: false } });
  assert.deepEqual([h.look, h.magnetic], ['classic', true]);
});

test('a fresh start opens in Burrow, with the pull off', () => {
  const h = start();
  assert.deepEqual([h.look, h.magnetic, h.calm], ['burrow', false, false]);
});
