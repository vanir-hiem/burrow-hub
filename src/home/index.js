// Burrow Hub: the smart home screen for the TV above the desk (approved Hub mock-up v4, 2026-12-05).
// Rooms (Hue lights + what's in each room), Blink cameras, the two Sony TVs, the PS4, Jellyfin, weather and
// warnings, both calendars (plus the clan's events), who's home, a shared list, chores and timers, scenes and a
// few automations. Everything here is fed by this PC; the Hub window, the panel's Settings › Hub and the phone's
// Hub tab all read view() and send op().
const hue = require('./hue');
const sony = require('./sony');
const ps4 = require('./ps4');
const blink = require('./blink');
const weather = require('./weather');
const calendar = require('./calendar');
const presence = require('./presence');
const jf = require('./jellyfin');
const onair = require('./onair'); // Share what's on: a live channel's show and a frame, for your own website
const perms = require('./perms'); // 0.25.0 who can do what
const audit = require('./audit'); // 0.25.0 Activity
const proof = require('./proof'); // 0.25.0 Proof on the real devices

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
const { LOOKS, lookOf } = require('./look');
function view(col = 'hub') {
  const h = H(), b = blink.view(), tvs = sony.view(), p = ps4.view(), w = weather.view(), pres = presence.view();
  const people = h.people.map(x => ({ id: x.id, name: x.name, color: x.color, home: pres[x.id]?.home ?? null, since: pres[x.id]?.since || null, tracked: !!pres[x.id]?.tracked }));
  const rooms = h.rooms.map(r => ({ name: r, lights: lightsIn(r).map(l => ({ id: l.id, name: l.name, on: l.on, bri: l.bri, color: !!l.color, xy: l.xy, mirek: l.mirek })),
    tvs: h.tvs.filter(t => t.room === r).map(t => ({ id: t.id, name: t.name, power: t.ip ? (tvs.find(x => x.id === t.id)?.power || 'unknown') : 'setup' })), ps4: h.ps4.room === r && h.ps4.ip ? { power: p.power, game: p.game } : null,
    cameras: b.cameras.filter(c => camRoom(c) === r).map(c => ({ id: c.id, name: c.name, armed: c.armed, enabled: c.enabled, lastMotion: c.lastMotion })),
    bridge: h.hue.ip && r === (h.hue.room || 'Living room'), pc: r === (h.pcRoom || 'Living room'), scene: roomScene(r) }));
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  return {
    enabled: !!h.enabled, at: Date.now(), view: h.view || 'household', look: lookOf(h.look), care: h.care !== false, night: nightNow(), nightAt: h.nightAt || '00:30', bedtimeAt, scene: lastScene,
    people, rooms,
    weather: w.ok ? { now: w.now, today: w.today, tomorrow: w.tomorrow, hours: w.hours.filter((_, i) => i % 2 === 0).slice(0, 4), coming: w.coming, place: w.place } : { error: w.error, place: w.place },
    alerts: (w.alerts || []).filter(a => !(H().dismissed || []).includes(a.id)),
    calendar: { start: cal.start, events: [...cal.events, ...clanEvents()].sort((a, b) => a.start - b.start), errors: cal.errors },
    cameras: { signedIn: b.signedIn, ok: b.ok, error: b.error, armed: b.armed, list: b.cameras.map(c => ({ ...c, room: camRoom(c) })), events: b.events.filter(e => e.at > t0.getTime()).slice(0, 8) },
    tvs: h.tvs.map(t => ({ id: t.id, name: t.name, room: t.room, power: t.ip ? 'unknown' : 'setup', ...(tvs.find(x => x.id === t.id) || {}), playing: nowTv[t.id] || null })), ps4: h.ps4.ip ? { ...p, room: h.ps4.room } : null,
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
  const probs = ctx.notify.getProblems ? ctx.notify.getProblems() : [];
  const svc = ctx.latest.services || [], down = (Array.isArray(svc) ? svc : svc.list || []).filter(s => s.state === 'down' || s.up === false);
  return { watched: !!ctx.latest.services || probs.length > 0, ok: !probs.length && !down.length, problems: probs.slice(0, 4).map(p => p.title), down: down.map(s => s.name).slice(0, 6) };
}
// 0.25.0: without "Server details" the Hub only says all good / needs a look, not what
function healthBrief() { const x = health(), n = x.down.length + x.problems.length; return { watched: x.watched, ok: x.ok, problems: n ? [`${n} thing${n === 1 ? '' : 's'} on the server need${n === 1 ? 's' : ''} a look`] : [], down: [] }; }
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
  const v = blink.view(), last = v.events[0], parts = [];
  if (last && Date.now() - last.at < 30 * 60e3) parts.push(`${last.camera} motion ${Math.round((Date.now() - last.at) / 60e3)} min ago, tap the tile for a fresh look.`);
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
  const farm = (ctx.latest.iron?.timers || []).filter(t => t.endAt && t.endAt - now < 30 * 60e3 && now - t.endAt < 6 * 3600e3).map(t => ({ id: `iron:${t.id}`, name: t.name, who: 'alex', endAt: t.endAt, left: t.endAt - now, game: true }));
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
    const tv = H().tvs.find(t => t.room === lr); if (tv) await sony.op(tv.id, { power: true }).then(() => sony.op(tv.id, { input: 'Jellyfin' }));
    if (H().ps4.ip && ps4.view().power === 'on') await ps4.op({ rest: true });
  } },
  raid: { name: 'Raid night', run: async () => { await each(lightsWhere([H().pcRoom || 'Living room']), l => hue.set(l.id, { bri: 60, color: 'magenta' })); } },
  bedtime: { name: 'Bedtime', run: async () => {
    await each(allLights().filter(l => l.on), l => hue.set(l.id, { on: false }));
    await each(H().tvs.filter(t => sony.view().find(x => x.id === t.id)?.power === 'on'), t => sony.op(t.id, { power: false }));
    if (H().ps4.ip && ps4.view().power === 'on') await ps4.op({ rest: true });
    if (blink.view().signedIn) await blink.arm(true);
    bedtimeAt = Date.now();
  } },
  leaving: { name: 'Leaving', pin: true, run: async () => {
    await each(allLights().filter(l => l.on), l => hue.set(l.id, { on: false }));
    await each(H().tvs.filter(t => sony.view().find(x => x.id === t.id)?.power === 'on'), t => sony.op(t.id, { power: false }));
    if (H().ps4.ip && ps4.view().power === 'on') await ps4.op({ rest: true });
    if (blink.view().signedIn) await blink.arm(true);
  } },
  arriving: { name: 'Arriving', run: async () => { const w = weather.view(), dark = !w.today || Date.now() > w.today.sunset - 30 * 60e3 || Date.now() < w.today.sunrise; if (dark) await each(lightsWhere(['Living room']).filter(l => !l.on), l => hue.set(l.id, { bri: 60, color: 'warm' })); } }
};
async function scene(id, from = 'Hub') {
  const s = SCENES[id]; if (!s) return { ok: false, msg: 'Unknown scene.' };
  const auto = from === 'arrival';
  try { await s.run(); lastScene = { id, name: s.name, at: Date.now() }; ctx.store.log('home.scene', { id, from }); proof.run(`scene:${id}`);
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
    proof.run('patioSun'); autoLog('Light', `Patio → ${H().patioBri || 40}% warm`, 'done', 'sunset');
  }
  // lights follow the movie on a TV after dark: dim while playing, brighter when paused
  if (a.lightsFollow !== false && hue.view().ok) for (const tv of H().tvs) {
    const p = nowTv[tv.id], dark = !w.today || Date.now() > w.today.sunset - 20 * 60e3 || Date.now() < w.today.sunrise;
    const want = !p?.title || !dark ? null : p.paused ? 40 : 15, was = follow[tv.id] ?? null;
    if (want !== was) { follow[tv.id] = want; if (want != null) { await each(lightsWhere([tv.room]).filter(l => l.on || want), l => hue.set(l.id, { bri: want, color: 'warm' })); proof.run('lightsFollow'); autoLog('Light', `${tv.room} → ${want}%`, 'done', p.paused ? 'movie paused' : 'movie playing'); } }
  }
  // 1 AM: anything left on?
  if (a.leftOn !== false && now.getHours() === 1 && now.getMinutes() < 2 && once('leftOn')) {
    const on = [...H().tvs.filter(t => sony.view().find(x => x.id === t.id)?.power === 'on').map(t => t.name), ...(ps4.view().power === 'on' ? ['PS4'] : []), ...allLights().filter(l => l.on && !lightsWhere(['Patio']).some(p => p.id === l.id)).map(l => l.name)];
    if (on.length) { ctx.say(`${on.slice(0, 3).join(', ')}${on.length > 3 ? ` and ${on.length - 3} more` : ''} still on. Bedtime turns everything off.`, [{ label: 'Bedtime', id: 'home:scene:bedtime' }]); proof.run('leftOn'); autoLog('Left on', `${on.length} thing${on.length === 1 ? '' : 's'}`, 'asked', '1 AM check; your buddy asked'); }
  }
  // PS4 bedtime nudge after 11 PM, once a night, when a game has run more than an hour today
  const p = ps4.view(); if (a.ps4Nudge !== false && p.game && now.getHours() >= 23 && (p.today?.mins || 0) >= 60 && once('ps4Nudge')) { ctx.say(`${p.game} for ${Math.round(p.today.mins / 6) / 10} h today. One more and then bed?`); proof.run('ps4Nudge'); autoLog('PS4 nudge', p.game, 'asked', 'after 11 PM'); }
  // own timers: say when done
  const T = ctx.store.get('home.timers', []); let told = false;
  for (const t of T) if (!t.told && t.endAt <= Date.now()) { t.told = told = true; ctx.say(`${t.name} is done.`); proof.run('timerDone'); autoLog('Timer done', t.name, 'done'); }
  if (told) ctx.store.set('home.timers', T);
}
// Jellyfin on each TV (for the TV cards and lights follow)
async function tvMedia() {
  if (!ctx.config.secret('jellyfin')) return;
  for (const tv of H().tvs) { const s = sony.view().find(x => x.id === tv.id); nowTv[tv.id] = s?.power === 'on' ? await jf.nowOn(tv).catch(() => null) : null; }
}

// ---------- arrivals: the welcome home card ----------
function arrived(who, awayMs) {
  if ((H().auto || {}).welcome === false || awayMs < 45 * 60e3) return;
  const p = H().people.find(x => x.id === who), since = Date.now() - awayMs, lines = [];
  const ev = blink.view().events.filter(e => e.at >= since), byCam = {};
  for (const e of ev) (byCam[e.camera] = byCam[e.camera] || []).push(e.at);
  const t = (x) => new Date(x).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (blink.view().signedIn) lines.push({ k: 'cam', text: ev.length ? Object.entries(byCam).map(([c, ts]) => `${c}: ${ts.length} motion${ts.length > 1 ? 's' : ''} (${ts.slice(0, 3).reverse().map(t).join(', ')})`).join('. ') + '.' : 'Cameras: quiet the whole time.' });
  const log = ctx.store.readLog ? ctx.store.readLog(since) : [];
  const newItems = log.filter(e => e.type === 'newitems').flatMap(e => [...(e.movieNames || []), ...(e.shows || [])]);
  if (newItems.length) lines.push({ k: 'new', text: `New on Jellyfin: ${[...new Set(newItems)].slice(0, 4).join(', ')}.` });
  const pend = ctx.latest.media?.pending || []; if (pend.length) lines.push({ k: 'req', text: `Jellyseerr: ${pend.length} request${pend.length > 1 ? 's' : ''} waiting (${pend.slice(0, 2).map(x => x.title).join(', ')}).` });
  const done = ctx.store.get('home.chores', []).filter(c => c.doneAt >= since && c.doneBy && c.doneBy !== who).map(c => c.text.toLowerCase());
  const other = H().people.find(x => x.id !== who);
  if (done.length && other) lines.push({ k: 'chore', text: `${other.name} did ${done.slice(0, 3).join(', ')}.` });
  const nextT = timersView().find(x => x.left > 0); if (nextT) lines.push({ k: 'chore', text: `${nextT.name} finishes at ${t(nextT.endAt)}.` });
  const hl = health(); lines.push({ k: 'ok', text: hl.ok ? 'Nothing broke.' : `Needs a look: ${[...hl.down, ...hl.problems].slice(0, 2).join(', ')}.` });
  recap = { who, name: p?.name || 'you', from: since, to: Date.now(), lines, at: Date.now() };
  proof.run('welcome'); autoLog('Welcome recap', `${lines.length} lines`, 'done', `${p?.name || 'someone'} came home`);
  scene('arriving', 'arrival').catch(() => {}); push();
}

// ---------- ops (Hub, panel, phone) ----------
// ---------- 0.25.0 who did it, may they, and the Activity log ----------
const owner = () => H().people?.[0]?.id || 'owner';
const nameOfCol = (col) => (col === 'hub' ? 'Hub screen' : col === 'auto' ? 'Automation' : H().people.find(p => p.id === col)?.name || col);
function autoLog(action, on, result = 'done', note = '') { audit.record({ who: 'auto', whoName: 'Automation', from: 'Automation', action, on, result, note }); }
const OPNAME = { light: 'Light', room: 'Room lights', allOff: 'All lights off', hueScene: 'Hue scene', scene: 'Scene', tv: 'TV', tvMedia: 'TV playback', ps4: 'PS4', play: 'Play a movie', picks: 'Movie picks', closePicks: 'Movie picks closed', snap: 'Camera snapshot', arm: 'Cameras', list: 'Shared list', chore: 'Chore', timer: 'Timer' };
function describe(a) {
  const h = H(), light = () => hue.view().lights.find(l => l.id === String(a.id))?.name || 'a light', tv = () => h.tvs.find(t => t.id === a.id)?.name || 'a TV';
  switch (a.op) {
    case 'light': return `${light()}${a.on === false ? ' off' : a.bri != null ? ` → ${a.bri}%` : a.on ? ' on' : ''}`;
    case 'room': return `${a.room}${a.on === false ? ' off' : a.bri != null ? ` → ${a.bri}%` : ''}`;
    case 'scene': return SCENES[a.id]?.name || a.id;
    case 'tv': return `${tv()}${a.power === true ? ' on' : a.power === false ? ' off' : a.input ? ` → ${a.input}` : a.volume != null ? ' volume' : ''}`;
    case 'tvMedia': return `${tv()} ${a.cmd === 'stop' ? 'stop' : 'play/pause'}`;
    case 'ps4': return a.wake ? 'wake' : a.rest ? 'rest' : 'start a game';
    case 'snap': return blink.view().cameras.find(c => String(c.id) === String(a.id))?.name || 'a camera';
    case 'arm': return a.on ? 'arm' : 'disarm';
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
    case 'tv': { const r = await sony.op(String(a.id), a); await tvMedia().catch(() => {}); push(); return r; }
    case 'tvMedia': { const tv = h.tvs.find(t => t.id === a.id); if (!tv) return { ok: false }; const r = await jf.command(tv, a.cmd === 'stop' ? 'Stop' : 'PlayPause').catch(e => ({ ok: false, msg: e.message })); setTimeout(() => tvMedia().then(push), 1500); return r; }
    case 'ps4': { const r = await ps4.op(a); push(); return r; }
    case 'snap': return blink.snap(a.id).then(r => { push(); return r; });
    case 'arm': return blink.arm(!!a.on, a.net).then(r => { push(); return r; });
    case 'list': { const r = list(a); push(); return r; }
    case 'chore': { const r = chores(a); push(); return r; }
    case 'timer': { const r = timers(a); push(); return r; }
    case 'picks': { picks = await jf.picks(a.who || h.people[0]?.name).catch(e => ({ ok: false, msg: e.message })); push(); return { ok: picks.ok !== false }; }
    case 'play': { const tv = h.tvs.find(t => t.id === (a.tv || h.tvs[0]?.id)); if (!tv) return { ok: false, msg: 'Add a TV in Settings › Hub.' };
      const r = await jf.play(tv, String(a.id), async () => { await sony.op(tv.id, { power: true }); await sony.op(tv.id, { input: 'Jellyfin' }); }).catch(e => ({ ok: false, msg: e.message }));
      if (r.ok && a.scene !== false) scene('movie', from).catch(() => {}); picks = null; push(); return r; }
    case 'closePicks': picks = null; push(); return { ok: true };
    case 'recapDone': recap = null; push(); return { ok: true };
    case 'dismissAlert': ctx.config.save({ home: { dismissed: [...(h.dismissed || []), String(a.id)].slice(-20) } }); push(); return { ok: true };
    case 'refresh': await refreshAll(); return view(col);
  }
  return { ok: false, msg: 'Unknown Hub action.' };
}
// Settings › Hub
const SETUP_LOG = { onair: 'Share what\'s on', onairToken: 'Share what\'s on: GitHub token', onairNow: 'Share what\'s on: post now', jellyfin: 'Jellyfin', save: 'Settings', tvKey: 'TV key', huePair: 'Hue pairing', hueForget: 'Hue forgotten', blinkSignIn: 'Blink sign-in', blink2fa: 'Blink code', blinkOut: 'Blink signed out', ps4Pair: 'PS4 pairing', ps4Pin: 'PS4 code', ps4Forget: 'PS4 forgotten', place: 'Weather place', calUrl: 'Calendar link', perm: 'Who can do what', proofReset: 'New proof run', proofMinutes: 'Minutes saved', proofCheck: 'Device check' };
function setupLine(a) {
  if (a.op === 'onair') return Object.keys(a.patch || {}).slice(0, 5).join(', ');
  if (a.op === 'onairToken') return a.token ? 'set' : 'removed';
  if (a.op === 'jellyfin') return a.key ? 'address and key' : 'address';
  if (a.op === 'save') { const k = Object.keys(a.patch || {}); return k.length ? `changed ${k.slice(0, 4).join(', ')}` : ''; }
  if (a.op === 'perm') return `${nameOfCol(a.col)} · ${perms.nameOf(a.action)} → ${{ yes: 'allowed', pin: 'needs PIN', no: 'not allowed' }[a.v] || a.v}`;
  if (a.op === 'calUrl') return `${nameOfCol(a.who)}: ${a.url ? 'set' : 'removed'}`;
  if (a.op === 'place') return a.pick != null ? 'picked' : '';
  if (a.op === 'proofMinutes') return `${(proof.RUNS.find(r => r.id === a.id) || {}).name || a.id} → ${a.mins} min`;
  return '';
}
async function setup(a = {}) {
  const r = await setupOp(a);
  if (SETUP_LOG[a.op] && !(a.op === 'place' && a.pick == null)) audit.record({ who: owner(), whoName: nameOfCol(owner()), from: 'Panel', action: SETUP_LOG[a.op], on: setupLine(a), result: r && r.ok === false ? 'failed' : 'done', note: r && r.ok === false ? r.msg : '' });
  return r;
}
async function setupOp(a = {}) {
  const h = H(), S = ctx.config;
  switch (a.op) {
    case 'gov': return govView(a);
    case 'perm': { const next = perms.setCell(h, String(a.col), String(a.action), String(a.v)); if (!next) return { ...govView(), ok: false, msg: 'That one can\'t change.' }; S.save({ home: { perms: next } }); push(); return { ok: true, ...govView() }; }
    case 'proofMinutes': { if (!proof.RUNS.some(r => r.id === a.id)) return { ok: false }; S.save({ home: { proofMinutes: { ...(h.proofMinutes || {}), [a.id]: Math.max(0, Math.min(120, Math.round(+a.mins || 0))) } } }); return { ok: true, ...govView() }; }
    case 'proofReset': proof.reset(); return { ok: true, msg: 'A new run starts now.', ...govView() };
    case 'proofCheck': { const items = await hardwareCheck(); proof.setCheck(items); const good = items.filter(i => i.ok === true).length; return { ok: true, msg: `Checked ${items.length}: ${good} good${items.length - good ? `, ${items.length - good} to look at` : ''}.`, ...govView() }; }
    case 'save': { const p = a.patch || {}, out = {};
      if (typeof p.enabled === 'boolean') out.enabled = p.enabled;
      if (p.display !== undefined) out.display = p.display == null ? null : String(p.display).slice(0, 40);
      for (const k of ['nightAt']) if (/^\d{1,2}:\d{2}$/.test(p[k] || '')) out[k] = p[k];
      if (['household', 'everything'].includes(p.view)) out.view = p.view;
      if (LOOKS.includes(p.look)) out.look = p.look;
      for (const k of ['care', 'wave', 'magnetic']) if (typeof p[k] === 'boolean') out[k] = p[k];
      if (p.auto && typeof p.auto === 'object') out.auto = Object.fromEntries(Object.entries(p.auto).filter(([, v]) => typeof v === 'boolean'));
      if (Array.isArray(p.people)) out.people = p.people.slice(0, 4).map((x, i) => ({ id: h.people[i]?.id || clean(x.id, 20) || `p${i}`, name: clean(x.name, 24) || `Person ${i + 1}`, color: /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : h.people[i]?.color || '#e0a35a', ip: /^[\d.]*$/.test(x.ip || '') ? (x.ip || '') : '' }));
      if (Array.isArray(p.tvs)) out.tvs = p.tvs.slice(0, 4).map((x, i) => ({ id: h.tvs[i]?.id || `tv${i}`, name: clean(x.name, 30) || `TV ${i + 1}`, room: clean(x.room, 30), ip: /^[\d.]*$/.test(x.ip || '') ? (x.ip || '') : '', jfDevice: clean(x.jfDevice, 40) }));
      if (p.ps4) out.ps4 = { ip: /^[\d.]*$/.test(p.ps4.ip || '') ? (p.ps4.ip || '') : '', room: clean(p.ps4.room, 30) || 'Living room' };
      if (Array.isArray(p.rooms)) out.rooms = p.rooms.map(r => clean(r, 30)).filter(Boolean).slice(0, 8);
      if (p.cameraRooms) out.cameraRooms = Object.fromEntries(Object.entries(p.cameraRooms).slice(0, 20).map(([k, v]) => [String(k), clean(v, 30)]));
      if (p.weather) out.weather = { units: p.weather.units === 'c' ? 'c' : 'f', alerts: p.weather.alerts !== false, place: h.weather.place };
      S.save({ home: out });
      if (Array.isArray(p.tvs) || p.ps4 || p.people) restart();
      ctx.onEnabled?.(); return { ok: true, ...setupView() }; }
    case 'tvKey': { const tv = h.tvs.find(t => t.id === a.id); if (!tv) return { ok: false }; S.setSecrets({ [`sonyPsk:${tv.id}`]: clean(a.key, 64) || null }); const r = await sony.test(tv); sony.refresh().then(push); return { ...r, ...setupView() }; }
    case 'onair': { const p = a.patch || {}, o = { ...(h.onair || {}) };
      if (typeof p.enabled === 'boolean') o.enabled = p.enabled;
      if (typeof p.frame === 'boolean') o.frame = p.frame;
      if (p.channel !== undefined) o.channel = clean(p.channel, 60);
      if (p.repo !== undefined) { const r = clean(p.repo, 140).replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$|\/+$/g, ''); if (r && !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r)) return { ok: false, msg: 'Type the repo as owner/name.', ...setupView() }; o.repo = r; }
      if (p.branch !== undefined) { const b = clean(p.branch, 80) || 'now-playing'; if (!/^[A-Za-z0-9_./-]+$/.test(b)) return { ok: false, msg: 'That branch name has odd characters.', ...setupView() }; o.branch = b; }
      if (p.ffmpeg !== undefined) o.ffmpeg = clean(p.ffmpeg, 260);
      S.save({ home: { onair: o } }); if (o.enabled) onair.tick().then(push).catch(() => {}); return { ok: true, ...setupView() }; }
    case 'onairToken': S.setSecrets({ onairGithub: clean(a.token, 255) || null }); return { ok: true, msg: a.token ? 'Token saved.' : 'Token removed.', ...setupView() };
    case 'onairNow': { const r = await onair.tick(true); return { ...(r || { ok: false }), ...setupView() }; }
    case 'jellyfin': { const base = clean(a.base, 200).replace(/\/+$/, ''); if (base && !/^https?:\/\/[^\s/]+/i.test(base)) return { ok: false, msg: 'The address starts with http:// or https://', ...setupView() };
      S.save({ jellyfin: { ...(S.get().jellyfin || {}), base } }); if (a.key) S.setSecrets({ jellyfin: clean(a.key, 80) }); return { ok: true, msg: 'Jellyfin saved.', ...setupView() }; }
    case 'tvTest': { const tv = h.tvs.find(t => t.id === a.id); return tv ? sony.test(tv) : { ok: false }; }
    case 'hueFind': return { ok: true, bridges: await hue.discover() };
    case 'huePair': { const ip = String(a.ip || h.hue.ip || '').trim(); if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return { ok: false, msg: 'Type the bridge address (like 192.168.1.40), or press Find.' };
      const r = await hue.pair(ip).catch(e => ({ ok: false, msg: `No Hue bridge at ${ip}: ${e.message}` })); if (!r.ok) return r;
      S.save({ home: { hue: { ip, id: r.id } } }); S.setSecrets({ hueKey: r.key }); restart(); return { ok: true, msg: 'Hue bridge paired.', ...setupView() }; }
    case 'hueForget': S.setSecrets({ hueKey: null }); S.save({ home: { hue: { ip: '', id: '' } } }); restart(); return { ok: true, ...setupView() };
    case 'blinkSignIn': { const r = await blink.signIn(String(a.email || '').trim(), String(a.password || '')); return { ...r, ...setupView() }; }
    case 'blink2fa': { const r = await blink.verify(a.code); push(); return { ...r, ...setupView() }; }
    case 'blinkOut': blink.signOut(); return { ok: true, ...setupView() };
    case 'ps4Pair': return { ...(await ps4.pairStart()), ...setupView() };
    case 'ps4Pin': return { ...(await ps4.pairPin(a.pin)), ...setupView() };
    case 'ps4Forget': return { ...ps4.forget(), ...setupView() };
    case 'place': { const list = await weather.geocode(a.q).catch(() => []); if (a.pick != null && list[a.pick]) { S.save({ home: { weather: { ...h.weather, place: list[a.pick] } } }); weather.refresh().then(push); return { ok: true, ...setupView() }; } return { ok: true, places: list }; }
    case 'calUrl': { const p = h.people.find(x => x.id === a.who); if (!p) return { ok: false }; const u = String(a.url || '').trim(); if (u && !/^(https|webcal):\/\/\S+$/i.test(u)) return { ok: false, msg: 'Paste the address that starts with https://calendar.google.com/…' };
      S.setSecrets({ [`calUrl:${p.id}`]: u || null }); calendar.clear(p.id); await refreshCal(); push(); return { ok: true, msg: cal.errors.find(e => e.startsWith(p.name)) || (u ? `${p.name}'s calendar added.` : 'Removed.'), ...setupView() }; }
    case 'presenceScan': { const t = await presence.arpTable().catch(() => new Map()); return { ok: true, devices: [...t].map(([mac, ip]) => ({ mac, ip })).slice(0, 60) }; }
  }
  return setupView();
}
// ---------- 0.25.0 Proof, Who can do what, Activity ----------
function govView(a = {}) {
  const h = H(), g = perms.grid(h), act = audit.read({ limit: 300 });
  return { ok: true, proof: proof.view(h.proofMinutes, g.cols.length, audit.read({ since: proof.view(h.proofMinutes).start, limit: 1e6 }).length), perms: g,
    activity: act.map(r => ({ t: r.t, who: r.who, whoName: r.whoName, from: r.from, device: r.device, action: r.action, on: r.on, result: r.result, note: r.note })), keepDays: audit.KEEP_DAYS,
    people: h.people.map(p => ({ id: p.id, name: p.name, color: p.color })) };
}
// read-only device checks, the same ones the minute check uses; no camera picture (each one costs Blink battery)
function proofDevices() {
  const h = H(), out = [];
  if (h.hue.ip && ctx.config.secret('hueKey')) out.push({ id: 'hue', name: 'Hue bridge', check: 'answers the light list', up: !!hue.view().ok });
  for (const t of h.tvs.filter(t => t.ip)) out.push({ id: `tv:${t.id}`, name: t.name, check: 'answers power status', up: !!sony.view().find(x => x.id === t.id)?.ok });
  if (h.ps4.ip) out.push({ id: 'ps4', name: 'PS4', check: 'answers on the network (rest counts as up)', up: !!ps4.view().ok });
  if (blink.view().signedIn) out.push({ id: 'blink', name: 'Blink cameras', check: 'sign-in still good', up: blink.view().ok !== false });
  return out;
}
async function hardwareCheck() {
  const h = H(), items = [], hub = ctx.hubState?.() || {};
  items.push({ name: 'Hub window on the TV', ok: !h.enabled ? false : !!hub.shown, note: !h.enabled ? 'Hub is off: turn on "Show the Hub" above' : hub.shown ? `showing on ${hub.display || 'the TV'}` : 'hidden: tray menu › Show the Hub' });
  if (h.hue.ip && ctx.config.secret('hueKey')) { await hue.refresh().catch(() => {}); const v = hue.view(); items.push({ name: 'Hue bridge paired', ok: !!v.ok, note: v.ok ? `${v.lights.length} light${v.lights.length === 1 ? '' : 's'}` : (v.error || 'not answering') }); }
  else items.push({ name: 'Hue bridge paired', ok: null, note: 'not set up yet' });
  for (const t of h.tvs) { if (!t.ip) { items.push({ name: t.name, ok: null, note: 'no address yet' }); continue; } const r = await sony.test(t).catch(e => ({ ok: false, msg: e.message })); items.push({ name: t.name, ok: !!r.ok, note: r.ok ? 'answers power status' : r.msg }); }
  if (h.ps4.ip) { await ps4.refresh().catch(() => {}); const v = ps4.view(); items.push({ name: 'PS4', ok: !!v.ok && !!ctx.config.secret('ps4Cred'), note: !v.ok ? 'not answering: turn it on or to rest mode' : ctx.config.secret('ps4Cred') ? `${v.power === 'on' ? 'on' : 'in rest mode'}, paired` : 'answers, not paired yet' }); }
  else items.push({ name: 'PS4', ok: null, note: 'no address yet' });
  if (blink.view().signedIn) { await blink.refresh().catch(() => {}); const v = blink.view(); items.push({ name: 'Blink signed in', ok: v.ok !== false, note: v.ok !== false ? `${v.cameras.length} camera${v.cameras.length === 1 ? '' : 's'}` : (v.error || 'sign in again') }); }
  else items.push({ name: 'Blink signed in', ok: null, note: 'not signed in yet' });
  const pres = presence.view();
  for (const p of h.people) items.push({ name: `${p.name}'s phone seen`, ok: pres[p.id]?.tracked ? pres[p.id].home !== null : null, note: !pres[p.id]?.tracked ? 'no phone address yet' : pres[p.id].home ? 'home' : pres[p.id].home === false ? 'out (or asleep)' : 'checking…' });
  return items;
}
function setupView() {
  const h = H(), S = ctx.config;
  return { ok: true, home: { ...h, look: lookOf(h.look) }, hue: { paired: !!S.secret('hueKey'), ok: hue.view().ok, error: hue.view().error, lights: hue.view().lights.map(l => ({ id: l.id, name: l.name, room: l.room })) },
    tvs: sony.view(), ps4: ps4.view(), blink: { ...blink.view(), cameras: blink.view().cameras.map(({ img, ...c }) => ({ ...c, room: camRoom(c) })) }, weather: { place: h.weather.place, ok: weather.view().ok, error: weather.view().error },
    calendars: h.people.map(p => ({ id: p.id, name: p.name, set: !!S.secret(`calUrl:${p.id}`) })), calErrors: cal.errors, presence: presence.view(), onair: onair.view() };
}

// ---------- start ----------
let pushT = null;
function push() { clearTimeout(pushT); pushT = setTimeout(() => { try { ctx.toHub('home', view()); } catch {} }, 150); }
async function refreshCal() {
  const people = H().people.map(p => ({ id: p.id, name: p.name, url: ctx.config.secret(`calUrl:${p.id}`) }));
  try { cal = await calendar.days(people); } catch (e) { cal = { ...cal, errors: [e.message] }; }
}
async function refreshAll() { await Promise.all([hue.refresh(), sony.refresh(), ps4.refresh(), blink.refresh(), weather.refresh(), refreshCal(), tvMedia().catch(() => {})]); push(); }
function restart() {
  const S = ctx.config;
  hue.start({ cfg: () => H().hue, key: () => S.secret('hueKey'), onChange: push });
  sony.start({ tvs: () => H().tvs.filter(t => t.ip), psk: (id) => S.secret(`sonyPsk:${id}`), onChange: push });
  ps4.start({ cfg: () => H().ps4, secret: () => S.secret('ps4Cred'), setSecret: (v) => S.setSecrets({ ps4Cred: v }), store: ctx.store, onChange: push });
  presence.start({ people: () => H().people, store: ctx.store, onChange: (_v, e) => { if (e?.home) arrived(e.who, e.awayFor); push(); } });
}
function init(c) {
  ctx = c; jf.init(c.config); onair.init({ config: c.config, log: (action, on, result, note) => autoLog(action, on, result, note) });
  try { audit.init(require('electron').app.getPath('userData')); } catch {}
  proof.init({ store: c.store, devices: proofDevices });
  if (!H().people?.length) return; // defaults always have people; guard for broken settings
  restart();
  blink.start({ secret: () => ctx.config.secret('blinkAuth'), setSecret: (v) => ctx.config.setSecrets({ blinkAuth: v }), onChange: push,
    onMotion: (m) => { push(); if (Date.now() - m.at < 10 * 60e3) ctx.motion?.(m); } });
  weather.start({ cfg: () => H().weather, onChange: push });
  refreshCal().then(push); setInterval(() => refreshCal().then(push), 10 * 60e3);
  setInterval(() => { tvMedia().then(() => automate()).catch(() => {}).finally(push); }, 60e3);
  setInterval(() => { try { if (H().enabled) proof.tick(); } catch {} }, 60e3); // 0.25.0 Proof: once a minute while the Hub is on
  setTimeout(() => tvMedia().then(push).catch(() => {}), 8000);
  setInterval(() => { onair.tick().catch(() => {}); }, 60e3); // Share what's on (off until turned on in Settings)
}
module.exports = { init, view, op, setup, setupView, govView, push, SCENES, perms, audit, proof, _test: { nightNow, chores, choresView, list, timersView, clanEvents } };
