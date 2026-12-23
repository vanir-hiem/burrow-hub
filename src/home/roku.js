// Roku TVs and players: Roku's External Control Protocol, plain web requests with no key. Pressing buttons needs the
// Roku's "Control by mobile apps" set to Enabled. It can't say how loud it is, only go up and down.
const http = require('http');
const PORT = { http: 8060 };
const BLOCKED = 'The Roku said no. On it, open Settings › System › Advanced system settings › Control by mobile apps, and pick Enabled.';

function ask(tv, path, method = 'GET') { // http, not fetch: Rokus can refuse requests that look like they come from a web page
  return new Promise((ok, no) => {
    const r = http.request({ host: tv.ip, port: PORT.http, path: `/${path}`, method, timeout: 4000, headers: method === 'POST' ? { 'Content-Length': 0 } : {} }, (res) => {
      let t = ''; res.setEncoding('utf8'); res.on('data', (d) => { if (t.length < 1e6) t += d; }); res.on('error', no);
      res.on('end', () => { if (res.statusCode === 401 || res.statusCode === 403) return no(new Error(BLOCKED)); if (res.statusCode >= 400) return no(new Error(`${tv.name} didn't take that (${res.statusCode}).`)); ok(t); });
    });
    r.on('timeout', () => r.destroy(Object.assign(new Error('timeout'), { off: true }))); r.on('error', no); r.end();
  });
}
const plain = (s) => s.replace(/&(lt|gt|quot|apos|#39|amp);/g, (_, k) => ({ lt: '<', gt: '>', quot: '"', apos: '\'', '#39': '\'', amp: '&' }[k]));
const field = (xml, name) => { const m = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml); return m ? plain(m[1]) : null; };
const appsIn = (xml) => [...xml.matchAll(/<app\b[^>]*\bid="([^"]+)"[^>]*>([^<]*)<\/app>/g)].map(m => ({ id: m[1], title: plain(m[2]) }));
const port = (id) => (/^tvinput\.hdmi(\d)$/.exec(id || '') || [])[1];
const uri = (n) => `extInput:hdmi?port=${n}`;
async function device(tv) { const x = await ask(tv, 'query/device-info'); if (!/<device-info/.test(x)) throw new Error(`${tv.name} doesn't answer like a Roku.`); return x; }
async function apps(tv, x) {
  if (!x.c.apps) { const all = appsIn(await ask(tv, 'query/apps')); x.c.inputs = all.filter(a => port(a.id)).map(a => ({ uri: uri(port(a.id)), title: a.title })); x.c.apps = all.filter(a => !/^tvinput\./.test(a.id)); }
  return x.c.apps;
}
async function status(tv, x) {
  if (field(await device(tv), 'power-mode') !== 'PowerOn') return { power: 'standby' };
  await apps(tv, x);
  const now = appsIn(await ask(tv, 'query/active-app'))[0], n = port(now?.id); // no id means the home screen
  return { power: 'on', input: n ? uri(n) : null, inputTitle: n ? now.title : null, app: n ? null : now?.title || null };
}
async function power(tv, x, on) {
  try { await ask(tv, `keypress/Power${on ? 'On' : 'Off'}`, 'POST'); } catch (e) { if (!on || e.message === BLOCKED || !(await x.wake())) throw e; }
}
const hdmi = (tv, x, n) => ask(tv, `launch/tvinput.hdmi${n}`, 'POST');
async function app(tv, x, name) {
  const a = (await apps(tv, x)).find(b => b.title.toLowerCase().includes(name.toLowerCase())); if (!a) return false;
  await ask(tv, `launch/${encodeURIComponent(a.id)}`, 'POST'); return true;
}
async function volume(tv, x, v) {
  if (!/^[+-]\d+$/.test(v)) throw new Error(`${tv.name} can only turn the volume up or down.`);
  for (let i = 0; i < Math.min(10, Math.abs(+v)); i++) await ask(tv, `keypress/Volume${+v > 0 ? 'Up' : 'Down'}`, 'POST');
}
const test = async (tv) => field(await device(tv), 'model-name');
module.exports = { status, power, hdmi, app, volume, test, steps: true, wakeHint: 'On the Roku, turn on Fast TV Start under Settings › System › Power.', PORT };
