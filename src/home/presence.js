// Who's home: each person's phone on the home Wi-Fi. Settings › Hub takes the phone's Wi-Fi address (iPhone:
// Settings › Wi-Fi › (i) › IP Address; set "Private Wi-Fi Address" to Fixed for the home network). Once seen,
// the phone is followed by its hardware (MAC) address, so a new IP from the router doesn't matter.
// iPhones nap and stop answering for a while, so "away" only after 20 minutes without a sign.
const { run, isWin } = require('burrow-core');

const AWAY_AFTER = 20 * 60e3;
let people = () => [], store = null, onChange = () => {}, t = null;
const st = {}; // id -> { home, seen, since, ip }

async function arpTable() {
  const r = await run(isWin ? 'arp' : 'ip', isWin ? ['-a'] : ['neigh'], 8000), out = new Map();
  for (const l of r.out.split(/\r?\n/)) {
    const m = /(\d{1,3}(?:\.\d{1,3}){3})\s+(?:dev \S+ lladdr )?([0-9a-f]{2}[:-][0-9a-f]{2}[:-][0-9a-f]{2}[:-][0-9a-f]{2}[:-][0-9a-f]{2}[:-][0-9a-f]{2})/i.exec(l);
    if (m) out.set(m[2].toLowerCase().replace(/-/g, ':'), m[1]);
  }
  return out;
}
const ping = (ip) => run('ping', isWin ? ['-n', '1', '-w', '900', ip] : ['-c', '1', '-W', '1', ip], 4000).then(r => r.ok && !/unreachable|timed out/i.test(r.out));
async function tick() {
  const list = people().filter(p => p.ip || p.mac); if (!list.length) return view();
  const learned = store.get('home.presence.mac', {});
  // poke each phone first: a ping (even unanswered) refreshes the router's table of who's where
  await Promise.all(list.map(p => (learned[p.id]?.ip || p.ip) && ping(learned[p.id]?.ip || p.ip)));
  const arp = await arpTable(); const now = Date.now(); let changed = false;
  for (const p of list) {
    const s = st[p.id] = st[p.id] || { home: null, seen: store.get(`home.presence.seen.${p.id}`, 0), since: null };
    let mac = (p.mac || learned[p.id]?.mac || '').toLowerCase();
    if (!mac && p.ip) for (const [m, ip] of arp) if (ip === p.ip) { mac = m; learned[p.id] = { mac, ip }; store.set('home.presence.mac', learned); }
    const ip = mac ? arp.get(mac) : null;
    if (ip) { if (learned[p.id]?.ip !== ip) { learned[p.id] = { mac, ip }; store.set('home.presence.mac', learned); } }
    const alive = ip ? await ping(ip) || true : p.ip ? await ping(p.ip) : false; // in the table at all = on the Wi-Fi in the last few minutes
    if (alive) { s.seen = now; store.set(`home.presence.seen.${p.id}`, now); }
    const home = now - s.seen < AWAY_AFTER;
    if (home !== s.home) { const was = s.home; s.home = home; s.since = now; changed = true; if (was !== null) onChange(view(), { who: p.id, home, awayFor: home ? now - (store.get(`home.presence.left.${p.id}`, now)) : 0 }); if (!home) store.set(`home.presence.left.${p.id}`, s.seen); }
  }
  if (changed) onChange(view());
  return view();
}
function view() { return Object.fromEntries(people().map(p => [p.id, { home: st[p.id]?.home ?? null, since: st[p.id]?.since || null, seen: st[p.id]?.seen || null, tracked: !!(p.ip || p.mac) }])); }
function start(c) { people = c.people; store = c.store; onChange = c.onChange || onChange; clearInterval(t); tick().catch(() => {}); t = setInterval(() => tick().catch(() => {}), 60e3); }
function stop() { clearInterval(t); }
module.exports = { start, stop, tick, view, arpTable, ping };
