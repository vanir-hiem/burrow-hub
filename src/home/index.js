// Burrow Hub: the smart home screen for the TV above the desk (approved Hub mock-up v4, 2026-12-05).
// Rooms (Hue lights + what's in each room), Blink cameras, the TVs, the game consoles, Jellyfin, weather and
// warnings, both calendars (plus the clan's events), who's home, a shared list, chores and timers, scenes and a
// few automations. Everything here is fed by this PC; the Hub window, the panel's Settings › Hub and the phone's
// Hub tab all read view() and send op().
const hue = require('./hue');
const screens = require('./tvs');
const consoles = require('./consoles');
const blink = require('./blink');
const cams = require('./cams'); // every camera brand as one list
const { ring, reolink, nest } = { ring: cams.ALL.Ring, reolink: cams.ALL.Reolink, nest: cams.ALL.Nest };
const tvfind = require('./tvfind');
const weather = require('./weather');
const calendar = require('./calendar');
const presence = require('./presence');
const jf = require('./jellyfin');
const perms = require('./perms'); // 0.25.0 who can do what
const audit = require('./audit'); // 0.25.0 Activity

let ctx = null; // { config, store, notify, latest, toHub(topic, v), say(msg) }
const H = () => ctx.config.get().home;
const rid = () => Math.random().toString(36).slice(2, 10);
const clean = (s, n = 80) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const day = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
let cal = { events: [], errors: [], start: 0 }, recap = null, bedtimeAt = 0, lastScene = null, picks = null, nowTv = {}, follow = {};
const roomOf = (name) => { const n = String(name || '').toLowerCase(); return H().rooms.find(r => n.includes(r.toLowerCase())) || null; };

// ---------- view ----------
function lightsIn(room) { return hue.view().lights.filter(l => (l.room && l.room.toLowerCase() === room.toLowerCase()) || (!l.room && roomOf(l.name) === room) || H().lightRooms?.[l.id] === room); }
function camRoom(c) { return H().cameraRooms?.[c.id] || roomOf(c.name); }
const { LOOKS, BACKS, COLOURS, lookOf } = require('./look');
const Layout = require('../hub/layout');
function view(col = 'hub') {
  const h = H(), b = cams.view(), tvs = screens.view(), play = consoles.view(), w = weather.view(), pres = presence.view();
  const people = h.people.map(x => ({ id: x.id, name: x.name, color: x.color, home: pres[x.id]?.home ?? null, since: pres[x.id]?.since || null, tracked: !!pres[x.id]?.tracked }));
  const rooms = h.rooms.map(r => ({ name: r, lights: lightsIn(r).map(l => ({ id: l.id, name: l.name, on: l.on, bri: l.bri, color: !!l.color, xy: l.xy, mirek: l.mirek })),
    tvs: h.tvs.filter(t => t.room === r).map(t => ({ id: t.id, name: t.name, brand: screens.NAMES[screens.brandOf(t)], power: t.ip ? (tvs.find(x => x.id === t.id)?.power || 'unknown') : 'setup' })), consoles: play.filter(c => c.room === r).map(c => ({ name: c.name, power: c.power, game: c.game })),
    cameras: b.cameras.filter(c => camRoom(c) === r).map(c => ({ id: c.id, name: c.name, armed: c.armed, enabled: c.enabled, lastMotion: c.lastMotion })),
    bridge: h.hue.ip && r === (h.hue.room || 'Living room'), pc: r === (h.pcRoom || 'Living room'), scene: roomScene(r) }));
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  return {
    enabled: !!h.enabled, at: Date.now(), view: h.view || 'household', look: lookOf(h.look), glassBack: h.glassBack, glassClear: !!h.glassClear, colour: h.colour ?? '', calm: !!h.calm, care: h.care !== false, night: nightNow(), nightAt: h.nightAt || '00:30', bedtimeAt, scene: lastScene,
    panels: h.panels || null, arrange: perms.cell(h, 'hub', 'layout') === 'yes', people, rooms,
    weather: w.ok ? { now: w.now, today: w.today, tomorrow: w.tomorrow, hours: w.hours.filter((_, i) => i % 2 === 0).slice(0, 4), coming: w.coming, place: w.place } : { error: w.error, place: w.place },
    alerts: (w.alerts || []).filter(a => !(H().dismissed || []).includes(a.id)),
    calendar: { start: cal.start, events: [...cal.events, ...clanEvents()].sort((a, b) => a.start - b.start), errors: cal.errors },
    cameras: { signedIn: b.signedIn, ok: b.ok, error: b.error, brands: b.brands, armed: b.armed, alarms: b.alarms, list: b.cameras.map(c => ({ ...c, room: camRoom(c) })), events: b.events.filter(e => e.at > t0.getTime()).slice(0, 8) },
    tvs: h.tvs.map(t => ({ id: t.id, name: t.name, room: t.room, brandName: screens.NAMES[screens.brandOf(t)], power: t.ip ? 'unknown' : 'setup', ...(tvs.find(x => x.id === t.id) || {}), playing: nowTv[t.id] || null })), consoles: play.map(({ ip, pairing, ...c }) => c),
    hue: { ok: hue.view().ok, error: hue.view().error, paired: !!ctx.config.secret('hueKey'), scenes: hue.view().scenes.slice(0, 30) },
    jellyfin: { streams: (ctx.latest.media?.nowPlaying || []).map(s => ({ user: s.user, title: s.title, device: s.device, paused: s.paused })) },
    list: ctx.store.get('home.list', []).slice(0, 40), chores: choresView(), timers: timersView(),
    health: perms.cell(h, col, 'server') === 'yes' ? health() : healthBrief(), recap, picks, buddy: buddyLine(), buddyName: ctx.config.get().owner?.rsn || 'Your buddy', follow: (h.auto || {}).lightsFollow !== false, units: h.weather?.units || 'f'
  };
}
function roomScene(r) { if (lastScene && Date.now() - lastScene.at < 6 * 3600e3) return lastScene.name; return null; }
function nightNow(t = new Date()) {
  if (bedtimeAt && Date.now() - bedtimeAt < 10 * 3600e3 && t.getHours() < 9) return true;
  const [hh, mm] = String(H().nightAt || '00:30').split(':').map(Number), mins = t.getHours() * 60 + t.getMinutes(), at = hh * 60 + (mm || 0);
  return at < 6 * 60 ? mins >= at && mins < 6 * 60 : mins >= at || mins < 6 * 60;
}
function health() {
  const svc = ctx.latest.services || [], list = Array.isArray(svc) ? svc : svc.list || [], down = list.filter(s => s.state === 'down' || s.up === false), dark = list.filter(s => s.state === 'unknown');
  const probs = (ctx.notify.getProblems ? ctx.notify.getProblems() : []).filter(p => !down.some(s => p.key === `svc:${s.id}`)); // a service that is down is also a problem: one thing
  const count = probs.length + down.length, known = count > 0 || dark.length < list.length;
  return { watched: !!ctx.latest.services || probs.length > 0, ok: known && !count && !dark.length, known, count, unchecked: dark.length, problems: probs.slice(0, 4).map(p => p.title), down: down.map(s => s.name).slice(0, 6), unsure: dark.map(s => `${s.name}: not checked`).slice(0, 6) };
}
// 0.25.0: without "Server details" the Hub only says all good / needs a look, not what
function healthBrief() { const x = health(), n = x.count, u = x.unchecked; return { ...x, problems: n ? [`${n} thing${n === 1 ? '' : 's'} on the server need${n === 1 ? 's' : ''} a look`] : [], down: [], unsure: u && n ? [`${u} thing${u === 1 ? '' : 's'} not checked`] : [] }; }
// clan lane: Discord scheduled events and Wise Old Man competitions starting or ending today or tomorrow
function clanEvents() {
  const from = cal.start || new Date().setHours(0, 0, 0, 0), to = from + 2 * 864e5, out = [];
  for (const e of ctx.latest.discord?.events || []) if (e.start >= from && e.start < to) out.push({ start: e.start, end: e.end || e.start + 3600e3, title: e.name, who: 'clan', where: 'Discord', allDay: false });
  for (const c of ctx.latest.wom?.competitions || []) {
    const s = Date.parse(c.startsAt), e = Date.parse(c.endsAt);
    if (s >= from && s < to) out.push({ start: s, end: s + 3600e3, title: `${c.kind} starts`, who: 'clan', where: c.title, allDay: false });
    if (e >= from && e < to) out.push({ start: e, end: e + 1800e3, title: `${c.kind} ends`, who: 'clan', where: c.title, allDay: false });
  }
  return out;
}
function buddyLine() {
  const v = cams.view(), last = v.events[0], parts = [];
  if (last && Date.now() - last.at < 30 * 60e3) parts.push(`${last.camera} ${last.ding ? 'doorbell' : 'motion'} ${Math.round((Date.now() - last.at) / 60e3)} min ago, tap the tile for a fresh look.`);
  const ready = timersView().filter(t => t.left != null && t.left <= 15 * 60e3);
  if (ready.length) parts.push(`${ready[0].name} ${ready[0].left <= 0 ? 'is done' : `done in ${Math.max(1, Math.round(ready[0].left / 60e3))} min`}.`);
  const a = (weather.view().alerts || [])[0]; if (a) parts.push(`${a.event.replace(/ (Warning|Watch|Advisory)$/i, '')} tonight.`);
  if (!parts.length) { const n = (ctx.latest.media?.nowPlaying || []).filter(s => !s.paused); if (n.length) parts.push(`${n[0].user} is watching ${n[0].title}.`); }
  return parts.slice(0, 2).join(' ') || 'All quiet. Have a good one.';
}

// ---------- list, chores, timers ----------
function list(a) {
  let L = ctx.store.get('home.list', []);
  if (a.add) { const text = clean(a.add, 80); if (!text) return { ok: false, msg: 'Type something first.' }; L = [{ id: rid(), text, who: a.who || null, done: false, at: Date.now() }, ...L].slice(0, 60); }
  if (a.toggle) L = L.map(x => (x.id === a.toggle ? { ...x, done: !x.done, doneAt: !x.done ? Date.now() : null, doneBy: a.who || null } : x));
  if (a.remove) L = L.filter(x => x.id !== a.remove);
  if (a.clearDone) L = L.filter(x => !x.done);
  L = L.filter(x => !x.done || Date.now() - (x.doneAt || 0) < 12 * 3600e3); // ticked things fall off after half a day
  ctx.store.set('home.list', L); return { ok: true };
}
// chores: once, daily, or weekly on a weekday; each with a person
function choresView() {
  const today = day(), wd = new Date().getDay();
  return ctx.store.get('home.chores', []).filter(c => c.repeat === 'daily' || (c.repeat === 'weekly' ? c.day === wd : true) || (c.doneDay === today))
    .map(c => ({ id: c.id, text: c.text, who: c.who, repeat: c.repeat, done: c.repeat === 'once' ? !!c.done : c.doneDay === today, doneBy: c.doneBy || null }))
    .filter(c => !(c.repeat === 'once' && c.done && Date.now() - (ctx.store.get('home.chores', []).find(x => x.id === c.id)?.doneAt || 0) > 12 * 3600e3));
}
function chores(a) {
  let C = ctx.store.get('home.chores', []);
  if (a.add) { const text = clean(a.add, 60); if (!text) return { ok: false, msg: 'Type the chore.' }; C.push({ id: rid(), text, who: a.who || null, repeat: ['daily', 'weekly'].includes(a.repeat) ? a.repeat : 'once', day: Number.isInteger(+a.day) ? +a.day : new Date().getDay() }); }
  if (a.toggle) { const today = day(); C = C.map(c => { if (c.id !== a.toggle) return c; const done = c.repeat === 'once' ? !c.done : c.doneDay !== today; return { ...c, done: c.repeat === 'once' ? done : c.done, doneDay: done ? today : null, doneAt: done ? Date.now() : null, doneBy: done ? (a.who || c.who) : null }; }); }
  if (a.remove) C = C.filter(c => c.id !== a.remove);
  ctx.store.set('home.chores', C.slice(0, 40)); return { ok: true };
}
// household timers (laundry, oven) plus the farm runs that are ready from the ironman page
function timersView() {
  const now = Date.now(), own = ctx.store.get('home.timers', []).filter(t => now - t.endAt < 30 * 60e3).map(t => ({ id: t.id, name: t.name, who: t.who, endAt: t.endAt, left: t.endAt - now }));
  const farm = (ctx.latest.iron?.timers || []).filter(t => t.endAt && t.endAt - now < 30 * 60e3 && now - t.endAt < 6 * 3600e3).map(t => ({ id: `iron:${t.id}`, name: t.name, who: owner(), endAt: t.endAt, left: t.endAt - now, game: true }));
  return [...own, ...farm].sort((a, b) => a.endAt - b.endAt).slice(0, 6);
}
function timers(a) {
  let T = ctx.store.get('home.timers', []);
  if (a.add) { const m = Math.max(1, Math.min(24 * 60, Math.round(+a.mins || 0))); if (!m) return { ok: false, msg: 'How many minutes?' }; T.push({ id: rid(), name: clean(a.add, 40) || 'Timer', who: a.who || null, endAt: Date.now() + m * 60e3, told: false }); }
  if (a.stop) T = T.filter(t => t.id !== a.stop);
  ctx.store.set('home.timers', T.filter(t => Date.now() - t.endAt < 30 * 60e3)); return { ok: true };
}

// ---------- scenes ----------
const lightsWhere = (rooms) => hue.view().lights.filter(l => rooms.some(r => lightsIn(r).some(x => x.id === l.id)));
const allLights = () => hue.view().lights;
async function each(list, fn) { const out = []; for (const x of list) out.push(await fn(x).catch(e => ({ ok: false, msg: e.message }))); return out; }
const SCENES = {
  movie: { name: 'Movie night', run: async () => {
    const lr = H().scenes?.movieRoom || 'Living room';
    await each(lightsWhere([lr]), l => hue.set(l.id, { bri: 15, color: 'warm' }));
    const tv = H().tvs.find(t => t.room === lr); if (tv) await screens.op(tv.id, { power: true }).then(() => screens.op(tv.id, { input: 'Jellyfin' }));
    await consoles.restAll(lr);
  } },
  raid: { name: 'Raid night', run: async () => { await each(lightsWhere([H().pcRoom || 'Living room']), l => hue.set(l.id, { bri: 60, color: 'magenta' })); } },
  bedtime: { name: 'Bedtime', run: async () => {
    await each(allLights().filter(l => l.on), l => hue.set(l.id, { on: false }));
    await each(H().tvs.filter(t => screens.view().find(x => x.id === t.id)?.power === 'on'), t => screens.op(t.id, { power: false }));
    await consoles.restAll();
    if (blink.view().signedIn) await blink.arm(true);
    bedtimeAt = Date.now();
  } },
  leaving: { name: 'Leaving', pin: true, run: async () => {
    await each(allLights().filter(l => l.on), l => hue.set(l.id, { on: false }));
    await each(H().tvs.filter(t => screens.view().find(x => x.id === t.id)?.power === 'on'), t => screens.op(t.id, { power: false }));
    await consoles.restAll();
    if (blink.view().signedIn) await blink.arm(true);
  } },
  arriving: { name: 'Arriving', run: async () => { const w = weather.view(), dark = !w.today || Date.now() > w.today.sunset - 30 * 60e3 || Date.now() < w.today.sunrise; if (dark) await each(lightsWhere(['Living room']).filter(l => !l.on), l => hue.set(l.id, { bri: 60, color: 'warm' })); } }
};
async function scene(id, from = 'Hub') {
  const s = SCENES[id]; if (!s) return { ok: false, msg: 'Unknown scene.' };
  const auto = from === 'arrival';
  try { await s.run(); lastScene = { id, name: s.name, at: Date.now() }; ctx.store.log('home.scene', { id, from });
    if (auto) autoLog('Scene', s.name, 'done', 'someone came home'); push(); return { ok: true, msg: `${s.name} is on.` }; }
  catch (e) { if (auto) autoLog('Scene', s.name, 'failed', e.message); return { ok: false, msg: `${s.name}: ${e.message}` }; }
}

// ---------- automations (every minute) ----------
const once = (key) => { const k = `home.once.${key}`; if (ctx.store.get(k) === day()) return false; ctx.store.set(k, day()); return true; };
async function automate() {
  const a = H().auto || {}, now = new Date(), w = weather.view();
  // patio light follows the sun: on at sunset, off with Bedtime (or at the night time)
  if (a.patioSun !== false && w.today?.sunset && Date.now() >= w.today.sunset && now.getHours() >= 12 && once('patioOn')) {
    await each(lightsWhere(['Patio']), l => hue.set(l.id, { bri: H().patioBri || 40, color: 'warm' }));
    autoLog('Light', `Patio → ${H().patioBri || 40}% warm`, 'done', 'sunset');
  }
  // lights follow the movie on a TV after dark: dim while playing, brighter when paused
  if (a.lightsFollow !== false && hue.view().ok) for (const tv of H().tvs) {
    const p = nowTv[tv.id], dark = !w.today || Date.now() > w.today.sunset - 20 * 60e3 || Date.now() < w.today.sunrise;
    const want = !p?.title || !dark ? null : p.paused ? 40 : 15, was = follow[tv.id] ?? null;
    if (want !== was) { follow[tv.id] = want; if (want != null) { await each(lightsWhere([tv.room]).filter(l => l.on || want), l => hue.set(l.id, { bri: want, color: 'warm' })); autoLog('Light', `${tv.room} → ${want}%`, 'done', p.paused ? 'movie paused' : 'movie playing'); } }
  }
  // 1 AM: anything left on?
  if (a.leftOn !== false && now.getHours() === 1 && now.getMinutes() < 2 && once('leftOn')) {
    const on = [...H().tvs.filter(t => screens.view().find(x => x.id === t.id)?.power === 'on').map(t => t.name), ...consoles.view().filter(c => c.power === 'on').map(c => c.name), ...allLights().filter(l => l.on && !lightsWhere(['Patio']).some(p => p.id === l.id)).map(l => l.name)];
    if (on.length) { ctx.say(`${on.slice(0, 3).join(', ')}${on.length > 3 ? ` and ${on.length - 3} more` : ''} still on. Bedtime turns everything off.`, [{ label: 'Bedtime', id: 'home:scene:bedtime' }]); autoLog('Left on', `${on.length} thing${on.length === 1 ? '' : 's'}`, 'asked', '1 AM check; your buddy asked'); }
  }
  // console bedtime nudge after 11 PM, once a night, when a game has run more than an hour today
  const p = consoles.view().find(c => c.game && c.mins >= 60); if (a.ps4Nudge !== false && p && now.getHours() >= 23 && once('ps4Nudge')) { ctx.say(`${p.game} for ${Math.round(p.mins / 6) / 10} h today. One more and then bed?`); autoLog('Bedtime nudge', p.game, 'asked', 'after 11 PM'); }
  // own timers: say when done
  const T = ctx.store.get('home.timers', []); let told = false;
  for (const t of T) if (!t.told && t.endAt <= Date.now()) { t.told = told = true; ctx.say(`${t.name} is done.`); autoLog('Timer done', t.name, 'done'); }
  if (told) ctx.store.set('home.timers', T);
}
// Jellyfin on each TV (for the TV cards and lights follow)
async function tvMedia() {
  if (!ctx.config.secret('jellyfin')) return;
  for (const tv of H().tvs) { const s = screens.view().find(x => x.id === tv.id); nowTv[tv.id] = s?.power === 'on' ? await jf.nowOn(tv).catch(() => null) : null; }
}

// ---------- arrivals: the welcome home card ----------
function arrived(who, awayMs) {
  if ((H().auto || {}).welcome === false || awayMs < 45 * 60e3) return;
  const p = H().people.find(x => x.id === who), since = Date.now() - awayMs, lines = [];
  const ev = cams.view().events.filter(e => e.at >= since), byCam = {};
  for (const e of ev) (byCam[e.camera] = byCam[e.camera] || []).push(e.at);
  const t = (x) => new Date(x).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (cams.view().signedIn) lines.push({ k: 'cam', text: ev.length ? Object.entries(byCam).map(([c, ts]) => `${c}: ${ts.length} motion${ts.length > 1 ? 's' : ''} (${ts.slice(0, 3).reverse().map(t).join(', ')})`).join('. ') + '.' : 'Cameras: quiet the whole time.' });
  const log = ctx.store.readLog ? ctx.store.readLog(since) : [];
  const newItems = log.filter(e => e.type === 'newitems').flatMap(e => [...(e.movieNames || []), ...(e.shows || [])]);
  if (newItems.length) lines.push({ k: 'new', text: `New on Jellyfin: ${[...new Set(newItems)].slice(0, 4).join(', ')}.` });
  const pend = ctx.latest.media?.pending || []; if (pend.length) lines.push({ k: 'req', text: `Jellyseerr: ${pend.length} request${pend.length > 1 ? 's' : ''} waiting (${pend.slice(0, 2).map(x => x.title).join(', ')}).` });
  const done = ctx.store.get('home.chores', []).filter(c => c.doneAt >= since && c.doneBy && c.doneBy !== who);
  for (const o of H().people) { const did = done.filter(c => c.doneBy === o.id).map(c => c.text.toLowerCase()); if (did.length) lines.push({ k: 'chore', text: `${o.name} did ${did.slice(0, 3).join(', ')}.` }); }
  const nextT = timersView().find(x => x.left > 0); if (nextT) lines.push({ k: 'chore', text: `${nextT.name} finishes at ${t(nextT.endAt)}.` });
  const hl = health(); if (hl.watched !== false) lines.push({ k: 'ok', text: hl.count ? `Needs a look: ${[...hl.down, ...hl.problems].slice(0, 2).join(', ')}.` : hl.ok ? 'Nothing broke.' : hl.known ? `Nothing broke that I know of, but ${hl.unchecked} not checked.` : 'Nobody has checked the server yet.' });
  recap = { who, name: p?.name || 'you', from: since, to: Date.now(), lines, at: Date.now() };
  autoLog('Welcome recap', `${lines.length} lines`, 'done', `${p?.name || 'someone'} came home`);
  scene('arriving', 'arrival').catch(() => {}); push();
}

// ---------- ops (Hub, panel, phone) ----------
// ---------- 0.25.0 who did it, may they, and the Activity log ----------
const owner = () => H().people?.[0]?.id || 'owner';
const nameOfCol = (col) => (col === 'hub' ? 'Hub screen' : col === 'auto' ? 'Automation' : H().people.find(p => p.id === col)?.name || col);
function autoLog(action, on, result = 'done', note = '') { audit.record({ who: 'auto', whoName: 'Automation', from: 'Automation', action, on, result, note }); }
const OPNAME = { light: 'Light', room: 'Room lights', allOff: 'All lights off', hueScene: 'Hue scene', scene: 'Scene', tv: 'TV', tvMedia: 'TV playback', console: 'Console', play: 'Play a movie', picks: 'Movie picks', closePicks: 'Movie picks closed', snap: 'Camera snapshot', arm: 'Cameras', alarm: 'Ring alarm', list: 'Shared list', chore: 'Chore', timer: 'Timer', layout: 'Panels arranged' };
function describe(a) {
  const h = H(), light = () => hue.view().lights.find(l => l.id === String(a.id))?.name || 'a light', tv = () => h.tvs.find(t => t.id === a.id)?.name || 'a TV';
  switch (a.op) {
    case 'light': return `${light()}${a.on === false ? ' off' : a.bri != null ? ` → ${a.bri}%` : a.on ? ' on' : ''}`;
    case 'room': return `${a.room}${a.on === false ? ' off' : a.bri != null ? ` → ${a.bri}%` : ''}`;
    case 'scene': return SCENES[a.id]?.name || a.id;
    case 'tv': return `${tv()}${a.power === true ? ' on' : a.power === false ? ' off' : a.input ? ` → ${a.input}` : a.volume != null ? ' volume' : ''}`;
    case 'tvMedia': return `${tv()} ${a.cmd === 'stop' ? 'stop' : 'play/pause'}`;
    case 'console': return `${consoles.view().find(c => c.id === a.id)?.name || 'a console'}${a.wake ? ' on' : a.rest ? ' rest' : ''}`;
    case 'snap': return cams.view().cameras.find(c => String(c.id) === String(a.id))?.name || 'a camera';
    case 'arm': return a.on ? 'arm' : 'disarm';
    case 'alarm': return `${ring.view().alarms.find(x => x.id === a.id)?.name || ''} ${{ off: 'off', home: 'home', away: 'away' }[a.mode] || ''}`.trim();
    case 'list': case 'chore': return a.add ? `add "${String(a.add).slice(0, 40)}"` : a.toggle ? 'tick' : a.remove ? 'remove' : a.clearDone ? 'clear done' : '';
    case 'timer': return a.add ? `${String(a.add).slice(0, 30)} ${a.mins} min` : a.stop ? 'stop' : '';
    case 'play': return `on ${(h.tvs.find(t => t.id === (a.tv || h.tvs[0]?.id)) || {}).name || 'a TV'}`;
  }
  return '';
}
// who: { col: person id | 'hub', device: 'X's iPhone', pinOk: true when the phone already checked the PIN }
async function op(a = {}, from = 'Hub', who = {}) {
  const pc = from === 'Panel' || from === 'Buddy', col = pc ? owner() : from === 'Hub' ? 'hub' : (H().people.some(p => p.id === who.col) ? who.col : owner());
  const action = perms.actionOf(a);
  if (!action) return run(a, from, col);
  const base = { who: col, whoName: nameOfCol(col), from, device: who.device || '', action: OPNAME[a.op] || a.op, on: describe(a) };
  if (!pc) {
    const v = perms.cell(H(), col, action);
    if (v === 'no') { audit.record({ ...base, result: 'blocked', note: `${nameOfCol(col)} can't: ${perms.nameOf(action).toLowerCase()}` }); push(); return { ok: false, blocked: true, msg: from === 'Hub' ? 'Not from the Hub screen. Ask on a phone.' : `${perms.nameOf(action)} isn't allowed for ${nameOfCol(col)}.` }; }
    if (v === 'pin' && !who.pinOk) { if (who.pinTried) audit.record({ ...base, result: 'blocked', note: 'wrong PIN' }); return { ok: false, needPin: true, msg: who.pinTried ? 'Wrong PIN.' : 'Type your PIN.' }; }
  }
  let r; try { r = await run(a, from, col); } catch (e) { audit.record({ ...base, result: 'failed', note: e.message }); throw e; }
  audit.record({ ...base, result: r && r.ok === false ? 'failed' : 'done', note: r && r.ok === false ? r.msg : (who.pinOk ? 'PIN ok' : '') });
  return r;
}
async function run(a, from, col) {
  const h = H();
  switch (a.op) {
    case 'view': return view(col);
    case 'light': { const r = await hue.set(String(a.id), a); push(); return r; }
    case 'room': { const r = await each(lightsIn(String(a.room)), l => hue.set(l.id, a)); push(); return { ok: r.every(x => x.ok !== false) }; }
    case 'allOff': await each(allLights().filter(l => l.on), l => hue.set(l.id, { on: false })); push(); return { ok: true };
    case 'scene': return scene(String(a.id), from);
    case 'hueScene': return hue.scene(String(a.id));
    case 'tv': { const r = await screens.op(String(a.id), a); await tvMedia().catch(() => {}); push(); return r; }
    case 'tvMedia': { const tv = h.tvs.find(t => t.id === a.id); if (!tv) return { ok: false }; const r = await jf.command(tv, a.cmd === 'stop' ? 'Stop' : 'PlayPause').catch(e => ({ ok: false, msg: e.message })); setTimeout(() => tvMedia().then(push), 1500); return r; }
    case 'console': { const r = await consoles.op(String(a.id), a); push(); return r; }
    case 'snap': return cams.snap(a.id).then(r => { push(); return r; });
    case 'arm': return blink.arm(!!a.on, a.net).then(r => { push(); return r; });
    case 'alarm': return ring.setMode(String(a.id), String(a.mode)).then(r => { push(); return r; });
    case 'list': { const r = list(a); push(); return r; }
    case 'chore': { const r = chores(a); push(); return r; }
    case 'timer': { const r = timers(a); push(); return r; }
    case 'picks': { picks = await jf.picks(a.who || h.people[0]?.name).catch(e => ({ ok: false, msg: e.message })); push(); return { ok: picks.ok !== false }; }
    case 'play': { const tv = h.tvs.find(t => t.id === (a.tv || h.tvs[0]?.id)); if (!tv) return { ok: false, msg: 'Add a TV in Settings › Hub.' };
      const r = await jf.play(tv, String(a.id), async () => { await screens.op(tv.id, { power: true }); await screens.op(tv.id, { input: 'Jellyfin' }); }).catch(e => ({ ok: false, msg: e.message }));
      if (r.ok && a.scene !== false) scene('movie', from).catch(() => {}); picks = null; push(); return r; }
    case 'layout': { const p = Layout.unpack(a.panels); if (!p) return { ok: false, msg: "That layout doesn't fit the Hub." };
      const usual = Layout.same(p.lay, Layout.USUAL); ctx.config.save({ home: { panels: usual ? null : Layout.pack(p.lay, p.was) } }); push(); return { ok: true }; }
    case 'closePicks': picks = null; push(); return { ok: true };
    case 'recapDone': recap = null; push(); return { ok: true };
    case 'dismissAlert': ctx.config.save({ home: { dismissed: [...(h.dismissed || []), String(a.id)].slice(-20) } }); push(); return { ok: true };
    case 'refresh': await refreshAll(); return view(col);
  }
  return { ok: false, msg: 'Unknown Hub action.' };
}
// Settings › Hub
const SETUP_LOG = { save: 'Settings', tvKey: 'TV key', tvAdd: 'TV added', tvRemove: 'TV removed', tvPair: 'TV pairing', consoleAdd: 'Console added', consoleRemove: 'Console removed', consolePair: 'Console pairing', consolePin: 'Console code', consoleForget: 'Console pairing forgotten', huePair: 'Hue pairing', hueForget: 'Hue forgotten', blinkSignIn: 'Blink sign-in', blink2fa: 'Blink code', blinkResend: 'Blink code sent again', blinkOut: 'Blink signed out', ringSignIn: 'Ring sign-in', ring2fa: 'Ring code', ringOut: 'Ring signed out', reoAdd: 'Reolink added', reoRemove: 'Reolink removed', nestLink: 'Nest setup', nestCode: 'Nest connected', nestOut: 'Nest disconnected', ps4Pair: 'PS4 pairing', ps4Pin: 'PS4 code', ps4Forget: 'PS4 forgotten', place: 'Weather place', personAdd: 'Person added', personRemove: 'Person removed', calAdd: 'Calendar added', calSet: 'Calendar changed', calRemove: 'Calendar removed', perm: 'Who can do what', check: 'Device check' };
function setupLine(a) {
  if (a.op === 'save') { const k = Object.keys(a.patch || {}); return k.length ? `changed ${k.slice(0, 4).join(', ')}` : ''; }
  if (a.op === 'perm') return `${nameOfCol(a.col)} · ${perms.nameOf(a.action)} → ${{ yes: 'allowed', pin: 'needs PIN', no: 'not allowed' }[a.v] || a.v}`;
  if (a.op === 'personAdd') return clean(a.name, 24);
  if (a.op === 'personRemove') return nameOfCol(a.id);
  if (['tvAdd', 'reoAdd', 'consoleAdd'].includes(a.op)) return clean(a.name, 30);
  if (a.op === 'reoRemove') return (H().reolink || []).find(x => x.id === a.id)?.name || '';
  if (['tvRemove', 'tvPair', 'tvKey'].includes(a.op)) return H().tvs.find(t => t.id === a.id)?.name || '';
  if (String(a.op).startsWith('console')) return games().find(c => c.id === a.id)?.name || '';
  if (a.op === 'calAdd') return a.who === 'both' ? 'Shared' : nameOfCol(a.who);
  if (a.op === 'calSet' || a.op === 'calRemove') return calendars().find(c => c.id === a.id)?.name || '';
  if (a.op === 'place') return a.pick != null ? 'picked' : '';
  return '';
}
async function setup(a = {}) {
  const line = setupLine(a), r = await setupOp(a); // the line first: a removed person's name is gone afterwards
  if (SETUP_LOG[a.op] && !(a.op === 'place' && a.pick == null)) audit.record({ who: owner(), whoName: nameOfCol(owner()), from: 'Panel', action: SETUP_LOG[a.op], on: line, result: r && r.ok === false ? 'failed' : 'done', note: r && r.ok === false ? r.msg : '' });
  return r;
}
const done = (r) => ({ ...setupView(), ...r }); // the page after the action, with the action's own ok and msg on top
let towns = []; // what the last town search found; a pick is one of these
const MAX_PEOPLE = 6, MAX_CALENDARS = 12, MAX_TVS = 4, MAX_REOLINK = 6, MAX_CONSOLES = 6, COLORS = ['#e0a35a', '#5fcf5f', '#e57373', '#4dd0c4', '#f0d060', '#f08fc0'];
const games = () => consoles.listOf(H());
// each calendar belongs to a person or to everyone ('both'). Before calendars had their own list, a person had one
// link kept under their own id; those keep working as they are.
function calendars() {
  const h = H();
  return h.calendars || h.people.filter(p => ctx.config.secret(`calUrl:${p.id}`)).map(p => ({ id: p.id, name: `${p.name}'s calendar`, who: p.id }));
}
const unassign = (key, id) => ctx.store.set(key, ctx.store.get(key, []).map(x => (x.who === id ? { ...x, who: null } : x)));
async function setupOp(a = {}) {
  const h = H(), S = ctx.config;
  switch (a.op) {
    case 'gov': return govView(a);
    case 'perm': { const next = perms.setCell(h, String(a.col), String(a.action), String(a.v)); if (!next) return { ...govView(), ok: false, msg: 'That one can\'t change.' }; S.save({ home: { perms: next } }); push(); return { ok: true, ...govView() }; }
    case 'check': { const items = await hardwareCheck(); ctx.store.set('home.check', { at: Date.now(), items }); const good = items.filter(i => i.ok === true).length; return { ok: true, msg: `Checked ${items.length}: ${good} good${items.length - good ? `, ${items.length - good} to look at` : ''}.`, ...govView() }; }
    case 'save': { const p = a.patch || {}, out = {};
      if (typeof p.enabled === 'boolean') out.enabled = p.enabled;
      if (p.display !== undefined) out.display = p.display == null ? null : String(p.display).slice(0, 40);
      for (const k of ['nightAt']) if (/^\d{1,2}:\d{2}$/.test(p[k] || '')) out[k] = p[k];
      if (['household', 'everything'].includes(p.view)) out.view = p.view;
      if (LOOKS.includes(p.look)) out.look = p.look;
      if (BACKS.includes(p.glassBack)) out.glassBack = p.glassBack;
      if (COLOURS.includes(p.colour)) out.colour = p.colour;
      for (const k of ['care', 'wave', 'ripple', 'magnetic', 'calm', 'glassClear']) if (typeof p[k] === 'boolean') out[k] = p[k];
      if (p.auto && typeof p.auto === 'object') out.auto = Object.fromEntries(Object.entries(p.auto).filter(([, v]) => typeof v === 'boolean'));
      if (Array.isArray(p.people)) out.people = h.people.map(o => { const x = p.people.find(y => y?.id === o.id); return x ? { ...o, name: clean(x.name, 24) || o.name, color: /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : o.color, ip: /^[\d.]*$/.test(x.ip || '') ? (x.ip || '') : '' } : o; }); // by id; personAdd and personRemove change who is on the list
      if (Array.isArray(p.tvs)) out.tvs = h.tvs.map(o => { const x = p.tvs.find(y => y?.id === o.id); return x ? { ...o, name: clean(x.name, 30) || o.name, brand: screens.NAMES[x.brand] ? x.brand : screens.brandOf(o), room: clean(x.room, 30), ip: /^[\d.]*$/.test(x.ip || '') ? (x.ip || '') : '', jfDevice: clean(x.jfDevice, 40) } : o; }); // by id; tvAdd and tvRemove change which TVs are on the list
      for (const n of out.tvs || []) { const o = h.tvs.find(t => t.id === n.id), other = screens.brandOf(o) !== n.brand; if (other || o.ip !== n.ip) screens.forget(n.id, !other); } // another brand can't use the old key
      if (Array.isArray(p.consoles)) { out.consoles = games().map(o => { const x = p.consoles.find(y => y?.id === o.id); return x ? { ...o, name: clean(x.name, 30) || o.name, room: clean(x.room, 30), ip: /^[\d.]*$/.test(x.ip || '') ? (x.ip || '') : '' } : o; }); // by id, like the TVs
        for (const o of games()) if (o.ip !== out.consoles.find(n => n.id === o.id).ip) consoles.forget(o.id, true); }
      if (Array.isArray(p.rooms)) out.rooms = p.rooms.map(r => clean(r, 30)).filter(Boolean).slice(0, 8);
      if (p.cameraRooms) out.cameraRooms = Object.fromEntries(Object.entries(p.cameraRooms).slice(-60).map(([k, v]) => [String(k), clean(v, 30)]));
      if (p.weather) out.weather = { units: p.weather.units === 'c' ? 'c' : 'f', alerts: p.weather.alerts !== false, place: h.weather.place };
      S.save({ home: out });
      if (Array.isArray(p.tvs) || out.consoles || p.people) restart();
      if (p.weather) weather.refresh().then(push);
      ctx.onEnabled?.(); push(); return done({ ok: true }); }
    case 'tvKey': { const tv = h.tvs.find(t => t.id === a.id); if (!tv) return { ok: false }; S.setSecrets({ [`sonyPsk:${tv.id}`]: clean(a.key, 64) || null }); const r = await screens.test(tv); screens.refresh().then(push); return done(r); }
    case 'tvTest': { const tv = h.tvs.find(t => t.id === a.id); return tv ? screens.test(tv) : { ok: false }; }
    case 'tvPair': { const t = h.tvs.find(x => x.id === a.id); if (!t) return done({ ok: false, msg: 'That TV is gone.' }); const r = await screens.pair(t); push(); return done(r); }
    case 'tvFind': return { ok: true, found: (await tvfind.find()).filter(t => !H().tvs.some(x => x.ip === t.ip)) };
    case 'tvAdd': { const name = clean(a.name, 30), ip = String(a.ip || '').trim();
      if (!screens.NAMES[a.brand]) return done({ ok: false, msg: 'Pick the TV\'s brand.' });
      if (!name) return done({ ok: false, msg: 'Give the TV a name first.' });
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return done({ ok: false, msg: 'Type the TV\'s address (like 192.168.1.60), or press Find TVs.' });
      if (h.tvs.length >= MAX_TVS) return done({ ok: false, msg: `The Hub has room for ${MAX_TVS} TVs.` });
      if (h.tvs.some(t => t.ip === ip)) return done({ ok: false, msg: 'A TV with that address is already on the Hub.' });
      S.save({ home: { tvs: [...h.tvs, { id: `t${rid()}`, brand: a.brand, name, room: h.rooms.includes(a.room) ? a.room : h.rooms[0] || '', ip, jfDevice: '' }] } });
      restart(); push(); return done({ ok: true, msg: `${name} added.` }); }
    case 'tvRemove': { const t = h.tvs.find(x => x.id === a.id); if (!t) return done({ ok: false, msg: 'That TV is already gone.' });
      S.save({ home: { tvs: h.tvs.filter(x => x.id !== t.id) } }); screens.forget(t.id); delete nowTv[t.id]; delete follow[t.id];
      restart(); push(); return done({ ok: true, msg: `${t.name} removed.` }); }
    case 'hueFind': return { ok: true, bridges: await hue.discover() };
    case 'huePair': { const ip = String(a.ip || h.hue.ip || '').trim(); if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return { ok: false, msg: 'Type the bridge address (like 192.168.1.40), or press Find.' };
      const r = await hue.pair(ip).catch(e => ({ ok: false, msg: `No Hue bridge at ${ip}: ${e.message}` })); if (!r.ok) return r;
      S.save({ home: { hue: { ip, id: r.id } } }); S.setSecrets({ hueKey: r.key }); restart(); return done({ ok: true, msg: 'Hue bridge paired.' }); }
    case 'hueForget': S.setSecrets({ hueKey: null }); S.save({ home: { hue: { ip: '', id: '' } } }); restart(); return done({ ok: true });
    case 'blinkSignIn': { const r = await blink.signIn(String(a.email || '').trim(), String(a.password || '')); return done(r); }
    case 'blink2fa': { const r = await blink.verify(a.code); push(); return done(r); }
    case 'blinkResend': { const r = await blink.resend(a.method ? String(a.method) : null); return done(r); }
    case 'blinkCancel': return done(blink.cancel());
    case 'blinkOut': blink.signOut(); return done({ ok: true });
    case 'ringSignIn': { const r = await ring.signIn(String(a.email || '').trim(), String(a.password || '')); push(); return done(r); }
    case 'ring2fa': { const r = await ring.verify(a.code); push(); return done(r); }
    case 'ringCancel': return done(ring.cancel());
    case 'ringOut': return done(ring.signOut());
    case 'reoAdd': { const name = clean(a.name, 30), ip = String(a.ip || '').trim(), user = String(a.user || '').trim(), password = String(a.password || ''), list = h.reolink || [];
      if (!name) return done({ ok: false, msg: 'Give it a name first.' });
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return done({ ok: false, msg: 'Type its address (like 192.168.1.70). The Reolink app shows it under the camera\'s Settings › Network.' });
      if (!user || !password) return done({ ok: false, msg: 'Type the user name and password you made for it in the Reolink app.' });
      if (list.length >= MAX_REOLINK) return done({ ok: false, msg: `The Hub has room for ${MAX_REOLINK} of these.` });
      if (list.some(x => x.ip === ip)) return done({ ok: false, msg: 'That one is already on the Hub.' });
      const r = await reolink.probe(ip, user, password); if (!r.ok) return done(r);
      const now = H().reolink || []; if (now.length >= MAX_REOLINK || now.some(x => x.ip === ip)) return done({ ok: false, msg: 'That one is already on the Hub.' });
      const id = `r${rid()}`; S.setSecrets({ [`reoAuth:${id}`]: JSON.stringify({ user, password, print: r.print }) }); S.save({ home: { reolink: [...now, { id, name, ip }] } });
      await reolink.refresh(); push(); return done({ ok: true, msg: `${name} added. ${r.count} camera${r.count === 1 ? '' : 's'} found.` }); }
    case 'reoRemove': { const x = (h.reolink || []).find(y => y.id === a.id); if (!x) return done({ ok: false, msg: 'That one is already gone.' });
      S.save({ home: { reolink: h.reolink.filter(y => y.id !== x.id) } }); reolink.drop(x); push(); return done({ ok: true, msg: `${x.name} removed.` }); }
    case 'nestLink': { const { url, ...r } = nest.link(a); if (url) await require('electron').shell.openExternal(url); push(); return done(r); }
    case 'nestCode': { const r = await nest.finish(a.address); push(); return done(r); }
    case 'nestOut': return done(nest.signOut());
    case 'consoleFind': return { ok: true, found: (await consoles.find()).filter(c => !games().some(x => x.ip === c.ip)) };
    case 'consoleAdd': { const name = clean(a.name, 30), ip = String(a.ip || '').trim(), list = games();
      if (!Object.hasOwn(consoles.NAMES, String(a.type))) return done({ ok: false, msg: 'Pick which console it is.' });
      if (!name) return done({ ok: false, msg: 'Give the console a name first.' });
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return done({ ok: false, msg: 'Type the console\'s address (like 192.168.1.70), or press Find consoles.' });
      if (list.length >= MAX_CONSOLES) return done({ ok: false, msg: `The Hub has room for ${MAX_CONSOLES} consoles.` });
      if (list.some(c => c.ip === ip)) return done({ ok: false, msg: 'A console with that address is already on the Hub.' });
      S.save({ home: { consoles: [...list, { id: `g${rid()}`, type: a.type, name, room: h.rooms.includes(a.room) ? a.room : h.rooms[0] || '', ip }] } });
      await consoles.refresh(); push(); return done({ ok: true, msg: `${name} added.` }); }
    case 'consoleRemove': { const c = games().find(x => x.id === a.id); if (!c) return done({ ok: false, msg: 'That console is already gone.' });
      S.save({ home: { consoles: games().filter(x => x.id !== c.id) } }); consoles.forget(c.id); push(); return done({ ok: true, msg: `${c.name} removed.` }); }
    case 'consolePair': { const { url, ...r } = await consoles.pairing(String(a.id), 'pair'); if (url) await require('electron').shell.openExternal(url); push(); return done(r); }
    case 'consoleAddress': return done(await consoles.pairing(String(a.id), 'address', a.address));
    case 'consolePin': { const r = await consoles.pairing(String(a.id), 'pin', a.pin); push(); return done(r); }
    case 'consoleForget': if (games().some(c => c.id === a.id)) consoles.unpair(a.id); push(); return done({ ok: true });
    case 'place': {
      if (a.pick != null) {
        const place = towns[a.pick]; if (!place) return done({ ok: false, msg: 'Search for your town again.' });
        S.save({ home: { weather: { ...h.weather, place } } }); await weather.refresh(); push();
        return done({ ok: true, msg: weather.view().error || `Weather is set to ${place.name}.` });
      }
      try { towns = await weather.geocode(a.q); return { ok: true, places: towns }; } catch { return { ok: false, msg: 'Couldn\'t reach the weather service. Try again.' }; } }
    case 'personAdd': { const name = clean(a.name, 24); if (!name) return done({ ok: false, msg: 'Type their name first.' });
      if (h.people.length >= MAX_PEOPLE) return done({ ok: false, msg: `The Hub has room for ${MAX_PEOPLE} people.` });
      S.save({ home: { people: [...h.people, { id: `p${rid()}`, name, color: COLORS.find(c => !h.people.some(p => p.color === c)) || COLORS[0], ip: '' }] } });
      push(); return done({ ok: true, msg: `${name} added.` }); }
    case 'personRemove': { const p = h.people.find(x => x.id === a.id); if (!p) return done({ ok: false, msg: 'They\'re already gone.' });
      if (p.id === owner()) return done({ ok: false, msg: 'The first person runs this Hub, so they stay. You can change the name.' });
      ctx.onPersonRemoved?.(p.id); // first: their phones must never act as someone else
      const cals = calendars(), gone = cals.filter(c => c.who === p.id);
      S.save({ home: { people: h.people.filter(x => x.id !== p.id), calendars: cals.filter(c => c.who !== p.id) } });
      S.setSecrets(Object.fromEntries(gone.map(c => [`calUrl:${c.id}`, null]))); gone.forEach(c => calendar.clear(c.id));
      for (const k of ['home.list', 'home.chores', 'home.timers']) unassign(k, p.id);
      const { [p.id]: _mac, ...macs } = ctx.store.get('home.presence.mac', {}); ctx.store.set('home.presence.mac', macs);
      if (recap?.who === p.id) recap = null;
      restart(); await refreshCal(); push(); return done({ ok: true, msg: `${p.name} removed.` }); }
    case 'calAdd': { const url = calendar.tidy(a.url), whose = (id) => id === 'both' || H().people.some(p => p.id === id);
      if (!url) return done({ ok: false, msg: 'Paste the calendar\'s link first.' });
      if (!whose(a.who)) return done({ ok: false, msg: 'Pick whose calendar it is.' });
      const no = () => (calendars().length >= MAX_CALENDARS ? `The Hub has room for ${MAX_CALENDARS} calendars.` : calendars().some(c => S.secret(`calUrl:${c.id}`) && calendar.tidy(S.secret(`calUrl:${c.id}`)) === url) ? 'That calendar is already on the Hub.' : null);
      if (no()) return done({ ok: false, msg: no() });
      let r; try { r = await calendar.read(url); } catch (e) { return done({ ok: false, msg: e.message }); }
      if (no() || !whose(a.who)) return done({ ok: false, msg: no() || 'Pick whose calendar it is.' }); // reading took a moment; look again
      const id = `c${rid()}`, name = clean(a.name, 40) || clean(r.name, 40) || (a.who === 'both' ? 'Shared calendar' : `${nameOfCol(a.who)}'s calendar`);
      S.setSecrets({ [`calUrl:${id}`]: url }); S.save({ home: { calendars: [...calendars(), { id, name, who: a.who }] } });
      await refreshCal(); push(); return done({ ok: true, msg: `${name} added.` }); }
    case 'calSet': { const cals = calendars(), c = cals.find(x => x.id === a.id); if (!c) return done({ ok: false, msg: 'That calendar is gone.' });
      const who = a.who === 'both' || h.people.some(p => p.id === a.who) ? a.who : c.who;
      S.save({ home: { calendars: cals.map(x => (x.id === c.id ? { ...x, who, name: clean(a.name, 40) || x.name } : x)) } });
      await refreshCal(); push(); return done({ ok: true }); }
    case 'calRemove': { const cals = calendars(), c = cals.find(x => x.id === a.id); if (!c) return done({ ok: false, msg: 'That calendar is gone.' });
      S.save({ home: { calendars: cals.filter(x => x.id !== c.id) } }); S.setSecrets({ [`calUrl:${c.id}`]: null }); calendar.clear(c.id);
      await refreshCal(); push(); return done({ ok: true, msg: `${c.name} removed.` }); }
    case 'presenceScan': { const t = await presence.arpTable().catch(() => new Map()); return { ok: true, devices: [...t].map(([mac, ip]) => ({ mac, ip })).slice(0, 60) }; }
  }
  return setupView();
}
// ---------- Device check, Who can do what, Activity ----------
function govView(a = {}) {
  const h = H(), g = perms.grid(h), act = audit.read({ limit: 300 });
  return { ok: true, check: ctx.store.get('home.check', null), perms: g,
    activity: act.map(r => ({ t: r.t, who: r.who, whoName: r.whoName, from: r.from, device: r.device, action: r.action, on: r.on, result: r.result, note: r.note })), keepDays: audit.KEEP_DAYS,
    people: h.people.map(p => ({ id: p.id, name: p.name, color: p.color })) };
}
// Read-only; no camera picture (each one costs Blink battery).
async function hardwareCheck() {
  const h = H(), items = [], hub = ctx.hubState?.() || {};
  items.push({ name: 'Hub window on the TV', ok: !h.enabled ? false : !!hub.shown, note: !h.enabled ? 'Hub is off: turn on "Show the Hub" above' : hub.shown ? `showing on ${hub.display || 'the TV'}` : 'hidden: tray menu › Show the Hub' });
  if (h.hue.ip && ctx.config.secret('hueKey')) { await hue.refresh().catch(() => {}); const v = hue.view(); items.push({ name: 'Hue bridge paired', ok: !!v.ok, note: v.ok ? `${v.lights.length} light${v.lights.length === 1 ? '' : 's'}` : (v.error || 'not answering') }); }
  else items.push({ name: 'Hue bridge paired', ok: null, note: 'not set up yet' });
  for (const t of h.tvs) { if (!t.ip) { items.push({ name: t.name, ok: null, note: 'no address yet' }); continue; } const r = await screens.test(t).catch(e => ({ ok: false, msg: e.message })); items.push({ name: t.name, ok: !!r.ok, note: r.ok ? 'answers power status' : r.msg }); }
  await consoles.refresh();
  for (const c of consoles.view()) items.push({ name: c.name, ok: !c.ip ? null : c.needsPairing ? !!c.ok && c.paired : c.ok, note: !c.ip ? 'no address yet' : c.needsPairing ? (!c.ok ? 'not answering: turn it on or to rest mode' : `${c.power === 'on' ? 'on' : 'in rest mode'}, ${c.paired ? 'paired' : 'not paired yet'}`) : { on: 'on', rest: 'resting', off: 'off, or not on the network', wifi: 'on the Wi-Fi', away: 'not on the Wi-Fi' }[c.power] || 'not answering' });
  if (blink.view().signedIn) { await blink.refresh().catch(() => {}); const v = blink.view(); items.push({ name: 'Blink signed in', ok: v.ok !== false, note: v.ok !== false ? `${v.cameras.length} camera${v.cameras.length === 1 ? '' : 's'}` : (v.error || 'sign in again') }); }
  else items.push({ name: 'Blink signed in', ok: null, note: 'not signed in yet' });
  for (const [name, m] of Object.entries(cams.ALL)) if (m !== blink && m.view().signedIn) { await m.refresh().catch(() => {}); const v = m.view(); items.push({ name: `${name} cameras`, ok: v.ok, note: v.ok ? `${v.cameras.length} camera${v.cameras.length === 1 ? '' : 's'}` : v.error }); }
  const pres = presence.view();
  for (const p of h.people) items.push({ name: `${p.name}'s phone seen`, ok: pres[p.id]?.tracked ? pres[p.id].home !== null : null, note: !pres[p.id]?.tracked ? 'no phone address yet' : pres[p.id].home ? 'home' : pres[p.id].home === false ? 'out (or asleep)' : 'checking…' });
  return items;
}
function setupView() {
  const h = H(), S = ctx.config;
  return { ok: true, home: { ...h, look: lookOf(h.look) }, hue: { paired: !!S.secret('hueKey'), ok: hue.view().ok, error: hue.view().error, lights: hue.view().lights.map(l => ({ id: l.id, name: l.name, room: l.room })) },
    tvs: screens.view(), consoles: consoles.view(), maxConsoles: MAX_CONSOLES, ...Object.fromEntries(Object.entries({ blink, ring, reolink, nest }).map(([k, m]) => { const x = m.view(); return [k, { ...x, cameras: x.cameras.map(({ img, ...c }) => ({ ...c, room: camRoom(c) })) }]; })), maxReolink: MAX_REOLINK, weather: { place: h.weather.place, ok: weather.view().ok, error: weather.view().error },
    calendars: calendars().map(c => ({ ...c, error: S.secret(`calUrl:${c.id}`) ? cal.bad?.[c.id] || null : 'The link is missing. Remove this calendar and add it again.' })), maxPeople: MAX_PEOPLE, maxCalendars: MAX_CALENDARS, maxTvs: MAX_TVS, presence: presence.view() };
}

// ---------- start ----------
let pushT = null;
function push() { clearTimeout(pushT); pushT = setTimeout(() => { try { ctx.toHub('home', view()); } catch {} }, 150); }
let calRun = 0;
async function refreshCal() {
  const n = ++calRun, list = calendars().map(c => ({ ...c, url: ctx.config.secret(`calUrl:${c.id}`) }));
  let next; try { next = await calendar.days(list); } catch (e) { next = { ...cal, errors: [e.message] }; }
  if (n === calRun) cal = next; // a slower, older read must not bring back a removed calendar
}
async function refreshAll() { await Promise.all([hue.refresh(), screens.refresh(), consoles.refresh(), cams.refresh(), weather.refresh(), refreshCal(), tvMedia().catch(() => {})]); push(); }
function restart() {
  const S = ctx.config;
  hue.start({ cfg: () => H().hue, key: () => S.secret('hueKey'), onChange: push });
  screens.start({ tvs: () => H().tvs.filter(t => t.ip), secret: (k) => S.secret(k), setSecret: (k, v) => S.setSecrets({ [k]: v }), store: ctx.store, onChange: push });
  consoles.start({ list: games, secret: (k) => S.secret(k), setSecret: (k, v) => S.setSecrets({ [k]: v }), store: ctx.store, onChange: push });
  presence.start({ people: () => H().people, store: ctx.store, onChange: (_v, e) => { if (e?.home) arrived(e.who, e.awayFor); push(); } });
}
function init(c) {
  ctx = c; jf.init(c.config);
  try { audit.init(require('electron').app.getPath('userData')); } catch {}
  if (!H().people?.length) return; // defaults always have people; guard for broken settings
  restart();
  const onMotion = (m) => { push(); if (Date.now() - m.at < 10 * 60e3) ctx.motion?.(m); }, one = (k) => ({ secret: () => ctx.config.secret(k), setSecret: (v) => ctx.config.setSecrets({ [k]: v }), onChange: push, onMotion });
  blink.start(one('blinkAuth')); nest.start(one('nestAuth'));
  ring.start({ ...one('ringAuth'), onAlarm: (x) => { push(); ctx.say(`Ring alarm at ${x.name}: ${x.what}.`); autoLog('Ring alarm', x.name, 'done', x.what); } });
  reolink.start({ cfg: () => H().reolink || [], secret: (k) => ctx.config.secret(k), setSecret: (k, v) => ctx.config.setSecrets({ [k]: v }), onChange: push, onMotion });
  weather.start({ cfg: () => H().weather, onChange: push });
  refreshCal().then(push); setInterval(() => refreshCal().then(push), 10 * 60e3);
  setInterval(() => { tvMedia().then(() => automate()).catch(() => {}).finally(push); }, 60e3);
  setTimeout(() => tvMedia().then(push).catch(() => {}), 8000);
}
module.exports = { init, view, op, setup, setupView, govView, push, SCENES, perms, audit, _test: { nightNow, chores, choresView, list, timersView, clanEvents } };
