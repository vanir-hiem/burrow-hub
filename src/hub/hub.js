// Burrow Hub: the smart home screen on the TV above the desk (approved mock-up v4).
// Everything comes from the main process as one view (src/home/index.js view()); taps go back as Hub ops.
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IMG = (n) => `img/${n}`, IC = BurrowUI.icon;
const PAD = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12a4 4 0 0 1 4 4v3a3 3 0 0 1-5.4 1.8L15 14H9l-1.6 1.8A3 3 0 0 1 2 14v-3a4 4 0 0 1 4-4z"/><line x1="7" y1="10" x2="7" y2="13"/><line x1="5.5" y1="11.5" x2="8.5" y2="11.5"/><line x1="16" y1="10.5" x2="16.01" y2="10.5"/><line x1="18" y1="12.5" x2="18.01" y2="12.5"/></svg>'; // our own drawing, not one of the shared icons
const CRYSTAL = { warm: 'light-yellow.svg', white: 'light-cyan.svg', red: 'light-red.svg', magenta: 'light-magenta.svg', blue: 'light-blue.svg', cyan: 'light-cyan.svg', green: 'light-green.svg' };
const SWATCH = [['warm', 'light-yellow.svg'], ['red', 'light-red.svg'], ['magenta', 'light-magenta.svg'], ['blue', 'light-blue.svg'], ['cyan', 'light-cyan.svg'], ['green', 'light-green.svg']];
const SCENES = [['movie', 'Movie night', 'volume-2'], ['raid', 'Raid night', 'shield'], ['bedtime', 'Bedtime', 'moon'], ['leaving', 'Leaving', 'log-out']];
const tm = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const hr = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric' }).replace(/\s/g, '');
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
function toast(msg, bad) {
  if (!msg) return; let t = $('.toast'); if (!t) { t = document.createElement('div'); t.className = 'bu-msg toast'; $('#hub').appendChild(t); }
  t.textContent = msg; t.classList.toggle('bu-bad', !!bad); t.style.opacity = 1; clearTimeout(toast.t); toast.t = setTimeout(() => { t.style.opacity = 0; }, 3500);
}
async function act(a, key) {
  if (key) { if (busy[key]) return null; busy[key] = true; render(); }
  try { const r = await window.hub.invoke(a); if (r && r.ok === false && r.msg) toast(r.msg, true); else if (r?.msg && a.op !== 'view') toast(r.msg); return r; }
  catch (e) { toast(e.message, true); return null; }
  finally { if (key) { delete busy[key]; render(); } }
}

// ---------- pieces ----------
function topBar(v) {
  const d = new Date(), w = v.weather || {}, deg = '°';
  const wx = w.now ? `<span class="bu-title wt">${w.now.temp}${deg}</span><div><b>${esc(w.now.text)}</b><small>H ${w.today?.hi ?? '–'}${deg} · L ${w.today?.lo ?? '–'}${deg}${w.today?.sunset ? ` · sunset ${tm(w.today.sunset)}` : ''}</small></div>
    <div class="hrs">${(w.hours || []).map(h => `<span>${hr(h.at)}<b>${h.temp}${deg}</b>${h.wet ? `<i>${h.wet}</i>` : ''}</span>`).join('')}</div>`
    : `<div><b>Weather</b><small>${esc(w.error || 'Pick your town in Settings › Hub')}</small></div>`;
  const people = (v.people || []).map(p => `<span class="bu-card hm ${p.home === true ? 'in' : p.home === false ? 'out' : ''}" style="--c:${esc(p.color)}"><i></i>${esc(p.name)}<small>${!p.tracked ? 'add phone' : p.home ? (p.since && Date.now() - p.since < 12 * 3600e3 ? `home ${tm(p.since)}` : 'home') : 'out'}</small></span>`).join('');
  const sc = SCENES.map(([id, name, ic]) => `<button class="bu-chip sc ${busy['sc' + id] ? 'busy' : ''}" aria-pressed="${v.scene?.id === id && Date.now() - v.scene.at < 6 * 3600e3}" data-scene="${id}">${IC(ic, 20)}${name}</button>`).join('');
  return `<div class="top">${IC('home', 30)}<span class="bu-title big">Burrow Hub</span>
    <span class="when"><span class="bu-title clockbig" id="clk">${tm(d).replace(/\s?[AP]M/i, '')}</span><small id="dte">${tm(d).replace(/^[\d:]+\s?/, '')} · ${d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}</small></span>
    <div class="bu-card wx">${wx}</div><div class="home ${(v.people || []).length > 2 ? 'many' : ''}">${people}</div><div class="scenes">${sc}</div></div>`;
}
function alerts(v) {
  return (v.alerts || []).slice(0, 1).map(a => `<div class="bu-msg bu-warn warnb"><b>${esc(a.event)}</b>${a.starts ? `${esc(spanText(a.starts, a.ends))}. ` : ''}${esc(a.tip || '')} <span class="muted">National Weather Service</span><button class="bu-btn2 s" data-dismiss="${esc(a.id)}">Hide</button></div>`).join('');
}
function spanText(s, e) { const day = (t) => new Date(t).toDateString() === new Date().toDateString() ? '' : ` ${new Date(t).toLocaleDateString([], { weekday: 'short' })}`; return `${tm(s)}${day(s)}${e ? ` to ${tm(e)}${day(e)}` : ''}`; }
const sharedName = (ppl) => (ppl.length === 2 ? 'Both' : 'Shared');
function calendar(v) {
  const c = v.calendar || { events: [] }, start = c.start || new Date().setHours(0, 0, 0, 0), from = start + 8 * 3600e3, to = start + 24 * 3600e3, span = to - from;
  const ppl = v.people || [], order = [...ppl.map(p => p.id), 'both', 'clan'];
  const color = (w) => ppl.find(p => p.id === w)?.color || (w === 'both' ? '#6fa8dc' : '#b38cff');
  const today = c.events.filter(e => e.start < to && e.end > start), timed = today.filter(e => !e.allDay && e.end > from).sort((a, b) => order.indexOf(a.who) - order.indexOf(b.who) || a.start - b.start), allDay = today.filter(e => e.allDay);
  const hrs = Array.from({ length: 9 }, (_, i) => `<span style="left:${(i * 12.5).toFixed(2)}%">${hr(from + i * 2 * 3600e3)}</span>`).join('');
  // one row per person who has something on, and another when two of their events overlap
  const rows = [], rowOf = timed.map(e => { let i = rows.findIndex(r => r.who === e.who && r.end <= e.start); if (i < 0) i = rows.length < 8 ? rows.push({ who: e.who }) - 1 : 7; rows[i].end = Math.max(e.end, e.start + span * 0.03); return i; }), n = Math.max(4, rows.length);
  const ev = timed.map((e, i) => { const l = Math.max(0, (e.start - from) / span), r = Math.min(1, (e.end - from) / span);
    return `<div class="ce ${n > 4 ? 'thin' : ''} ${e.end < Date.now() ? 'past' : ''}" style="--c:${esc(color(e.who))};top:calc(${rowOf[i]} * 100% / ${n} + 2px);height:calc(100% / ${n} - 4px);left:${(l * 100).toFixed(2)}%;width:${Math.max(3, (r - l) * 100).toFixed(2)}%"><b>${esc(e.title)}</b><small>${esc(e.where || (e.who === 'both' ? sharedName(ppl).toLowerCase() : ''))}</small></div>`; }).join('');
  const nowX = (Date.now() - from) / span;
  const nowL = nowX >= 0 && nowX <= 1 ? `<div class="now" style="left:${(nowX * 100).toFixed(2)}%"><span>now</span></div>` : '';
  const tmr = c.events.filter(e => e.start >= to && e.start < to + 864e5), who = (e) => e.who === 'both' ? sharedName(ppl).toLowerCase() : e.who === 'clan' ? 'clan' : (ppl.find(p => p.id === e.who)?.name || '');
  const legend = [...ppl.map(p => `<span class="who" style="--c:${esc(p.color)}"><i></i>${esc(p.name)}</span>`), ...(ppl.length > 1 || c.events.some(e => e.who === 'both') ? [`<span class="who s"><i></i>${sharedName(ppl)}</span>`] : []), ...(c.events.some(e => e.who === 'clan') ? ['<span class="who c"><i></i>Clan</span>'] : [])].join('');
  const right = [allDay.length ? `<span class="bu-title">All day</span>${allDay.slice(0, 2).map(e => `<span>${esc(e.title)} · ${esc(who(e))}</span>`).join('')}` : '',
    `<span class="bu-title">Tomorrow</span>`, ...tmr.slice(0, allDay.length ? 2 : 3).map(e => `<span><b>${e.allDay ? 'All day' : tm(e.start)}</b>${esc(e.title)} · ${esc(who(e))}</span>`),
    tmr.length > 3 ? `<span class="muted">+${tmr.length - 3} more</span>` : tmr.length ? '' : '<span class="muted">Nothing yet</span>'].join('');
  const empty = !c.events.length ? `<div class="calempty">${c.errors?.length ? esc(c.errors[0]) : 'Add your calendars in Settings › Hub.'}</div>` : '';
  return `<div class="bu-card cal"><div class="calh"><span class="bu-title">Today</span>${legend}</div>
    <div class="tl"><div class="hrsl">${hrs}</div><div class="lanes">${ev}${nowL}${empty}</div></div><div class="tmr">${right}</div></div>`;
}
function chips(items) { return items.length ? `<div class="chs">${items.map(([k, t]) => `<span class="bu-chip ch"><i class="${k || 'off'}"></i>${esc(t)}</span>`).join('')}</div>` : ''; }
function lightRow(l, sub) {
  const pct = l.on ? Math.max(1, Math.round(l.bri || 0)) : 0, ic = CRYSTAL[l.mirek ? (l.mirek > 300 ? 'warm' : 'white') : 'warm'] || 'light-yellow.svg';
  return `<div class="lt ${l.on ? 'on' : ''}" data-light="${esc(l.id)}" data-on="${l.on ? 1 : 0}"><img src="${IMG(ic)}"><div class="ln"><b>${esc(l.name)}</b><small>${esc(sub || '')}</small><div class="bu-meter lb tap" data-bri="${esc(l.id)}"><i style="width:${pct}%"></i></div></div><span class="lp">${l.on ? `${pct}%` : 'Off'}</span></div>`;
}
function rooms(v) {
  const hue = v.hue || {}, n = (v.rooms || []).reduce((a, r) => a + r.lights.length, 0);
  const sub = !hue.paired ? 'Hue not paired yet' : hue.ok ? `Hue bridge · ${n} light${n === 1 ? '' : 's'} · live` : (hue.error || 'Hue bridge not answering');
  const body = (v.rooms || []).map(r => {
    const c = [];
    if (r.bridge) c.push([hue.ok ? 'ok' : 'bad', 'Hue bridge']);
    if (r.pc) c.push(['ok', 'Homebase PC']);
    for (const t of r.tvs) { const tv = (v.tvs || []).find(x => x.id === t.id); c.push([t.power === 'on' ? 'ok' : '', `${t.brand} TV · ${t.power === 'setup' ? 'not set up' : t.power === 'on' ? (tv?.playing ? 'Jellyfin' : tv?.app || tv?.inputTitle || 'on') : t.power === 'unknown' ? 'not answering' : 'standby'}`]); }
    for (const g of r.consoles || []) c.push([g.power === 'on' || g.power === 'wifi' ? 'ok' : '', `${g.name} · ${(g.power === 'on' && g.game) || GAME[g.power][0].toLowerCase() + GAME[g.power].slice(1)}`]);
    for (const cam of r.cameras) { const m = cam.lastMotion && Date.now() - cam.lastMotion < 3600e3; c.push([m ? 'bad' : cam.armed ? 'ok' : '', `${/window/i.test(cam.name) ? 'Window camera' : 'Camera'} · ${m ? `motion ${tm(cam.lastMotion)}` : armedText(cam).toLowerCase()}`]); }
    const lights = r.lights.map(l => lightRow(l, r.name === 'Patio' && v.weather?.today?.sunset ? `On at sunset ${tm(v.weather.today.sunset)} · off at Bedtime` : '')).join('');
    const sw = r.lights.length ? `<div class="sw" data-room="${esc(r.name)}">${SWATCH.map(([k, f]) => `<img src="${IMG(f)}" data-color="${k}" title="${k}">`).join('')}<span>colour</span></div>` : '';
    const state = r.scene || (r.lights.some(l => l.on) ? 'On' : r.lights.length ? 'Off' : '');
    return `<div class="bu-row room"><div class="rh"><span class="bu-title">${esc(r.name)}</span><span class="rs">${esc(r.name === 'Patio' && (v.rooms.find(x => x.name === 'Patio')?.lights.length) ? 'Follows the sun' : state)}</span></div>${lights}${sw}${chips(c)}</div>`;
  }).join('');
  return `<div class="bu-card col c1"><div class="ph"><span class="bu-title">Rooms</span><small>${esc(sub)}</small>${hue.ok ? '<button class="bu-btn2 s" data-alloff>All off</button>' : ''}</div>${body}</div>`;
}
// Reolink and Nest have nothing to arm: they are simply on
const armedText = (x) => (x.online === false ? 'Offline' : x.armed == null ? 'On' : x.armed ? 'Armed' : 'Off');
function alarmRow(a) {
  const now = !a.online ? 'not answering' : a.sounding ? a.sounding : { off: 'Off', home: 'Home', away: 'Away' }[a.mode] || 'not known';
  return `<div class="bu-row alarm ${a.sounding ? 'loud' : ''}"><span class="bu-title">${a.kind === 'alarm' ? 'Ring alarm' : 'Ring mode'}</span><span class="an">${esc(a.name)}${a.open?.length ? ` · open: ${esc(a.open.slice(0, 2).join(', '))}${a.open.length > 2 ? ` and ${a.open.length - 2} more` : ''}` : ''}</span><b>${esc(now)}</b>
    ${[['off', 'Off'], ['home', 'Home'], ['away', 'Away']].map(([k, t]) => `<button class="${a.mode === k ? 'bu-btn' : 'bu-btn2'} s" data-alarm="${esc(a.id)}" data-mode="${k}" aria-pressed="${a.mode === k}" ${busy['al' + a.id] || !a.online ? 'disabled' : ''}>${t}</button>`).join('')}</div>`;
}
function cameras(v) {
  const c = v.cameras || {}, list = (c.list || []).slice().sort((a, b) => (b.lastMotion || 0) - (a.lastMotion || 0));
  if (!c.signedIn) return `<div class="bu-card col c2"><div class="ph">${IC('video', 26)}<span class="bu-title">Cameras</span></div><div class="empty">${esc(c.error || 'Add Blink, Ring, Reolink or Nest cameras in Settings › Hub to see them here.')}</div></div>`;
  const tile = (x) => { const m = x.lastMotion && Date.now() - x.lastMotion < 30 * 60e3;
    return `<div class="cam ${m ? 'mo' : ''} ${busy['snap' + x.id] ? 'snapping' : ''}" data-snap="${esc(x.id)}"><div class="shot">${x.img ? `<img src="${esc(x.img)}">` : '<span class="none">no picture yet</span>'}<span class="camtag">${m ? 'MOTION' : x.thumbAt ? `last picture ${ago(Date.parse(x.thumbAt) || Date.now())}` : x.img ? 'last clip' : 'tap for a picture'}</span><span class="snapmsg">Asking the camera for a new picture…</span></div>
      <div class="cf"><b>${esc(x.room && !x.name.toLowerCase().includes(x.room.toLowerCase()) ? `${x.name}` : x.name)}</b><small>${x.lastMotion ? `Motion · ${tm(x.lastMotion)}${m ? ` (${ago(x.lastMotion)})` : ''}` : 'Quiet'}</small><span class="arm ${x.armed ? 'a' : ''}">${armedText(x)}</span></div></div>`; };
  const ev = (c.events || []).slice(0, 5).map(e => `<span>${tm(e.at)} ${esc(e.camera)}${e.ding ? ' doorbell' : ''}</span>`).join('') || '<span class="muted">No motion yet today.</span>';
  return `<div class="bu-card col c2"><div class="ph">${IC('video', 26)}<span class="bu-title">Cameras</span><small>${esc((c.brands || []).join(', '))} · ${list.length > 6 ? `6 of ${list.length} cameras` : `${list.length} camera${list.length === 1 ? '' : 's'}`} · tap for a fresh picture</small>${c.armed == null ? '' : `<button class="bu-btn2 s" data-arm="${c.armed ? 0 : 1}">${c.armed ? 'Disarm' : 'Arm'}${c.brands?.length > 1 ? ' Blink' : ''}</button>`}</div>
    ${(c.alarms || []).map(alarmRow).join('')}
    <div class="cams ${list.length === 3 ? 'three' : list.length > 4 ? 'six' : ''}">${list.slice(0, 6).map(tile).join('')}</div>
    <div class="bu-row ev"><span class="bu-title">Today</span>${ev}<span class="muted">Battery cameras only take a new picture when you tap.</span></div></div>`;
}
const GAME = { on: 'On', rest: 'Rest', off: 'Off', wifi: 'On the Wi-Fi', away: 'Not on the Wi-Fi', unknown: 'Not answering' };
function screens(v) {
  const tvs = (v.tvs || []).map(t => {
    const on = t.power === 'on', setup = t.power === 'setup', cls = setup ? 'setup off' : on ? 'on' : 'off';
    const state = setup ? 'Add its address in Settings › Hub' : on ? `On${t.playing ? ' · Jellyfin' : t.app ? ` · ${t.app}` : t.inputTitle ? ` · ${t.inputTitle}` : ''}` : t.power === 'unknown' ? (t.error || 'Not answering') : 'Standby';
    const ins = (t.inputs ? t.inputs.slice(0, 3).map((x, i) => [`hdmi${(/port=(\d)/.exec(x.uri) || [])[1] || i + 1}`, x.title || `HDMI ${i + 1}`, t.input === x.uri]) : [['hdmi1', 'HDMI 1', /port=1/.test(t.input || '')], ['hdmi2', 'HDMI 2', /port=2/.test(t.input || '')]]);
    const apps = ['Jellyfin', 'YouTube'].filter(a => !t.apps?.length || t.apps.some(x => x.toLowerCase().includes(a.toLowerCase()))).map(a => [a, a, !!(t.app && t.app.toLowerCase().includes(a.toLowerCase())) || (a === 'Jellyfin' && !!t.playing)]);
    const pills = [...ins, ...apps].map(([id, name, act]) => `<button class="bu-chip pill${String(name).length > 8 ? ' long' : ''}" aria-pressed="${!!act}" data-tv="${esc(t.id)}" data-input="${esc(id)}">${esc(name)}</button>`).join('');
    const vol = t.volume != null ? t.volume : null;
    return `<div class="bu-row dev ${cls}"><div class="dh"><span class="pw" data-tvpower="${esc(t.id)}" data-on="${on ? 1 : 0}">⏻</span><div><b class="bu-title">${esc(t.name)}</b><small>${esc(state)}</small></div><span class="dsub">${esc(t.brandName)} · ${esc((t.room || '').toLowerCase())}</span>${vol != null || t.steps ? `<div class="vol">${IC('volume-2', 18)}<button class="bu-btn2 s" data-vol="-2" data-tv="${esc(t.id)}">–</button>${vol != null ? `<div class="bu-meter lb"><i style="width:${Math.min(100, vol * 1.6)}%"></i></div>` : ''}<button class="bu-btn2 s" data-vol="+2" data-tv="${esc(t.id)}">+</button>${vol != null ? `<span>${t.mute ? 'M' : vol}</span>` : ''}</div>` : ''}</div>
      <div class="pills tvp">${pills}</div></div>`;
  }).join('');
  const play = v.consoles || [], games = play.map(g => { const on = g.power === 'on', here = on || g.power === 'wifi', off = g.type === 'xbox' ? 'Turn off' : 'Rest mode', wait = busy[`co${g.id}`] ? 'disabled' : '';
    const state = `${on && g.game ? `Playing ${g.game}` : GAME[g.power]}${g.mins ? ` · ${dur(g.mins)} today` : ''} · ${(g.room || '').toLowerCase()}`;
    const btn = (what, label) => `<button class="bu-chip pill" data-console="${esc(g.id)}" data-do="${what}" ${wait}>${label}</button>`;
    const note = g.can ? '' : g.needsPairing ? 'Pair it in Settings › Hub to wake it and put it to rest.' : g.type === 'xbox' ? 'Turn it on by hand once, so the Hub can get to know it.' : '';
    return `<div class="bu-row dev ${here ? 'on' : 'off'}"><div class="dh">${g.can ? `<button class="pw" data-console="${esc(g.id)}" data-do="${on ? 'rest' : 'wake'}" aria-label="${esc(`${on ? off : 'Wake'}: ${g.name}`)}" ${wait}>⏻</button>` : `<span class="pw still">${PAD}</span>`}<div><b class="bu-title">${esc(g.name)}</b><small>${esc(state)}</small></div><span class="dsub">${g.name === g.typeName ? '' : esc(g.typeName)}</span></div>
      ${g.can && play.length === 1 ? `<div class="pills">${btn('wake', 'Wake')}${btn('rest', off)}</div>` : note ? `<div class="pills"><span class="muted" style="font-size:13px">${note}</span></div>` : ''}</div>`; }).join('');
  const playing = (v.tvs || []).filter(t => t.playing), others = (v.jellyfin?.streams || []).filter(s => !playing.some(t => t.playing.title === s.title && t.playing.user === s.user));
  const np = playing.map(t => { const x = t.playing, pct = x.len ? Math.round(100 * x.pos / x.len) : 0;
    return `<div class="np"><div class="poster" ${x.poster ? `style="background-image:url('${esc(x.poster)}')"` : ''}>${x.poster ? '' : esc(x.title)}</div><div><b>${esc(x.title)}</b><small>${esc(x.user)} · ${esc(t.name)}${x.len ? ` · ${clock(x.pos)} / ${clock(x.len)}` : ''}</small><div class="bu-meter lb g"><i style="width:${pct}%"></i></div>
      <div class="pills"><button class="bu-chip pill" data-media="${esc(t.id)}" data-cmd="pause">${x.paused ? '▶ Play' : '⏸ Pause'}</button><button class="bu-chip pill" data-media="${esc(t.id)}" data-cmd="stop">■ Stop</button>${v.follow ? '<span class="bu-chip pill bu-ok">Lights follow ✓</span>' : ''}</div></div></div>`; }).join('');
  const rest = others.slice(0, 3).map(s => `<div class="np"><div><b>${esc(s.title)}</b><small>${esc(s.user)} · ${esc(s.device)}${s.paused ? ' · paused' : ''}</small></div></div>`).join('');
  const jf = `<div class="bu-row jf"><div class="ph"><span class="bu-title">Jellyfin now</span>${others.length && playing.length ? `<small>+${others.length} elsewhere</small>` : ''}<button class="bu-btn s" data-picks>Pick a movie…</button></div>${np}${playing.length ? '' : rest}${!np && !rest ? '<div class="empty">Nothing playing.</div>' : ''}</div>`;
  return `<div class="bu-card col c3${(v.tvs || []).length > 2 || (v.tvs || []).length + play.length > 3 ? ' many' : ''}"><div class="ph"><span class="bu-title">Screens</span><small>TVs, consoles and Jellyfin</small></div>${tvs}${games}${jf}</div>`;
}
const clock = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
function bottom(v) {
  const h = v.health || {}, ok = h.ok !== false, ppl = v.people || [], pc = (w) => ppl.find(p => p.id === w)?.color, pn = (w) => ppl.find(p => p.id === w)?.name || '';
  const hc = `<div class="bu-card hcard" data-health><span class="bu-title">Server</span><span class="hd big"><i class="${h.watched === false ? 'idle' : ok ? 'ok' : 'warn'}"></i>${h.watched === false ? 'Not connected' : ok ? 'All good' : 'Needs a look'}</span><small>${h.watched === false ? 'Add burrow-server to watch it' : ok ? 'Server, Jellyfin and the rest' : `${[...(h.down || []), ...(h.problems || [])].length} thing${[...(h.down || []), ...(h.problems || [])].length === 1 ? '' : 's'} · tap for details`}</small></div>`;
  const list = (v.list || []).slice(0, 8).map(x => `<label class="${x.done ? 'done' : ''}" data-item="${esc(x.id)}"><input type="checkbox" ${x.done ? 'checked' : ''} tabindex="-1">${esc(x.text)}${x.who ? `<small>${esc(pn(x.who))}</small>` : ''}</label>`).join('');
  const lc = `<div class="bu-card lcard"><div class="lh">${IC('list', 18)}<span class="bu-title">Shared list</span><small>add from your phones too</small><button class="bu-btn2 s" data-addlist>+ Add</button>${(v.list || []).some(x => x.done) ? '<button class="bu-btn2 s" data-cleardone style="margin-left:4px">Clear ticked</button>' : ''}</div>${list || '<span class="muted">Nothing on the list.</span>'}</div>`;
  const ch = (v.chores || []).map(c => `<div class="cr ${c.done ? 'done' : ''}" data-chore="${esc(c.id)}" style="--c:${esc(pc(c.who) || '#6b5c48')}"><i></i>${esc(c.text)}<small>${c.done ? `done${c.doneBy ? ` · ${esc(pn(c.doneBy))}` : ''}` : `${c.repeat === 'daily' ? 'today' : c.repeat === 'weekly' ? 'this week' : ''}${c.who ? ` · ${esc(pn(c.who))}` : ''}`}</small></div>`);
  const tmr = (v.timers || []).map(t => `<div class="cr" ${t.game ? '' : `data-timer="${esc(t.id)}"`} style="--c:${esc(pc(t.who) || '#6b5c48')}"><i></i>${esc(t.name)}<small>${t.left <= 0 ? 'ready now' : `done in ${Math.max(1, Math.round(t.left / 60e3))} min`}</small></div>`);
  const cc = `<div class="bu-card lcard"><div class="lh">${IC('check-square', 18)}<span class="bu-title">Chores &amp; timers</span><button class="bu-btn2 s" data-addchore>+ Add</button></div>${[...tmr, ...ch].slice(0, 8).join('') || '<span class="muted">All done.</span>'}</div>`;
  const s = sayLine && Date.now() - sayLine.at < 10 * 60e3 ? sayLine : null;
  const bc = `<div class="bcard">${brand ? `<img src="${brand}">` : IC('home', 70)}<div><b class="bu-title">${esc(v.buddyName || 'Your buddy')}</b>${esc(s ? s.msg : v.buddy)}${s?.actions?.length ? `<div class="acts">${s.actions.map(a => `<button class="bu-btn s" data-say="${esc(a.id)}">${esc(a.label)}</button>`).join('')}</div>` : ''}</div></div>`;
  return `<div class="bottom">${hc}${lc}${cc}${bc}</div>`;
}
function overlays(v) {
  if (sheet) return sheetHtml(sheet);
  if (v.picks && pickOn) {
    const p = v.picks; if (p.ok === false) return `<div class="ovl" data-closepicks><div class="bu-pop pk"><div class="wh"><span class="bu-title">Movie night</span><small>${esc(p.msg)}</small></div><div class="wb"><button class="bu-btn2" data-closepicks>Close</button></div></div></div>`;
    const sel = Math.min(pickOn - 1, (p.picks || []).length - 1), tv = (v.tvs || []).find(t => t.room === 'Living room') || (v.tvs || [])[0];
    return `<div class="ovl"><div class="bu-pop pk"><div class="wh"><span class="bu-title">Movie night</span><small>3 picks from what you're watching, what's new and what you haven't seen${tv ? ` · plays on the ${esc(tv.name)}` : ''}</small></div>
      <div class="pks">${(p.picks || []).map((m, i) => `<div class="pkm ${i === sel ? 'on' : ''}" data-pick="${i + 1}"><div class="poster big" ${m.poster ? `style="background-image:url('${esc(m.poster)}')"` : ''}>${m.poster ? '' : esc(m.title)}</div><b>${esc(m.title)}</b><small>${esc(m.why)}${m.left ? ` · ${dur(m.left)} left` : m.mins ? ` · ${dur(m.mins)}` : ''}${m.year ? ` · ${m.year}` : ''}</small></div>`).join('')}</div>
      <div class="wb"><button class="bu-btn" data-play="${esc(p.picks?.[sel]?.id || '')}" data-tvid="${esc(tv?.id || '')}" ${busy.play ? 'disabled' : ''}>${busy.play ? 'Starting…' : `Play${tv ? ` on ${esc(tv.name)}` : ''}`}</button><button class="bu-btn2" data-picks>Shuffle</button><button class="bu-btn2" data-closepicks>Cancel</button></div><small class="muted">Starts Movie night too: light to 15% warm, PS4 to rest.</small></div></div>`;
  }
  if (v.recap) {
    const r = v.recap, ic = { cam: 'video', new: 'plus-circle', req: 'calendar', chore: 'check-square', ok: 'home' };
    return `<div class="ovl"><div class="bu-pop wcard"><div class="wh"><span class="bu-title">Welcome home, ${esc(r.name)}</span><small>You were out ${tm(r.from)} to ${tm(r.to)}</small></div>
      <div class="wl">${r.lines.map(l => `<span>${IC(ic[l.k] || 'home', 24)}${esc(l.text)}</span>`).join('')}</div><div class="wb"><button class="bu-btn" data-recapdone>Got it</button></div></div></div>`;
  }
  return '';
}
function sheetHtml(s) {
  const ppl = (V?.people || []).map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  if (s.kind === 'confirm') return `<div class="ovl"><div class="bu-pop sheet"><div class="wh"><span class="bu-title">${esc(s.title)}</span><small>${esc(s.text)}</small></div><div class="wb"><button class="bu-btn" data-yes>${esc(s.yes || 'Yes')}</button><button class="bu-btn2" data-close>Cancel</button></div></div></div>`;
  if (s.kind === 'health') { const h = V?.health || {}; return `<div class="ovl" data-close><div class="bu-pop sheet"><div class="wh"><span class="bu-title">Burrow</span><small>${h.ok ? 'Everything on the server is up.' : 'What needs a look'}</small></div><div class="rowl">${[...(h.down || []).map(n => `${n} is down`), ...(h.problems || [])].map(x => `<span>• ${esc(x)}</span>`).join('') || '<span>All good.</span>'}</div><div class="wb"><button class="bu-btn" data-panel>Open Burrow Buddy</button><button class="bu-btn2" data-close>Close</button></div></div></div>`; }
  if (s.kind === 'addlist') return `<div class="ovl"><div class="bu-pop sheet"><div class="wh"><span class="bu-title">Add to the list</span></div><div class="addrow"><input class="bu-field" id="t1" maxlength="80" placeholder="Milk, batteries…"><select class="bu-field" id="w1"><option value="">Anyone</option>${ppl}</select></div><div class="wb"><button class="bu-btn" data-save="list">Add</button><button class="bu-btn2" data-close>Cancel</button></div></div></div>`;
  if (s.kind === 'addchore') return `<div class="ovl"><div class="bu-pop sheet"><div class="wh"><span class="bu-title">Add a chore or a timer</span><small>A timer needs minutes (laundry 45, oven 20). Leave minutes empty for a chore.</small></div>
    <div class="addrow"><input class="bu-field" id="t1" maxlength="60" placeholder="Trash out, Laundry…"><input class="bu-field" id="m1" style="flex:0 0 90px" placeholder="minutes" inputmode="numeric"><select class="bu-field" id="w1"><option value="">Anyone</option>${ppl}</select><select class="bu-field" id="r1"><option value="once">Once</option><option value="daily">Every day</option><option value="weekly">Every week</option></select></div>
    <div class="wb"><button class="bu-btn" data-save="chore">Add</button><button class="bu-btn2" data-close>Cancel</button></div></div></div>`;
  return '';
}
function night(v) {
  const w = v.weather || {}, d = new Date(), tmr = (v.calendar?.events || []).filter(e => e.start >= (v.calendar.start || 0) + 864e5).slice(0, 2), ppl = v.people || [];
  const still = [...(v.tvs || []).filter(t => t.power === 'on').map(t => t.name), ...(v.consoles || []).filter(c => c.power === 'on').map(c => c.name), ...(v.rooms || []).flatMap(r => r.lights.filter(l => l.on).map(l => `${l.name} ${l.bri}%`))];
  const cams = (v.cameras?.list || []).slice(0, 3).map(x => `<div class="cam"><div class="shot">${x.img ? `<img src="${esc(x.img)}">` : ''}<span class="camtag">${armedText(x).toLowerCase()}</span></div><div class="cf"><b>${esc(x.name)}</b><small>${x.lastMotion ? `motion ${tm(x.lastMotion)}` : 'quiet'}</small></div></div>`).join('');
  const s = sayLine && Date.now() - sayLine.at < 30 * 60e3 ? sayLine : null;
  return `<div class="night" data-wake><div class="nclock"><span class="bu-title">${tm(d).replace(/\s?[AP]M/i, '')}</span><small>${tm(d).replace(/^[\d:]+\s?/, '')}${v.bedtimeAt ? ' · Bedtime is on' : ''} · tap for the full Hub</small></div>
    <div class="nwx">${w.now ? `<b>${w.now.temp}° · ${esc(w.now.text.toLowerCase())}</b>` : ''}${tmr.length ? ` · Tomorrow: ${tmr.map(e => `<b>${e.allDay ? 'all day' : tm(e.start)}</b> ${esc(e.title)}${e.who === 'both' ? `, ${sharedName(ppl).toLowerCase()}` : ppl.find(p => p.id === e.who) ? ` (${esc(ppl.find(p => p.id === e.who).name)})` : ''}`).join(' · ')}` : ''}</div>
    <div class="ncams">${cams}</div>${still.length ? `<div class="nleft"><span class="bu-title">Still on</span> ${esc(still.join(' · '))} <button class="bu-btn2 s" data-scene="bedtime">Turn off</button></div>` : ''}
    ${s ? `<div class="bcard nbc">${brand ? `<img src="${brand}">` : ''}<div><b class="bu-title">${esc(v.buddyName || 'Your buddy')}</b>${esc(s.msg)}</div></div>` : ''}</div>`;
}

// ---------- render ----------
function render() {
  if (!V || Panels.busy()) return; // a panel being dragged stays under the finger
  const typing = document.activeElement && /INPUT|SELECT/.test(document.activeElement.tagName); if (typing) return; // don't wipe what's being typed
  const away = V.care && (V.people || []).some(p => p.tracked) && (V.people || []).filter(p => p.tracked).every(p => p.home === false);
  const hub = $('#hub'); hub.classList.toggle('away', !!away);
  BurrowUI.setSkin(V.look); // Settings > Hub > Look. No BurrowUI.start(): the TV screen has no wave or pull
  const dim = V.night && Date.now() > wakeUntil && !sheet && !V.recap && !Panels.on();
  hub.innerHTML = topBar(V) + alerts(V) + `<div class="board">${calendar(V)}<div class="cols">${rooms(V)}${cameras(V)}${screens(V)}</div>${bottom(V)}</div>` + overlays(V) + (dim ? night(V) : '');
  Panels.after(); // puts every panel where the layout says
  if (sheet && /addlist|addchore/.test(sheet.kind)) { window.hub.typing(true); setTimeout(() => $('#t1')?.focus(), 30); }
}
function tick() { const c = $('#clk'), d = new Date(); if (c) c.textContent = tm(d).replace(/\s?[AP]M/i, ''); }
setInterval(tick, 5000);
setInterval(render, 30e3); // the now line, "x min ago", timers

// ---------- taps ----------
function closeSheet() { document.activeElement?.blur?.(); sheet = null; window.hub.typing(false); render(); }
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-scene],[data-dismiss],[data-alloff],[data-bri],[data-color],[data-light],[data-snap],[data-arm],[data-alarm],[data-tvpower],[data-input],[data-vol],[data-console],[data-media],[data-picks],[data-pick],[data-play],[data-closepicks],[data-recapdone],[data-health],[data-item],[data-cleardone],[data-chore],[data-timer],[data-addlist],[data-addchore],[data-save],[data-close],[data-yes],[data-panel],[data-say],[data-wake]');
  if (!t) return; const d = t.dataset;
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
  if (d.bri) { e.stopPropagation(); const r = t.getBoundingClientRect(), pct = Math.max(5, Math.min(100, Math.round(100 * (e.clientX - r.left) / r.width / 5) * 5)); return act({ op: 'light', id: d.bri, on: true, bri: pct }); }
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
  if (d.pick) { pickOn = +d.pick; return render(); }
  if (d.play) { if (!d.play) return; const r = await act({ op: 'play', id: d.play, tv: d.tvid || undefined }, 'play'); if (r?.ok) pickOn = 0; return; }
  if (d.closepicks !== undefined) { if (e.target !== t && t.classList.contains('ovl')) return; pickOn = 0; return act({ op: 'closePicks' }); }
  if (d.recapdone !== undefined) return act({ op: 'recapDone' });
  if (d.health !== undefined) { sheet = { kind: 'health' }; return render(); }
  if (d.panel !== undefined) { sheet = null; render(); return act({ op: 'panel' }); }
  if (d.item) { e.preventDefault(); return act({ op: 'list', toggle: d.item }); }
  if (d.cleardone !== undefined) return act({ op: 'list', clearDone: true });
  if (d.chore) return act({ op: 'chore', toggle: d.chore });
  if (d.timer) { sheet = { kind: 'confirm', title: 'Stop this timer?', text: 'It disappears from the Hub.', yes: 'Stop', run: { op: 'timer', stop: d.timer } }; return render(); }
  if (d.addlist !== undefined) { sheet = { kind: 'addlist' }; return render(); }
  if (d.addchore !== undefined) { sheet = { kind: 'addchore' }; return render(); }
  if (d.save) {
    const text = $('#t1')?.value.trim(), who = $('#w1')?.value || null;
    if (!text) return toast('Type something first.', true);
    let r;
    if (d.save === 'list') r = await act({ op: 'list', add: text, who });
    else { const mins = +($('#m1')?.value || 0); r = mins > 0 ? await act({ op: 'timer', add: text, mins, who }) : await act({ op: 'chore', add: text, who, repeat: $('#r1')?.value }); }
    if (r?.ok !== false) closeSheet(); return;
  }
  if (d.say) return act({ op: 'scene', id: d.say.replace(/^home:scene:/, '') });
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheet) closeSheet(); if (e.key === 'Enter' && sheet && $('[data-save]')) $('[data-save]').click(); });

// ---------- data ----------
function onData(topic, v) {
  if (topic === 'home') { const wasRecap = V?.recap; V = v; if (!v.picks) pickOn = 0; else if (!pickOn) pickOn = 1; if (v.recap && !wasRecap) wakeUntil = Date.now() + 10 * 60e3; render(); }
  if (topic === 'say') { sayLine = v; wakeUntil = Math.max(wakeUntil, Date.now() + 60e3); render(); }
}
window.hub.on(onData);
window.hub.brand().then((b) => { brand = b; render(); }).catch(() => {});
fit();
window.hub.invoke({ op: 'view' }).then((v) => { if (v && !V) onData('home', v); }).catch(() => {});
