// "On air" for your website: what one Jellyfin live TV channel is showing right now, posted where a static site can read it.
// Only the channel name, show title, times and one still frame leave this PC. The Jellyfin address, key, user names and
// item ids never do (the posted id is a short fingerprint). Each post replaces one branch of a GitHub repo you pick with
// a single fresh commit (no history piles up) holding now.json and now.jpg, so the site reads them from
// https://raw.githubusercontent.com/<repo>/<branch>/now.json.
// The still is a live frame grabbed from the channel with ffmpeg (on PATH, Jellyfin's own copy, or the path in
// Settings); if that fails it falls back to the programme's or channel's picture from the guide.
const { execFile } = require('child_process');
const fs = require('fs');
let ctx = null; // { config, log(action, on, result, note) }
const state = { id: null, at: 0, title: null, error: null, tryAt: 0, live: null };
const O = () => ctx.config.get().home?.onair || {};
const plain = (s, n = 120) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const tag = (...v) => require('crypto').createHash('sha256').update(v.join('|')).digest('hex').slice(0, 12);
const REPO = /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/, BRANCH = /^[A-Za-z0-9_./-]{1,80}$/;
const EVERY = 5 * 60e3; // a fresh frame every 5 minutes (raw.githubusercontent.com caches about that long anyway)

const jfBase = () => String(ctx.config.get().jellyfin?.base || '').replace(/\/+$/, '');
async function jf(path, { raw, method = 'GET', body } = {}) {
  const base = jfBase(), key = ctx.config.secret('jellyfin');
  if (!base || !key) throw new Error('Add the Jellyfin address and key first.');
  const r = await fetch(`${base}${path}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'X-Emby-Token': key, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`Jellyfin said ${r.status}`);
  if (raw) return r; const t = await r.text(); try { return t ? JSON.parse(t) : null; } catch { return null; }
}
// the channel whose name matches (exact first, then "contains")
function pick(items, name) {
  const want = String(name || '').trim().toLowerCase(); if (!want) return null;
  return items.find(c => String(c.Name || '').toLowerCase() === want) || items.find(c => String(c.Name || '').toLowerCase().includes(want)) || null;
}
function card(ch, p, now = Date.now()) {
  return { channel: plain(ch.Name, 60), title: plain(p?.Name || ch.Name), episode: plain(p?.EpisodeTitle || '', 120),
    start: p?.StartDate || null, end: p?.EndDate || null, updated: new Date(now).toISOString(), id: tag(p?.Id || ch.Id, p?.StartDate) };
}
async function current() {
  const users = await jf('/Users'); const u = (users || []).find(x => x.Policy?.IsAdministrator) || (users || [])[0];
  if (!u) throw new Error('Jellyfin has no users.');
  const r = await jf(`/LiveTv/Channels?userId=${encodeURIComponent(u.Id)}&AddCurrentProgram=true&EnableImages=true&Limit=500`);
  const ch = pick(r?.Items || [], O().channel);
  if (!ch) throw new Error(`No live TV channel called "${plain(O().channel, 40)}" in Jellyfin.`);
  return { ch, p: ch.CurrentProgram || null, uid: u.Id };
}
// ---------- the still ----------
function ffmpegs() {
  const own = String(O().ffmpeg || '').trim();
  return [...(own ? [own] : []), 'ffmpeg', 'C:\\Program Files\\Jellyfin\\Server\\ffmpeg.exe', '/usr/lib/jellyfin-ffmpeg/ffmpeg'].filter((f, i, a) => a.indexOf(f) === i && (f === 'ffmpeg' || fs.existsSync(f)));
}
const grabWith = (bin, url) => new Promise((ok) => {
  execFile(bin, ['-hide_banner', '-loglevel', 'error', '-rw_timeout', '15000000', '-i', url, '-ss', '1.5', '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', '-f', 'image2', '-c:v', 'mjpeg', 'pipe:1'],
    { encoding: 'buffer', timeout: 35000, maxBuffer: 3e6, windowsHide: true }, (err, out) => ok(!err && out && out.length > 1000 ? out : null));
});
async function frame(ch, uid) {
  if (O().frame === false) return null;
  const bins = ffmpegs(); if (!bins.length) return null;
  let open = null;
  try {
    const info = await jf(`/Items/${encodeURIComponent(ch.Id)}/PlaybackInfo?UserId=${encodeURIComponent(uid)}`, { method: 'POST', body: { UserId: uid, AutoOpenLiveStream: true, EnableDirectStream: true, EnableDirectPlay: true } });
    const ms = info?.MediaSources?.[0]; if (!ms) return null; open = ms.LiveStreamId || null;
    // the tuner's own address when it has one (stays on this PC), else Jellyfin's stream of the open live stream
    const url = /^https?:\/\//i.test(ms.Path || '') ? ms.Path
      : `${jfBase()}/Videos/${encodeURIComponent(ch.Id)}/stream.ts?static=true&MediaSourceId=${encodeURIComponent(ms.Id)}${open ? `&LiveStreamId=${encodeURIComponent(open)}` : ''}&api_key=${encodeURIComponent(ctx.config.secret('jellyfin'))}`;
    for (const b of bins) { const img = await grabWith(b, url); if (img) return img; }
    return null;
  } catch { return null; }
  finally { if (open) jf(`/LiveStreams/Close?liveStreamId=${encodeURIComponent(open)}`, { method: 'POST' }).catch(() => {}); }
}
async function guidePicture(ch, p) {
  for (const id of [p?.Id, p?.SeriesId, ch.Id].filter(Boolean)) for (const kind of ['Primary', 'Thumb']) {
    try { const r = await jf(`/Items/${encodeURIComponent(id)}/Images/${kind}?maxWidth=480&quality=80&format=Jpg`, { raw: true }); const b = Buffer.from(await r.arrayBuffer()); if (b.length > 500 && b.length < 900e3) return b; } catch {}
  }
  return null;
}
// ---------- GitHub: blobs, a tree with just these files, a commit with no parent, then point the branch at it ----------
async function gh(path, body, method = 'POST') {
  const r = await fetch(`https://api.github.com${path}`, { method, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${ctx.config.secret('onairGithub')}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'burrow-hub', 'Content-Type': 'application/json' } });
  return { status: r.status, ok: r.ok, j: await r.json().catch(() => ({})) };
}
async function post(files, message) {
  const o = O(), repo = o.repo, branch = o.branch || 'now-playing';
  if (!REPO.test(repo || '') || !BRANCH.test(branch)) throw new Error('Type the repo as owner/name.');
  if (!ctx.config.secret('onairGithub')) throw new Error('Add a GitHub token first.');
  const tree = [];
  for (const f of files) {
    const b = await gh(`/repos/${repo}/git/blobs`, f.buf ? { content: f.buf.toString('base64'), encoding: 'base64' } : { content: f.text, encoding: 'utf-8' });
    if (!b.ok) throw new Error([401, 403, 404].includes(b.status) ? 'GitHub refused the token. It needs Contents: read and write on that repo.' : `GitHub said ${b.status}`);
    tree.push({ path: f.path, mode: '100644', type: 'blob', sha: b.j.sha });
  }
  const t = await gh(`/repos/${repo}/git/trees`, { tree }); if (!t.ok) throw new Error(`GitHub said ${t.status}`);
  const c = await gh(`/repos/${repo}/git/commits`, { message, tree: t.j.sha, parents: [] }); if (!c.ok) throw new Error(`GitHub said ${c.status}`);
  let u = await gh(`/repos/${repo}/git/refs/heads/${branch}`, { sha: c.j.sha, force: true }, 'PATCH');
  if (!u.ok) u = await gh(`/repos/${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha: c.j.sha });
  if (!u.ok) throw new Error(`GitHub said ${u.status}`);
}
// once a minute: post when the show changes, and a fresh frame every 5 minutes while one can be grabbed
async function tick(force = false) {
  const o = O(); if (!o.enabled && !force) return null;
  if (!force && Date.now() < state.tryAt) return null;
  try {
    const { ch, p, uid } = await current(), c = card(ch, p);
    const due = c.id !== state.id || Date.now() - state.at >= (state.live === false && c.end ? Infinity : EVERY);
    if (!force && !due) return null;
    let img = await frame(ch, uid); state.live = !!img;
    if (!img) img = await guidePicture(ch, p);
    const json = { ...c, live: state.live, img: img ? `now.jpg?v=${c.id}${Date.now().toString(36)}` : null };
    await post([{ path: 'now.json', text: JSON.stringify(json, null, 1) + '\n' }, ...(img ? [{ path: 'now.jpg', buf: img }] : [])], `On air: ${c.title}`);
    const newShow = c.id !== state.id;
    Object.assign(state, { id: c.id, at: Date.now(), title: c.title, error: null, tryAt: 0 });
    if (newShow || force) ctx.log?.('Website now playing', c.title, 'done', `${state.live ? 'live frame' : 'guide picture'} · ${o.repo}`);
    return { ok: true, msg: `Posted: ${c.title}${state.live ? ' (live frame)' : ''}` };
  } catch (e) {
    const changed = state.error !== e.message;
    Object.assign(state, { error: e.message, tryAt: Date.now() + 5 * 60e3 });
    if (changed || force) ctx.log?.('Website now playing', plain(o.channel, 40) || 'no channel', 'failed', e.message);
    return { ok: false, msg: e.message };
  }
}
function view() {
  const o = O();
  return { enabled: !!o.enabled, channel: o.channel || '', repo: o.repo || '', branch: o.branch || 'now-playing', frame: o.frame !== false, ffmpeg: o.ffmpeg || '',
    token: !!ctx.config.secret('onairGithub'), jellyfin: { base: jfBase(), key: !!ctx.config.secret('jellyfin') }, last: state.title, at: state.at || null, live: state.live, error: state.error };
}
function init(c) { ctx = c; }
module.exports = { init, tick, view, _test: { pick, card, plain, post, state } };
