// Google Nest cameras, through Google's own Device Access. Each household needs its own Device Access project (Google
// charges US$5 once) and Google Cloud client; there is no way to share one. Google's list of what a camera can do has
// no arming and no "take a picture", so a tap opens the live view for a moment and keeps one frame (nestpic.js).
const crypto = require('crypto');
const URLS = { token: 'https://www.googleapis.com/oauth2/v4/token', api: 'https://smartdevicemanagement.googleapis.com/v1/' };
const BACK = 'https://www.google.com';

let secret = () => '', setSecret = () => {}, onChange = () => {}, timer = null, gen = 0, grab = (go) => require('./nestpic').grab(go);
const st = { ok: false, signedIn: false, error: null, cameras: [], at: 0 };
const auth = () => { try { return JSON.parse(secret() || 'null'); } catch { return null; } };
const save = (x) => setSecret(JSON.stringify({ ...auth(), ...x }));

function link(a = {}) {
  const old = auth() || {}, project = String(a.project || '').trim(), client = String(a.client || '').trim(), key = String(a.key || '').trim() || (client === old.client ? old.key : '');
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(project)) return { ok: false, msg: 'The project ID is the long code with dashes from the Device Access page.' };
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(client)) return { ok: false, msg: 'The client ID ends in .apps.googleusercontent.com.' };
  if (!key) return { ok: false, msg: 'Paste the client secret too.' };
  gen++; setSecret(JSON.stringify({ project, client, key })); Object.assign(st, { ok: false, signedIn: false, error: null, cameras: [] }); onChange();
  return { ok: true, url: `https://nestservices.google.com/partnerconnections/${project}/auth?${new URLSearchParams({ redirect_uri: BACK, access_type: 'offline', prompt: 'consent', client_id: client, response_type: 'code', scope: 'https://www.googleapis.com/auth/sdm.service' })}`, msg: 'Google\'s page is open in your browser. Allow the cameras there.' };
}
async function token(form) {
  const a = auth(), r = await fetch(URLS.token, { method: 'POST', signal: AbortSignal.timeout(15e3), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: a.client, client_secret: a.key, ...form }).toString() });
  return { status: r.status, b: await r.json().catch(() => ({})) };
}
async function finish(pasted) {
  const p = String(pasted || '').trim(); let code = null; try { code = new URL(p).searchParams.get('code'); } catch { if (/^[\w/-]{20,}$/.test(p)) code = p; }
  if (!auth()?.client) return { ok: false, msg: 'Fill in the three codes first.' };
  if (!code) return { ok: false, msg: 'Paste the whole address from the browser, the one that starts with https://www.google.com/?code=' };
  try {
    const g = gen, { status, b } = await token({ grant_type: 'authorization_code', code, redirect_uri: BACK });
    if (g !== gen) return { ok: false, msg: 'That sign-in was cancelled.' };
    if (status !== 200 || !b.refresh_token) return { ok: false, msg: b.error === 'invalid_client' ? 'Google doesn\'t know that client ID and secret.' : 'Google didn\'t take that address. It works once and only for a few minutes, so open Google\'s page again.' };
    save({ access: b.access_token, refresh: b.refresh_token, exp: Date.now() + (b.expires_in || 3600) * 1000 }); await refresh();
    return st.ok ? { ok: true, msg: `Connected. ${st.cameras.length} camera${st.cameras.length === 1 ? '' : 's'} found.` } : { ok: false, msg: st.error };
  } catch (e) { return { ok: false, msg: `Couldn't reach Google: ${e.message}` }; }
}
async function fresh() {
  const a = auth(), g = gen; if (!a?.refresh) throw new Error('Connect Nest in Settings › Hub.');
  if (a.access && a.exp - Date.now() > 60e3) return a;
  const { status, b } = await token({ grant_type: 'refresh_token', refresh_token: a.refresh }); if (g !== gen) throw new Error('Nest was disconnected.');
  if (status === 200 && b.access_token) { save({ access: b.access_token, exp: Date.now() + (b.expires_in || 3600) * 1000 }); return auth(); }
  if (b.error === 'invalid_grant') { save({ refresh: null, access: null }); st.signedIn = false; st.cameras = []; throw new Error('Google signed the Hub out of Nest. If this happens every week, press Publish app on the Google Cloud page (step 2), then connect again.'); }
  throw new Error(`Google said ${status}.`);
}
async function api(path, json) {
  const a = await fresh(), r = await fetch(`${URLS.api}${path}`, { method: json ? 'POST' : 'GET', signal: AbortSignal.timeout(15e3), headers: { Authorization: `Bearer ${a.access}`, 'Content-Type': 'application/json' }, body: json ? JSON.stringify(json) : undefined }), b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 429 ? 'Google says too many requests. Wait a minute.' : r.status === 404 ? 'Google doesn\'t know that Device Access project.' : `Google said ${r.status}${b.error?.message ? `: ${String(b.error.message).slice(0, 120)}` : ''}.`);
  return b;
}
async function refresh() {
  const g = gen; st.signedIn = !!auth()?.refresh; if (!st.signedIn) return view();
  try {
    const { devices = [] } = await api(`enterprises/${auth().project}/devices`); if (g !== gen) return view();
    st.cameras = devices.filter(d => d.traits?.['sdm.devices.traits.CameraLiveStream']).map(d => {
      const id = `nest:${crypto.createHash('sha1').update(d.name).digest('hex').slice(0, 12)}`, old = st.cameras.find(c => c.id === id) || {}, T = (k) => d.traits[`sdm.devices.traits.${k}`] || {};
      return { id, path: d.name, web: (T('CameraLiveStream').supportedProtocols || []).includes('WEB_RTC'), name: T('Info').customName || d.parentRelations?.[0]?.displayName || 'Nest camera', online: T('Connectivity').status !== 'OFFLINE', enabled: true, armed: null, img: old.img || null, thumbAt: old.thumbAt || null, lastMotion: null };
    });
    Object.assign(st, { ok: true, error: null, at: Date.now() });
  } catch (e) { if (g === gen) Object.assign(st, { ok: false, error: e.message }); }
  return view();
}
async function snap(id) {
  const c = st.cameras.find(x => x.id === id); if (!c) return { ok: false, msg: 'Unknown camera.' };
  if (!c.online) return { ok: false, msg: `${c.name} is offline.` };
  if (!c.web) return { ok: false, msg: `Move ${c.name} from the Nest app to the Google Home app first. The Hub can't open the older kind of live view.` };
  const run = (command, params) => api(`${c.path}:executeCommand`, { command: `sdm.devices.commands.CameraLiveStream.${command}`, params }).then(r => r.results || {}); let mediaSessionId;
  try {
    const img = await grab(async (offerSdp) => { const r = await run('GenerateWebRtcStream', { offerSdp }); mediaSessionId = r.mediaSessionId; return r.answerSdp; });
    const now = st.cameras.find(x => x.id === id); if (now) Object.assign(now, { img, thumbAt: new Date().toISOString() });
    return { ok: true, msg: `New picture from ${c.name}.` };
  } catch (e) { return { ok: false, msg: e.message }; }
  finally { if (mediaSessionId) run('StopWebRtcStream', { mediaSessionId }).catch(() => {}); }
}
function signOut() { gen++; setSecret(null); Object.assign(st, { ok: false, signedIn: false, error: null, cameras: [] }); onChange(); return { ok: true }; }
function view() { const a = auth(); return { ok: st.ok, signedIn: st.signedIn, error: st.error, project: a?.project || '', client: a?.client || '', keySet: !!a?.key, cameras: st.cameras.map(({ path, web, ...c }) => ({ ...c, brand: 'Nest' })), events: [], at: st.at }; }
function start(c) { ({ secret, setSecret } = c); onChange = c.onChange || onChange; stop(); refresh().then(onChange); timer = setInterval(() => refresh().then(onChange), 10 * 60e3); }
function stop() { clearInterval(timer); }
module.exports = { start, stop, refresh, link, finish, snap, signOut, view, _test: { URLS, grab: (f) => { grab = f; } } };
