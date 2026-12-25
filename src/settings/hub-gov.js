// Settings: Device check (does everything answer?), Who can do what (a cell per action and person), Activity (every Hub action).
// Loads after shell.js.
(() => {
  const box = $('#hub-gov'); if (!box) return;
  let v = null, filt = 'all', busy = false;
  const when = (t) => { const d = new Date(t), n = new Date(); const tm = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return d.toDateString() === n.toDateString() ? tm : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${tm}`; };
  const WORDS = { yes: 'Allowed', pin: 'Needs the PIN', no: 'Not allowed' }, MARK = { yes: 'ok', pin: 'warn', no: 'off' };
  const FROM = { Panel: 'this PC', Settings: 'this PC', Hub: 'the TV', Phone: 'a phone', Buddy: 'your buddy', Automation: 'this PC' };

  function checkCard(c) {
    const rows = c ? c.items.map(i => `<div class="bu-row">${mark(i.ok, '')}<div><b>${esc(i.name)}</b><small>${esc(i.note)}</small></div></div>`).join('') : '';
    return fold('check', 'Device check', c ? `last run ${esc(when(c.at))}` : 'not run yet', `<p class="bu-quiet">Asks every device whether it answers. It only reads: nothing is switched on or off.</p>
      <div class="bu-acts"><button class="bu-btn2" data-hg="check">Check every device</button></div>${rows ? `<div class="bu-rows two">${rows}</div>` : ''}`);
  }
  function permCard(g) {
    const head = g.cols.map(c => `<th><b>${esc(c.name)}</b>${c.role === 'owner' ? 'Owner' : c.role === 'hub' ? 'Anyone at the TV' : 'Household'}</th>`).join('');
    const rows = g.rows.map(r => `<tr><td>${esc(r.name)}${r.id === 'server' ? '<small>Not allowed: a phone sees only the Hub tab, and the TV shows "needs a look" without names</small>' : ''}</td>${r.cells.map(c => `<td><button type="button" class="bu-btn3 perm" data-perm="${esc(c.col)}|${esc(r.id)}" data-v="${c.v}" ${c.locked ? 'data-lock="1" aria-disabled="true"' : ''} aria-label="${esc(`${r.name}, ${g.cols.find(x => x.id === c.col)?.name || c.col}: ${WORDS[c.v]}${c.locked ? ', fixed' : ''}`)}">${mark(MARK[c.v], `${WORDS[c.v]}${c.locked ? ', fixed' : ''}`)}</button></td>`).join('')}</tr>`).join('');
    return fold('perm', 'Who can do what', 'per person, per action', `<p class="bu-quiet">Press a cell to switch it between allowed, needs the PIN, and not allowed. A phone counts as the person it belongs to (Settings › Connections › Phone). Taps on the TV count as the Hub screen, which has no keypad, so its cells are allowed or not. This PC (panel and your buddy) can always do everything.</p>
      <div class="scroll"><table class="bu-table"><thead><tr><th>Action</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
      <p class="bu-quiet">Some cells are fixed: settings stay on this PC, and you keep server details.</p>`);
  }
  function actCard(list, people, keep) {
    const tabs = [['all', 'All'], ...people.map(p => [p.id, p.name]), ['hub', 'Hub screen'], ['auto', 'Automations'], ['blocked', 'Blocked']];
    const rows = list.filter(r => filt === 'all' || r.who === filt || (filt === 'blocked' && r.result === 'blocked')).slice(0, 150)
      .map(r => `<tr><td>${esc(when(r.t))}</td><td>${esc(r.whoName || r.who)}<small>from ${esc(r.device || FROM[r.from] || r.from)}</small></td><td>${esc(r.action)}</td><td>${esc(r.on)}</td><td>${mark({ done: 'ok', asked: 'off', blocked: 'warn' }[r.result] || 'bad', esc(r.result))}${r.note ? `<small>${esc(r.note)}</small>` : ''}</td></tr>`).join('');
    return fold('activity', 'Activity', `every Hub action, newest first, kept ${keep} days on this PC`, `<div class="bu-opt"><nav class="bu-tabs bu-in" id="hg-filter" data-bu-nav aria-label="Show">${tabs.map(([k, n]) => `<button type="button" class="bu-tab" ${filt === k ? 'aria-current="true"' : ''} data-filt="${esc(k)}">${esc(n)}</button>`).join('')}</nav><button class="bu-btn2" data-hg="activityCsv">Export CSV</button></div>
      ${rows ? `<div class="scroll"><table class="bu-table log"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>On</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="bu-quiet">${filt === 'all' ? 'Nothing yet. Every light, scene, TV, camera and list change on the Hub, phones and this panel lands here.' : 'Nothing here.'}</p>`}`);
  }
  function paint() {
    if (!v || v.ok === false) { box.innerHTML = ''; return; }
    say({ check: v.check });
    fill(box, checkCard(v.check) + permCard(v.perms) + actCard(v.activity, v.people, v.keepDays));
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
