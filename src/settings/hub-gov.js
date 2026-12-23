// Settings: Device check (does everything answer?), Who can do what (a cell per action and person), Activity (every Hub action).
// Loads after shell.js.
(() => {
  const box = $('#hub-gov'); if (!box) return;
  let v = null, filt = 'all', busy = false;
  const when = (t) => { const d = new Date(t), n = new Date(); const tm = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return d.toDateString() === n.toDateString() ? tm : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${tm}`; };
  const SYM = { yes: ['✓', 'Allowed'], pin: ['🔒', 'Needs the PIN'], no: ['—', 'Not allowed'] };
  const FROM = { Panel: '🖥', Hub: '📺', Phone: '📱', Buddy: '🐾', Automation: '⏱' };

  function checkCard(c) {
    const rows = c ? c.items.map(i => `<li class="${i.ok === true ? 'ok' : i.ok === null ? 'wait' : 'bad'}"><b>${i.ok === true ? '✓' : i.ok === null ? '…' : '✗'}</b><span>${esc(i.name)}</span><small>${esc(i.note)}</small></li>`).join('') : '';
    return `<section class="bu-card card" id="hg-check"><h3>Device check ${c ? `<small>last run ${esc(when(c.at))}</small>` : ''}</h3>
      ${rows ? `<ul class="hgck">${rows}</ul>` : '<p class="muted small" style="margin:0">Asks every device whether it answers. It only reads: nothing is switched on or off.</p>'}
      <div class="row" style="margin-bottom:0"><button class="bu-btn small" data-hg="check">Check every device</button></div></section>`;
  }
  function permCard(g) {
    const head = g.cols.map(c => `<th class="pc"><span class="hgdot" style="background:${/^#[0-9a-f]{6}$/i.test(c.color) ? c.color : 'var(--bu-muted)'}"></span>${esc(c.name)}<small>${c.role === 'owner' ? 'Owner' : c.role === 'hub' ? 'Anyone at the TV' : 'Household'}</small></th>`).join('');
    const rows = g.rows.map(r => `<tr><td>${esc(r.name)}${r.id === 'server' ? '<small class="hgsrc">off = phone sees only the Hub tab; TV shows "needs a look" without names</small>' : ''}</td>${r.cells.map(c => `<td class="pc ${c.v}"><button type="button" data-perm="${esc(c.col)}|${esc(r.id)}" data-v="${c.v}" ${c.locked ? 'data-lock="1"' : ''} title="${SYM[c.v][1]}${c.locked ? ' (fixed)' : ''}">${SYM[c.v][0]}</button></td>`).join('')}</tr>`).join('');
    return `<section class="bu-card card" id="hg-perm"><h3>Who can do what <small>per person, per action</small></h3>
      <p class="why" style="margin:4px 0 8px">Tap a cell to switch it between allowed, needs the PIN, and not allowed. A phone counts as the person it belongs to (Settings › Connections › Phone). Taps on the TV count as the Hub screen, which has no keypad, so its cells are allowed or not. This PC (panel and your buddy) can always do everything.</p>
      <table class="hgperm"><tr><th>Action</th>${head}</tr>${rows}</table>
      <div class="hglegend"><span>✓ allowed</span><span>🔒 needs the PIN</span><span>— not allowed</span><span>Faded cells are fixed: settings stay on this PC, and you keep server details.</span></div></section>`;
  }
  function actCard(list, people, keep) {
    const chips = [['all', 'All'], ...people.map(p => [p.id, p.name]), ['hub', 'Hub screen'], ['auto', 'Automations'], ['blocked', 'Blocked']];
    const rows = list.filter(r => filt === 'all' || r.who === filt || (filt === 'blocked' && r.result === 'blocked')).slice(0, 150)
      .map(r => `<tr class="${esc(r.result)}"><td class="muted">${esc(when(r.t))}</td><td><b>${esc(r.whoName || r.who)}</b><small class="hgsrc">${FROM[r.from] || ''} ${esc(r.device || r.from)}</small></td><td>${esc(r.action)}</td><td class="muted">${esc(r.on)}</td><td><span class="bu-chip ${{ done: 'bu-ok', asked: 'bu-warn' }[r.result] || 'bu-bad'}">${esc(r.result)}</span>${r.note ? `<small class="hgsrc">${esc(r.note)}</small>` : ''}</td></tr>`).join('');
    return `<section class="bu-card card" id="hg-act"><h3>Activity <small>every Hub action, newest first · kept ${keep} days on this PC</small></h3>
      <div class="hgfil">${chips.map(([k, n]) => `<button type="button" class="bu-chip" aria-pressed="${filt === k}" data-filt="${esc(k)}">${esc(n)}</button>`).join('')}<span style="flex:1"></span><button class="bu-btn2 small" data-hg="activityCsv">Export CSV</button></div>
      ${rows ? `<table class="hgt hglog"><tr><th>When</th><th>Who · from</th><th>Action</th><th>On</th><th>Result</th></tr>${rows}</table>` : '<p class="muted small">Nothing yet. Every light, scene, TV, camera and list change on the Hub, phones and this panel lands here.</p>'}</section>`;
  }
  function paint() {
    if (!v || v.ok === false) { box.innerHTML = ''; return; }
    box.innerHTML = checkCard(v.check) + permCard(v.perms) + actCard(v.activity, v.people, v.keepDays);
  }
  async function load(arg = { op: 'gov' }) { const r = await api.invoke('hubGov', arg); if (r?.msg) toast(r.msg); if (r && r.perms) { v = r; paint(); } return r; }
  box.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-filt]'); if (f) { filt = f.dataset.filt; paint(); return; }
    const c = e.target.closest('[data-perm]');
    if (c) { if (c.dataset.lock) return toast('That one is fixed.'); const [col, action] = c.dataset.perm.split('|'), cols = v.perms.cols, hub = col === 'hub';
      const next = { yes: hub ? 'no' : 'pin', pin: 'no', no: 'yes' }[c.dataset.v]; await load({ op: 'perm', col, action, v: next }); return; }
    const b = e.target.closest('[data-hg]'); if (!b || busy) return;
    const op = b.dataset.hg;
    busy = true; b.disabled = true; const old = b.textContent; if (op === 'check') b.textContent = 'Checking…';
    try { await load({ op }); if (op === 'activityCsv') await load(); } finally { busy = false; b.disabled = false; b.textContent = old; }
  });
  setInterval(() => { if ($('#tab-settings')?.classList.contains('on') && $('#set-hub')?.offsetParent) load(); }, 60e3);
  api.onData((topic) => { if (topic === 'home' && $('#set-hub')?.offsetParent && Date.now() - (load.t || 0) > 5000) { load.t = Date.now(); load(); } });
  load();
})();
