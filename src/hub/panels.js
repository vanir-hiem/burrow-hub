// Moving and resizing the Hub's panels. The layout comes with the view and is saved on Done. after() runs at the end of render() in hub.js.
'use strict';
const Panels = (() => {
  const { W, H, NAMES, USUAL } = Layout, IDS = Object.keys(USUAL);
  let on = false, lay = Layout.copy(USUAL), was = {}, undo = [], drag = null, msg = '', focus = null, before = '', idle = null, saving = false;
  const packed = () => JSON.stringify(Layout.pack(lay, was));
  const area = (r) => `${r[1] + 1} / ${r[0] + 1} / ${r[3] + 1} / ${r[2] + 1}`;
  const board = () => document.querySelector('.board'), el = (id) => board().querySelector(`[data-pn="${id}"]`), cover = (id) => board().querySelector(`.pn[data-id="${id}"]`);
  const HELP = 'Drag a panel to move it. Drag an edge to resize it.';

  function place(l) { // panels and their covers to where the layout says
    for (const id of IDS) { const p = el(id), c = cover(id), r = l[id]; p.style.display = r ? '' : 'none'; if (c) c.style.display = r ? '' : 'none'; if (!r) continue;
      p.style.gridArea = area(r); if (c) c.style.gridArea = area(r); const w = r[2] - r[0], h = r[3] - r[1];
      p.classList.toggle('narrow', id === 'cal' ? w < 18 : id === 'cams' ? w < 9 : w < 6); p.classList.toggle('first', !r[0]); p.classList.toggle('last', r[2] === W); p.classList.toggle('low', h < (id === 'cams' && w < 9 ? 9 : 8)); }
  }
  function bar() {
    const top = document.querySelector('.hub>.top'); if (!top) return;
    if (!on) { if (V.arrange) top.querySelector('.ppl').insertAdjacentHTML('beforeend', '<button class="bu-btn2" data-arr="start">Arrange</button>'); return; }
    top.classList.add('arrt');
    top.innerHTML = `<h2>Arrange panels</h2><span class="arrmsg" role="status">${esc(msg || HELP)}</span><span class="acts">${IDS.filter(id => !lay[id]).map(id => `<button class="bu-btn2" data-arr="show" data-id="${id}">Bring back ${NAMES[id]}</button>`).join('')}<button class="bu-btn2" data-arr="undo" ${undo.length ? '' : 'disabled'}>Undo</button><button class="bu-btn2" data-arr="usual" ${Layout.same(lay, USUAL) ? 'disabled' : ''}>Usual layout</button><button class="bu-btn" data-arr="done">Done</button></span>`;
  }
  function after() {
    const b = board(); if (!b) return;
    if (!on) { const p = Layout.unpack(V.panels); lay = p ? p.lay : Layout.copy(USUAL); was = p ? p.was : {}; }
    const kids = [...b.querySelectorAll('.hp')]; kids.forEach((k, i) => { k.dataset.pn = IDS[i]; k.inert = on; }); // inert: the Tab key skips what's under the covers
    document.querySelector('#hub').classList.toggle('arranging', on);
    if (on) b.insertAdjacentHTML('beforeend', IDS.map(id => `<div class="pn" data-id="${id}" tabindex="0" role="group" aria-label="${NAMES[id]}. Arrow keys move it, Shift and arrow keys resize it, Delete takes it off."><span class="pname">${NAMES[id]}</span><button class="bu-btn2" data-arr="hide" data-id="${id}" aria-label="Take ${NAMES[id]} off the Hub">Take it off the Hub</button>${['l', 't', 'r', 'b', 'tl', 'tr', 'bl', 'br'].map(s => `<i class="ed ${s}" data-ed="${s}"></i>`).join('')}</div>`).join('') + '<div class="ghost" hidden></div>');
    place(lay); bar(); if (focus && on) cover(focus)?.focus({ preventScroll: true });
  }
  function set(next, text = '') { undo.push({ lay, was: { ...was } }); undo = undo.slice(-50); lay = next; msg = text; render(); }
  const say = (text) => { msg = text; const m = document.querySelector('.arrmsg'); if (m) m.textContent = text || HELP; };

  // left alone for three minutes, it saves and closes, so the Hub (and its night screen) comes back by itself
  const awake = () => { clearTimeout(idle); idle = setTimeout(() => { if (on) finish(true); }, 3 * 60e3); };
  function start() { on = true; undo = []; msg = ''; focus = null; before = packed(); window.hub.typing(true); awake(); render(); }
  async function finish(alone = false) {
    if (saving) return; if (drag) drop(null, true);
    const panels = JSON.parse(packed());
    if (packed() !== before) { saving = true; const r = await act({ op: 'layout', panels }); saving = false; if (r?.ok) V.panels = panels; else if (!alone) return; } // not saved: stay, so nothing is lost
    clearTimeout(idle); on = false; focus = null; window.hub.typing(false); render();
  }
  for (const t of ['pointerdown', 'pointermove', 'keydown']) document.addEventListener(t, () => { if (on) awake(); }, true);

  // ---------- pointer ----------
  function cell(e) { const r = board().getBoundingClientRect(), k = r.width / board().offsetWidth; return { px: r.width / W, py: r.height / H, k, x: e.clientX - r.left, y: e.clientY - r.top }; }
  document.addEventListener('pointerdown', (e) => {
    const c = on && !saving && e.button === 0 && e.target.closest('.pn'); if (!c || e.target.closest('button') || drag) return;
    e.preventDefault(); const id = focus = c.dataset.id; c.focus({ preventScroll: true }); try { c.setPointerCapture(e.pointerId); } catch {}
    drag = { id, ed: e.target.dataset.ed || '', from: cell(e), base: Layout.copy(lay), next: null, pid: e.pointerId }; c.classList.add('held'); if (!drag.ed) el(id).classList.add('lift');
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pid) return; const c = cell(e), f = drag.from, dx = c.x - f.x, dy = c.y - f.y, r = drag.base[drag.id];
    if (drag.ed) { let n = drag.base; for (const [s, side, d] of [['l', 0, dx / c.px], ['r', 2, dx / c.px], ['t', 1, dy / c.py], ['b', 3, dy / c.py]]) if (drag.ed.includes(s)) n = Layout.pull(n, drag.id, side, r[side] + Math.round(d));
      drag.next = n; place(n); return; }
    const t = `translate(${dx / c.k}px,${dy / c.k}px)`; el(drag.id).style.transform = cover(drag.id).style.transform = t;
    if (Math.hypot(dx, dy) < 6) { drag.next = null; return; }
    const cx = Math.floor(c.x / c.px), cy = Math.floor(c.y / c.py), over = Object.keys(drag.base).find(k => { const q = drag.base[k]; return cx >= q[0] && cx < q[2] && cy >= q[1] && cy < q[3]; });
    const x = r[0] + Math.round(dx / c.px), y = r[1] + Math.round(dy / c.py), n = drag.next = Layout.move(drag.base, drag.id, x, y, over), g = board().querySelector('.ghost');
    const home = x === r[0] && y === r[1]; g.hidden = false; g.classList.toggle('no', !n && !home); g.style.gridArea = area((n || drag.base)[drag.id]); // where it will land
    for (const k in drag.base) if (k !== drag.id) { el(k).style.gridArea = cover(k).style.gridArea = area((n || drag.base)[k]); }
    say(n || home ? '' : `${NAMES[drag.id]} doesn't fit there. Make something smaller, or drop it somewhere else.`);
  });
  const drop = (e, cancel) => { if (!drag || (e && e.pointerId !== drag.pid)) return; const { base, next } = drag; drag = null; if (!cancel && next && !Layout.same(next, base)) set(next); else { msg = ''; render(); } };
  document.addEventListener('pointerup', (e) => drop(e)); document.addEventListener('pointercancel', (e) => drop(e, true));

  // ---------- buttons and keys ----------
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-arr]'); if (!t) return; const id = t.dataset.id;
    if (t.dataset.arr === 'start') return start();
    if (t.dataset.arr === 'done') return finish(); if (saving) return;
    if (t.dataset.arr === 'undo' && undo.length) { const u = undo.pop(); lay = u.lay; was = u.was; msg = ''; render(); }
    if (t.dataset.arr === 'usual') set(Layout.copy(USUAL), 'Back to the usual layout.');
    if (t.dataset.arr === 'hide') { if (Object.keys(lay).length < 2) return say('The Hub needs at least one panel.'); const old = lay[id]; focus = null; set(Layout.hide(lay, id), `${NAMES[id]} is off the Hub. Its button is up here to bring it back.`); was[id] = old; }
    if (t.dataset.arr === 'show') { const n = Layout.show(lay, id, was[id]); if (n) { focus = id; set(n); } else say(`No room for ${NAMES[id]}. Make another panel smaller first.`); }
  });
  document.addEventListener('keydown', (e) => {
    if (!on || saving) return;
    if (e.key === 'Escape') { if (drag) return drop(null, true); return finish(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return document.querySelector('[data-arr=undo]')?.click(); }
    const c = e.target.closest?.('.pn'); if (!c || e.target !== c || drag) return; const id = c.dataset.id, r = lay[id]; focus = id;
    if (e.key === 'Delete') return c.querySelector('[data-arr=hide]').click();
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault();
    if (e.shiftKey) { const side = d[0] ? 2 : 3, i = side - 2; let n = Layout.pull(lay, id, side, r[side] + d[i]); if (Layout.same(n, lay)) n = Layout.pull(lay, id, i, r[i] - d[i]); return Layout.same(n, lay) ? say(`${NAMES[id]} can't get any ${d[i] > 0 ? 'bigger' : 'smaller'} that way.`) : set(n); }
    for (let i = 1; i < W; i++) { const x = r[0] + d[0] * i, y = r[1] + d[1] * i, n = Layout.move(lay, id, x, y, Object.keys(lay).find(k => k !== id && Layout.same(lay[k].slice(0, 2), [x, y]))); if (n && n[id][d[0] ? 0 : 1] !== r[d[0] ? 0 : 1]) return set(n); }
    say(`${NAMES[id]} can't go further that way.`);
  });
  return { after, busy: () => !!drag, on: () => on };
})();
