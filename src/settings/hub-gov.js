// 0.25.0 Settings › Hub: Proof, Who can do what, Activity (approved Hub proof + governance mock-up v1, 2026-12-07).
// Proof: uptime per device, automation and scene runs, minutes saved a day with X's own minutes, a one-time device
// check and Copy summary (numbers only). Who can do what: a cell per action and person. Activity: every Hub action.
// Loads after shell.js.
(() => {
  const box = $('#hub-gov'); if (!box) return;
  let v = null, filt = 'all', busy = false;
  const short = (k) => new Date(k + 'T12:00').toLocaleDateString([], { month: 'short', day: 'numeric' });
  const when = (t) => { const d = new Date(t), n = new Date(); const tm = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return d.toDateString() === n.toDateString() ? tm : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${tm}`; };
  const SYM = { yes: ['✓', 'Allowed'], pin: ['🔒', 'Needs the PIN'], no: ['—', 'Not allowed'] };
  const FROM = { Panel: '🖥', Hub: '📺', Phone: '📱', Buddy: '🐾', Automation: '⏱' };

  function chart(days, val, fmt, cls, max) {
    const W = 560, H = 120, n = Math.max(days.length, 1), step = W / n, bw = Math.min(28, step * 0.62), mx = max || Math.max(1, ...days.map(val)) * 1.1;
    const out = days.map((d, i) => { const x0 = val(d) ?? 0, h = Math.max(x0 ? 2 : 0, (H - 26) * x0 / mx), x = i * step + (step - bw) / 2, y = H - 18 - h;
      return `<g><title>${esc(short(d.day))}: ${esc(fmt(val(d)))}</title><rect class="${cls}${i === n - 1 ? ' now' : ''}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="3"/>`
        + (n <= 8 || i % Math.ceil(n / 7) === 0 || i === n - 1 ? `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 4}" class="xl">${esc(short(d.day))}</text>` : '') + '</g>'; }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" class="hgch" role="img"><line x1="0" x2="${W}" y1="${H - 18}" y2="${H - 18}" class="ax"/>${out}</svg>`;
  }
  const upbar = (p) => p == null ? '<span class="muted small">no checks yet</span>'
    : `<span class="hgub"><i class="${p >= 99 ? 'ok' : p >= 95 ? 'warn' : 'bad'}" style="width:${Math.max(0, Math.min(100, p))}%"></i></span><b class="num">${p.toFixed(1)}%</b>`;

  function proofCard(p) {
    const s = p.stats, days = p.days.slice(-14);
    const devs = p.devices.map(d => `<tr><td><b>${esc(d.name)}</b><small class="hgsrc">${esc(d.check)}</small></td><td>${upbar(d.up)}</td><td class="muted small">${d.id === 'app' ? '' : d.lastFail ? `last miss ${esc(when(d.lastFail))}` : d.up == null ? '' : 'never missed'}</td></tr>`).join('');
    const runs = p.runs.map(r => `<tr><td>${esc(r.name)}<small class="hgsrc">${esc(r.kind)}</small></td><td class="num">${r.n}</td><td class="num"><input class="bu-field" type="number" min="0" max="120" value="${r.mins}" data-mins="${esc(r.id)}"> min</td><td class="num">${r.total} min</td></tr>`).join('');
    const ck = p.check ? p.check.items.map(i => `<li class="${i.ok === true ? 'ok' : i.ok === null ? 'wait' : 'bad'}"><b>${i.ok === true ? '✓' : i.ok === null ? '…' : '✗'}</b><span>${esc(i.name)}</span><small>${esc(i.note)}</small></li>`).join('') : '<li class="wait"><b>…</b><span>Not run yet</span><small>Press Check every device once everything is paired.</small></li>';
    return `<section class="bu-card card" id="hg-proof"><h3>Proof <small>the Hub on your real devices · started ${esc(short(new Date(p.start).toLocaleDateString('en-CA')))} · day ${Math.max(1, Math.ceil(s.daysRun))}</small></h3>
      <p class="why" style="margin:4px 0 0">Burrow Hub checks each set-up device once a minute (read-only) and counts every automation and scene. Minutes saved use your numbers below; they are estimates.</p>
      <div class="hgstats"><div class="bu-row"><b>${s.uptime ?? '–'}${s.uptime != null ? '%' : ''}</b><span>uptime, ${Math.max(1, Math.round(s.daysRun))} day${Math.round(s.daysRun) === 1 ? '' : 's'}</span></div><div class="bu-row"><b>${s.kinds}</b><span>automations and scenes in use</span></div><div class="bu-row"><b>${s.runsPerDay}</b><span>runs a day</span></div><div class="bu-row"><b>${s.minsPerDay}</b><span>minutes saved a day (est.)</span></div></div>
      <div class="hg2"><div><div class="label">Uptime by day</div>${chart(days, d => d.up, x => x == null ? 'no data' : `${x}% up`, 'bu', 100)}</div><div><div class="label">Automation and scene runs by day</div>${chart(days, d => d.runs, x => `${x} runs`, 'br')}</div></div>
      <div class="hg2" style="margin-top:10px"><div><div class="label">Devices</div><table class="hgt">${devs}</table>${p.devices.length < 2 ? '<p class="muted small">Devices show up here once they are paired below.</p>' : ''}</div>
        <div><div class="label">Runs and minutes saved</div><table class="hgt"><tr><th>Item</th><th class="num">Runs</th><th class="num">Saves</th><th class="num">Total</th></tr>${runs}</table></div></div>
      <div class="hg2" style="margin-top:12px"><div><div class="label">Hardware check ${p.check ? `<small>last run ${esc(when(p.check.at))}</small>` : ''}</div><ul class="hgck">${ck}</ul>
          <div class="row" style="margin-top:8px"><button class="bu-btn small" data-hg="proofCheck">Check every device</button><button class="bu-btn2 small" data-hg="proofReset">Start a new run</button></div></div>
        <div><div class="label">Copy summary <small>numbers only: no names, rooms or addresses</small></div><div class="hgsum">${esc(p.summary)}</div>
          <div class="row" style="margin-top:8px"><button class="bu-btn small" data-hg="copy">Copy summary</button><button class="bu-btn2 small" data-hg="proofCsv">Export CSV</button></div></div></div></section>`;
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
    const keep = document.activeElement?.dataset?.mins; if (keep) return; // don't redraw while typing minutes
    box.innerHTML = proofCard(v.proof) + permCard(v.perms) + actCard(v.activity, v.people, v.keepDays);
  }
  async function load(arg = { op: 'gov' }) { const r = await api.invoke('hubGov', arg); if (r?.msg) toast(r.msg); if (r && r.proof) { v = r; paint(); } return r; }
  box.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-filt]'); if (f) { filt = f.dataset.filt; paint(); return; }
    const c = e.target.closest('[data-perm]');
    if (c) { if (c.dataset.lock) return toast('That one is fixed.'); const [col, action] = c.dataset.perm.split('|'), cols = v.perms.cols, hub = col === 'hub';
      const next = { yes: hub ? 'no' : 'pin', pin: 'no', no: 'yes' }[c.dataset.v]; await load({ op: 'perm', col, action, v: next }); return; }
    const b = e.target.closest('[data-hg]'); if (!b || busy) return;
    const op = b.dataset.hg;
    if (op === 'proofReset' && !window.confirm('Start a new run from now? The days counted so far are cleared (the Activity log stays).')) return;
    busy = true; b.disabled = true; const old = b.textContent; if (op === 'proofCheck') b.textContent = 'Checking…';
    try { await load({ op }); if (op === 'copy' || op.endsWith('Csv')) await load(); } finally { busy = false; b.disabled = false; b.textContent = old; }
  });
  box.addEventListener('change', (e) => { const t = e.target.closest('[data-mins]'); if (t) { const id = t.dataset.mins; t.blur(); load({ op: 'proofMinutes', id, mins: +t.value || 0 }); } });
  setInterval(() => { if ($('#tab-settings')?.classList.contains('on') && $('#set-hub')?.offsetParent) load(); }, 60e3);
  api.onData((topic) => { if (topic === 'home' && $('#set-hub')?.offsetParent && Date.now() - (load.t || 0) > 5000) { load.t = Date.now(); load(); } });
  load();
})();
