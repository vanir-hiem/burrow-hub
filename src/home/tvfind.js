// "Find TVs": asks the home network who's there (SSDP) and keeps the Sony, Samsung, LG and Roku answers. Read-only.
const dgram = require('dgram');
const os = require('os');
const WANT = ['roku:ecp', 'urn:dial-multiscreen-org:service:dial:1', 'urn:schemas-upnp-org:device:MediaRenderer:1', 'urn:schemas-sony-com:service:ScalarWebAPI:1', 'urn:lge-com:service:webos-second-screen:1', 'urn:samsung.com:device:RemoteControlReceiver:1'];
const BRAND = [[/^roku/i, 'roku'], [/^samsung/i, 'samsung'], [/^lg\b/i, 'lg'], [/^sony(?! (interactive|computer))/i, 'sony']]; // not PlayStation

function listen(address, seen, ms) { // one per network card: the PC may have several, and only one leads to the TVs
  return new Promise((done) => {
    const s = dgram.createSocket('udp4'), end = () => { try { s.close(); } catch {} done(); };
    s.on('error', end);
    s.on('message', (m, from) => {
      const loc = (/^location:\s*(\S+)/im.exec(m.toString('utf8')) || [])[1]; let u; try { u = new URL(loc); } catch { return; }
      if (u.protocol === 'http:' && u.hostname === from.address && seen.size < 60) seen.add(u.href); // a device may only speak for itself
    });
    s.bind(0, address, () => { for (const st of WANT) s.send(`M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ${st}\r\n\r\n`, 1900, '239.255.255.250', () => {}); });
    setTimeout(end, ms);
  });
}
const tag = (xml, name) => { const m = new RegExp(`<${name}>([^<]*)</${name}>`, 'i').exec(xml); return m ? m[1].replace(/&amp;/g, '&').replace(/&(apos|#39);/g, '\'').replace(/&quot;/g, '"').trim() : ''; };
function read(xml, ip) {
  const brand = (BRAND.find(([re]) => re.test(tag(xml, 'manufacturer'))) || [])[1];
  return brand ? { ip, brand, name: (tag(xml, 'friendlyName') || tag(xml, 'modelName')).slice(0, 30), model: tag(xml, 'modelName').slice(0, 40) } : null;
}
async function find(ms = 3500) {
  const seen = new Set(), cards = Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal);
  await Promise.all(cards.map(a => listen(a.address, seen, ms)));
  const out = new Map();
  await Promise.all([...seen].map(async (url) => {
    try { const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(4000) }), tv = read((await r.text()).slice(0, 2e5), new URL(url).hostname); if (tv && !out.has(tv.ip)) out.set(tv.ip, tv); } catch {}
  }));
  return [...out.values()].slice(0, 12);
}
module.exports = { find, _test: { read } };
