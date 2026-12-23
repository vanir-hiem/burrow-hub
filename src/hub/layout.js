// Where the Hub's panels sit: a 24 x 18 grid, each panel [left, top, right, bottom] (approved mock-up v1, 2026-12-22).
// The page and the app both load this; nothing in here touches the page.
const Layout = (() => {
  const W = 24, H = 18;
  const NAMES = { cal: 'Calendar', rooms: 'Rooms', cams: 'Cameras', screens: 'Screens', server: 'Server', list: 'Shared list', chores: 'Chores', buddy: 'Buddy' };
  const USUAL = { cal: [0, 0, 24, 4], rooms: [0, 4, 6, 15], cams: [6, 4, 18, 15], screens: [18, 4, 24, 15], server: [0, 15, 3, 18], list: [3, 15, 10, 18], chores: [10, 15, 17, 18], buddy: [17, 15, 24, 18] };
  const MIN = { cal: [10, 4], rooms: [5, 4], cams: [6, 5], screens: [6, 4], server: [3, 3], list: [5, 3], chores: [4, 3], buddy: [4, 2] };
  const copy = (l) => Object.fromEntries(Object.entries(l).map(([k, r]) => [k, [...r]]));
  const hits = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  const big = (id, r) => r[2] - r[0] >= MIN[id][0] && r[3] - r[1] >= MIN[id][1];
  const fits = (id, r) => big(id, r) && r[0] >= 0 && r[1] >= 0 && r[2] <= W && r[3] <= H;
  const free = (l, r, ...not) => !Object.keys(l).some(k => !not.includes(k) && hits(l[k], r));
  const ok = (l) => Object.keys(l).every(k => fits(k, l[k]) && free(l, l[k], k));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // Everyone keeps their size and slides along one axis (0: sideways, 1: up and down) so `id` can stand at `to`.
  function slide(l, id, to, ax) {
    const fwd = to[ax] > l[id][ax], mid = (r) => (r[ax] + r[ax + 2]) / 2, rest = Object.keys(l).filter(k => k !== id).sort((a, b) => l[a][ax] - l[b][ax]);
    const at = rest.filter(k => (fwd ? to[ax + 2] >= mid(l[k]) : to[ax] > mid(l[k]))), order = [...at, id, ...rest.filter(k => !at.includes(k))], out = {};
    for (const k of order) { const r = [...(k === id ? to : l[k])], len = r[ax + 2] - r[ax], o = 1 - ax;
      r[ax] = Math.max(0, ...Object.values(out).filter(q => q[o] < r[o + 2] && r[o] < q[o + 2]).map(q => q[ax + 2])); r[ax + 2] = r[ax] + len; out[k] = r; }
    return ok(out) && !same(out[id], l[id]) ? out : null;
  }
  // Drop `id` with its top left corner at x, y. `over` is the panel under the pointer. Gives the new layout, or null.
  function move(l, id, x, y, over) {
    const a = l[id], w = a[2] - a[0], h = a[3] - a[1]; x = Math.max(0, Math.min(W - w, x)); y = Math.max(0, Math.min(H - h, y));
    const to = [x, y, x + w, y + h]; if (same(to, a)) return null;
    if (free(l, to, id)) return { ...copy(l), [id]: to };
    const b = over && over !== id && l[over], swap = b && big(id, b) && big(over, a) ? { ...copy(l), [id]: [...b], [over]: [...a] } : null;
    if (swap && b[2] - b[0] === w && b[3] - b[1] === h) return swap;
    const first = Math.abs(x - a[0]) * 3 >= Math.abs(y - a[1]) * 4 ? 0 : 1; // a column is wider than a row is high
    return slide(l, id, to, first) || slide(l, id, to, 1 - first) || swap;
  }
  // Pull one side (0 left, 1 top, 2 right, 3 bottom) to a grid line. Neighbours give way down to their smallest size, and follow back.
  function pull(l, id, side, line) {
    const from = l[id][side], out = side > 1, far = (side + 2) % 4, o = side % 2 ? 0 : 1; // o: the other axis
    for (let v = Math.max(0, Math.min(side % 2 ? H : W, line)); v !== from; v += v < from ? 1 : -1) {
      const n = copy(l); n[id][side] = v; if (!big(id, n[id])) continue;
      const grows = out ? v > from : v < from;
      for (const k in n) {
        if (k === id) continue;
        if (grows) { if (hits(n[k], n[id])) n[k][far] = v; continue; }
        if (n[k][far] !== from || n[k][o] >= l[id][o + 2] || l[id][o] >= n[k][o + 2]) continue; // not next to that side
        const g = [...n[k]]; g[far] = v; if (free(n, g, k)) n[k] = g;
      }
      if (ok(n)) return n;
    }
    return copy(l);
  }
  // Take a panel off. Neighbours on one side close the gap when they can close all of it.
  function hide(l, id) {
    const n = copy(l), r = n[id]; delete n[id];
    for (const side of [2, 0, 3, 1]) { const far = (side + 2) % 4, o = side % 2 ? 0 : 1, t = copy(n);
      const next = Object.keys(t).filter(k => t[k][far] === r[side] && t[k][o] >= r[o] && t[k][o + 2] <= r[o + 2]);
      if (next.reduce((s, k) => s + t[k][o + 2] - t[k][o], 0) !== r[o + 2] - r[o]) continue;
      for (const k of next) t[k][far] = r[far]; if (ok(t)) return t; }
    return n;
  }
  // Put it back: its old spot (neighbours give back the space), else the biggest free one.
  function show(l, id, old = USUAL[id]) {
    const n = copy(l); let good = true;
    for (const k in n) if (hits(n[k], old)) { const cut = [0, 1, 2, 3].map(s => { const r = [...n[k]]; r[s] = old[(s + 2) % 4]; return r; }).filter(r => big(k, r) && !hits(r, old)).sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0]; if (cut) n[k] = cut; else good = false; }
    n[id] = [...old]; if (good && ok(n)) return n;
    let best = null, size = 0; const [mw, mh] = MIN[id], uw = USUAL[id][2] - USUAL[id][0], uh = USUAL[id][3] - USUAL[id][1];
    for (let x = 0; x <= W - mw; x++) for (let y = 0; y <= H - mh; y++) for (let w = mw; w <= Math.min(uw, W - x); w++) for (let h = mh; h <= Math.min(uh, H - y); h++) { const r = [x, y, x + w, y + h]; if (w * h > size && free(l, r)) { best = r; size = w * h; } }
    return best ? { ...copy(l), [id]: best } : null;
  }
  // Saved as a list with the spots of hidden panels, because settings merge objects: a panel left out would come back.
  const pack = (l, was = {}) => Object.keys(USUAL).map(id => (l[id] ? { id, at: [...l[id]] } : { id, at: [...(was[id] || USUAL[id])], off: true }));
  // A saved list back to { lay, was }, or null when it isn't a layout this Hub can show. A panel it doesn't name is hidden.
  function unpack(list) {
    if (!Array.isArray(list)) return null;
    const lay = {}, was = {};
    for (const id of Object.keys(USUAL)) {
      const p = list.find(x => x && x.id === id); if (!p) continue;
      if (!Array.isArray(p.at) || p.at.length !== 4 || !p.at.every(Number.isInteger) || !fits(id, p.at)) return null;
      (p.off ? was : lay)[id] = [...p.at];
    }
    return Object.keys(lay).length && ok(lay) ? { lay, was } : null;
  }
  return { W, H, NAMES, USUAL, MIN, copy, ok, same, move, pull, hide, show, pack, unpack };
})();
if (typeof module !== 'undefined') module.exports = Layout;
