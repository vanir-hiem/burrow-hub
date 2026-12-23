// A short conversation with a TV over a web socket (Samsung and LG): open it, send, read replies in order, close it.
const WebSocket = require('ws');

function open(url, timeout = 4000) {
  return new Promise((ok, no) => {
    // TVs sign their own certificates, so there is nothing to check them against. This only talks to the address typed for the TV.
    const ws = new WebSocket(url, { handshakeTimeout: timeout, rejectUnauthorized: false, perMessageDeflate: false, maxPayload: 4 * 1024 * 1024 });
    const queue = [], waiting = []; let closed = false;
    ws.on('message', (m) => { let j; try { j = JSON.parse(m); } catch { return; } const w = waiting.shift(); if (w) w.ok(j); else queue.push(j); });
    ws.on('close', () => { closed = true; for (const w of waiting.splice(0)) w.no(new Error('The TV hung up.')); });
    ws.on('error', no);
    ws.on('open', () => ok({
      send: (j) => ws.send(JSON.stringify(j)),
      close: () => ws.close(),
      next: (ms = 5000) => new Promise((ok2, no2) => {
        if (queue.length) return ok2(queue.shift());
        if (closed) return no2(new Error('The TV hung up.'));
        const w = { ok: (j) => { clearTimeout(t); ok2(j); }, no: (e) => { clearTimeout(t); no2(e); } };
        const t = setTimeout(() => { waiting.splice(waiting.indexOf(w), 1); no2(Object.assign(new Error('The TV didn\'t reply in time.'), { slow: true })); }, ms);
        waiting.push(w);
      })
    }));
  });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
module.exports = { open, sleep };
