// Settings › Hub (approved Hub mock-up v4): the smart home screen on the TV above the desk. Turn it on, pick the
// screen, night dim, TV care, the household view, automations, people (colour, phone, Google Calendar), and pair
// Hue, Blink, both Sony TVs and the PS4. Loads after shell.js. Saves straight away; there is no Save button here.
(() => {
  const box = $('#hub-set'); if (!box) return;
  let v = null, shows = null, places = null, found = null, busy = false;
  const dot = (ok) => `<span class="sdot ${ok === true ? 'ok' : ok === false ? 'bad' : 'idle'}"></span>`;
  const sel = (id, opts, cur) => `<select class="bu-field" id="${id}">${opts.map(([k, t]) => `<option value="${esc(k)}" ${String(k) === String(cur) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const chk = (id, on, label, sub) => `<div class="lopt"><div><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div><input type="checkbox" role="switch" class="bu-switch" aria-label="${esc(label)}" id="${id}" ${on ? 'checked' : ''}></div>`;
  const rooms = () => (v.home.rooms || []).map(r => [r, r]);

  function paint() {
    if (v?.home) { BurrowUI.setSkin(v.home.look); BurrowUI.set({ wave: v.home.wave !== false, magnetic: v.home.magnetic !== false }); }
    if (!v) return; const h = v.home, a = h.auto || {};
    const people = h.people.map((p, i) => `<div class="form hp" data-i="${i}" style="grid-template-columns:110px 1fr 70px 1fr;margin-bottom:6px">
        <label>Name</label><input class="bu-field" data-f="name" value="${esc(p.name)}" maxlength="24"><label>Colour</label><input class="bu-field" data-f="color" type="color" value="${esc(p.color)}">
        <label>Phone address</label><input class="bu-field" data-f="ip" value="${esc(p.ip || '')}" placeholder="192.168.1.50"><label>Status</label><span>${dot(v.presence?.[p.id]?.tracked ? v.presence[p.id].home : null)} ${v.presence?.[p.id]?.tracked ? (v.presence[p.id].home ? 'home' : v.presence[p.id].home === false ? 'out' : 'checking…') : 'not tracked'}</span>
        <label>Google Calendar</label><span class="row" style="margin:0;grid-column:span 3"><input class="bu-field" data-cal="${esc(p.id)}" type="password" placeholder="${v.calendars.find(c => c.id === p.id)?.set ? 'Set · paste a new address to change it' : 'Secret address in iCal format (https://calendar.google.com/…/basic.ics)'}" style="flex:1"><button class="bu-btn small" data-h="cal" data-who="${esc(p.id)}">Save</button>${v.calendars.find(c => c.id === p.id)?.set ? `<button class="bu-btn2 small" data-h="calclear" data-who="${esc(p.id)}">Remove</button>` : ''}</span></div>`).join('');
    const tvs = h.tvs.map((t, i) => { const s = v.tvs.find(x => x.id === t.id) || {};
      return `<div class="form ht" data-i="${i}" style="grid-template-columns:110px 1fr 70px 1fr;margin-bottom:6px">
        <label>${dot(t.ip ? s.ok : null)} Name</label><input class="bu-field" data-f="name" value="${esc(t.name)}"><label>Room</label>${sel(`tvroom${i}`, rooms(), t.room).replace('<select', '<select data-f="room"')}
        <label>Address</label><input class="bu-field" data-f="ip" value="${esc(t.ip || '')}" placeholder="192.168.1.60"><label>Jellyfin</label><input class="bu-field" data-f="jfDevice" value="${esc(t.jfDevice || '')}" placeholder="device name (optional)">
        <label>Pre-shared key</label><span class="row" style="margin:0;grid-column:span 3"><input class="bu-field" type="password" data-psk="${esc(t.id)}" placeholder="${s.keySet ? 'Set · type a new one to change it' : 'The key you typed on the TV'}" style="flex:1"><button class="bu-btn small" data-h="tvkey" data-id="${esc(t.id)}">Save key</button><button class="bu-btn2 small" data-h="tvtest" data-id="${esc(t.id)}" ${t.ip ? '' : 'disabled'}>Test</button></span>
        ${s.error ? `<span></span><span class="muted small" style="grid-column:span 3">${esc(s.error)}</span>` : ''}</div>`; }).join('');
    const p4 = v.ps4 || {}, pr = p4.pairing;
    const b = v.blink || {};
    const oa = v.onair || {}, oj = oa.jellyfin || {}, when = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
    const share = `<div class="bu-card card"><h3>Share what's on <small>${dot(oa.enabled ? (oa.error ? false : oa.last ? true : null) : null)} ${oa.enabled ? (oa.error ? esc(oa.error) : oa.last ? `${esc(oa.last)} · ${oa.live ? 'live frame' : 'guide picture'} · ${when(oa.at)}` : 'waiting for the first post') : 'off'}</small></h3>
        <p class="muted">For your own website: the show on one Jellyfin live TV channel and a still from it, posted to a branch of a GitHub repo you own, so a static site can show it. Only the channel name, show title, times and the still are posted. Your Jellyfin address, key and library stay on this PC.</p>
        <div class="form">
          <label>Jellyfin address</label><input class="bu-field" id="oa-jfbase" value="${esc(oj.base || '')}" placeholder="http://localhost:8096">
          <label>Jellyfin API key</label><span class="row" style="margin:0"><input class="bu-field" id="oa-jfkey" type="password" autocomplete="off" placeholder="${oj.key ? 'Set · paste a new one to change it' : 'Jellyfin › Dashboard › API Keys'}" style="flex:1"><button class="bu-btn2 small" data-h="oajf">Save</button></span>
        </div>
        ${chk('oa-on', oa.enabled, 'Share what\'s on', 'Checks once a minute; posts when the show changes and a fresh still every 5 minutes')}
        ${chk('oa-frame', oa.frame !== false, 'Live still', 'Grab a frame from the channel with ffmpeg; otherwise use the guide picture')}
        <div class="form" style="margin-top:8px">
          <label>Live TV channel</label><input class="bu-field" id="oa-channel" value="${esc(oa.channel || '')}" placeholder="The channel's name in Jellyfin">
          <label>GitHub repo</label><input class="bu-field" id="oa-repo" value="${esc(oa.repo || '')}" placeholder="owner/name">
          <label>Branch</label><input class="bu-field" id="oa-branch" value="${esc(oa.branch || 'now-playing')}">
          <label>GitHub token</label><span class="row" style="margin:0"><input class="bu-field" id="oa-token" type="password" autocomplete="off" placeholder="${oa.token ? 'Set · paste a new one to change it' : 'Fine-grained token: this repo only, Contents read and write'}" style="flex:1"><button class="bu-btn2 small" data-h="oatoken">Save</button></span>
          <label>ffmpeg (optional)</label><input class="bu-field" id="oa-ffmpeg" value="${esc(oa.ffmpeg || '')}" placeholder="Found on its own when it's on PATH or in Jellyfin's folder">
        </div>
        <p class="muted small">The branch is replaced on every post, so it never fills up. Your site reads raw.githubusercontent.com/&lt;repo&gt;/&lt;branch&gt;/now.json and now.jpg.</p>
        <div class="row"><button class="bu-btn small" data-h="oanow" ${oa.channel && oa.repo && oa.token ? '' : 'disabled'}>Post now</button></div>
      </div>`;
    box.innerHTML = `
      <div class="bu-card card"><h3>Hub on the TV <small>${h.enabled ? (shows?.shown ? 'showing' : 'hidden') : 'off'}</small></h3>
        <p class="muted">A full-screen Burrow Hub window on the TV above your desk. It stays under your other windows and still takes clicks, and comes straight back after Win+D.</p>
        ${chk('hub-on', h.enabled, 'Show the Hub', 'Tray menu › Hide the Hub tucks it away for a while')}
        <div class="form" style="margin-top:8px">
          <label>Show it on</label>${sel('hub-disp', (shows?.list || []).map(d => [d.id, `${d.name} · ${d.size}`]), h.display || shows?.current)}
          <label>Look</label>${sel('hub-look', Object.entries(BurrowUI.SKINS), h.look)}
          <label>Night dim</label><input class="bu-field" id="hub-night" type="time" value="${esc(h.nightAt || '00:30')}">
          <label>Who sees what</label>${sel('hub-view', [['household', 'Household view (server details on tap)'], ['everything', 'Everything']], h.view)}
          <label>Temperature</label>${sel('hub-units', [['f', '°F'], ['c', '°C']], h.weather?.units)}
        </div>
        ${chk('hub-care', h.care !== false, 'TV care', 'Shift a few pixels every 10 minutes, dim when nobody is home')}
        ${chk('hub-wave', h.wave !== false, 'Wave outline', 'In this window, around what you point at or tab to. The TV screen stays still')}
        ${chk('hub-magnetic', h.magnetic !== false, 'Magnetic pull', 'In this window, buttons lean toward the pointer a little')}
        <div class="label" style="margin-top:10px">Automations</div>
        ${chk('au-patioSun', a.patioSun !== false, 'Patio light follows the sun', 'On at sunset, off with Bedtime')}
        ${chk('au-lightsFollow', a.lightsFollow !== false, 'Lights follow the movie', 'After dark: 15% while a TV plays Jellyfin, 40% on pause')}
        ${chk('au-leftOn', a.leftOn !== false, 'Anything left on at 1 AM?', 'Your buddy asks, with a Bedtime button')}
        ${chk('au-ps4Nudge', a.ps4Nudge !== false, 'PS4 bedtime nudge', 'After 11 PM when a game has run over an hour today')}
        ${chk('au-welcome', a.welcome !== false, 'Welcome home recap', 'When someone gets home after 45 minutes or more out')}
      </div>
      <div class="bu-card card"><h3>People <small>colours on the calendar, who's home from your phones</small></h3>
        <p class="muted small">Phone address: give each phone a fixed address on the router (DHCP reservation), then type it here. Calendar: Google Calendar › Settings › your calendar › "Secret address in iCal format". Read-only, stored encrypted.</p>
        ${people}<div class="row"><button class="bu-btn2 small" data-h="scan">Find phones on the Wi-Fi</button></div>
        ${found ? `<div class="kv" style="margin-top:6px">${found.map(d => `<div>${esc(d.ip)}</div><div>${esc(d.mac)}</div>`).join('') || '<div>Nothing found</div><div></div>'}</div>` : ''}
      </div>
      <div class="bu-card card"><h3>Weather <small>Open-Meteo and the National Weather Service, no account</small></h3>
        <div class="form"><label>Town</label><span class="row" style="margin:0"><input class="bu-field" id="hub-place" placeholder="${esc(h.weather?.place?.name || 'Type your town')}" style="flex:1"><button class="bu-btn small" data-h="place">Find</button></span></div>
        ${places ? `<div class="row">${places.map((p, i) => `<button class="bu-btn2 small" data-h="pick" data-i="${i}">${esc(p.name)}</button>`).join('') || '<span class="muted">No town by that name.</span>'}</div>` : ''}
        ${h.weather?.place ? `<p class="muted small">${dot(v.weather?.ok)} ${esc(h.weather.place.name)}${v.weather?.error ? ` · ${esc(v.weather.error)}` : ''}</p>` : ''}
      </div>
      <div class="bu-card card"><h3>Hue <small>${dot(v.hue.paired ? v.hue.ok : null)} ${v.hue.paired ? (v.hue.ok ? `paired · ${v.hue.lights.length} lights` : esc(v.hue.error || 'not answering')) : 'not paired'}</small></h3>
        ${v.hue.paired ? `<div class="kv">${v.hue.lights.map(l => `<div>${esc(l.name)}</div><div>${esc(l.room || 'no room in the Hue app')}</div>`).join('')}</div><div class="row"><button class="bu-btn2 small" data-h="hueforget">Forget the bridge</button></div>`
          : `<div class="form"><label>Bridge address</label><span class="row" style="margin:0"><input class="bu-field" id="hue-ip" value="${esc(h.hue?.ip || '')}" placeholder="192.168.1.40" style="flex:1"><button class="bu-btn2 small" data-h="huefind">Find</button><button class="bu-btn small" data-h="huepair">Pair</button></span></div><p class="muted small">Press the round button on top of the bridge, then press Pair within 30 seconds. Rooms come from the Hue app.</p>`}
      </div>
      <div class="bu-card card"><h3>Blink <small>${dot(b.signedIn ? b.ok : null)} ${b.signedIn ? `signed in · ${b.cameras.length} camera${b.cameras.length === 1 ? '' : 's'}` : 'not signed in'}</small></h3>
        ${b.signedIn ? `<div class="form">${b.cameras.map(c => `<label>${esc(c.name)}</label>${sel(`camroom-${c.id}`, [['', 'Pick a room'], ...rooms()], c.room || '').replace('<select', `<select data-cam="${esc(c.id)}"`)}`).join('')}</div><div class="row"><button class="bu-btn2 small" data-h="blinkout">Sign out</button></div>`
          : b.need2fa ? `<div class="form"><label>Code from Blink</label><span class="row" style="margin:0"><input class="bu-field" id="bl-code" inputmode="numeric" maxlength="8" style="flex:1"><button class="bu-btn small" data-h="blink2fa">Verify</button></span></div>`
          : `<div class="form"><label>Email</label><input class="bu-field" id="bl-email" type="email" autocomplete="off"><label>Password</label><input class="bu-field" id="bl-pass" type="password" autocomplete="off"></div><div class="row"><button class="bu-btn small" data-h="blinkin">Sign in</button></div>
             <p class="muted small">The password is only sent to Blink and never saved; Burrow Hub keeps the sign-in token, encrypted. Blink has no official way in, so Amazon can break this.</p>`}
        ${b.error ? `<p class="warnline">${esc(b.error)}</p>` : ''}
      </div>
      <div class="bu-card card"><h3>Sony TVs</h3><p class="muted small">On each TV: Settings › Network › Home network › IP control: Authentication "Normal and Pre-Shared Key", set a key, and turn on Remote start. Give the TV a fixed address on the router.</p>${tvs}</div>
      <div class="bu-card card"><h3>PS4 <small>${dot(h.ps4?.ip ? p4.ok : null)} ${h.ps4?.ip ? `${p4.power || '…'}${p4.paired ? ' · paired' : ''}` : 'not set up'}</small></h3>
        <div class="form"><label>Address</label><input class="bu-field" id="ps4-ip" value="${esc(h.ps4?.ip || '')}" placeholder="192.168.1.70"><label>Room</label>${sel('ps4-room', rooms(), h.ps4?.room)}</div>
        ${p4.paired ? '<div class="row"><button class="bu-btn2 small" data-h="ps4forget">Forget pairing</button></div>'
          : pr?.step === 'pin' ? `<div class="form"><label>8-digit code</label><span class="row" style="margin:0"><input class="bu-field" id="ps4-pin" inputmode="numeric" maxlength="8" style="flex:1"><button class="bu-btn small" data-h="ps4pin">Pair</button></span></div><p class="muted small">On the PS4: Settings › Mobile App Connection Settings › Add Device shows the code.</p>`
          : pr?.step === 'app' ? '<p>Waiting: open the <b>PS4 Second Screen</b> app on a phone on the same Wi-Fi and pick <b>Burrow Buddy</b>.</p>'
          : `<div class="row"><button class="bu-btn small" data-h="ps4pair" ${h.ps4?.ip ? '' : 'disabled'}>Pair</button></div><p class="muted small">Pairing lets the Hub wake the PS4 and put it to rest. Turn the PS4 on, press Pair, then follow the two steps. ${pr?.step === 'failed' ? esc(pr.msg) : ''}</p>`}
      </div>${share}`;
  }
  async function load() { [v, shows] = await Promise.all([api.invoke('homeSetup', {}), api.invoke('homeSetup', { op: 'displays' })]); paint(); }
  async function run(arg) { if (busy) return; busy = true; try { const r = await api.invoke('homeSetup', arg); if (r?.msg) toast(r.msg); if (r?.home) v = r; return r; } finally { busy = false; paint(); } }
  const save = (patch) => run({ op: 'save', patch }).then(() => api.invoke('homeSetup', { op: 'displays' }).then(s => { shows = s; paint(); }));
  box.addEventListener('change', (e) => {
    const t = e.target, id = t.id;
    if (id === 'hub-on') return save({ enabled: t.checked });
    if (id === 'hub-disp') return save({ display: t.value });
    if (id === 'hub-night') return save({ nightAt: t.value });
    if (id === 'hub-view') return save({ view: t.value });
    if (id === 'hub-look') return save({ look: t.value });
    if (id === 'hub-units') return save({ weather: { units: t.value } });
    if (id === 'hub-care') return save({ care: t.checked });
    if (id === 'hub-wave') return save({ wave: t.checked });
    if (id === 'hub-magnetic') return save({ magnetic: t.checked });
    if (id.startsWith('au-')) return save({ auto: { [id.slice(3)]: t.checked } });
    if (t.dataset.cam) return save({ cameraRooms: { ...v.home.cameraRooms, [t.dataset.cam]: t.value } });
    if (id === 'oa-on') return run({ op: 'onair', patch: { enabled: t.checked } });
    if (id === 'oa-frame') return run({ op: 'onair', patch: { frame: t.checked } });
    if (['oa-channel', 'oa-repo', 'oa-branch', 'oa-ffmpeg'].includes(id)) return run({ op: 'onair', patch: { [id.slice(3)]: t.value.trim() } });
    if (id === 'oa-jfbase') return run({ op: 'jellyfin', base: t.value.trim() });
    if (id === 'ps4-ip' || id === 'ps4-room') return save({ ps4: { ip: $('#ps4-ip').value.trim(), room: $('#ps4-room').value } });
    const hp = t.closest('.hp'), ht = t.closest('.ht');
    if (hp && t.dataset.f) return save({ people: v.home.people.map((p, i) => (i === +hp.dataset.i ? { ...p, [t.dataset.f]: t.value.trim() } : p)) });
    if (ht && t.dataset.f) return save({ tvs: v.home.tvs.map((x, i) => (i === +ht.dataset.i ? { ...x, [t.dataset.f]: t.value.trim() } : x)) });
  });
  box.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-h]'); if (!t) return; const op = t.dataset.h; t.disabled = true;
    try {
      if (op === 'cal' || op === 'calclear') await run({ op: 'calUrl', who: t.dataset.who, url: op === 'cal' ? box.querySelector(`[data-cal="${t.dataset.who}"]`).value.trim() : '' });
      if (op === 'scan') { const r = await api.invoke('homeSetup', { op: 'presenceScan' }); found = r.devices || []; paint(); }
      if (op === 'place') { const r = await api.invoke('homeSetup', { op: 'place', q: $('#hub-place').value.trim() }); places = r.places || []; paint(); }
      if (op === 'pick') { const q = $('#hub-place')?.value.trim() || v.home.weather?.place?.name; await run({ op: 'place', q, pick: +t.dataset.i }); places = null; paint(); }
      if (op === 'huefind') { const r = await api.invoke('homeSetup', { op: 'hueFind' }); const ip = r.bridges?.[0]?.ip; if (ip) $('#hue-ip').value = ip; else toast('No bridge found. Check the Hue app for its address.'); }
      if (op === 'huepair') await run({ op: 'huePair', ip: $('#hue-ip').value.trim() });
      if (op === 'hueforget' && confirm('Forget the Hue bridge? You would press its button again to pair.')) await run({ op: 'hueForget' });
      if (op === 'blinkin') { const r = await run({ op: 'blinkSignIn', email: $('#bl-email').value, password: $('#bl-pass').value }); if (r?.ok === false && !r.msg) toast('Blink said no.'); }
      if (op === 'blink2fa') await run({ op: 'blink2fa', code: $('#bl-code').value.trim() });
      if (op === 'blinkout' && confirm('Sign out of Blink? The cameras leave the Hub until you sign in again.')) await run({ op: 'blinkOut' });
      if (op === 'tvkey') await run({ op: 'tvKey', id: t.dataset.id, key: box.querySelector(`[data-psk="${t.dataset.id}"]`).value });
      if (op === 'tvtest') await run({ op: 'tvTest', id: t.dataset.id });
      if (op === 'oatoken') await run({ op: 'onairToken', token: $('#oa-token').value.trim() });
      if (op === 'oajf') await run({ op: 'jellyfin', base: $('#oa-jfbase').value.trim(), key: $('#oa-jfkey').value.trim() });
      if (op === 'oanow') await run({ op: 'onairNow' });
      if (op === 'ps4pair') { await run({ op: 'ps4Pair' }); setTimeout(load, 4000); }
      if (op === 'ps4pin') await run({ op: 'ps4Pin', pin: $('#ps4-pin').value });
      if (op === 'ps4forget' && confirm('Forget the PS4 pairing?')) await run({ op: 'ps4Forget' });
    } finally { t.disabled = false; }
  });
  window.onHubSettings = () => load();
  setInterval(() => { if ($('#set-hub')?.classList.contains('on') && !box.contains(document.activeElement)) load(); }, 15e3);
})();
