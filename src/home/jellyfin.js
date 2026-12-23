// The Hub's Jellyfin bits: who is watching on which TV, pause it, and the Movie night picker (three picks from
// what you're partway through, new arrivals and unwatched) played straight onto a TV's Jellyfin app.
let config = null;
const H = () => ({ 'X-Emby-Token': config.secret('jellyfin'), 'Content-Type': 'application/json' });
const base = () => config.get().jellyfin.base;
async function j(path, opts = {}) {
  const r = await fetch(`${base()}${path}`, { ...opts, headers: H(), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Jellyfin said ${r.status}`);
  const t = await r.text(); try { return t ? JSON.parse(t) : null; } catch { return null; }
}
let users = null;
async function userId(name) {
  if (!users) users = await j('/Users').catch(() => []);
  const u = (users || []).find(x => x.Name.toLowerCase() === String(name || '').toLowerCase()) || (users || []).find(x => x.Policy?.IsAdministrator) || (users || [])[0];
  return u?.Id || null;
}
const posters = new Map();
async function poster(id) {
  if (posters.has(id)) return posters.get(id);
  try { const r = await fetch(`${base()}/Items/${id}/Images/Primary?maxHeight=420&quality=85`, { headers: H(), signal: AbortSignal.timeout(8000) }); const v = r.ok ? `data:${r.headers.get('content-type') || 'image/jpeg'};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}` : null; posters.set(id, v); if (posters.size > 40) posters.delete(posters.keys().next().value); return v; } catch { return null; }
}
const mins = (ticks) => (ticks ? Math.round(ticks / 6e8) : null);
// sessions on a TV: a session whose device name matches what the Hub was told (or the TV's name)
async function sessions() { return (await j('/Sessions?activeWithinSeconds=1800').catch(() => [])) || []; }
const WORDS = { sony: ['bravia', 'sony'], samsung: ['samsung', 'tizen'], lg: ['webos', 'lg '], roku: ['roku'] };
function onTv(list, tv) {
  const names = [tv.jfDevice, tv.name, ...(WORDS[tv.brand] || WORDS.sony)].filter(Boolean).map(s => String(s).toLowerCase());
  const open = list.filter(s => s.SupportsRemoteControl);
  for (const n of names) { const s = open.find(x => String(x.DeviceName || '').toLowerCase().includes(n) || String(x.Client || '').toLowerCase().includes(n)); if (s) return s; } // the surest name first
  return undefined;
}
async function nowOn(tv) {
  const s = onTv(await sessions(), tv); if (!s?.NowPlayingItem) return s ? { session: s.Id, playing: null } : null;
  const it = s.NowPlayingItem, pos = s.PlayState?.PositionTicks || 0;
  return { session: s.Id, user: s.UserName, id: it.Id, title: it.SeriesName ? `${it.SeriesName}: ${it.Name}` : it.Name, paused: !!s.PlayState?.IsPaused, pos: mins(pos), len: mins(it.RunTimeTicks), poster: await poster(it.SeriesId || it.Id) };
}
async function command(tv, cmd) { // 'PlayPause' | 'Stop'
  const s = onTv(await sessions(), tv); if (!s) return { ok: false, msg: `Jellyfin isn't open on ${tv.name}.` };
  await j(`/Sessions/${s.Id}/Playing/${cmd}`, { method: 'POST' }); return { ok: true };
}
// three picks: one you're partway through, one new arrival, one unwatched you haven't started
async function picks(who) {
  const uid = await userId(who); if (!uid) return { ok: false, msg: 'Add the Jellyfin key in Settings first.' };
  const f = '&Fields=RunTimeTicks,UserData,DateCreated,ProductionYear&EnableImages=false';
  const [resume, fresh, unwatched] = await Promise.all([
    j(`/Users/${uid}/Items/Resume?Limit=8&MediaTypes=Video${f}`).catch(() => null),
    j(`/Users/${uid}/Items?Recursive=true&IncludeItemTypes=Movie&IsPlayed=false&SortBy=DateCreated&SortOrder=Descending&Limit=8${f}`).catch(() => null),
    j(`/Users/${uid}/Items?Recursive=true&IncludeItemTypes=Movie&IsPlayed=false&SortBy=Random&Limit=8${f}`).catch(() => null)]);
  const out = [], seen = new Set();
  const add = (it, why) => { if (!it || seen.has(it.Id)) return false; seen.add(it.Id); const left = it.UserData?.PlaybackPositionTicks ? mins(it.RunTimeTicks - it.UserData.PlaybackPositionTicks) : null;
    out.push({ id: it.Id, title: it.SeriesName ? `${it.SeriesName}: ${it.Name}` : it.Name, year: it.ProductionYear || null, mins: mins(it.RunTimeTicks), left, why, img: it.SeriesId || it.Id }); return true; };
  (resume?.Items || []).some(it => add(it, 'Continue'));
  (fresh?.Items || []).some(it => add(it, 'New'));
  (unwatched?.Items || []).some(it => add(it, 'Unwatched'));
  for (const list of [fresh?.Items, unwatched?.Items]) for (const it of list || []) if (out.length < 3) add(it, 'Unwatched');
  for (const p of out) p.poster = await poster(p.img);
  return { ok: true, picks: out.slice(0, 3) };
}
async function play(tv, itemId, wake) {
  let s = onTv(await sessions(), tv);
  if (!s && wake) { await wake(); for (let i = 0; i < 10 && !s; i++) { await new Promise(r => setTimeout(r, 3000)); s = onTv(await sessions(), tv); } }
  if (!s) return { ok: false, msg: `Open Jellyfin on ${tv.name} once, then try again.` };
  await j(`/Sessions/${s.Id}/Playing?playCommand=PlayNow&itemIds=${encodeURIComponent(itemId)}`, { method: 'POST' });
  return { ok: true, msg: `Playing on ${tv.name}.` };
}
function init(c) { config = c; }
module.exports = { init, nowOn, command, picks, play, sessions, _test: { onTv } };
