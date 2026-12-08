// 0.25.0 Hub Activity (approved Hub proof + governance mock-up v1): every Hub action, blocked ones too, with who did
// it, where from and what happened. Kept 90 days in hub-activity.jsonl on this PC. Never camera images, PINs or
// IP addresses: only the short words the Activity card shows.
const fs = require('fs');
const path = require('path');
const KEEP_DAYS = 90;
let file = null, lastTrim = 0;
const s = (v, n = 80) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '…').trim().slice(0, n);

function init(dir) { file = path.join(dir, 'hub-activity.jsonl'); trim(); }
// e: { who: person id | 'hub' | 'auto', whoName, from: 'Panel' | 'Hub' | 'Phone' | 'Buddy' | 'Automation', device?, action, on?, result: 'done' | 'blocked' | 'failed' | 'asked', note? }
function record(e) {
  if (!file) return;
  const row = { t: Date.now(), who: s(e.who, 20), whoName: s(e.whoName, 24), from: s(e.from, 20), device: s(e.device, 40), action: s(e.action, 40), on: s(e.on, 80), result: s(e.result, 10) || 'done', note: s(e.note, 120) };
  try { fs.appendFileSync(file, JSON.stringify(row) + '\n'); } catch {}
  if (Date.now() - lastTrim > 6 * 3600e3) trim();
}
function read({ since = 0, limit = 500, who = null, result = null } = {}) {
  if (!file) return [];
  let rows = [];
  try { rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
  rows = rows.filter(r => r.t >= since && (!who || r.who === who) && (!result || r.result === result));
  return rows.reverse().slice(0, limit);
}
function trim() {
  lastTrim = Date.now(); if (!file) return;
  const cut = Date.now() - KEEP_DAYS * 864e5;
  try {
    if (!fs.existsSync(file)) return;
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean), keep = lines.filter(l => { try { return JSON.parse(l).t >= cut; } catch { return false; } });
    if (keep.length !== lines.length) fs.writeFileSync(file, keep.join('\n') + (keep.length ? '\n' : ''));
  } catch {}
}
const q = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
function csv(rows = read({ limit: 100000 })) {
  const head = ['time', 'who', 'from', 'device', 'action', 'on', 'result', 'note'];
  return [head.join(','), ...rows.map(r => [new Date(r.t).toISOString(), r.whoName || r.who, r.from, r.device, r.action, r.on, r.result, r.note].map(q).join(','))].join('\r\n') + '\r\n';
}
module.exports = { init, record, read, csv, trim, KEEP_DAYS };
