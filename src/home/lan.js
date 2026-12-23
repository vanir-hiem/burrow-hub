// One UDP question on the home network: send it, collect the answers. Used by the consoles.
const dgram = require('dgram');
const os = require('os');

// pick(message, from) returns what to keep, or nothing to ignore it. Ends at the first keeper unless `all`.
function ask(port, packet, to, pick, { ms = 2500, all = false, from: card } = {}) {
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4'), got = []; let over = false;
    const end = () => { if (over) return; over = true; clearTimeout(t); try { s.close(); } catch {} resolve(all ? got : got[0] || null); };
    const t = setTimeout(end, ms);
    s.on('error', end);
    s.on('message', (m, from) => { let v; try { v = pick(m, from.address); } catch {} if (v && got.length < 40) { got.push(v); if (!all) end(); } });
    s.bind(0, card, () => { if (over) return; try { if (all) s.setBroadcast(true); } catch {} for (const a of [].concat(to)) s.send(packet, port, a, (e) => { if (e && !all) end(); }); });
  });
}
// the same question to everyone, through each network card: the PC may have several, and only one leads to the consoles
async function shout(port, packet, pick, ms = 3000) {
  const cards = Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal);
  const last = (a) => { const ip = a.address.split('.'), mask = a.netmask.split('.'); return ip.map((x, i) => (+x | (~mask[i] & 255))).join('.'); };
  return (await Promise.all(cards.map(a => ask(port, packet, [last(a), '255.255.255.255'], pick, { ms, all: true, from: a.address })))).flat();
}
module.exports = { ask, shout };
