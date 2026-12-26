// Burrow Hub: the smart home screen on the TV above the desk (approved mock-up v4).
// Everything comes from the main process as one view (src/home/index.js view()); taps go back as Hub ops.
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IC = BurrowUI.icon;
const SWATCH = [['warm', '#f0a95a'], ['red', '#e5544b'], ['magenta', '#d94fb0'], ['blue', '#4f7fe8'], ['cyan', '#3fc3d6'], ['green', '#55b96a']]; // what the lamp will look like
const SCENES = [['movie', 'Movie night'], ['raid', 'Raid night'], ['bedtime', 'Bedtime'], ['leaving', 'Leaving']];
const tm = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const hr = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric' });
const ago = (t) => { const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : tm(t); };
const dur = (m) => m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} m` : `${m} m`;

let V = null, brand = null, sayLine = null, wakeUntil = 0, sheet = null, pickOn = 0, busy = {}, shift = { x: 0, y: 0 };

// ---------- scaling to the TV and TV care ----------
function fit() {
  const hub = $('#hub'), k = Math.min(innerWidth / 1920, innerHeight / 1080);
  const ox = (innerWidth - 1920 * k) / 2 + shift.x, oy = (innerHeight - 1080 * k) / 2 + shift.y;
  hub.style.transform = `translate(${ox}px,${oy}px) scale(${k})`;
}
addEventListener('resize', fit);
// TV care: move everything a few pixels every 10 minutes so nothing sits on the same pixels all day
setInterval(() => { if (V?.care === false) shift = { x: 0, y: 0 }; else shift = { x: Math.round(Math.random() * 8 - 4), y: Math.round(Math.random() * 6 - 3) }; fit(); }, 10 * 60e3);

// ---------- talking to the app ----------
const toast = (msg) => { if (msg) BurrowUI.message(msg); };
async function act(a, key) {
  if (key) { if (busy[key]) return null; busy[key] = true; render(); }
  try { const r = await window.hub.invoke(a); if (r && r.ok === false && r.msg) toast(r.msg); else if (r?.msg && a.op !== 'view') toast(r.msg); return r; }
  catch (e) { toast(e.message); return null; }
  finally { if (key) { delete busy[key]; render(); } }
}

// ---------- pieces ----------
const mark = (k, text) => `<span class="bu-state" data-s="${k || 'off'}">${text}</span>`;
const sub = (parts) => parts.filter(Boolean).join(', ');
const nav = (id, label, cls, items) => `<nav class="bu-tabs bu-in ${cls}" id="${esc(id)}" data-bu-nav aria-label="${esc(label)}">${items}</nav>`; // the id lets draw() keep the element, so the thread can glide
const tab = (here, data, name, off) => `<button class="bu-tab" ${here ? 'aria-current="true"' : ''} ${data} ${off ? 'disabled' : ''}>${esc(name)}</button>`;
const head = (name, small = '', acts = '') => `<h2><span>${name}</span>${small ? `<small>${esc(small)}</small>` : ''}${acts ? `<span class="acts">${acts}</span>` : ''}</h2>`;
const btn = (data, name, more = '') => `<button class="bu-btn2" ${data} ${more}>${name}</button>`;
const sky = (now) => `${now.temp}°, ${esc(now.text.toLowerCase())}`;
function topBar(v) {
  const d = new Date(), w = v.weather || {}, ppl = v.people || [];
  const wx = w.now ? `<div><p class="say">${sky(w.now)}</p><small>High ${w.today?.hi ?? '–'}°, low ${w.today?.lo ?? '–'}°${w.today?.sunset ? `, sunset ${tm(w.today.sunset)}` : ''}</small></div>
    <div class="hrs">${(w.hours || []).map(h => `<span>${hr(h.at)}<b>${h.temp}°</b>${h.wet ? esc(h.wet) : ''}</span>`).join('')}</div>`
    : `<div><p class="say">Weather</p><small>${esc(w.error || 'Pick your town in Settings › Hub')}</small></div><div></div>`;
  const many = ppl.length > 2; // then there is only room for the marks
  const people = ppl.map(p => { const idk = p.tracked && p.home == null; return mark(p.home === true ? 'ok' : 'off', `<b>${esc(p.name)}</b><small${idk ? ' class="idk" title="not known yet"' : ''}>${!p.tracked ? 'add phone' : idk ? (many ? '?' : 'not known yet') : p.home ? (p.since && Date.now() - p.since < 12 * 3600e3 ? `home ${tm(p.since)}` : 'home') : 'out'}</small>`); }).join('');
  return `<header class="top"><div class="clk"><time id="clk">${tm(d).replace(/\s?[AP]M/i, '')}</time><span><b>Burrow Hub</b><span id="dte">${tm(d).replace(/^[\d:]+\s?/, '')}</span><span>${d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}</span></span></div>
    ${wx}<div class="who"><div class="ppl ${many ? 'many' : ''}">${people}</div>
    ${nav('scenes', 'Scenes', 'scenes', SCENES.map(([id, name]) => tab(v.scene?.id === id && Date.now() - v.scene.at < 6 * 3600e3, `data-scene="${id}"`, name, busy['sc' + id])).join(''))}</div></header>`;
}
function alerts(v) {
  return (v.alerts || []).slice(0, 1).map(a => `<div class="warnl">${mark('warn', '')}<span><b>${esc(a.event)}</b>${a.starts ? `, ${esc(spanText(a.starts, a.ends))}` : ''}. ${esc(a.tip || '')} <small>National Weather Service</small></span><button class="bu-btn3" data-dismiss="${esc(a.id)}">Hide</button></div>`).join('');
}
function spanText(s, e) { const day = (t) => new Date(t).toDateString() === new Date().toDateString() ? '' : ` ${new Date(t).toLocaleDateString([], { weekday: 'short' })}`; return `${tm(s)}${day(s)}${e ? ` to ${tm(e)}${day(e)}` : ''}`; }
const sharedName = (ppl) => (ppl.length === 2 ? 'Both' : 'Shared');
function calendar(v) {
  const c = v.calendar || { events: [] }, start = c.start || new Date().setHours(0, 0, 0, 0), from = start + 8 * 3600e3, to = start + 24 * 3600e3, span = to - from;
  if (!c.events.length) return `<section class="hp cal">${head('Today')}<p class="bu-quiet">${c.errors?.length ? esc(c.errors[0]) : 'Add your calendars in Settings › Hub.'}</p></section>`;
  const ppl = v.people || [], order = [...ppl.map(p => p.id), 'both', 'clan'];
  const color = (w) => ppl.find(p => p.id === w)?.color || (w === 'both' ? 'var(--bu-here)' : 'var(--bu-muted)');
  const today = c.events.filter(e => e.start < to && e.end > start), timed = today.filter(e => !e.allDay && e.end > from).sort((a, b) => order.indexOf(a.who) - order.indexOf(b.who) || a.start - b.start), allDay = today.filter(e => e.allDay);
  const hrs = Array.from({ length: 7 }, (_, i) => `<span style="left:${(i + 1) * 12.5}%">${hr(from + (i + 1) * 2 * 3600e3)}</span>`).join('');
  // everyone keeps to their own row where it is free, or uses another that is; a new one only when all are taken
  const rows = [], rowOf = timed.map(e => { const free = (r) => r.end <= e.start; let i = rows.findIndex(r => r.who === e.who && free(r)); if (i < 0) i = rows.findIndex(free); if (i < 0) i = rows.length < 8 ? rows.push({ who: e.who }) - 1 : 7; rows[i].end = Math.max(e.end, e.start + span * 0.03); return i; }), n = Math.max(2, rows.length);
  const ev = timed.map((e, i) => { const l = Math.max(0, (e.start - from) / span), r = Math.min(1, (e.end - from) / span);
    // the bar is as long as the event; its words may run on to the next event in the row
    const next = Math.min(1, ...timed.filter((x, j) => rowOf[j] === rowOf[i] && x.start > e.start).map(x => (x.start - from) / span)), room = Math.max(0.03, next - l), where = e.where || (e.who === 'both' ? sharedName(ppl).toLowerCase() : '');
    return `<div class="ce ${e.end < Date.now() ? 'past' : ''}" style="--c:${esc(color(e.who))};--row:${rowOf[i]};left:${(l * 100).toFixed(2)}%;width:${(room * 100).toFixed(2)}%"><i style="width:${(Math.min(1, Math.max(0.03, r - l) / room) * 100).toFixed(2)}%"></i><b>${esc(e.title)}</b>${where ? `<small>${esc(where)}</small>` : ''}</div>`; }).join('');
  const nowX = (Date.now() - from) / span;
  const nowL = nowX >= 0 && nowX <= 1 ? `<i class="now" style="left:${(nowX * 100).toFixed(2)}%" title="now"></i>` : '';
  const tmr = c.events.filter(e => e.start >= to && e.start < to + 864e5), who = (e) => e.who === 'both' ? sharedName(ppl).toLowerCase() : e.who === 'clan' ? 'clan' : (ppl.find(p => p.id === e.who)?.name || '');
  const legend = [...ppl.map(p => [p.color, p.name]), ...(ppl.length > 1 || c.events.some(e => e.who === 'both') ? [[color('both'), sharedName(ppl)]] : []), ...(c.events.some(e => e.who === 'clan') ? [[color('clan'), 'Clan']] : [])].map(([k, name]) => `<span><i style="--c:${esc(k)}"></i>${esc(name)}</span>`).join('');
  const right = [allDay.length ? `<h3>All day</h3>${allDay.slice(0, 2).map(e => `<p>${esc(sub([e.title, who(e)]))}</p>`).join('')}` : '',
    '<h3>Tomorrow</h3>', ...tmr.slice(0, allDay.length ? 2 : 3).map(e => `<p><span class="bu-quiet">${e.allDay ? 'All day' : tm(e.start)}</span> ${esc(sub([e.title, who(e)]))}</p>`),
    tmr.length > (allDay.length ? 2 : 3) ? `<p class="bu-quiet">+${tmr.length - (allDay.length ? 2 : 3)} more</p>` : tmr.length ? '' : '<p class="bu-quiet">Nothing yet</p>'].join('');
  return `<section class="hp cal"><div class="tl"><h2><span>Today</span><small class="leg">${legend}</small></h2>
    <div class="day ${n > 2 ? 'thin' : ''}" style="--n:${n}"><div class="hrsl">${hrs}</div>${nowL}${ev}</div></div><div class="tmr">${right}</div></section>`;
}
function lightRow(l, note) {
  const pct = l.on ? Math.max(1, Math.round(l.bri || 0)) : 0, name = esc(l.name);
  return `<div class="light"><button data-light="${esc(l.id)}" data-on="${l.on ? 1 : 0}" aria-pressed="${!!l.on}">${mark(l.on ? 'ok' : 'off', name)}</button><input class="sl" type="range" step="1" style="--v:${pct}%" value="${pct}" data-bri="${esc(l.id)}" aria-label="${name} brightness"><output>${l.on ? `${pct}%` : 'Off'}</output>${note ? `<small>${esc(note)}</small>` : ''}</div>`;
}
function rooms(v) {
  const hue = v.hue || {}, n = (v.rooms || []).reduce((a, r) => a + r.lights.length, 0);
  const small = !hue.paired ? 'Hue not paired yet' : hue.ok ? `Hue bridge, ${n} light${n === 1 ? '' : 's'}, live` : (hue.error || 'Hue bridge not answering');
  const body = (v.rooms || []).map(r => {
    const c = [];
    if (r.bridge) c.push([hue.ok ? 'ok' : 'bad', 'Hue bridge']);
    if (r.pc) c.push(['ok', 'This PC']);
    for (const t of r.tvs) { const tv = (v.tvs || []).find(x => x.id === t.id); c.push([t.power === 'on' ? 'ok' : '', `${t.brand} TV, ${t.power === 'setup' ? 'not set up' : t.power === 'on' ? (tv?.playing ? 'Jellyfin' : tv?.app || tv?.inputTitle || 'on') : t.power === 'unknown' ? 'not answering' : 'standby'}`]); }
    for (const g of r.consoles || []) c.push([g.power === 'on' || g.power === 'wifi' ? 'ok' : '', `${g.name}, ${(g.power === 'on' && g.game) || GAME[g.power][0].toLowerCase() + GAME[g.power].slice(1)}`]);
    for (const cam of r.cameras) { const m = cam.lastMotion && Date.now() - cam.lastMotion < 3600e3; c.push([m ? 'bad' : cam.armed ? 'ok' : '', `${/window/i.test(cam.name) ? 'Window camera' : 'Camera'}, ${m ? `motion ${tm(cam.lastMotion)}` : armedText(cam).toLowerCase()}`]); }
    const lights = r.lights.map(l => lightRow(l, r.name === 'Patio' && v.weather?.today?.sunset ? `On at sunset ${tm(v.weather.today.sunset)}, off at Bedtime` : '')).join('');
    const sw = r.lights.length ? `<span class="bu-swatches" data-room="${esc(r.name)}" role="group" aria-label="${esc(r.name)} colour">${SWATCH.map(([k, c]) => `<button data-color="${k}" title="${k}" aria-label="${esc(r.name)}, ${k}" style="background:${c}"></button>`).join('')}</span>` : '';
    const state = r.name === 'Patio' && r.lights.length ? 'Follows the sun' : r.scene || (r.lights.some(l => l.on) ? 'On' : r.lights.length ? 'Off' : '');
    return `<div class="room"><div class="rh"><b>${esc(r.name)}</b><small>${esc(state)}</small>${sw}</div>${lights}${c.length ? `<div class="facts">${c.map(([k, t]) => mark(k, esc(t))).join('')}</div>` : ''}</div>`;
  }).join('');
  return `<section class="hp rooms">${head('Rooms', small, hue.ok ? btn('data-alloff', 'All off') : '')}${body}</section>`;
}
// Reolink and Nest have nothing to arm: they are simply on
const armedText = (x) => (x.online === false ? 'Offline' : x.armed == null ? 'On' : x.armed ? 'Armed' : 'Off');
const camMark = (x) => mark(x.online === false || x.armed === false ? 'off' : 'ok', armedText(x));
function alarmRow(a) {
  const now = !a.online ? 'not answering' : a.sounding ? a.sounding : { off: 'Off', home: 'Home', away: 'Away' }[a.mode] ? '' : 'not known'; // the tabs say the rest
  const open = a.open?.length ? `open: ${a.open.slice(0, 2).join(', ')}${a.open.length > 2 ? ` and ${a.open.length - 2} more` : ''}` : '', name = a.kind === 'alarm' ? 'Ring alarm' : 'Ring mode';
  return `<div class="alarm ${a.sounding ? 'loud' : ''}"><b>${name}</b><small>${esc(sub([a.name, open]))}</small>${now ? mark(a.sounding ? 'bad' : 'off', `<b>${esc(now)}</b>`) : ''}
    ${nav(`al-${a.id}`, name, '', [['off', 'Off'], ['home', 'Home'], ['away', 'Away']].map(([k, t]) => tab(a.mode === k, `data-alarm="${esc(a.id)}" data-mode="${k}"`, t, busy['al' + a.id] || !a.online)).join(''))}</div>`;
}
function cameras(v) {
  const c = v.cameras || {}, list = (c.list || []).slice().sort((a, b) => (b.lastMotion || 0) - (a.lastMotion || 0));
  if (!c.signedIn) return `<section class="hp cameras">${head('Cameras')}<p class="bu-quiet">${esc(c.error || 'Add Blink, Ring, Reolink or Nest cameras in Settings › Hub to see them here.')}</p></section>`;
  const tile = (x) => { const m = x.lastMotion && Date.now() - x.lastMotion < 30 * 60e3;
    return `<button class="cam ${m ? 'mo' : ''} ${x.img ? 'pic' : ''} ${busy['snap' + x.id] ? 'snapping' : ''}" data-bu-object data-snap="${esc(x.id)}">${x.img ? `<img src="${esc(x.img)}" alt="">` : '<em>no picture yet</em>'}<span class="tag">${m ? '<b>Motion</b>' : x.thumbAt ? `last picture ${ago(Date.parse(x.thumbAt) || Date.now())}` : x.img ? 'last clip' : 'tap for a picture'}</span>${camMark(x)}
      <span class="nm"><b>${esc(x.name)}</b><small>${x.lastMotion ? `Motion ${tm(x.lastMotion)}${m ? ` (${ago(x.lastMotion)})` : ''}` : 'Quiet'}</small></span><span class="snapmsg">Asking the camera for a new picture…</span></button>`; };
  const ev = (c.events || []).slice(0, 5).map(e => `<span>${tm(e.at)} ${esc(e.camera)}${e.ding ? ' doorbell' : ''}</span>`).join('') || '<span class="bu-quiet">No motion yet today.</span>';
  const small = `${sub([...(c.brands || []), list.length > 6 ? `6 of ${list.length} cameras` : `${list.length} camera${list.length === 1 ? '' : 's'}`])}. Tap for a fresh picture`;
  return `<section class="hp cameras">${head('Cameras', small, c.armed == null ? '' : btn(`data-arm="${c.armed ? 0 : 1}"`, `${c.armed ? 'Disarm' : 'Arm'}${c.brands?.length > 1 ? ' Blink' : ''}`))}
    ${(c.alarms || []).map(alarmRow).join('')}
    <div class="cams ${list.length === 3 ? 'three' : list.length > 4 ? 'six' : ''}">${list.slice(0, 6).map(tile).join('')}</div>
    <div class="log"><b>Today</b>${ev}<small>Battery cameras only take a new picture when you tap.</small></div></section>`;
}
const GAME = { on: 'On', rest: 'Rest', off: 'Off', wifi: 'On the Wi-Fi', away: 'Not on the Wi-Fi', unknown: 'Not answering' };
const meter = (pct) => `<div class="bu-meter"><i style="width:${pct}%"></i></div>`;
function screens(v) {
  const tvs = (v.tvs || []).map(t => {
    const on = t.power === 'on', setup = t.power === 'setup', idk = t.power === 'unknown', id = esc(t.id), name = esc(t.name);
    const state = setup ? 'Add its address in Settings › Hub' : `${on ? sub(['On', t.playing ? 'Jellyfin' : t.app || t.inputTitle]) : t.power === 'unknown' ? (t.error || 'Not answering').replace(/\.$/, '') : 'Standby'}. ${sub([t.brandName, t.room])}`;
    const ins = (t.inputs ? t.inputs.slice(0, 3).map((x, i) => [`hdmi${(/port=(\d)/.exec(x.uri) || [])[1] || i + 1}`, x.title || `HDMI ${i + 1}`, t.input === x.uri]) : [['hdmi1', 'HDMI 1', /port=1/.test(t.input || '')], ['hdmi2', 'HDMI 2', /port=2/.test(t.input || '')]]);
    const apps = ['Jellyfin', 'YouTube'].filter(a => !t.apps?.length || t.apps.some(x => x.toLowerCase().includes(a.toLowerCase()))).map(a => [a, a, !!(t.app && t.app.toLowerCase().includes(a.toLowerCase())) || (a === 'Jellyfin' && !!t.playing)]);
    const all = [...ins, ...apps], here = all.findLastIndex(x => x[2]); // an app wins over the input it runs on: there is one thread
    const vol = t.volume ?? null;
    const volume = on && (vol != null || t.steps) ? `<span class="vol">${btn(`data-vol="-2" data-tv="${id}" aria-label="${name} quieter"`, '−')}${vol != null ? `<output aria-label="${name} volume">${t.mute ? 'muted' : vol}</output>` : ''}${btn(`data-vol="+2" data-tv="${id}" aria-label="${name} louder"`, '+')}</span>` : '';
    return `<div class="dev"><div class="dh"><div><b>${name}</b><small>${esc(state)}</small></div>${volume}<input type="checkbox" role="switch" class="bu-switch ${idk ? 'idk' : ''}" data-tvpower="${id}" data-on="${on ? 1 : 0}" aria-label="${name} power${idk ? ', not known' : ''}" ${on ? 'checked' : ''} ${setup || busy['tv' + t.id] ? 'disabled' : ''}></div>
      ${on ? nav(`in-${t.id}`, `${t.name} input`, '', all.map(([k, label], i) => tab(i === here, `data-tv="${id}" data-input="${esc(k)}"`, label, busy['tv' + t.id])).join('')) : ''}</div>`;
  }).join('');
  const games = (v.consoles || []).map(g => { const on = g.power === 'on', off = g.type === 'xbox' ? 'Turn off' : 'Rest mode', wait = busy[`co${g.id}`];
    const state = `${on && g.game ? `Playing ${g.game}` : GAME[g.power]}. ${sub([g.mins && `${dur(g.mins)} today`, g.name !== g.typeName && g.typeName, g.room])}`;
    const go = (what, label, is) => btn(`data-console="${esc(g.id)}" data-do="${what}" aria-label="${esc(`${label}: ${g.name}`)}"`, label, wait || is ? 'disabled' : '');
    const note = g.can ? '' : g.needsPairing ? 'Pair it in Settings › Hub to wake it and put it to rest.' : g.type === 'xbox' ? 'Turn it on by hand once, so the Hub can get to know it.' : '';
    return `<div class="dev"><div class="dh"><div><b>${esc(g.name)}</b><small>${esc(state)}</small>${note ? `<small class="note">${note}</small>` : ''}</div>${g.can ? `<span class="acts">${go('wake', 'Wake', on)}${go('rest', off, g.power === 'rest' || g.power === 'off')}</span>` : ''}</div></div>`; }).join('');
  const playing = (v.tvs || []).filter(t => t.playing), others = (v.jellyfin?.streams || []).filter(s => !playing.some(t => t.playing.title === s.title && t.playing.user === s.user));
  const np = playing.map(t => { const x = t.playing, pct = x.len ? Math.round(100 * x.pos / x.len) : 0;
    return `<div class="np">${poster(x)}<div><b>${esc(x.title)}</b><small>${esc(sub([x.user, t.name, x.len && `${clock(x.pos)} / ${clock(x.len)}`]))}</small>${meter(pct)}
      <div class="acts">${btn(`data-media="${esc(t.id)}" data-cmd="pause"`, x.paused ? 'Play' : 'Pause')}${btn(`data-media="${esc(t.id)}" data-cmd="stop"`, 'Stop')}${v.follow ? mark('ok', 'Lights follow') : ''}</div></div></div>`; }).join('');
  const rest = others.slice(0, 3).map(s => `<div class="else"><b>${esc(s.title)}</b><small>${esc(sub([s.user, s.device, s.paused && 'paused']))}</small></div>`).join('');
  return `<section class="hp screens">${head('Screens', 'TVs, consoles and Jellyfin')}${tvs}${games}<div class="jf"><h3>Jellyfin now${others.length && playing.length ? `<small>+${others.length} elsewhere</small>` : ''}${btn('data-picks', 'Pick a movie…')}</h3>${np}${playing.length ? '' : rest}${!np && !rest ? '<p class="bu-quiet">Nothing playing.</p>' : ''}</div></section>`;
}
const poster = (x) => `<div class="poster" data-bu-object ${x.poster ? `style="background-image:url('${esc(x.poster)}')"` : ''}>${x.poster ? '' : 'poster'}</div>`;
const clock = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const buddyActs = (s) => (s?.actions?.length ? `<span class="acts">${s.actions.map(a => btn(`data-say="${esc(a.id)}"`, esc(a.label))).join('')}</span>` : '');
const buddyPic = () => (brand ? `<img src="${brand}" alt="">` : IC('home', 44));
// the server in a mark, a word and a line. What is broken comes first, and only what was checked is good.
const server = (h = {}) => h.watched === false ? ['off', 'Not connected', 'Add burrow-server to watch it'] : h.count ? ['warn', 'Needs a look', `${h.count} thing${h.count === 1 ? '' : 's'}, tap for details`]
  : !h.known ? ['off', 'Not known yet', 'Nothing was checked yet'] : h.unchecked ? ['off', `${h.unchecked} not checked`, 'The rest is fine'] : ['ok', 'All good', 'Server, Jellyfin and the rest'];
function bottom(v) {
  const [state, word, more] = server(v.health), ppl = v.people || [], pn = (w) => ppl.find(p => p.id === w)?.name || '';
  const hc = `<section class="hp server">${head('Server')}<button class="srv" data-health>${mark(state, `<b>${word}</b>`)}<small>${more}</small></button></section>`;
  const tick = (data, done, text, small) => `<label class="bu-check ${done ? 'done' : ''}" ${data}><input type="checkbox" ${done ? 'checked' : ''}><span>${esc(text)}${small ? ` <small>${esc(small)}</small>` : ''}</span></label>`;
  const list = (v.list || []).slice(0, 8).map(x => tick(`data-item="${esc(x.id)}"`, x.done, x.text, x.who && pn(x.who))).join('');
  const lc = `<section class="hp lcard">${head('Shared list', 'add from your phones too', btn('data-addlist', 'Add') + ((v.list || []).some(x => x.done) ? btn('data-cleardone', 'Clear ticked') : ''))}${list ? `<div class="ls" data-left="${v.list.length - 8}">${list}</div>` : '<p class="bu-quiet">Nothing on the list.</p>'}</section>`;
  const ch = (v.chores || []).map(c => tick(`data-chore="${esc(c.id)}"`, c.done, c.text, c.done ? sub(['done', c.doneBy && pn(c.doneBy)]) : sub([c.repeat === 'daily' ? 'today' : c.repeat === 'weekly' ? 'this week' : '', c.who && pn(c.who)])));
  const tmr = (v.timers || []).map(t => { const text = mark('run', `<span><b>${esc(t.name)}</b> <small>${t.left <= 0 ? 'ready now' : `done in ${Math.max(1, Math.round(t.left / 60e3))} min`}</small></span>`); return t.game ? `<span class="tm">${text}</span>` : `<button class="tm" data-timer="${esc(t.id)}">${text}</button>`; });
  const all = [...tmr, ...ch], jobs = all.slice(0, 8).join('');
  const cc = `<section class="hp lcard">${head('Chores and timers', '', btn('data-addchore', 'Add'))}${jobs ? `<div class="ls" data-left="${all.length - 8}">${jobs}</div>` : '<p class="bu-quiet">All done.</p>'}</section>`;
  const s = sayLine && Date.now() - sayLine.at < 10 * 60e3 ? sayLine : null;
  return `${hc}${lc}${cc}<section class="hp buddy">${head(esc(v.buddyName || 'Your buddy'))}<div class="bud">${buddyPic()}<span>${esc(s ? s.msg : v.buddy)}</span>${buddyActs(s)}</div></section>`;
}
const pop = (title, body, acts, { small, wide, shade = '' } = {}) => `<div class="ovl" ${shade}><div class="bu-pop ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2 class="bu-title">${esc(title)}</h2>${small ? `<p class="bu-quiet">${esc(small)}</p>` : ''}${body}<div class="acts">${acts}</div></div></div>`;
const go = (data, name, more = '') => `<button class="bu-btn" ${data} ${more}>${esc(name)}</button>`, no = (data, name) => `<button class="bu-btn3" ${data}>${name}</button>`;
const line = (text) => `<div class="bu-row"><span>${esc(text)}</span></div>`;
function overlays(v) {
  if (sheet) return sheetHtml(sheet);
  if (v.picks && pickOn) {
    const p = v.picks; if (p.ok === false) return pop('Movie night', '', no('data-closepicks', 'Close'), { small: p.msg, shade: 'data-closepicks' });
    const sel = Math.min(pickOn - 1, (p.picks || []).length - 1), tv = (v.tvs || []).find(t => t.room === 'Living room') || (v.tvs || [])[0], id = p.picks?.[sel]?.id;
    return pop('Movie night', `<div class="pks" role="radiogroup" aria-label="Pick a movie">${(p.picks || []).map((m, i) => `<label class="bu-check" data-pick="${i + 1}">${poster(m)}<input type="radio" name="pick" ${i === sel ? 'checked' : ''}><span><b>${esc(m.title)}</b><small>${esc(sub([m.why, m.left ? `${dur(m.left)} left` : m.mins && dur(m.mins), m.year]))}</small></span></label>`).join('')}</div><p class="bu-quiet">Starts Movie night too: light to 15% warm, PS4 to rest.</p>`,
      go(`data-play="${esc(id || '')}" data-tvid="${esc(tv?.id || '')}"`, busy.play ? 'Starting…' : `Play${tv ? ` on ${tv.name}` : ''}`, busy.play || !id ? 'disabled' : '') + btn('data-picks', 'Shuffle') + no('data-closepicks', 'Cancel'),
      { wide: true, small: `3 picks from what you're watching, what's new and what you haven't seen.${tv ? ` It plays on the ${tv.name}.` : ''}` });
  }
  if (v.recap) { const r = v.recap; return pop(`Welcome home, ${r.name}`, `<div class="bu-rows">${r.lines.map(l => line(l.text)).join('')}</div>`, go('data-recapdone', 'Got it'), { small: `You were out ${tm(r.from)} to ${tm(r.to)}` }); }
  return '';
}
function sheetHtml(s) {
  const who = `<select class="bu-field" id="w1" aria-label="Who"><option value="">Anyone</option>${(V?.people || []).map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select>`, cancel = no('data-close', 'Cancel');
  if (s.kind === 'confirm') { const yes = go('data-yes', s.yes || 'Yes'); return pop(s.title, `<p>${esc(s.text)}</p>`, cancel + yes); } // the first one has the focus: an Enter too many does nothing
  if (s.kind === 'health') { const h = V?.health || {}, [state, word, more] = server(V?.health), rows = [...(h.down || []).map(n => `${n} is down`), ...(h.problems || []), ...(h.unsure || [])];
    return pop('Burrow', `${state === 'warn' ? '' : `<p>${mark(state, `<b>${word}</b>`)}</p>`}${rows.length ? `<div class="bu-rows">${rows.map(line).join('')}</div>` : ''}`, go('data-panel', 'Open Burrow Buddy') + no('data-close', 'Close'), { small: state === 'ok' ? 'Everything on the server is up.' : state === 'warn' ? 'What needs a look' : `${more}.`, shade: 'data-close' }); }
  if (s.kind === 'addlist') return pop('Add to the list', `<div class="frm"><input class="bu-field" id="t1" maxlength="80" placeholder="Milk, batteries…" aria-label="What to add">${who}</div>`, go('data-save="list"', 'Add') + cancel);
  if (s.kind === 'addchore') return pop('Add a chore or a timer', `<div class="frm two"><input class="bu-field" id="t1" maxlength="60" placeholder="Trash out, Laundry…" aria-label="Chore or timer"><input class="bu-field" id="m1" placeholder="minutes" inputmode="numeric" aria-label="Minutes">${who}<select class="bu-field" id="r1" aria-label="How often"><option value="once">Once</option><option value="daily">Every day</option><option value="weekly">Every week</option></select></div>`, go('data-save="chore"', 'Add') + cancel, { small: 'A timer needs minutes (laundry 45, oven 20). Leave minutes empty for a chore.' });
  return '';
}
function night(v) {
  const w = v.weather || {}, d = new Date(), tmr = (v.calendar?.events || []).filter(e => e.start >= (v.calendar.start || 0) + 864e5).slice(0, 2), ppl = v.people || [];
  const still = [...(v.tvs || []).filter(t => t.power === 'on').map(t => t.name), ...(v.consoles || []).filter(c => c.power === 'on').map(c => c.name), ...(v.rooms || []).flatMap(r => r.lights.filter(l => l.on).map(l => `${l.name} ${l.bri}%`))];
  const cams = (v.cameras?.list || []).slice(0, 3).map(x => `<div class="cam ${x.img ? 'pic' : ''}" data-bu-object>${x.img ? `<img src="${esc(x.img)}" alt="">` : ''}${camMark(x)}<span class="nm"><b>${esc(x.name)}</b><small>${x.lastMotion ? `motion ${tm(x.lastMotion)}` : 'quiet'}</small></span></div>`).join('');
  const s = sayLine && Date.now() - sayLine.at < 30 * 60e3 ? sayLine : null;
  const says = [w.now && sky(w.now), tmr.length && `Tomorrow: ${tmr.map(e => `${e.allDay ? 'all day' : tm(e.start)} ${esc(e.title)}${e.who === 'both' ? ` (${sharedName(ppl).toLowerCase()})` : ppl.find(p => p.id === e.who) ? ` (${esc(ppl.find(p => p.id === e.who).name)})` : ''}`).join(', ')}`].filter(Boolean).join('. ');
  return `<div class="night" data-wake><div class="nt"><button class="ck" data-wake><time>${tm(d).replace(/\s?[AP]M/i, '')}</time><span>${tm(d).replace(/^[\d:]+\s?/, '')}${v.bedtimeAt ? '. Bedtime is on' : ''}. Tap for the full Hub</span></button><p class="nwx">${says}</p></div>
    <div class="ncams">${cams}</div><div class="nb"><div>${still.length ? `<h2><span>Still on</span>${btn('data-scene="bedtime"', 'Turn off')}</h2><div class="nleft">${still.map(x => `<span>${esc(x)}</span>`).join('')}</div>` : ''}</div>
    ${s ? `<div class="bud">${buddyPic()}<span>${esc(s.msg)}</span>${buddyActs(s)}</div>` : ''}</div></div>`;
}

// ---------- render ----------
// The new page goes in as a whole, but what has a thread stays the same element (the thread glides on from where it was)
// and what had the focus has it again. A sheet takes the focus when it opens, and gives it back to what was pressed before it.
const who = (e) => { const x = e?.closest('label') || e; return x && x.tagName + JSON.stringify({ ...x.dataset, on: 0 }); };
// A sheet with fields stays as it is while the page behind it goes on: words, choices and caret are kept.
let pressed = null, given = null, shown = null; // given: the button that got the focus without being asked for; shown: the sheet on the page
function draw(hub, html) {
  const t = document.createElement('template'), had = hub.contains(document.activeElement) && document.activeElement, open = $('.ovl', hub), keep = sheet && sheet === shown && $('.bu-field', open) ? open : null;
  shown = sheet;
  t.innerHTML = html;
  for (const n of t.content.querySelectorAll('[data-bu-nav]')) { const old = document.getElementById(n.id); if (old) { old.replaceChildren(...n.childNodes); n.replaceWith(old); } }
  if (keep) { $('.ovl', t.content)?.remove(); for (const e of [...hub.children]) if (e !== keep) e.remove(); hub.prepend(t.content); } else hub.replaceChildren(t.content);
  if (hub.querySelector('.ovl,.night')) for (const e of hub.children) e.inert = !e.matches('.ovl,.night');
  if (keep) return;
  const ovl = $('.ovl', hub), key = !ovl && open ? pressed : had && !(ovl && (!open || had === given)) && who(had), at = key && [...(ovl || hub).querySelectorAll('button,input')].find(e => who(e) === key);
  if (!at) given = ovl && $('button:enabled', ovl);
  (at || given)?.focus({ preventScroll: true });
}
function render() {
  const hub = $('#hub');
  if (!V || Panels.busy() || Date.now() - held < 20e3) return; // a panel or a light being dragged stays under the finger
  const away = V.care && (V.people || []).some(p => p.tracked) && (V.people || []).filter(p => p.tracked).every(p => p.home === false);
  hub.classList.toggle('away', !!away);
  BurrowUI.setSkin(V.look); BurrowUI.setGlass(V.glassBack, V.glassClear); BurrowUI.set({ colour: V.colour, calm: V.calm }); // Settings > Hub > Look
  const dim = V.night && Date.now() > wakeUntil && !sheet && !V.recap && !Panels.on();
  const fresh = sheet !== shown, were = new Map([...hub.querySelectorAll('.hp')].map(p => [p.dataset.pn, p.scrollTop]));
  draw(hub, topBar(V) + alerts(V) + `<div class="board">${calendar(V)}${rooms(V)}${cameras(V)}${screens(V)}${bottom(V)}</div>` + overlays(V) + (dim ? night(V) : ''));
  Panels.after(); // puts every panel where the layout says
  for (const p of hub.querySelectorAll('.hp')) { p.scrollTop = were.get(p.dataset.pn) || 0; more(p); }
  if (fresh && sheet && /addlist|addchore/.test(sheet.kind)) { window.hub.typing(true); setTimeout(() => $('#t1')?.focus(), 30); }
}
// a panel with more than fits says how much is still below, in its heading
function more(p) {
  $('.more', p)?.remove(); const end = p.getBoundingClientRect().bottom + 1;
  const n = [...p.querySelectorAll('.ls>*,.ce,.room,.cam,.dev,.np,.else')].filter(e => e.offsetParent && e.getBoundingClientRect().bottom > end).length + Math.max(0, $('.ls', p)?.dataset.left || 0);
  if (n) $('h2>span', p).insertAdjacentHTML('afterend', `<small class="more">${n} more</small>`);
}
document.addEventListener('scroll', (e) => { if (e.target.matches?.('.hp')) more(e.target); }, true);
function tick() { const c = $('#clk'), d = new Date(); if (c) c.textContent = tm(d).replace(/\s?[AP]M/i, ''); }
setInterval(tick, 5000);
setInterval(render, 30e3); // the now line, "x min ago", timers

// ---------- taps ----------
function closeSheet() { document.activeElement?.blur?.(); sheet = null; window.hub.typing(false); render(); }
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-scene],[data-dismiss],[data-alloff],[data-color],[data-light],[data-snap],[data-arm],[data-alarm],[data-tvpower],[data-input],[data-vol],[data-console],[data-media],[data-picks],[data-pick],[data-play],[data-closepicks],[data-recapdone],[data-health],[data-item],[data-cleardone],[data-chore],[data-timer],[data-addlist],[data-addchore],[data-save],[data-close],[data-yes],[data-panel],[data-say],[data-wake]');
  if (!t) return; const d = t.dataset; if (!t.closest('.ovl')) pressed = who(t);
  if (d.wake !== undefined) { wakeUntil = Date.now() + 60e3; if (!e.target.closest('[data-scene]')) return render(); }
  if (d.scene) {
    const id = d.scene, r = await act({ op: 'scene', id }, 'sc' + id);
    if (r?.confirm) { sheet = { kind: 'confirm', title: 'Leaving?', text: 'Turns off every light, every TV and console, and arms the cameras.', yes: 'Leave', run: { op: 'scene', id, confirmed: true } }; render(); }
    if (id === 'movie' && r?.ok && !(V.tvs || []).some(x => x.playing)) { pickOn = 1; act({ op: 'picks' }); }
    return;
  }
  if (d.yes !== undefined) { const run = sheet?.run; sheet = null; render(); if (run) act(run); return; }
  if (d.close !== undefined) { if (e.target === t || t.tagName === 'BUTTON') closeSheet(); return; }
  if (d.dismiss) return act({ op: 'dismissAlert', id: d.dismiss });
  if (d.alloff !== undefined) return act({ op: 'allOff' });
  if (d.color) return act({ op: 'room', room: t.parentElement.dataset.room, on: true, color: d.color });
  if (d.light) return act({ op: 'light', id: d.light, on: d.on !== '1' });
  if (d.snap) { const r = await act({ op: 'snap', id: d.snap }, 'snap' + d.snap); if (r?.ok) toast('New snapshot.'); return; }
  if (d.arm) { if (d.arm === '0') { sheet = { kind: 'confirm', title: 'Disarm the cameras?', text: 'Blink stops recording motion until you arm them again (or Bedtime and Leaving do).', yes: 'Disarm', run: { op: 'arm', on: false } }; return render(); } return act({ op: 'arm', on: true }); }
  if (d.alarm) { const run = { op: 'alarm', id: d.alarm, mode: d.mode }; if (d.mode === 'off') { sheet = { kind: 'confirm', title: 'Turn off the Ring alarm?', text: 'Doors, windows and motion stop setting it off until someone turns it on again.', yes: 'Turn off', run }; return render(); } return act(run, 'al' + d.alarm); }
  if (d.tvpower) return act({ op: 'tv', id: d.tvpower, power: d.on !== '1' }, 'tv' + d.tvpower);
  if (d.input) return act({ op: 'tv', id: d.tv, input: d.input }, 'tv' + d.tv);
  if (d.vol) return act({ op: 'tv', id: d.tv, volume: d.vol });
  if (d.console) return act({ op: 'console', id: d.console, [d.do]: true }, `co${d.console}`);
  if (d.media) return act({ op: 'tvMedia', id: d.media, cmd: d.cmd });
  if (d.picks !== undefined) { pickOn = 1; V.picks = { ok: true, picks: [] }; render(); return act({ op: 'picks' }); }
  if (d.pick) { e.preventDefault(); pickOn = +d.pick; return render(); }
  if (d.play) { if (!d.play) return; const r = await act({ op: 'play', id: d.play, tv: d.tvid || undefined }, 'play'); if (r?.ok) pickOn = 0; return; }
  if (d.closepicks !== undefined) { if (e.target !== t && t.classList.contains('ovl')) return; pickOn = 0; return act({ op: 'closePicks' }); }
  if (d.recapdone !== undefined) return act({ op: 'recapDone' });
  if (d.health !== undefined) { sheet = { kind: 'health' }; return render(); }
  if (d.panel !== undefined) { sheet = null; render(); return act({ op: 'panel' }); }
  if (d.item) { e.preventDefault(); return act({ op: 'list', toggle: d.item }); }
  if (d.cleardone !== undefined) return act({ op: 'list', clearDone: true });
  if (d.chore) { e.preventDefault(); return act({ op: 'chore', toggle: d.chore }); }
  if (d.timer) { sheet = { kind: 'confirm', title: 'Stop this timer?', text: 'It disappears from the Hub.', yes: 'Stop', run: { op: 'timer', stop: d.timer } }; return render(); }
  if (d.addlist !== undefined) { sheet = { kind: 'addlist' }; return render(); }
  if (d.addchore !== undefined) { sheet = { kind: 'addchore' }; return render(); }
  if (d.save) {
    const text = $('#t1')?.value.trim(), who = $('#w1')?.value || null;
    if (!text) return toast('Type something first.');
    let r;
    if (d.save === 'list') r = await act({ op: 'list', add: text, who });
    else { const mins = +($('#m1')?.value || 0); r = mins > 0 ? await act({ op: 'timer', add: text, mins, who }) : await act({ op: 'chore', add: text, who, repeat: $('#r1')?.value }); }
    if (r?.ok !== false) closeSheet(); return;
  }
  if (d.say) return act({ op: 'scene', id: d.say.replace(/^home:scene:/, '') });
});
// a light's line: the number follows the finger, the lamp follows when it lets go
let held = 0, letGo = 0; // when a line was last touched. Not :active, which a finger loses as soon as it moves; and it runs out by itself, should the letting go get lost
const five = (v) => Math.max(5, Math.round(v / 5) * 5);
for (const type of ['pointerdown', 'touchstart']) document.addEventListener(type, (e) => { clearTimeout(letGo); held = e.target.matches?.('.sl') ? Date.now() : 0; }, { capture: true, passive: true });
for (const type of ['pointerup', 'touchend', 'touchcancel']) document.addEventListener(type, () => { if (held) { clearTimeout(letGo); letGo = setTimeout(() => { held = 0; render(); }, 100); } }, true); // after its change, which comes last
document.addEventListener('keydown', (e) => { const s = e.target, up = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (!up || !s.matches('.sl')) return; e.preventDefault(); const was = s.value; s.value = +was + 5 * up; if (s.value === was) return; for (const type of ['input', 'change']) s.dispatchEvent(new Event(type, { bubbles: true })); });
document.addEventListener('input', (e) => { const s = e.target; if (!s.matches('.sl')) return; if (held) held = Date.now(); s.style.setProperty('--v', `${s.value}%`); s.nextElementSibling.textContent = `${five(s.value)}%`; });
document.addEventListener('change', (e) => { const s = e.target; if (s.matches('.sl')) { held = 0; act({ op: 'light', id: s.dataset.bri, on: true, bri: five(s.value) }); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheet) closeSheet(); if (e.key === 'Enter' && e.target.matches('input') && $('[data-save]')) $('[data-save]').click(); });

// ---------- data ----------
function onData(topic, v) {
  if (topic === 'home') { const wasRecap = V?.recap; V = v; if (!v.picks) pickOn = 0; else if (!pickOn) pickOn = 1; if (v.recap && !wasRecap) wakeUntil = Date.now() + 10 * 60e3; render(); }
  if (topic === 'say') { sayLine = v; wakeUntil = Math.max(wakeUntil, Date.now() + 60e3); render(); }
}
BurrowUI.start({ magnetic: false }); // a TV has the thread, and no pull
window.hub.on(onData);
window.hub.brand().then((b) => { brand = b; render(); }).catch(() => {});
fit();
window.hub.invoke({ op: 'view' }).then((v) => { if (v && !V) onData('home', v); }).catch(() => {});
