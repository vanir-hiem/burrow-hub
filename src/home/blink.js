// Blink cameras. Blink has no official API: this uses the same private one the Blink phone app uses (the way
// Home Assistant's Blink integration and blinkpy do it, OAuth v2 with PKCE, as of December 2026). Amazon can
// change it at any time; when it breaks, the Hub says so and the rest keeps working.
// - Sign in once with your Blink email, password and the 2FA code. Only the tokens are kept (encrypted 'blinkAuth'
//   secret), never the password.
// - Battery cameras: every fresh snapshot wakes the camera and costs battery, so tiles show the last clip's
//   picture and only take a new one when you tap.
const crypto = require('crypto');

const OAUTH = 'https://api.oauth.blink.com';
const URLS = { authorize: `${OAUTH}/oauth/v2/authorize`, signin: `${OAUTH}/oauth/v2/signin`, verify: `${OAUTH}/oauth/v2/2fa/verify`, resend: `${OAUTH}/oauth/v2/2fa/resend`, select: `${OAUTH}/oauth/v2/2fa/select`, token: `${OAUTH}/oauth/token`,
  tier: 'https://rest-prod.immedia-semi.com/api/v1/users/tier_info' };
const REDIRECT = 'immedia-blink://applinks.blink.com/signin/callback';
const WEB_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const TOKEN_UA = 'Blink/2511191620 CFNetwork/3860.200.71 Darwin/25.1.0';
const API_UA = '27.0ANDROID_28373244';

let secret = () => '', setSecret = () => {}, onChange = () => {}, onMotion = () => {};
const st = { ok: false, signedIn: false, error: null, cameras: [], networks: [], events: [], need2fa: false, at: 0 };
const thumbs = new Map(); // thumbnail url -> data url
let pollT = null, mediaT = null, pending = null; // pending = sign-in waiting for the 2FA code

// ---------- a tiny cookie jar for the sign-in pages ----------
function jar() {
  const c = new Map();
  return {
    take(res) { for (const s of res.headers.getSetCookie?.() || []) { const [kv] = s.split(';'); const i = kv.indexOf('='); if (i > 0) c.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim()); } },
    header() { return [...c].map(([k, v]) => `${k}=${v}`).join('; '); }
  };
}
async function go(j, url, { method = 'GET', headers = {}, form = null, json = null, follow = true } = {}) {
  for (let hop = 0; hop < 8; hop++) {
    const res = await fetch(url, { method, redirect: 'manual', signal: AbortSignal.timeout(15000),
      headers: { ...headers, ...(j.header() ? { Cookie: j.header() } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : json ? { 'Content-Type': 'application/json' } : {}) },
      body: form ? new URLSearchParams(form).toString() : json ? JSON.stringify(json) : undefined });
    j.take(res);
    const loc = res.headers.get('location');
    if (!follow || !loc || res.status < 300 || res.status > 399 || !/^https?:/i.test(new URL(loc, url).href)) return res;
    url = new URL(loc, url).href; method = 'GET'; form = json = null;
  }
  throw new Error('Blink sent too many redirects.');
}
const b64url = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function auth() { try { return JSON.parse(secret() || 'null'); } catch { return null; } }
// Kept from the first try and through signing out: a new id every time looks to Blink like a new phone every time.
function hwId() { const a = auth(); if (a?.hw && /^[0-9A-F-]{36}$/.test(a.hw)) return a.hw; const hw = crypto.randomUUID().toUpperCase(); setSecret(JSON.stringify({ hw })); return hw; }

// ---------- sign in ----------
// how Blink sends its code (tsv_state), as its own sign-in page names them
const HOW = { email: 'an email', sms: 'a text', whatsapp: 'a WhatsApp message', voice: 'a phone call', totp: 'your authenticator app', push: 'a prompt in the Blink app' };
const mask = (s) => { s = String(s || ''); return !s ? null : s.includes('@') ? s.replace(/^(.).*@/, '$1•••@') : `•••${s.slice(-2)}`; };
const waitText = (s) => (s >= 90 ? `${Math.ceil(s / 60)} minutes` : `${Math.max(1, Math.ceil(s))} seconds`);
const tooMany = (b) => ({ ok: false, msg: `Blink says too many tries. Wait ${waitText(+b.next_time_in_secs || 60)}, then try again.` });
function codeSent(b) {
  const how = HOW[b.tsv_state] ? b.tsv_state : pending.how || null;
  Object.assign(pending, { how, to: mask(how === 'email' ? b.email : b.phone) || (how === pending.how ? pending.to : null), nextAt: Date.now() + (b.next_time_in_secs == null ? 60 : +b.next_time_in_secs || 0) * 1000 });
  if (Array.isArray(b.tsv_methods)) pending.methods = b.tsv_methods.filter(m => HOW[m]);
  st.need2fa = true; onChange(view());
  if (!how) return 'Pick how Blink should send your code.';
  if (how === 'totp') return 'Type the code from your authenticator app.';
  if (how === 'push') return 'Blink sent a prompt to the Blink app, which can\'t be used here. Pick another way to get a code.';
  return `Blink sent ${HOW[how]}${pending.to ? ` to ${pending.to}` : ''}. Type the code in.`;
}
// Send the code again, or another way. Same steps as "Resend Code" and "Try another way" on Blink's sign-in page.
async function resend(method) {
  if (!live()) return { ok: false, msg: 'That sign-in ran out. Start again.' };
  const p = pending, other = method && method !== p.how;
  if (other && !p.methods.includes(method)) return { ok: false, msg: 'Blink doesn\'t offer that for this account.' };
  if (!other && !p.how) return { ok: false, msg: 'Pick how Blink should send your code.' };
  if (!other && p.nextAt > Date.now()) return { ok: false, msg: `Blink lets you ask again in ${waitText((p.nextAt - Date.now()) / 1000)}.` };
  try {
    const r = other ? await go(p.j, URLS.select, { method: 'POST', headers: { ...p.post, 'CSRF-Token': p.csrf }, json: { tsv_method: method }, follow: false })
      : await go(p.j, URLS.resend, { method: 'POST', headers: p.post, form: { 'csrf-token': p.csrf, tsv_method: p.how }, follow: false });
    const b = await r.json().catch(() => ({}));
    if (r.status === 429) return tooMany(b);
    if (r.status !== (other ? 200 : 412)) return { ok: false, msg: `Blink didn't send it (${r.status}). Go back and sign in again.` };
    if (pending !== p) return { ok: false, msg: 'That sign-in was cancelled.' };
    return { ok: true, msg: codeSent({ tsv_state: method, ...b }) };
  } catch (e) { return { ok: false, msg: `Couldn't reach Blink: ${e.message}` }; }
}
function cancel() { pending = null; st.need2fa = false; onChange(view()); return { ok: true }; }
const live = () => { if (pending && Date.now() - pending.at > 10 * 60e3) { pending = null; st.need2fa = false; } return !!pending; };
async function signIn(email, password) {
  const j = jar(), hw = hwId(), verifier = b64url(crypto.randomBytes(32)), challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const q = new URLSearchParams({ app_brand: 'blink', app_version: '50.1', client_id: 'ios', code_challenge: challenge, code_challenge_method: 'S256', device_brand: 'Apple', device_model: 'iPhone16,1',
    device_os_version: '26.1', hardware_id: hw, redirect_uri: REDIRECT, response_type: 'code', scope: 'client' });
  const page = { 'User-Agent': WEB_UA, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9' };
  try {
    const a = await go(j, `${URLS.authorize}?${q}`, { headers: page }); if (a.status !== 200) return { ok: false, msg: `Blink's sign-in page said ${a.status}.` };
    const html = await (await go(j, URLS.signin, { headers: page })).text();
    const m = /<script[^>]*id=["']oauth-args["'][^>]*>([\s\S]*?)<\/script>/i.exec(html); let csrf = null; try { csrf = JSON.parse(m?.[1] || '{}')['csrf-token']; } catch {}
    if (!csrf) return { ok: false, msg: 'Blink changed its sign-in page. Burrow Hub needs an update for Blink.' };
    const post = { 'User-Agent': WEB_UA, Accept: '*/*', Origin: OAUTH, Referer: URLS.signin };
    const r = await go(j, URLS.signin, { method: 'POST', headers: post, form: { username: email, password, 'csrf-token': csrf }, follow: false });
    const b = await r.json().catch(() => ({}));
    if (r.status === 201 || (r.status > 299 && r.status < 400)) return finish(j, hw, verifier);
    if (r.status === 412 || ([200, 202].includes(r.status) && (b.tsv_state || b.tsv_methods || b.next_time_in_secs))) {
      pending = { j, hw, verifier, csrf, post, at: Date.now(), methods: [] };
      return { ok: true, need2fa: true, msg: codeSent(b) };
    }
    if (r.status === 429) return tooMany(b);
    if (r.status === 403) return { ok: false, msg: b.error_cause === 'account_locked' ? 'Blink has locked this account for now. Open the Blink app to unlock it.' : 'Blink wants a new password for this account. Change it in the Blink app first.' };
    return { ok: false, msg: r.status === 401 || r.status === 400 ? 'Blink didn\'t accept that email and password.' : r.status === 406 ? 'Blink is blocking sign-ins from apps right now. Try again later.' : `Blink said ${r.status}.` };
  } catch (e) { return { ok: false, msg: `Couldn't reach Blink: ${e.message}` }; }
}
async function verify(code) {
  if (!live()) return { ok: false, msg: 'That sign-in ran out. Start again.' };
  const { j, hw, verifier, csrf, post, how } = pending;
  try {
    const r = await go(j, URLS.verify, { method: 'POST', headers: post, form: { '2fa_code': String(code).trim(), 'csrf-token': csrf, remember_me: 'false', ...(how ? { tsv_state: how } : {}) }, follow: false });
    const b = await r.json().catch(() => ({}));
    if (r.status === 429) return tooMany(b);
    if (!(r.status === 201 && b.status === 'auth-completed') && !(r.status === 200 && b.status === '2fa_verified')) return { ok: false, msg: 'That code didn\'t work. Check it and try again.' };
    pending = null; st.need2fa = false; return finish(j, hw, verifier);
  } catch (e) { return { ok: false, msg: e.message }; }
}
async function finish(j, hw, verifier) {
  const r = await go(j, `${URLS.authorize}`, { headers: { 'User-Agent': WEB_UA, Accept: '*/*', Referer: URLS.signin }, follow: false });
  const loc = r.headers.get('location') || ''; let code = null; try { code = new URL(loc.replace(/^immedia-blink:\/\//, 'https://')).searchParams.get('code'); } catch {}
  if (!code) return { ok: false, msg: 'Blink didn\'t finish the sign-in.' };
  const t = await token({ app_brand: 'blink', client_id: 'ios', code, code_verifier: verifier, grant_type: 'authorization_code', hardware_id: hw, redirect_uri: REDIRECT, scope: 'client' });
  if (!t) return { ok: false, msg: 'Blink didn\'t hand over a sign-in token.' };
  save(t, hw);
  const tier = await api('GET', URLS.tier).catch(() => null);
  if (!tier?.tier || !tier?.account_id) return { ok: false, msg: 'Signed in, but Blink didn\'t say which region your account is in.' };
  save(null, hw, { tier: tier.tier, aid: tier.account_id });
  await refresh(); return { ok: true, msg: `Signed in. ${st.cameras.length} camera${st.cameras.length === 1 ? '' : 's'} found.` };
}
async function token(form) {
  const r = await fetch(URLS.token, { method: 'POST', headers: { 'User-Agent': TOKEN_UA, 'Content-Type': 'application/x-www-form-urlencoded', Accept: '*/*' }, body: new URLSearchParams(form).toString(), signal: AbortSignal.timeout(15000) });
  return r.status === 200 ? r.json() : null;
}
function save(t, hw, extra = {}) {
  const a = auth() || {};
  setSecret(JSON.stringify({ ...a, hw, ...(t ? { access: t.access_token, refresh: t.refresh_token || a.refresh, exp: Date.now() + (t.expires_in || 3600) * 1000 } : {}), ...extra }));
}
async function fresh() {
  const a = auth(); if (!a?.refresh) throw new Error('Sign in to Blink in Settings › Hub.');
  if (a.access && a.exp - Date.now() > 60e3) return a;
  const t = await token({ grant_type: 'refresh_token', refresh_token: a.refresh, client_id: 'ios', scope: 'client', hardware_id: a.hw });
  if (!t) { st.signedIn = false; throw new Error('Blink signed you out. Sign in again in Settings › Hub.'); }
  save(t, a.hw); return auth();
}
async function api(method, url, { raw = false, body } = {}) {
  const a = await fresh();
  const r = await fetch(url.startsWith('http') ? url : `https://rest-${a.tier}.immedia-semi.com${url}`, { method, signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${a.access}`, 'Content-Type': 'application/json', 'User-Agent': API_UA }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { setSecret(JSON.stringify({ ...auth(), access: null, exp: 0 })); throw new Error('Blink asked to sign in again.'); }
  if (!r.ok) throw new Error(`Blink said ${r.status}.`);
  return raw ? r : r.json().catch(() => ({}));
}

// ---------- cameras ----------
const KIND = { cameras: 'default', owls: 'mini', doorbells: 'doorbell' };
function thumbUrl(c, aid) {
  const t = c.thumbnail; if (!t) return null;
  if (/^\d+$/.test(String(t))) return `/api/v3/media/accounts/${aid}/networks/${c.network_id}/${c.type || 'catalina'}/${c.id}/thumbnail/thumbnail.jpg?ts=${t}&ext=`;
  return String(t).endsWith('&ext=') ? t : `${t}.jpg`;
}
async function picture(url) {
  if (!url) return null; if (thumbs.has(url)) return thumbs.get(url);
  try { const r = await api('GET', url, { raw: true }); const d = `data:${r.headers.get('content-type') || 'image/jpeg'};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`; thumbs.set(url, d); if (thumbs.size > 30) thumbs.delete(thumbs.keys().next().value); return d; } catch { return null; }
}
async function refresh() {
  const a = auth(); st.signedIn = !!a?.refresh && !!a?.aid;
  if (!st.signedIn) { Object.assign(st, { ok: false, cameras: [], networks: [] }); return view(); }
  try {
    const h = await api('GET', `/api/v3/accounts/${a.aid}/homescreen`);
    st.networks = (h.networks || []).map(n => ({ id: n.id, name: n.name, armed: !!n.armed }));
    const cams = [];
    for (const [k, kind] of Object.entries(KIND)) for (const c of h[k] || []) {
      const old = st.cameras.find(x => x.id === c.id) || {}, url = thumbUrl(c, a.aid);
      cams.push({ id: c.id, name: c.name, kind, net: c.network_id, battery: c.battery || null, online: c.status !== 'offline', enabled: c.enabled !== false,
        armed: !!st.networks.find(n => n.id === c.network_id)?.armed, thumbAt: c.updated_at || null, url, img: (await picture(url)) || old.img || null, lastMotion: old.lastMotion || null });
    }
    st.cameras = cams; Object.assign(st, { ok: true, error: null, at: Date.now() });
  } catch (e) { Object.assign(st, { ok: false, error: e.message }); }
  return view();
}
// motion: new clips since the last look
const iso = (t) => new Date(t).toISOString().replace(/\.\d+Z$/, '+00:00');
async function media() {
  const a = auth(); if (!a?.aid) return;
  try {
    const since = st.mediaSince || Date.now() - 24 * 3600e3;
    const r = await api('GET', `/api/v1/accounts/${a.aid}/media/changed?since=${encodeURIComponent(iso(since))}&page=0`);
    const list = (r.media || []).filter(m => !m.deleted).map(m => ({ at: Date.parse(m.created_at), camera: m.device_name, cameraId: m.device_id, thumb: m.thumbnail ? `${m.thumbnail}.jpg` : null })).filter(m => m.at).sort((x, y) => x.at - y.at);
    const first = !st.mediaSince; st.mediaSince = Date.now() - 60e3;
    for (const m of list) {
      if (st.events.some(e => e.at === m.at && e.camera === m.camera)) continue;
      st.events.unshift(m); const c = st.cameras.find(x => x.name === m.camera || x.id === m.cameraId); if (c && (!c.lastMotion || m.at > c.lastMotion)) c.lastMotion = m.at;
      if (!first) onMotion(m);
    }
    st.events = st.events.slice(0, 50);
    if (list.length) { await refresh(); onChange(view()); }
  } catch (e) { st.error = e.message; }
}
async function command(r) {
  const a = auth(); if (!r?.id || !r?.network_id) return;
  for (let i = 0; i < 12; i++) {
    await new Promise(x => setTimeout(x, 1500));
    const s = await api('GET', `/network/${r.network_id}/command/${r.id}`).catch(() => null); if (!s || s.complete || s.status_code !== 908) return;
  }
}
async function snap(id) {
  const a = auth(), c = st.cameras.find(x => String(x.id) === String(id)); if (!c) return { ok: false, msg: 'Unknown camera.' };
  const base = c.kind === 'mini' ? `/api/v1/accounts/${a.aid}/networks/${c.net}/owls/${c.id}` : c.kind === 'doorbell' ? `/api/v1/accounts/${a.aid}/networks/${c.net}/doorbells/${c.id}` : `/network/${c.net}/camera/${c.id}`;
  try { await command(await api('POST', `${base}/thumbnail`)); thumbs.delete(c.url); await refresh(); onChange(view()); return { ok: true, msg: `New picture from ${c.name}.` }; }
  catch (e) { return { ok: false, msg: e.message }; }
}
async function arm(on, netId) {
  const a = auth(); const nets = netId ? st.networks.filter(n => String(n.id) === String(netId)) : st.networks;
  if (!nets.length) return { ok: false, msg: 'No Blink system found.' };
  try { for (const n of nets) await command(await api('POST', `/api/v1/accounts/${a.aid}/networks/${n.id}/state/${on ? 'arm' : 'disarm'}`)); await refresh(); onChange(view()); return { ok: true, msg: on ? 'Cameras armed.' : 'Cameras disarmed.' }; }
  catch (e) { return { ok: false, msg: e.message }; }
}
function signOut() { const hw = auth()?.hw; setSecret(hw ? JSON.stringify({ hw }) : null); pending = null; Object.assign(st, { ok: false, signedIn: false, cameras: [], networks: [], events: [], need2fa: false }); onChange(view()); return { ok: true }; }
function view() { return { ok: st.ok, signedIn: st.signedIn, error: st.error, need2fa: st.need2fa && live(), code: live() ? { how: pending.how, to: pending.to, methods: pending.methods, nextAt: pending.nextAt } : null, armed: st.networks.length ? st.networks.every(n => n.armed) : null, networks: st.networks, cameras: st.cameras.map(({ url, ...c }) => c), events: st.events.slice(0, 20).map(({ thumb, ...e }) => e), at: st.at }; }
function start(c) {
  secret = c.secret; setSecret = c.setSecret; onChange = c.onChange || onChange; onMotion = c.onMotion || onMotion;
  stop(); refresh().then(() => { onChange(view()); media(); });
  pollT = setInterval(() => refresh().then(onChange), 10 * 60e3); mediaT = setInterval(media, 2 * 60e3);
}
function stop() { clearInterval(pollT); clearInterval(mediaT); }
module.exports = { start, stop, refresh, signIn, verify, resend, cancel, snap, arm, signOut, view, _test: { thumbUrl, go, jar } };
