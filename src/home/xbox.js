// Xbox One and Series X|S over the home network (SmartGlass, UDP port 5050; format from openxbox.org). No Microsoft account.
// - A console that's on answers "who's there?" with its name and a certificate. The certificate holds its Live ID.
// - Turning on needs that Live ID, so it is kept (encrypted) the first time the console answers.
// - Turning off, and telling "on" from "resting but answering", needs a short encrypted talk. The console has to allow it:
//   "Allow connections from any device".
const dgram = require('dgram');
const crypto = require('crypto');
const { ask, shout } = require('./lan');

const PORT = { xbox: 5050 }, timing = { answer: 2500, talk: 3000, wakeStep: 1000, wakeTries: 15 };
const ALLOW = 'On the Xbox: Settings › Devices & connections › Remote features › Xbox app preferences, and pick "Allow connections from any device".';
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; }, u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const text = (s) => { const b = Buffer.from(s); return Buffer.concat([u16(b.length), b, Buffer.alloc(1)]); };
const plain = (type, body) => Buffer.concat([u16(type), u16(body.length), u16(0), body]);
const HELLO = plain(0xdd00, Buffer.concat([u32(0), u16(3), u16(0), u16(2)]));

function readHello(m, ip) {
  if (m.length < 12 || m.readUInt16BE(0) !== 0xdd01) return null;
  let i = 6; const flags = m.readUInt32BE(i); i += 6;
  const str = () => { const n = m.readUInt16BE(i), s = m.toString('utf8', i + 2, i + 2 + n); i += 3 + n; return s; };
  const name = str(); str(); i += 4;
  const cert = new crypto.X509Certificate(m.subarray(i + 2, i + 2 + m.readUInt16BE(i))), liveId = (/CN=([0-9A-Za-z]{8,32})\s*$/m.exec(cert.subject) || [])[1];
  return liveId ? { ip, name: name.slice(0, 30), liveId, open: !!(flags & 4), cert } : null;
}
const hello = async (ip, ms = timing.answer) => ask(PORT.xbox, HELLO, ip, (m, from) => (from === ip ? readHello(m, ip) : null), { ms });

// ---------- the encrypted talk ----------
const cbc = (make, key, iv, data) => { const c = crypto[make]('aes-128-cbc', key, iv); c.setAutoPadding(false); return Buffer.concat([c.update(data), c.final()]); };
const pad = (b) => { const n = (16 - b.length % 16) % 16; return Buffer.concat([b, Buffer.alloc(n, n)]); };
const shared = (theirs, ecdh) => crypto.createHash('sha512').update(Buffer.from('d637f1aae2f0418c', 'hex')).update(ecdh.computeSecret(theirs)).update(Buffer.from('a8f81a574e228ab7', 'hex')).digest(); // theirs: 04 || x || y
function keysFor(k) {
  const key = k.subarray(0, 16), iv = k.subarray(16, 32), sign = (b) => crypto.createHmac('sha256', k.subarray(32)).update(b).digest();
  const sealed = (head, body, v) => { const b = Buffer.concat([head, cbc('createCipheriv', key, v, pad(body))]); return Buffer.concat([b, sign(b)]); };
  const open = (m, at, v) => { const end = m.length - 32; if (end <= at || !crypto.timingSafeEqual(sign(m.subarray(0, end)), m.subarray(end))) throw new Error('bad signature'); return cbc('createDecipheriv', key, v, m.subarray(at, end)); };
  const own = (head) => cbc('createCipheriv', iv, Buffer.alloc(16), head.subarray(0, 16)); // each message's own starting value
  return { iv, sealed, open,
    message: (flags, seq, to, me, body) => { const h = Buffer.concat([u16(0xd00d), u16(body.length), u32(seq), u32(to), u32(me), u16(flags), Buffer.from((flags & 0xfff) === MSG.ack ? '1000000000000000' : '0000000000000000', 'hex')]); return sealed(h, body, own(h)); },
    read: (m) => ({ type: m.readUInt16BE(16) & 0xfff, flags: m.readUInt16BE(16), seq: m.readUInt32BE(4), from: m.readUInt32BE(12), body: open(m, 26, own(m)).subarray(0, m.readUInt16BE(2)) }) };
}
const MSG = { ack: 1, status: 0x1e };
// Joins, waits for the console's status, and with `off` asks it to turn off. Gives { titles } and { off: true }.
function talk(h, { off = false } = {}) {
  return new Promise((resolve, reject) => {
    const spki = h.cert.publicKey.export({ type: 'spki', format: 'der' }), ecdh = crypto.createECDH('prime256v1'), mine = ecdh.generateKeys();
    const k = keysFor(shared(spki.subarray(-65), ecdh)), s = dgram.createSocket('udp4'); let seq = 1, me = 0, them = 0, offSeq = [], over = false, repeat = null;
    const end = (e, v) => { if (over) return; over = true; clearTimeout(t); clearInterval(repeat);
      const close = () => { try { s.close(); } catch {} if (e) reject(e); else resolve(v); };
      if (!me) return close(); s.send(k.message(0x802a, seq++, them, me, Buffer.concat([u32(1), u32(0)])), PORT.xbox, h.ip, close); };
    const t = setTimeout(() => end(new Error('The Xbox stopped answering.')), timing.talk);
    const say = (flags, body) => { const n = seq++; s.send(k.message(flags, n, them, me, body), PORT.xbox, h.ip, (e) => e && end(e)); return n; };
    const sayOff = () => offSeq.push(say(0xa039, text(h.liveId)));
    s.on('error', end);
    s.on('message', (m, from) => { try {
      if (over || from.address !== h.ip || m.length < 58) return;
      const type = m.readUInt16BE(0);
      if (type === 0xcc01 && !me) {
        const b = k.open(m, 24, m.subarray(8, 24)), result = b.readUInt16BE(0);
        if (result === 1) return; // still thinking
        if (result) return end(Object.assign(new Error(ALLOW), { closed: true }));
        me = b.readUInt32BE(4);
        say(0x2003, Buffer.concat([u16(3), u16(1080), u16(1920), u16(96), u16(96), Buffer.alloc(8, 0xff), u32(15), u32(6), u32(2), text('Burrow Hub')]));
        if (off) { sayOff(); repeat = setInterval(sayOff, 700); }
      } else if (type === 0xd00d && me) {
        const x = k.read(m), to = m.readUInt32BE(8); if (to && to !== me) return;
        them = x.from || them;
        if (x.flags & 0x2000) say(0x8001, Buffer.concat([u32(x.seq), u32(1), u32(x.seq), u32(0)]));
        if (off) { if (x.type === MSG.ack) { const n = x.body.readUInt32BE(4); for (let i = 0; i < n; i++) if (offSeq.includes(x.body.readUInt32BE(8 + 4 * i))) return end(null, { off: true }); } }
        else if (x.type === MSG.status && !(x.flags & 0x1000)) { const n = x.body.readUInt16BE(16); end(null, { titles: x.body.readUInt16BE(19 + n) }); }
      }
    } catch { /* not for us, or not from this console */ } });
    s.bind(0, () => {
      const inner = Buffer.concat([text(''), text(''), u32(0), u32(0), u32(1)]), open = Buffer.concat([crypto.randomBytes(16), u16(0), mine.subarray(1), k.iv]);
      s.send(k.sealed(Buffer.concat([u16(0xcc00), u16(open.length), u16(inner.length), u16(2), open]), inner, k.iv), PORT.xbox, h.ip, (e) => e && end(e));
    });
  });
}

// ---------- what the Hub uses ----------
async function status(c, x) {
  const h = await hello(c.ip) || await hello(c.ip);
  if (!h) return { ok: null, power: 'off' }; // off, resting or unplugged all look the same from here
  if (x.key() !== h.liveId) x.saveKey(h.liveId);
  // some resting consoles still answer; one with nothing on its screen is resting. If it won't talk, answering has to do.
  const r = h.open ? await talk(h).catch(() => null) : null;
  return { ok: true, power: r && r.titles === 0 ? 'rest' : 'on', locked: !h.open };
}
async function wake(c, x) {
  const id = x.key(); if (!id) throw new Error(`Turn ${c.name} on by hand once, so the Hub can get to know it.`);
  const packet = plain(0xdd02, text(id));
  for (let i = 0; i < timing.wakeTries; i++) {
    await ask(PORT.xbox, packet, c.ip, () => null, { ms: 50 });
    const h = await hello(c.ip, timing.wakeStep);
    if (h && (!h.open || (await talk(h).catch(() => ({ titles: 1 }))).titles)) return `${c.name} is on.`;
  }
  throw new Error(`${c.name} didn't wake up. On the Xbox: Settings › General › Power options, and pick Sleep, not Shutdown.`);
}
async function rest(c) {
  const h = await hello(c.ip); if (!h) throw new Error(`${c.name} is already off, or not on the network.`);
  if (!h.open) throw new Error(ALLOW);
  await talk(h, { off: true });
  return `${c.name} is turning off.`;
}
const find = async () => (await shout(PORT.xbox, HELLO, readHello)).map(h => ({ ip: h.ip, type: 'xbox', name: h.name }));
module.exports = { status, wake, rest, find, _test: { PORT, timing, keysFor, shared, plain, readHello, text, u16, u32 } };
