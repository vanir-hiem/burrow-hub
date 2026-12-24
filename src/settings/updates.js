// The version, at the top: check, update from inside the app, read what changed. Loads after shell.js.
(() => {
  const box = $('#hub-updates');
  function paint(v) {
    const going = ['checking', 'downloading', 'installing'].includes(v.state), ready = !!v.latest && !going;
    fill(box, fold('updates', 'Updates', `version ${esc(v.version)}${ready ? ', a new version is ready' : ''}`, `<p class="bu-quiet" role="status">${esc(v.msg || 'Looks for a new version every few hours. Nothing installs until you press Update.')}</p>
      ${v.state === 'downloading' ? `<div class="bu-meter" role="progressbar" aria-label="Download" ${v.pct == null ? '' : `aria-valuenow="${v.pct}"`}><i style="width:${v.pct || 0}%"></i></div>` : ''}
      <div class="bu-acts">${ready ? '<button class="bu-btn" data-up="install">Update and restart</button>' : ''}<button class="bu-btn2" data-up="check" ${going ? 'disabled' : ''}>Check now</button>${v.latest || v.state === 'error' ? '<button class="bu-btn3" data-up="page">What\'s new</button>' : ''}</div>`));
  }
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-up]'); if (b) api.invoke('updates', { op: b.dataset.up }); });
  api.onData((topic, v) => { if (topic === 'updates') paint(v); });
  api.invoke('updates').then(paint);
})();
