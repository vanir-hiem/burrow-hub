// Reolink cameras, recorders and Home Hubs, straight over the home network: no Reolink account and no cloud.
// Each one has its own user and password, kept encrypted ('reoAuth:<id>') together with the certificate it showed when
// it was added. These devices sign their own certificates, so from then on the password only goes to that same one.
const tls = require('tls'), http = require('http');
const PORT = { https: 443 };
const WHERE = 'In the Reolink app: the camera\'s Settings › Network › Advanced › Port Settings (or Server Settings), turn on HTTPS.';

let cfg = () => [], secret = () => '', setSecret = () => {}, onChange = () => {}, onMotion = () => {};
const box = new Map(); // id -> { token, until, chans, hub, model, ok, error, wrong }
let events = [], timers = [], looking = false;
const sleepy = (e) => ({ ECONNREFUSED: `It's there, but its secure door is closed. ${WHERE}`, ETIMEDOUT: 'Nothing answered at that address.', EHOSTUNREACH: 'Nothing answered at that address.', ENETUNREACH: 'Nothing answered at that address.', ECONNRESET: 'It hung up. Try again.' }[e.code] || (/^(ERR_SSL|EPROTO|HPE_)/.test(e.code || '') ? 'Something answered there, but not the way a Reolink camera does. Check the address.' : e.message));

function connect(ip, print) {
  return new Promise((ok, no) => {
    const s = tls.connect({ host: ip, port: PORT.https, rejectUnauthorized: false, timeout: 6000 });
    s.once('error', no); s.once('timeout', () => s.destroy(Object.assign(new Error('Nothing answered at that address.'), { code: 'ETIMEDOUT' })));
    s.once('secureConnect', () => {
      const is = s.getPeerCertificate().fingerprint256;
      if (print && is !== print) return s.destroy(new Error('It shows a different certificate than before. If you reset it, updated it or swapped it, remove it here and add it again.'));
      s.print = is; ok(s);
    });
  });
}
async function send(d, query, body) {
  const sock = await connect(d.ip, d.print);
  return new Promise((ok, no) => {
    const data = body && JSON.stringify(body), req = http.request({ // plain http, spoken inside the secure connection checked above
       host: d.ip, path: `/cgi-bin/api.cgi?${new URLSearchParams(query)}`, method: data ? 'POST' : 'GET', createConnection: () => sock, headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), Connection: 'close' } : { Connection: 'close' } }, (res) => {
      const parts = []; let size = 0; res.on('data', b => { size += b.length; if (size > 8 * 1024 * 1024) return req.destroy(new Error('That picture is too big.')); parts.push(b); });
      res.on('error', no); res.on('end', () => ok({ status: res.statusCode, type: res.headers['content-type'] || '', buf: Buffer.concat(parts), print: sock.print }));
    });
    const t = setTimeout(() => req.destroy(Object.assign(new Error('It took too long to answer.'), { code: 'ETIMEDOUT' })), 12e3);
    req.on('close', () => clearTimeout(t)); req.on('error', no); req.end(data);
  });
}
const list = (r) => { let j; try { j = JSON.parse(r.buf); } catch {} if (!Array.isArray(j)) throw new Error('That isn\'t a Reolink camera, or it\'s too old for this.'); return j; };
const ask = (cmd, param = {}) => ({ cmd, action: 0, param });
async function login(d) {
  const r = await send(d, { cmd: 'Login' }, [ask('Login', { User: { Version: '0', userName: d.user, password: d.password } })]), [j] = list(r), t = j?.value?.Token;
  if (j?.code !== 0 || !t?.name) { const c = j?.error?.rspCode; throw Object.assign(new Error(c === -5 ? 'Too many devices are signed in to it. Try again in an hour, or restart it.' : 'It turned down that user name and password.'), { wrong: c !== -5 }); }
  return { token: t.name, until: Date.now() + (t.leaseTime || 3600) * 1000, print: r.print };
}
const creds = (h) => { try { return { ip: h.ip, ...JSON.parse(secret(`reoAuth:${h.id}`)) }; } catch { return null; } };
const stateOf = (id) => { if (!box.has(id)) box.set(id, { chans: [], ok: null, error: null }); return box.get(id); };
async function signedIn(h, s) {
  if (s.token && s.until - Date.now() > 5 * 60e3) return;
  if (s.wrong) throw Object.assign(new Error('It turned down that user name and password.'), { wrong: true }); // asking again and again with a wrong password locks the account
  const d = creds(h); if (!d) throw new Error('Its password is missing. Remove it and add it again.');
  await (s.run ||= login(d).then(t => { Object.assign(s, t); }, e => { if (e.wrong) s.wrong = true; throw e; }).finally(() => { s.run = null; }));
}
async function call(h, s, body) {
  for (let again = true; ; again = false) {
    await signedIn(h, s); const j = list(await send(creds(h), { cmd: body[0].cmd, token: s.token }, body));
    if (again && j.some(x => x.error?.rspCode === -6)) { s.token = null; continue; } // "please login first"
    return j;
  }
}
function channels(dev, status, name) {
  const many = (status?.count || 0) > 1 || /NVR|HOMEHUB/.test(`${dev?.exactType} ${dev?.type}`);
  if (!many) return [{ ch: 0, name, online: true }];
  return (status?.status || []).filter(c => c.online || c.name).map(c => ({ ch: c.channel, name: c.name || `${name} ${c.channel + 1}`, online: !!c.online }));
}
// before it is saved: is it a Reolink, does the password work, and what is on it
async function probe(ip, user, password) {
  const d = { ip, user, password };
  try {
    const t = await login(d); d.print = t.print;
    const [dev, status] = list(await send(d, { cmd: 'GetDevInfo', token: t.token }, [ask('GetDevInfo'), ask('GetChannelstatus')])).map(x => x.value);
    send(d, { cmd: 'Logout', token: t.token }, [ask('Logout')]).catch(() => {});
    return { ok: true, print: t.print, count: channels(dev?.DevInfo, status, '').length };
  } catch (e) { return { ok: false, msg: sleepy(e) }; }
}
async function look(h) {
  const s = stateOf(h.id);
  try {
    const [dev, status] = (await call(h, s, [ask('GetDevInfo'), ask('GetChannelstatus')])).map(x => x.value), info = dev?.DevInfo || {};
    s.hub = /HOMEHUB/.test(`${info.exactType} ${info.type}`); s.model = info.model || '';
    s.chans = channels(info, status, h.name).map(c => ({ ...s.chans.find(o => o.ch === c.ch), ...c }));
    Object.assign(s, { ok: true, error: null });
    // cameras on a Home Hub run on batteries: those only take a picture when you tap
    if (!s.hub) for (const c of s.chans) if (c.online && !(Date.now() - Date.parse(c.thumbAt) < 9 * 60e3)) await shot(h, s, c).then(onChange, () => {});
  } catch (e) { Object.assign(s, { ok: false, error: `${sleepy(e)}${e.wrong ? ' If you changed the password, remove it here and add it again.' : ''}` }); }
}
async function refresh() { await Promise.all(cfg().map(look)); return view(); }
async function shot(h, s, c) {
  await signedIn(h, s);
  const r = await send(creds(h), { cmd: 'Snap', channel: c.ch, rs: Math.random().toString(36).slice(2, 12), snapType: 'sub', token: s.token });
  if (!/^image\//.test(r.type)) throw new Error(`${c.name} didn't send a picture.`);
  c.img = `data:image/jpeg;base64,${r.buf.toString('base64')}`; c.thumbAt = new Date().toISOString();
}
async function snap(id) {
  const [, hid, ch] = id.split(':'), h = cfg().find(x => x.id === hid), s = box.get(hid), c = s?.chans.find(x => x.ch === +ch); if (!h || !c) return { ok: false, msg: 'Unknown camera.' };
  try { await shot(h, s, c); return { ok: true, msg: `New picture from ${c.name}.` }; } catch (e) { return { ok: false, msg: sleepy(e) }; }
}
// Motion is only "right now" on these, so look often. It stays on the home network.
async function motion() {
  if (looking) return; looking = true;
  try {
    await Promise.all(cfg().map(async (h) => {
      const s = box.get(h.id), on = s?.ok ? s.chans.filter(c => c.online) : []; if (!on.length) return;
      try {
        const j = await call(h, s, on.flatMap(c => [ask('GetMdState', { channel: c.ch }), ask('GetAiState', { channel: c.ch })]));
        on.forEach((c, i) => {
          const now = j[2 * i]?.value?.state === 1 || Object.values(j[2 * i + 1]?.value || {}).some(v => v?.alarm_state === 1), was = c.moving; c.moving = now; if (!now) return;
          c.lastMotion = Date.now(); if (was !== false) return; // undefined: the first look, which could be an old motion
          const m = { at: c.lastMotion, camera: c.name, cameraId: `reo:${h.id}:${c.ch}` }; events = [m, ...events].slice(0, 50); onMotion(m);
          if (!s.hub) shot(h, s, c).then(onChange, () => {});
        });
      } catch (e) { Object.assign(s, { ok: false, error: sleepy(e) }); onChange(); } // the next refresh tries again
    }));
  } finally { looking = false; }
}
function view() {
  const hosts = cfg().map(h => { const s = box.get(h.id) || { chans: [] }; return { id: h.id, name: h.name, ip: h.ip, ok: s.ok ?? null, error: s.error || null, model: s.model || '', count: s.chans.length }; }), bad = hosts.find(h => h.ok === false);
  return { signedIn: hosts.length > 0, ok: !bad, error: bad ? `${bad.name}: ${bad.error}` : null, hosts, events: events.slice(0, 20),
    cameras: cfg().flatMap(h => { const s = box.get(h.id); return (s?.chans || []).map(c => ({ id: `reo:${h.id}:${c.ch}`, brand: 'Reolink', name: c.name, online: c.online && s.ok !== false, enabled: true, armed: null, img: c.img || null, thumbAt: c.thumbAt || null, lastMotion: c.lastMotion || null })); }) };
}
const leave = (h, d) => { const s = box.get(h.id); if (s?.token && d) send(d, { cmd: 'Logout', token: s.token }, [ask('Logout')]).catch(() => {}); box.delete(h.id); }; // it only has room for a few sign-ins
function drop(h) { leave(h, creds(h)); setSecret(`reoAuth:${h.id}`, null); events = events.filter(e => !e.cameraId.startsWith(`reo:${h.id}:`)); }
function start(c) {
  ({ cfg, secret, setSecret } = c); onChange = c.onChange || onChange; onMotion = c.onMotion || onMotion;
  stop(); refresh().then(onChange); timers = [setInterval(() => refresh().then(onChange), 60e3), setInterval(motion, 8e3)];
}
function stop() { timers.forEach(clearInterval); }
module.exports = { start, stop, refresh, probe, snap, drop, view, _test: { PORT, motion, box } };
