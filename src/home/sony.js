// Sony Bravia TVs: Sony's own IP control (REST + IR over IP). On each TV turn on Settings › Network › Home network ›
// IP control › Authentication "Normal and Pre-Shared Key", set a key, and turn on Remote start.
async function rpc(tv, x, service, method, params = [], version = '1.0', timeout = 6000) {
  const key = x.key(); if (!key) throw new Error('Add the TV\'s pre-shared key in Settings › Hub.');
  const r = await fetch(`http://${tv.ip}/sony/${service}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Auth-PSK': key },
    body: JSON.stringify({ method, id: 1, params, version }), signal: AbortSignal.timeout(timeout) });
  if (r.status === 403) throw new Error('The TV turned down the key. Check the pre-shared key on the TV.');
  const j = await r.json().catch(() => null);
  if (j?.error) { const e = new Error(`${tv.name}: ${j.error[1] || 'error ' + j.error[0]}`); e.sony = j.error[0]; throw e; }
  return j?.result || [];
}
async function ircc(tv, x, code) {
  const body = `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:X_SendIRCC xmlns:u="urn:schemas-sony-com:service:IRCC:1"><IRCCCode>${code}</IRCCCode></u:X_SendIRCC></s:Body></s:Envelope>`;
  const r = await fetch(`http://${tv.ip}/sony/ircc`, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset=UTF-8', SOAPACTION: '"urn:schemas-sony-com:service:IRCC:1#X_SendIRCC"', 'X-Auth-PSK': x.key() }, body, signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`${tv.name} didn't take the button (${r.status}).`);
}
async function info(tv, x) {
  const c = x.c;
  if (!c.mac) try { const [s] = await rpc(tv, x, 'system', 'getSystemInformation'); c.mac = s?.macAddr || null; c.model = s?.model || null; } catch {}
  if (!c.ircc) try { const r = await rpc(tv, x, 'system', 'getRemoteControllerInfo'); c.ircc = Object.fromEntries((r[1] || []).map(b => [String(b.name).toLowerCase(), b.value])); } catch {}
  if (!c.apps) try { const [a] = await rpc(tv, x, 'appControl', 'getApplicationList'); c.apps = (a || []).map(b => ({ title: b.title, uri: b.uri })); } catch {}
  if (!c.inputs) try { const [i] = await rpc(tv, x, 'avContent', 'getCurrentExternalInputsStatus', [], '1.1'); const l = (i || []).filter(b => /hdmi/i.test(b.uri)).map(b => ({ uri: b.uri, title: b.label || b.title })); c.inputs = l.length ? l : null; } catch {}
  return c;
}
async function status(tv, x) {
  const [p] = await rpc(tv, x, 'system', 'getPowerStatus'), s = { power: p?.status === 'active' ? 'on' : 'standby' };
  if (s.power !== 'on') return s;
  try { const [c] = await rpc(tv, x, 'avContent', 'getPlayingContentInfo'); s.input = c?.uri || null; s.inputTitle = c?.title || null; } catch (e) { if (e.sony !== 7) throw e; } // 7 = an app is on, not an input
  try { const [v] = await rpc(tv, x, 'audio', 'getVolumeInformation'); const sp = (v || []).find(b => b.target === 'speaker') || (v || [])[0]; if (sp) { s.volume = sp.volume; s.mute = !!sp.mute; } } catch {}
  await info(tv, x);
  return s;
}
async function power(tv, x, on) {
  try { await rpc(tv, x, 'system', 'setPowerStatus', [{ status: on }]); } catch (e) { if (!on || !(await x.wake())) throw e; }
}
const hdmi = (tv, x, n) => rpc(tv, x, 'avContent', 'setPlayContent', [{ uri: `extInput:hdmi?port=${n}` }]);
async function app(tv, x, name) {
  const a = ((await info(tv, x)).apps || []).find(b => b.title.toLowerCase().includes(name.toLowerCase())); if (!a) return false;
  await rpc(tv, x, 'appControl', 'setActiveApp', [{ uri: a.uri, data: '' }]); return true;
}
const volume = (tv, x, v) => rpc(tv, x, 'audio', 'setAudioVolume', [{ target: 'speaker', volume: /^[+-]/.test(v) ? v : String(Math.max(0, Math.min(100, Math.round(+v)))) }]);
async function extra(tv, x, a) {
  if (typeof a.mute === 'boolean') await rpc(tv, x, 'audio', 'setAudioMute', [{ status: a.mute }]);
  if (a.key) { const code = (await info(tv, x)).ircc?.[String(a.key).toLowerCase()]; if (!code) throw new Error(`${tv.name} has no ${a.key} button.`); await ircc(tv, x, code); }
}
async function test(tv, x) { await rpc(tv, x, 'system', 'getPowerStatus'); return (await info(tv, x)).model; }
const offMsg = (tv) => `${tv.name} isn't answering (off at the wall, or Remote start is off).`;
module.exports = { status, power, hdmi, app, volume, extra, test, offMsg, wakeHint: 'Turn on Remote start in the TV\'s network settings.' };
