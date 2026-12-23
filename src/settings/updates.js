// The version card at the top: check, update from inside the app, read what changed. Loads after shell.js.
(() => {
  const box = $('#hub-updates');
  function paint(v) {
    const going = ['checking', 'downloading', 'installing'].includes(v.state), ready = !!v.latest && !going;
    box.innerHTML = `<section class="bu-card card"><h3>Updates <small>version ${esc(v.version)}</small></h3>
      <p class="muted" role="status" style="margin:0">${esc(v.msg || 'Looks for a new version every few hours. Nothing installs until you press Update.')}</p>
      ${v.state === 'downloading' ? `<progress max="100" ${v.pct == null ? '' : `value="${v.pct}"`} style="width:100%;accent-color:var(--bu-accent)" aria-label="Download"></progress>` : ''}
      <div class="row" style="margin-bottom:0">${ready ? '<button class="bu-btn small" data-up="install">Update and restart</button>' : ''}<button class="bu-btn2 small" data-up="check" ${going ? 'disabled' : ''}>Check now</button>${v.latest || v.state === 'error' ? '<button class="bu-btn2 small" data-up="page">What\'s new</button>' : ''}</div></section>`;
  }
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-up]'); if (b) api.invoke('updates', { op: b.dataset.up }); });
  api.onData((topic, v) => { if (topic === 'updates') paint(v); });
  api.invoke('updates').then(paint);
})();
