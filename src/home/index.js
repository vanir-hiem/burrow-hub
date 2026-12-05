// The Hub: Burrow Buddy's smart home screen for the TV above the desk (approved Hub mock-up v4, 2026-12-05).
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
function view() {
  const h = H(), b = blink.view(), tvs = sony.view(), p = ps4.view(), w = weather.view(), pres = presence.view();
  const people = h.people.map(x => ({ id: x.id, name: x.name, color: x.color, home: pres[x.id]?.home ?? null, since: pres[x.id]?.since || null, tracked: !!pres[x.id]?.tracked }));
  const rooms = h.rooms.map(r => ({ name: r, lights: lightsIn(r).map(l => ({ id: l.id, name: l.name, on: l.on, bri: l.bri, color: !!l.color, xy: l.xy, mirek: l.mirek })),
    tvs: h.tvs.filter(t => t.room === r).map(t => ({ id: t.id, name: t.name, power: t.ip ? (tvs.find(x => x.id === t.id)?.power || 'unknown') : 'setup' })), ps4: h.ps4.room === r && h.ps4.ip ? { power: p.power, game: p.game } : null,
    cameras: b.cameras.filter(c => camRoom(c) === r).map(c => ({ id: c.id, name: c.name, armed: c.armed, enabled: c.enabled, lastMotion: c.lastMotion })),
    bridge: h.hue.ip && r === (h.hue.room || 'Living room'), pc: r === (h.pcRoom || 'Living room'), scene: roomScene(r) }));
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  return {
    enabled: !!h.enabled, at: Date.now(), view: h.view || 'household', care: h.care !== false, night: nightNow(), nightAt: h.nightAt || '00:30', bedtimeAt, scene: lastScene,
    people, rooms,
    weather: w.ok ? { now: w.now, today: w.today, tomorrow: w.tomorrow, hours: w.hours.filter((_, i) => i % 2 === 0).slice(0, 4), coming: w.coming, place: w.place } : { error: w.error, place: w.place },
    alerts: (w.alerts || []).filter(a => !(H().dismissed || []).includes(a.id)),
    calendar: { start: cal.start, events: [...cal.events, ...clanEvents()].sort((a, b) => a.start - b.start), errors: cal.errors },
    cameras: { signedIn: b.signedIn, ok: b.ok, error: b.error, armed: b.armed, list: b.cameras.map(c => ({ ...c, room: camRoom(c) })), events: b.events.filter(e => e.at > t0.getTime()).slice(0, 8) },
    tvs: h.tvs.map(t => ({ id: t.id, name: t.name, room: t.room, power: t.ip ? 'unknown' : 'setup', ...(tvs.find(x => x.id === t.id) || {}), playing: nowTv[t.id] || null })), ps4: h.ps4.ip ? { ...p, room: h.ps4.room } : null,
    hue: { ok: hue.view().ok, error: hue.view().error, paired: !!ctx.config.secret('hueKey'), scenes: hue.view().scenes.slice(0, 30) },
    jellyfin: { streams: (ctx.latest.media?.nowPlaying || []).map(s => ({ user: s.user, title: s.title, device: s.device, paused: s.paused })) },
    list: ctx.store.get('home.list', []).slice(0, 40), chores: choresView(), timers: timersView(),
    health: health(), recap, picks, buddy: buddyLine(), buddyName: ctx.config.get().owner?.rsn || 'Your buddy', follow: (h.auto || {}).lightsFollow !== false, units: h.weather?.units || 'f'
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
  return { ok: !probs.length && !down.length, problems: probs.slice(0, 4).map(p => p.title), down: down.map(s => s.name).slice(0, 6) };
}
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
  try { await s.run(); lastScene = { id, name: s.name, at: Date.now() }; ctx.store.log('home.scene', { id, from }); push(); return { ok: true, msg: `${s.name} is on.` }; }
  catch (e) { return { ok: false, msg: `${s.name}: ${e.message}` }; }
}

// ---------- automations (every minute) ----------
const once = (key) => { const k = `home.once.${key}`; if (ctx.store.get(k) === day()) return false; ctx.store.set(k, day()); return true; };
async function automate() {
  const a = H().auto || {}, now = new Date(), w = weather.view();
  // patio light follows the sun: on at sunset, off with Bedtime (or at the night time)
  if (a.patioSun !== false && w.today?.sunset && Date.now() >= w.today.sunset && now.getHours() >= 12 && once('patioOn')) {
    await each(lightsWhere(['Patio']), l => hue.set(l.id, { bri: H().patioBri || 40, color: 'warm' }));
  }
  // lights follow the movie on a TV after dark: dim while playing, brighter when paused
  if (a.lightsFollow !== false && hue.view().ok) for (const tv of H().tvs) {
    const p = nowTv[tv.id], dark = !w.today || Date.now() > w.today.sunset - 20 * 60e3 || Date.now() < w.today.sunrise;
    const want = !p?.title || !dark ? null : p.paused ? 40 : 15, was = follow[tv.id] ?? null;
    if (want !== was) { follow[tv.id] = want; if (want != null) await each(lightsWhere([tv.room]).filter(l => l.on || want), l => hue.set(l.id, { bri: want, color: 'warm' })); }
  }
  // 1 AM: anything left on?
  if (a.leftOn !== false && now.getHours() === 1 && now.getMinutes() < 2 && once('leftOn')) {
    const on = [...H().tvs.filter(t => sony.view().find(x => x.id === t.id)?.power === 'on').map(t => t.name), ...(ps4.view().power === 'on' ? ['PS4'] : []), ...allLights().filter(l => l.on && !lightsWhere(['Patio']).some(p => p.id === l.id)).map(l => l.name)];
    if (on.length) ctx.say(`${on.slice(0, 3).join(', ')}${on.length > 3 ? ` and ${on.length - 3} more` : ''} still on. Bedtime turns everything off.`, [{ label: 'Bedtime', id: 'home:scene:bedtime' }]);
  }
  // PS4 bedtime nudge after 11 PM, once a night, when a game has run more than an hour today
  const p = ps4.view(); if (a.ps4Nudge !== false && p.game && now.getHours() >= 23 && (p.today?.mins || 0) >= 60 && once('ps4Nudge')) ctx.say(`${p.game} for ${Math.round(p.today.mins / 6) / 10} h today. One more and then bed?`);
  // own timers: say when done
  const T = ctx.store.get('home.timers', []); let told = false;
  for (const t of T) if (!t.told && t.endAt <= Date.now()) { t.told = told = true; ctx.say(`${t.name} is done.`); }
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
  scene('arriving', 'arrival').catch(() => {}); push();
}

// ---------- ops (Hub, panel, phone) ----------
async function op(a = {}, from = 'Hub') {
  const h = H();
  switch (a.op) {
    case 'view': return view();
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
    case 'refresh': await refreshAll(); return view();
  }
  return { ok: false, msg: 'Unknown Hub action.' };
}
// Settings › Hub
async function setup(a = {}) {
  const h = H(), S = ctx.config;
  switch (a.op) {
    case 'save': { const p = a.patch || {}, out = {};
      if (typeof p.enabled === 'boolean') out.enabled = p.enabled;
      if (p.display !== undefined) out.display = p.display == null ? null : String(p.display).slice(0, 40);
      for (const k of ['nightAt']) if (/^\d{1,2}:\d{2}$/.test(p[k] || '')) out[k] = p[k];
      if (['household', 'everything'].includes(p.view)) out.view = p.view;
      if (typeof p.care === 'boolean') out.care = p.care;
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
function setupView() {
  const h = H(), S = ctx.config;
  return { ok: true, home: { ...h }, hue: { paired: !!S.secret('hueKey'), ok: hue.view().ok, error: hue.view().error, lights: hue.view().lights.map(l => ({ id: l.id, name: l.name, room: l.room })) },
    tvs: sony.view(), ps4: ps4.view(), blink: { ...blink.view(), cameras: blink.view().cameras.map(({ img, ...c }) => ({ ...c, room: camRoom(c) })) }, weather: { place: h.weather.place, ok: weather.view().ok, error: weather.view().error },
    calendars: h.people.map(p => ({ id: p.id, name: p.name, set: !!S.secret(`calUrl:${p.id}`) })), calErrors: cal.errors, presence: presence.view() };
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
  ctx = c; jf.init(c.config);
  if (!H().people?.length) return; // defaults always have people; guard for broken settings
  restart();
  blink.start({ secret: () => ctx.config.secret('blinkAuth'), setSecret: (v) => ctx.config.setSecrets({ blinkAuth: v }), onChange: push,
    onMotion: (m) => { push(); if (Date.now() - m.at < 10 * 60e3) ctx.motion?.(m); } });
  weather.start({ cfg: () => H().weather, onChange: push });
  refreshCal().then(push); setInterval(() => refreshCal().then(push), 10 * 60e3);
  setInterval(() => { tvMedia().then(() => automate()).catch(() => {}).finally(push); }, 60e3);
  setTimeout(() => tvMedia().then(push).catch(() => {}), 8000);
}
module.exports = { init, view, op, setup, setupView, push, SCENES, _test: { nightNow, chores, choresView, list, timersView, clanEvents } };
