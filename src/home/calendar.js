// Google Calendar for the Hub, read-only: each person pastes their calendar's "Secret address in iCal format"
// (Google Calendar › Settings › the calendar › Integrate calendar). No Google sign-in. The addresses are secrets
// ('calUrl:<person>'), since anyone with one can read that calendar.
// Handles all-day events, time zones, repeating events (daily/weekly/monthly/yearly, BYDAY, COUNT, UNTIL),
// skipped dates and moved single repeats.

// ---------- time zones ----------
const WIN_TZ = { 'Central Standard Time': 'America/Chicago', 'Eastern Standard Time': 'America/New_York', 'Mountain Standard Time': 'America/Denver', 'Pacific Standard Time': 'America/Los_Angeles', 'GMT Standard Time': 'Europe/London', 'UTC': 'UTC' };
const fmts = new Map();
function tzOffset(t, tz) { // ms to add to UTC to get wall time in tz
  let f = fmts.get(tz);
  if (!f) { try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch { f = null; } fmts.set(tz, f); }
  if (!f) return -new Date(t).getTimezoneOffset() * 60e3;
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
}
function wallToUtc(w, tz) { // w = { y, m (0-11), d, h, mi, s }
  const guess = Date.UTC(w.y, w.m, w.d, w.h, w.mi, w.s);
  if (!tz) return new Date(w.y, w.m, w.d, w.h, w.mi, w.s).getTime(); // floating: this PC's time
  let t = guess - tzOffset(guess, tz); t = guess - tzOffset(t, tz); return t;
}
function utcToWall(t, tz) { const d = new Date(t + (tz ? tzOffset(t, tz) : -new Date(t).getTimezoneOffset() * 60e3)); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() }; }

// ---------- parsing ----------
function unfold(text) { return String(text).replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n'); }
function prop(line) {
  const i = line.indexOf(':'); if (i < 0) return null;
  const [name, ...params] = line.slice(0, i).split(';'); const p = {};
  for (const x of params) { const j = x.indexOf('='); if (j > 0) p[x.slice(0, j).toUpperCase()] = x.slice(j + 1).replace(/^"|"$/g, ''); }
  return { name: name.toUpperCase(), params: p, value: line.slice(i + 1) };
}
const unescape = (s) => String(s).replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
function parseDate(v, params, calTz) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(String(v).trim()); if (!m) return null;
  const w = { y: +m[1], m: +m[2] - 1, d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0) };
  const allDay = params.VALUE === 'DATE' || !m[4];
  const tz = m[7] ? 'UTC' : allDay ? null : (WIN_TZ[params.TZID] || params.TZID || calTz || null);
  return { t: wallToUtc(w, tz), w, tz, allDay };
}
function parse(text) {
  const lines = unfold(text), events = []; let ev = null, calTz = null, depth = 0;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { ev = { exdates: [] }; continue; }
    if (line === 'END:VEVENT') { if (ev?.start) events.push(ev); ev = null; continue; }
    if (/^BEGIN:VALARM/.test(line)) { depth++; continue; } if (/^END:VALARM/.test(line)) { depth--; continue; }
    const p = prop(line); if (!p) continue;
    if (!ev) { if (p.name === 'X-WR-TIMEZONE') calTz = p.value.trim(); continue; }
    if (depth) continue;
    switch (p.name) {
      case 'SUMMARY': ev.title = unescape(p.value); break;
      case 'LOCATION': ev.where = unescape(p.value); break;
      case 'UID': ev.uid = p.value.trim(); break;
      case 'STATUS': ev.cancelled = /CANCELLED/i.test(p.value); break;
      case 'DTSTART': ev.start = parseDate(p.value, p.params, calTz); break;
      case 'DTEND': ev.end = parseDate(p.value, p.params, calTz); break;
      case 'DURATION': ev.dur = duration(p.value); break;
      case 'RRULE': ev.rrule = Object.fromEntries(p.value.split(';').map(x => x.split('=')).filter(x => x.length === 2).map(([k, v]) => [k.toUpperCase(), v])); break;
      case 'EXDATE': for (const v of p.value.split(',')) { const d = parseDate(v, p.params, calTz); if (d) ev.exdates.push(d.t); } break;
      case 'RECURRENCE-ID': ev.recurrenceId = parseDate(p.value, p.params, calTz); break;
    }
  }
  return events;
}
function duration(v) { const m = /^(-)?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(v).trim()); if (!m) return 0; return (m[1] ? -1 : 1) * ((+m[2] || 0) * 7 * 864e5 + (+m[3] || 0) * 864e5 + (+m[4] || 0) * 3600e3 + (+m[5] || 0) * 60e3 + (+m[6] || 0) * 1e3); }

// ---------- repeats ----------
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const dim = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
function nthWeekday(y, m, wd, n) { // n = 1..5 or -1..-5
  if (n > 0) { const first = new Date(Date.UTC(y, m, 1)).getUTCDay(); const d = 1 + ((wd - first + 7) % 7) + (n - 1) * 7; return d <= dim(y, m) ? d : null; }
  const last = dim(y, m), lw = new Date(Date.UTC(y, m, last)).getUTCDay(); const d = last - ((lw - wd + 7) % 7) + (n + 1) * 7; return d >= 1 ? d : null;
}
function expand(ev, from, to) {
  const len = ev.end ? ev.end.t - ev.start.t : ev.dur || (ev.start.allDay ? 864e5 : 0);
  const out = [], push = (t) => { if (!ev.exdates.includes(t) && t + Math.max(len, 1) > from && t < to) out.push({ start: t, end: t + len }); };
  const r = ev.rrule; if (!r) { push(ev.start.t); return out; }
  const tz = ev.start.allDay ? null : ev.start.tz, w0 = ev.start.w, freq = r.FREQ, iv = Math.max(1, +r.INTERVAL || 1);
  const until = r.UNTIL ? parseDate(r.UNTIL, {}, tz)?.t ?? Infinity : Infinity, count = r.COUNT ? +r.COUNT : Infinity;
  const byday = (r.BYDAY || '').split(',').filter(Boolean).map(x => { const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x); return m ? { n: m[1] ? +m[1] : 0, wd: DAYS.indexOf(m[2]) } : null; }).filter(Boolean);
  const bymd = (r.BYMONTHDAY || '').split(',').filter(Boolean).map(Number);
  const at = (y, m, d) => wallToUtc({ y, m, d, h: w0.h, mi: w0.mi, s: w0.s }, tz);
  let n = 0;
  const take = (t) => { if (t < ev.start.t) return true; if (t > until || n >= count) return false; n++; push(t); return t < to; };
  for (let k = 0; k < 2000; k++) {
    let cands = [];
    if (freq === 'DAILY') { const d = new Date(Date.UTC(w0.y, w0.m, w0.d + k * iv)); cands = [[d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]]; }
    else if (freq === 'WEEKLY') {
      const s = new Date(Date.UTC(w0.y, w0.m, w0.d + k * 7 * iv)), mon = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate() - ((s.getUTCDay() + 6) % 7)));
      const days = byday.length ? byday.map(b => b.wd) : [new Date(Date.UTC(w0.y, w0.m, w0.d)).getUTCDay()];
      cands = days.map(wd => new Date(Date.UTC(mon.getUTCFullYear(), mon.getUTCMonth(), mon.getUTCDate() + ((wd + 6) % 7)))).sort((a, b) => a - b).map(d => [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]);
    } else if (freq === 'MONTHLY') {
      const y = w0.y + Math.floor((w0.m + k * iv) / 12), m = (w0.m + k * iv) % 12;
      if (byday.length) cands = byday.flatMap(b => b.n ? [nthWeekday(y, m, b.wd, b.n)] : Array.from({ length: 5 }, (_, i) => nthWeekday(y, m, b.wd, i + 1))).filter(Boolean).sort((a, b) => a - b).map(d => [y, m, d]);
      else cands = (bymd.length ? bymd : [w0.d]).map(d => (d < 0 ? dim(y, m) + d + 1 : d)).filter(d => d >= 1 && d <= dim(y, m)).map(d => [y, m, d]);
    } else if (freq === 'YEARLY') { const y = w0.y + k * iv; if (w0.d <= dim(y, w0.m)) cands = [[y, w0.m, w0.d]]; }
    else { push(ev.start.t); return out; }
    for (const [y, m, d] of cands) if (!take(at(y, m, d))) return out;
    if (at(...cands[0] || [w0.y, w0.m, w0.d]) > to) return out;
  }
  return out;
}
// all occurrences between from and to, with moved/cancelled single repeats applied
function occurrences(events, from, to) {
  const moved = new Map(); for (const e of events) if (e.recurrenceId && e.uid) moved.set(`${e.uid}|${e.recurrenceId.t}`, e);
  const out = [];
  for (const e of events) {
    if (e.recurrenceId) { if (!e.cancelled) for (const o of expand({ ...e, rrule: null }, from, to)) out.push({ ...o, title: e.title, where: e.where, allDay: e.start.allDay, uid: e.uid }); continue; }
    if (e.cancelled) continue;
    for (const o of expand(e, from, to)) { if (e.uid && moved.has(`${e.uid}|${o.start}`)) continue; out.push({ ...o, title: e.title || '(busy)', where: e.where || null, allDay: e.start.allDay, uid: e.uid }); }
  }
  return out.sort((a, b) => a.start - b.start);
}

// ---------- fetching ----------
const cache = new Map(); // person -> { at, events, error }
async function load(person, url) {
  url = String(url || '').replace(/^webcal:/i, 'https:');
  if (!/^https:\/\//i.test(url)) return { error: 'The calendar address should start with https://', events: [] };
  const c = cache.get(person); if (c && Date.now() - c.at < 10 * 60e3) return c;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(r.status === 404 ? 'Google says that address doesn\'t exist any more. Paste it again.' : `Calendar said ${r.status}`);
    const text = await r.text(); if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('That address isn\'t a calendar (use the "Secret address in iCal format").');
    const v = { at: Date.now(), events: parse(text), error: null }; cache.set(person, v); return v;
  } catch (e) { const v = { at: Date.now() - 8 * 60e3, events: c?.events || [], error: e.message }; cache.set(person, v); return v; }
}
// people: [{ id, name, url }] → today's and tomorrow's events with who: id, or 'both' when both calendars have it
async function days(people, now = Date.now()) {
  const d = new Date(now), start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), end = start + 2 * 864e5 + 3600e3;
  const all = [], errors = [];
  for (const p of people) { if (!p.url) continue; const v = await load(p.id, p.url); if (v.error) errors.push(`${p.name}: ${v.error}`); for (const o of occurrences(v.events, start, end)) all.push({ ...o, who: p.id }); }
  const merged = [];
  for (const e of all) {
    const same = merged.find(x => x.start === e.start && ((x.uid && x.uid === e.uid) || x.title.toLowerCase() === e.title.toLowerCase()));
    if (same) { if (same.who !== e.who) same.who = 'both'; continue; }
    merged.push({ ...e });
  }
  for (const e of merged) if (/\b(us|both|together|date night)\b/i.test(e.title)) e.who = 'both';
  return { start, events: merged.map(({ uid, ...e }) => e), errors };
}
function clear(person) { if (person) cache.delete(person); else cache.clear(); }
module.exports = { days, clear, _test: { parse, occurrences, expand, tzOffset, wallToUtc, utcToWall, nthWeekday, duration } };
