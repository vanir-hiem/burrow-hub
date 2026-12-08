// 0.25.0 Hub Proof (approved Hub proof + governance mock-up v1): the Hub on the real devices. Once a minute it notes
// that the app is running and whether each set-up device answered its read-only check (Hue light list, TV power
// status, PS4 on the LAN, Blink sign-in). Every automation and scene run is counted; minutes saved use the owner's
// own minutes per item. Copy summary is numbers only: no names, rooms, devices or addresses.
let store = null, devices = () => [];
const KEY = 'home.proof';
const day = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayStart = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
// what gets counted, with the default minutes each run saves (the owner changes these on the card)
const RUNS = [
  { id: 'patioSun', name: 'Patio light follows the sun', kind: 'automation', mins: 1 },
  { id: 'lightsFollow', name: 'Lights follow the movie', kind: 'automation', mins: 1 },
  { id: 'leftOn', name: 'Anything left on at 1 AM?', kind: 'automation', mins: 3 },
  { id: 'ps4Nudge', name: 'PS4 bedtime nudge', kind: 'automation', mins: 1 },
  { id: 'timerDone', name: 'Timer done', kind: 'automation', mins: 1 },
  { id: 'welcome', name: 'Welcome home recap', kind: 'automation', mins: 2 },
  { id: 'scene:bedtime', name: 'Bedtime scene', kind: 'scene', mins: 3 },
  { id: 'scene:movie', name: 'Movie night scene', kind: 'scene', mins: 2 },
  { id: 'scene:raid', name: 'Raid night scene', kind: 'scene', mins: 1 },
  { id: 'scene:leaving', name: 'Leaving scene', kind: 'scene', mins: 3 },
  { id: 'scene:arriving', name: 'Arriving lights', kind: 'scene', mins: 1 }
];
function S() { const p = store.get(KEY, null); if (p && p.start) return p; const n = { start: Date.now(), days: {}, lastFail: {}, names: {}, check: null }; store.set(KEY, n); return n; }
function save(p) { store.set(KEY, p); }
function init(c) { store = c.store; devices = c.devices; S(); }

// once a minute
function tick() {
  const p = S(), k = day(), d = p.days[k] = p.days[k] || { app: 0, dev: {}, runs: {} };
  d.app = (d.app || 0) + 1;
  for (const x of devices()) {
    const c = d.dev[x.id] = d.dev[x.id] || [0, 0]; c[1]++; if (x.up) c[0]++; else p.lastFail[x.id] = Date.now();
    p.names[x.id] = { name: x.name, check: x.check };
  }
  const keys = Object.keys(p.days).sort(); while (keys.length > 120) delete p.days[keys.shift()];
  save(p);
}
function run(id) { if (!RUNS.some(r => r.id === id)) return; const p = S(), k = day(), d = p.days[k] = p.days[k] || { app: 0, dev: {}, runs: {} }; d.runs[id] = (d.runs[id] || 0) + 1; save(p); }

function minutesFor(cfgMins) { return Object.fromEntries(RUNS.map(r => [r.id, Number.isFinite(+cfgMins?.[r.id]) ? Math.max(0, Math.min(120, Math.round(+cfgMins[r.id]))) : r.mins])); }
// minutes in day k the app could have been running in this run (start of run or day, to now or end of day)
function possible(k, start, now = Date.now()) { const a = Math.max(dayStart(k), start), b = Math.min(dayStart(k) + 864e5, now); return Math.max(0, Math.round((b - a) / 60e3)); }
const pct = (a, b) => (b > 0 ? Math.min(100, Math.round((a / b) * 1000) / 10) : null);

function view(cfgMins, roles = 3, logged = 0) {
  const p = S(), now = Date.now(), mins = minutesFor(cfgMins);
  const keys = []; for (let t = dayStart(day(p.start)); t <= now; t += 864e5) keys.push(day(t + 3600e3)); // + 1 h survives DST days
  const days = keys.map(k => { const d = p.days[k] || { app: 0, dev: {}, runs: {} }, poss = possible(k, p.start, now);
    return { day: k, up: pct(Math.min(d.app, poss), poss), runs: Object.values(d.runs).reduce((a, b) => a + b, 0) }; });
  const appMins = keys.reduce((a, k) => a + Math.min(p.days[k]?.app || 0, possible(k, p.start, now)), 0), possMins = keys.reduce((a, k) => a + possible(k, p.start, now), 0);
  const ndays = Math.max(1, possMins / 1440);
  const devIds = [...new Set(keys.flatMap(k => Object.keys(p.days[k]?.dev || {})))];
  const devs = [{ id: 'app', name: 'Burrow Buddy app', check: 'running on this PC', up: pct(appMins, possMins), lastFail: null },
    ...devIds.map(id => { let u = 0, n = 0; for (const k of keys) { const c = p.days[k]?.dev?.[id]; if (c) { u += c[0]; n += c[1]; } }
      return { id, name: p.names[id]?.name || id, check: p.names[id]?.check || '', up: pct(u, n), lastFail: p.lastFail[id] || null }; })];
  const runs = RUNS.map(r => { const n = keys.reduce((a, k) => a + (p.days[k]?.runs?.[r.id] || 0), 0); return { ...r, n, mins: mins[r.id], total: n * mins[r.id] }; });
  const totalRuns = runs.reduce((a, r) => a + r.n, 0), saved = runs.reduce((a, r) => a + r.total, 0);
  const out = { ok: true, start: p.start, days, devices: devs, runs, check: p.check,
    stats: { daysRun: Math.round(ndays * 10) / 10, uptime: pct(appMins, possMins), kinds: runs.filter(r => r.n).length, runsPerDay: Math.round((totalRuns / ndays) * 10) / 10, minsPerDay: Math.round(saved / ndays), devices: devIds.length } };
  out.summary = summary(out, roles, logged);
  return out;
}
function summary(v, roles, logged) {
  const s = v.stats, d = Math.max(1, Math.round(s.daysRun));
  return [`Smart home hub, ${d} day${d === 1 ? '' : 's'} on real hardware`,
    s.uptime == null ? '• uptime still counting (first minute)' : `• ${s.uptime}% uptime (the app plus ${s.devices} device${s.devices === 1 ? '' : 's'} checked every minute)`,
    `• ${s.kinds} automation${s.kinds === 1 ? '' : 's'} and scenes in use, ${s.runsPerDay} runs a day`,
    `• about ${s.minsPerDay} minutes saved a day (estimates)`,
    `• ${roles} roles with per-action permissions; ${logged} actions logged`].join('\n');
}
function csv(cfgMins) {
  const v = view(cfgMins), p = S(), mins = minutesFor(cfgMins);
  const head = ['day', 'app uptime %', 'devices up %', 'runs', 'minutes saved (est.)'];
  const rows = v.days.map(d => { const x = p.days[d.day] || { dev: {}, runs: {} }; let u = 0, n = 0; for (const c of Object.values(x.dev || {})) { u += c[0]; n += c[1]; }
    const saved = Object.entries(x.runs || {}).reduce((a, [k, c]) => a + c * (mins[k] || 0), 0);
    return [d.day, d.up ?? '', pct(u, n) ?? '', d.runs, saved].join(','); });
  return [head.join(','), ...rows].join('\r\n') + '\r\n';
}
function setCheck(items) { const p = S(); p.check = { at: Date.now(), items }; save(p); }
function reset() { store.set(KEY, { start: Date.now(), days: {}, lastFail: {}, names: S().names || {}, check: S().check }); }
module.exports = { init, tick, run, view, csv, setCheck, reset, RUNS, minutesFor, _test: { possible, day } };
