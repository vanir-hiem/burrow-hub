// Settings › Hub (approved Hub mock-up v4): the smart home screen on the TV above the desk. Turn it on, pick the
// screen, night dim, TV care, the household view, automations, people (colour, phone), calendars, and pair
// Hue, the cameras (Blink, Ring, Reolink, Nest), the TVs and the game consoles. Loads after shell.js. Saves straight away; there is no Save button here.
(() => {
  const box = $('#hub-set'); if (!box) return;
  let v = null, shows = null, places = null, found = null, calUrl = '', calName = '', calErr = '', calWho = 'both', newName = '', busy = false, blEmail = '', newTv = { brand: 'sony', room: '', name: '', ip: '' }, tvErr = '', tvsFound = null, newCo = { type: 'ps5', room: '', name: '', ip: '' }, coErr = '', cosFound = null;
  const cf = { ringEmail: '', reoName: '', reoIp: '', reoUser: '', nestClient: '', nestProject: '' }; // the camera boxes, kept through repaints (never passwords)
  const camRooms = (list) => (list.length ? `<div class="form">${list.map(c => `<label>${esc(c.name)}</label>${sel(`camroom-${c.id}`, [['', 'Pick a room'], ...rooms()], c.room || '').replace('<select', `<select data-cam="${esc(c.id)}"`)}`).join('')}</div>` : '');
  const dot = (ok) => `<span class="sdot ${ok === true ? 'ok' : ok === false ? 'bad' : 'idle'}"></span>`;
  const sel = (id, opts, cur) => `<select class="bu-field" id="${id}">${opts.map(([k, t]) => `<option value="${esc(k)}" ${String(k) === String(cur) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const chk = (id, on, label, sub) => `<div class="lopt"><div><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div><input type="checkbox" role="switch" class="bu-switch" aria-label="${esc(label)}" id="${id}" ${on ? 'checked' : ''}></div>`;
  const rooms = () => (v.home.rooms || []).map(r => [r, r]);

  const BRANDS = {
    sony: { name: 'Sony', help: 'On the TV: Settings › Network › Home network › IP control. Set Authentication to "Normal and Pre-Shared Key", type a key, and turn on Remote start. Then type the same key here.' },
    samsung: { name: 'Samsung', pairs: true, help: 'Samsung TVs from 2016 on. Turn the TV on, press Pair here, then pick Allow with the TV remote. So the Hub can turn it on, also turn on "Power On with Mobile" in the TV\'s network settings, under Expert Settings.' },
    lg: { name: 'LG', pairs: true, help: 'LG webOS TVs, 2014 on. Turn the TV on, press Pair here, then accept with the TV remote. So the Hub can turn it on, also turn on "Turn on via Wi-Fi" (older TVs: "Mobile TV On") in the TV\'s General settings.' },
    roku: { name: 'Roku', help: 'On the Roku: Settings › System › Advanced system settings › Control by mobile apps, and pick Enabled. So the Hub can turn a Roku TV on, also turn on Fast TV Start under Settings › System › Power.' }
  };
  const POWER = { on: 'on', rest: 'rest mode', off: 'off', wifi: 'on the Wi-Fi', away: 'not on the Wi-Fi', unknown: 'not answering' };
  const NINTENDO = 'Nintendo doesn\'t let other apps control a Switch, so the Hub only shows whether it\'s on the Wi-Fi. Its address is in System Settings › Internet. A sleeping Switch can stay on the Wi-Fi; to stop that, turn off "Maintain Internet Connection in Sleep Mode" under Sleep Mode.';
  const CONSOLES = {
    ps5: { name: 'PS5', help: 'Shows whether it\'s on, wakes it and puts it to rest. First turn on Settings › System › Remote Play on the PS5, and both network options under Power Saving › Features Available in Rest Mode. After adding it you pair it once.' },
    ps4: { name: 'PS4', help: 'Shows what\'s playing, wakes it and puts it to rest. After adding it you pair it once, with the PS4 Second Screen app on a phone.' },
    xbox: { name: 'Xbox One or Series X/S', help: 'Turns it on and off and shows which it is, but not the game. Add it while it\'s on. On the Xbox, pick Sleep under Settings › General › Power options, and "Allow connections from any device" under Devices & connections › Remote features › Xbox app preferences.' },
    switch: { name: 'Switch', help: NINTENDO }, switch2: { name: 'Switch 2', help: NINTENDO }
  };
  const PAIR = {
    ps4: { start: 'Pairing lets the Hub wake the PS4 and put it to rest. Turn the PS4 on, press Pair, then follow the two steps.', app: 'Waiting: open the <b>PS4 Second Screen</b> app on a phone on the same Wi-Fi and pick <b>Burrow Buddy</b>.', pin: 'On the PS4: Settings › Mobile App Connection Settings › Add Device shows the code.' },
    ps5: { start: 'Pairing lets the Hub wake the PS5 and put it to rest. Turn the PS5 on and press Pair: Sony\'s sign-in page opens in your browser.', address: 'Sign in with the account you use on the PS5. You end on a nearly empty page: copy its whole address and paste it here straight away. The Hub never sees your password and doesn\'t keep the sign-in.', pin: 'On the PS5: Settings › System › Remote Play › Link Device shows the code.' }
  };
  const HOW = { email: 'email', sms: 'text', whatsapp: 'WhatsApp', voice: 'phone call', totp: 'authenticator app', push: 'Blink app' };

  function paint() {
    if (v?.home) { BurrowUI.setSkin(v.home.look); BurrowUI.set({ wave: v.home.wave !== false, ripple: v.home.ripple !== false, magnetic: v.home.magnetic !== false, colour: v.home.colour }); }
    if (!v) return; const h = v.home, a = h.auto || {};
    const people = h.people.map((p, i) => `<div class="form hp" data-i="${i}" style="grid-template-columns:110px 1fr 70px 1fr;margin-bottom:6px">
        <label>Name</label><input class="bu-field" data-f="name" value="${esc(p.name)}" maxlength="24"><label>Colour</label><input class="bu-field" data-f="color" type="color" value="${esc(p.color)}">
        <label>Phone address</label><input class="bu-field" data-f="ip" value="${esc(p.ip || '')}" placeholder="192.168.1.50"><label>Status</label><span>${dot(v.presence?.[p.id]?.tracked ? v.presence[p.id].home : null)} ${v.presence?.[p.id]?.tracked ? (v.presence[p.id].home ? 'home' : v.presence[p.id].home === false ? 'out' : 'checking…') : 'not tracked'}</span>
        ${i ? `<span></span><span style="grid-column:span 3"><button class="bu-btn2 small" data-h="persondel" data-id="${esc(p.id)}">Remove ${esc(p.name)}</button></span>` : ''}</div>`).join('');
    const whose = [['both', h.people.length === 2 ? 'Both of you' : 'Everyone (shared)'], ...h.people.map(p => [p.id, p.name])];
    if (!whose.some(([k]) => k === calWho)) calWho = 'both';
    const cals = v.calendars.map(c => `<div class="form hc" data-id="${esc(c.id)}" style="grid-template-columns:1fr 1fr auto;margin-bottom:6px">
        <input class="bu-field" data-c="name" value="${esc(c.name)}" maxlength="40" aria-label="Calendar name">${sel(`calwho-${c.id}`, whose, c.who).replace('<select', '<select data-c="who" aria-label="Whose calendar"')}<button class="bu-btn2 small" data-h="caldel" data-id="${esc(c.id)}">Remove</button>
        ${c.error ? `<span class="small" style="grid-column:span 3">${dot(false)} ${esc(c.error)}</span>` : ''}</div>`).join('');
    const brands = Object.entries(BRANDS).map(([k, b]) => [k, b.name]);
    const tvs = h.tvs.map((t) => { const s = v.tvs.find(x => x.id === t.id) || {}, brand = BRANDS[t.brand] ? t.brand : 'sony', B = BRANDS[brand], ready = brand === 'roku' ? s.ok : s.keySet;
      return `<div class="form ht" data-id="${esc(t.id)}" style="grid-template-columns:110px 1fr 70px 1fr;margin-bottom:14px">
        <label>${dot(t.ip ? s.ok : null)} Name</label><input class="bu-field" data-f="name" value="${esc(t.name)}" maxlength="30" aria-label="TV name"><label>Room</label>${sel(`tvroom-${t.id}`, rooms(), t.room).replace('<select', '<select data-f="room" aria-label="Room"')}
        <label>Brand</label>${sel(`tvbrand-${t.id}`, brands, brand).replace('<select', '<select data-f="brand" aria-label="Brand"')}<label>Address</label><input class="bu-field" data-f="ip" value="${esc(t.ip || '')}" placeholder="192.168.1.60" aria-label="Address">
        <label>Jellyfin</label><input class="bu-field" data-f="jfDevice" value="${esc(t.jfDevice || '')}" placeholder="device name (optional)" aria-label="Jellyfin device name" style="grid-column:span 3">
        ${brand === 'sony' ? `<label>Pre-shared key</label><span class="row" style="margin:0;grid-column:span 3"><input class="bu-field" type="password" data-psk="${esc(t.id)}" aria-label="Pre-shared key" placeholder="${s.keySet ? 'Set · type a new one to change it' : 'The key you typed on the TV'}" style="flex:1"><button class="bu-btn small" data-h="tvkey" data-id="${esc(t.id)}">Save key</button></span>` : ''}
        <span></span><span class="row" style="margin:0;grid-column:span 3">${B.pairs ? `<button class="${s.keySet ? 'bu-btn2 small' : 'bu-btn small'}" data-h="tvpair" data-id="${esc(t.id)}" ${t.ip ? '' : 'disabled'}>${s.keySet ? 'Pair again' : 'Pair'}</button>` : ''}<button class="bu-btn2 small" data-h="tvtest" data-id="${esc(t.id)}" ${t.ip ? '' : 'disabled'}>Test</button><button class="bu-btn2 small" data-h="tvdel" data-id="${esc(t.id)}">Remove</button></span>
        ${s.error ? `<span></span><span class="muted small" style="grid-column:span 3">${esc(s.error)}</span>` : ''}${t.ip && !ready ? `<span></span><span class="muted small" style="grid-column:span 3">${B.help}</span>` : ''}</div>`; }).join('');
    const addTv = h.tvs.length < v.maxTvs ? `<div class="label" style="margin-top:10px">Add a TV</div><div class="form" style="grid-template-columns:110px 1fr 70px 1fr">
          <label for="tvnew-brand">Brand</label>${sel('tvnew-brand', brands, newTv.brand).replace('<select', '<select data-new="brand"')}<label for="tvnew-room">Room</label>${sel('tvnew-room', rooms(), newTv.room).replace('<select', '<select data-new="room"')}
          <label for="tvnew-name">Name</label><input class="bu-field" id="tvnew-name" data-new="name" value="${esc(newTv.name)}" maxlength="30" placeholder="Living room TV"><label for="tvnew-ip">Address</label><input class="bu-field" id="tvnew-ip" data-new="ip" value="${esc(newTv.ip)}" placeholder="192.168.1.60"></div>
        <div class="row"><button class="bu-btn small" data-h="tvadd">Add TV</button><button class="bu-btn2 small" data-h="tvfind">Find TVs</button></div>
        ${tvErr ? `<p class="small" role="alert">${dot(false)} ${esc(tvErr)}</p>` : ''}
        ${tvsFound ? (tvsFound.length ? `<div class="row">${tvsFound.map((t, i) => `<button class="bu-btn2 small" data-h="tvpick" data-i="${i}">${esc(t.name || BRANDS[t.brand].name)} · ${esc(BRANDS[t.brand].name)} · ${esc(t.ip)}</button>`).join('')}</div>` : '<p class="muted small">No new TVs answered. Turn the TV on, check it\'s on the same network as this PC, and try again. Its address is also in its own network settings.</p>') : ''}
        <p class="muted small">${BRANDS[newTv.brand].help}</p>` : `<p class="muted small">The Hub has room for ${v.maxTvs} TVs.</p>`;
    const cons = v.consoles.map((c) => { const pr = c.pairing || {}, id = esc(c.id), field = (k, label, hold, extra = '') => `<label for="${k}-${id}">${label}</label><span class="row" style="margin:0;grid-column:span 3"><input class="bu-field" id="${k}-${id}" autocomplete="off" placeholder="${hold}" style="flex:1" ${extra}><button class="bu-btn small" data-h="co${k}" data-id="${id}">${k === 'pin' ? 'Pair' : 'Next'}</button></span>`;
      return `<div class="form hg" data-id="${id}" style="grid-template-columns:110px 1fr 70px 1fr;margin-bottom:14px">
        <label>${dot(c.ip ? c.ok : null)} Name</label><input class="bu-field" data-f="name" value="${esc(c.name)}" maxlength="30" aria-label="Console name"><label>Room</label>${sel(`coroom-${c.id}`, rooms(), c.room).replace('<select', '<select data-f="room" aria-label="Room"')}
        <label>Console</label><span>${esc(c.typeName)} · ${POWER[c.power]}${c.needsPairing ? (c.paired ? ' · paired' : ' · not paired') : ''}</span><label>Address</label><input class="bu-field" data-f="ip" value="${esc(c.ip || '')}" placeholder="192.168.1.70" aria-label="Address">
        ${pr.step === 'address' ? field('address', 'Address you ended on', 'https://remoteplay.dl.playstation.net/…') : pr.step === 'pin' ? field('pin', '8-digit code', '12345678', 'inputmode="numeric" maxlength="9"') : ''}
        <span></span><span class="row" style="margin:0;grid-column:span 3">${!c.needsPairing ? '' : c.paired || pr.step === 'pin' || pr.step === 'address' ? `<button class="bu-btn2 small" data-h="counpair" data-id="${id}">${c.paired ? 'Forget pairing' : 'Start over'}</button>` : pr.step === 'app' ? '' : `<button class="bu-btn small" data-h="copair" data-id="${id}" ${c.ip ? '' : 'disabled'}>Pair</button>`}<button class="bu-btn2 small" data-h="codel" data-id="${id}">Remove</button></span>
        ${c.needsPairing && !c.paired ? `<span></span><p class="muted small" style="margin:0;grid-column:span 3">${pr.step === 'failed' ? `${esc(pr.msg)} ` : ''}${PAIR[c.type][pr.step] || PAIR[c.type].start}</p>` : c.type === 'xbox' && c.locked ? `<span></span><p class="muted small" style="margin:0;grid-column:span 3">The Hub can turn it on but not off yet. On the Xbox: Settings › Devices & connections › Remote features › Xbox app preferences, and pick "Allow connections from any device".</p>` : ''}</div>`; }).join('');
    const addCo = v.consoles.length < v.maxConsoles ? `<div class="label" style="margin-top:10px">Add a console</div><div class="form" style="grid-template-columns:110px 1fr 70px 1fr">
          <label for="conew-type">Console</label>${sel('conew-type', Object.entries(CONSOLES).map(([k, x]) => [k, x.name]), newCo.type).replace('<select', '<select data-newco="type"')}<label for="conew-room">Room</label>${sel('conew-room', rooms(), newCo.room).replace('<select', '<select data-newco="room"')}
          <label for="conew-name">Name</label><input class="bu-field" id="conew-name" data-newco="name" value="${esc(newCo.name)}" maxlength="30" placeholder="${CONSOLES[newCo.type].name.split(' or')[0]}"><label for="conew-ip">Address</label><input class="bu-field" id="conew-ip" data-newco="ip" value="${esc(newCo.ip)}" placeholder="192.168.1.70"></div>
        <div class="row"><button class="bu-btn small" data-h="coadd">Add console</button><button class="bu-btn2 small" data-h="cofind">Find consoles</button></div>
        ${coErr ? `<p class="small" role="alert">${dot(false)} ${esc(coErr)}</p>` : ''}
        ${cosFound ? (cosFound.length ? `<div class="row">${cosFound.map((c, i) => `<button class="bu-btn2 small" data-h="copick" data-i="${i}">${esc(c.name)} · ${esc(CONSOLES[c.type].name)} · ${esc(c.ip)}</button>`).join('')}</div>` : '<p class="muted small">No new consoles answered. Turn the console on, check it\'s on the same network as this PC, and try again. A Switch never answers: type its address.</p>') : ''}
        <p class="muted small">${CONSOLES[newCo.type].help}</p>` : `<p class="muted small">The Hub has room for ${v.maxConsoles} consoles.</p>`;
    const b = v.blink || {}, rg = v.ring, ro = v.reolink, ne = v.nest;
    box.innerHTML = `
      <div class="bu-card card"><h3>Look <small>this window and the TV screen</small></h3>
        <div class="form">
          <label for="hub-look">Skin</label>${sel('hub-look', Object.entries(BurrowUI.SKINS), h.look)}
          <label for="hub-colour">Outline colour</label>${sel('hub-colour', [['#3ef0ff', 'Cyan'], ['#ff4fd8', 'Pink'], ['#ffb347', 'Amber'], ['#7dff6a', 'Lime'], ['#000000', 'Black']], h.colour)}
        </div>
        ${chk('hub-wave', h.wave !== false, 'Outline', 'In this window, around what you point at or tab to. The TV screen has none')}
        ${chk('hub-ripple', h.ripple !== false, 'Wave animation', 'The outline ripples. Off keeps it still')}
        ${chk('hub-magnetic', h.magnetic !== false, 'Magnetic pull', 'In this window, buttons lean toward the pointer a little')}
      </div>
      <div class="bu-card card"><h3>Hub on the TV <small>${h.enabled ? (shows?.shown ? 'showing' : 'hidden') : 'off'}</small></h3>
        <p class="muted">A full-screen Burrow Hub window on the TV above your desk. It stays under your other windows and still takes clicks, and comes straight back after Win+D.</p>
        ${chk('hub-on', h.enabled, 'Show the Hub', 'Tray menu › Hide the Hub tucks it away for a while')}
        <div class="form" style="margin-top:8px">
          <label>Show it on</label>${sel('hub-disp', (shows?.list || []).map(d => [d.id, `${d.name} · ${d.size}`]), h.display || shows?.current)}
          <label>Night dim</label><input class="bu-field" id="hub-night" type="time" value="${esc(h.nightAt || '00:30')}">
          <label>Who sees what</label>${sel('hub-view', [['household', 'Household view (server details on tap)'], ['everything', 'Everything']], h.view)}
          <label>Temperature</label>${sel('hub-units', [['f', '°F'], ['c', '°C']], h.weather?.units)}
        </div>
        ${chk('hub-care', h.care !== false, 'TV care', 'Shift a few pixels every 10 minutes, dim when nobody is home')}
        <div class="label" style="margin-top:10px">Automations</div>
        ${chk('au-patioSun', a.patioSun !== false, 'Patio light follows the sun', 'On at sunset, off with Bedtime')}
        ${chk('au-lightsFollow', a.lightsFollow !== false, 'Lights follow the movie', 'After dark: 15% while a TV plays Jellyfin, 40% on pause')}
        ${chk('au-leftOn', a.leftOn !== false, 'Anything left on at 1 AM?', 'Your buddy asks, with a Bedtime button')}
        ${chk('au-ps4Nudge', a.ps4Nudge !== false, 'Game bedtime nudge', 'After 11 PM when a PlayStation game has run over an hour today')}
        ${chk('au-welcome', a.welcome !== false, 'Welcome home recap', 'When someone gets home after 45 minutes or more out')}
      </div>
      <div class="bu-card card"><h3>People <small>colours on the calendar, who's home from your phones</small></h3>
        <p class="muted small">Phone address: give each phone a fixed address on the router (DHCP reservation), then type it here.</p>
        ${people}${h.people.length < v.maxPeople ? `<div class="form"><label for="person-new">Add a person</label><span class="row" style="margin:0"><input class="bu-field" id="person-new" value="${esc(newName)}" maxlength="24" placeholder="Their name" style="flex:1"><button class="bu-btn small" data-h="personadd">Add</button></span></div>` : `<p class="muted small">The Hub has room for ${v.maxPeople} people.</p>`}<div class="row"><button class="bu-btn2 small" data-h="scan">Find phones on the Wi-Fi</button></div>
        ${found ? `<div class="kv" style="margin-top:6px">${found.map(d => `<div>${esc(d.ip)}</div><div>${esc(d.mac)}</div>`).join('') || '<div>Nothing found</div><div></div>'}</div>` : ''}
      </div>
      <div class="bu-card card"><h3>Calendars <small>Google, iCloud, Outlook and Proton, read-only</small></h3>
        ${cals || '<p class="muted">No calendars yet. Paste a link below.</p>'}
        <div class="form" style="margin-top:8px">
          <label for="cal-url">Calendar link</label><input class="bu-field" id="cal-url" type="password" autocomplete="off" value="${esc(calUrl)}" placeholder="Starts with https:// or webcal://">
          <label for="cal-who">Whose is it?</label>${sel('cal-who', whose, calWho)}
          <label for="cal-name">Name</label><input class="bu-field" id="cal-name" value="${esc(calName)}" maxlength="40" placeholder="Optional. Empty uses the calendar's own name">
        </div>
        <div class="row"><button class="bu-btn small" data-h="caladd">Add calendar</button></div>
        ${calErr ? `<p class="small" role="alert">${dot(false)} ${esc(calErr)}</p>` : ''}
        <details id="cal-help" ${$('#cal-help')?.open ? 'open' : ''}><summary>Where do I find the link?</summary><div class="small">
          <p><b>Google</b>: on a computer, open Google Calendar › Settings › click the calendar › Integrate calendar. Copy <b>Secret address in iCal format</b>.</p>
          <p><b>iCloud</b>: open Calendar on your iPhone › Calendars › the (i) beside the calendar. Turn on <b>Public Calendar</b>, then Share Link › Copy.</p>
          <p><b>Outlook</b>: on outlook.com, open Calendar › Settings › Shared calendars › <b>Publish a calendar</b>. Pick "Can view all details", publish, and copy the ICS link.</p>
          <p><b>Proton</b>: on calendar.proton.me, open Settings › Calendars › the calendar › <b>Share with anyone</b> › Create link. Proton may ask for a paid plan.</p>
          <p class="muted">Anyone who has the link can read that calendar, so don't post it anywhere. The Hub keeps it encrypted on this PC and never changes your calendar.</p></div></details>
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
        ${b.signedIn ? `${camRooms(b.cameras)}<div class="row"><button class="bu-btn2 small" data-h="blinkout">Sign out</button></div>`
          : b.need2fa ? `<p>${b.code?.how && b.code.how !== 'push' ? `Your code comes by <b>${esc(HOW[b.code.how])}</b>${b.code.to ? ` to ${esc(b.code.to)}` : ''}.` : 'Pick how Blink should send your code.'}</p>
             <div class="form"><label>Code from Blink</label><span class="row" style="margin:0"><input class="bu-field" id="bl-code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" style="flex:1"><button class="bu-btn small" data-h="blink2fa">Verify</button></span></div>
             <div class="row">${b.code?.how && !['push', 'totp'].includes(b.code.how) ? '<button class="bu-btn2 small" data-h="blinkagain">Send the code again</button>' : ''}${(b.code?.methods || []).filter(m => m !== b.code.how && m !== 'push').map(m => `<button class="bu-btn2 small" data-h="blinkagain" data-method="${esc(m)}">Use ${esc(HOW[m])} instead</button>`).join('')}<button class="bu-btn2 small" data-h="blinkback">Use a different account</button></div>
             <p class="muted small">Nothing after a minute? Check spam, and check the Blink app for which phone number and email the account has.</p>`
          : `<div class="form"><label>Email</label><input class="bu-field" id="bl-email" type="email" autocomplete="off" value="${esc(blEmail)}"><label>Password</label><input class="bu-field" id="bl-pass" type="password" autocomplete="off"></div><div class="row"><button class="bu-btn small" data-h="blinkin">Sign in</button></div>
             <p class="muted small">The password is only sent to Blink and never saved; Burrow Hub keeps the sign-in token, encrypted. Blink has no official way in, so Amazon can break this.</p>`}
        ${b.error ? `<p class="warnline">${esc(b.error)}</p>` : ''}
      </div>
      <div class="bu-card card"><h3>Ring <small>${dot(rg.signedIn ? rg.ok : null)} ${rg.signedIn ? `signed in · ${rg.cameras.length} camera${rg.cameras.length === 1 ? '' : 's'}` : 'not signed in'}</small></h3>
        ${rg.signedIn ? `${camRooms(rg.cameras)}${rg.alarms.map(a => `<p>${dot(a.online)} ${a.kind === 'alarm' ? 'Alarm' : 'Mode'} at ${esc(a.name)}: <b>${esc(a.online ? a.sounding || { off: 'Off', home: 'Home', away: 'Away' }[a.mode] || 'not known' : 'not answering')}</b></p>`).join('')}
            ${rg.alarms.length ? '<p class="muted small">Changing the alarm asks for a PIN on phones and is off for the TV screen. Change that under Who can do what. Bedtime and Leaving never touch it.</p>' : ''}<div class="row"><button class="bu-btn2 small" data-h="ringout">Sign out</button></div>`
          : rg.need2fa ? `<p>Your code comes from <b>${esc(rg.how)}</b>.</p><div class="form"><label>Code from Ring</label><span class="row" style="margin:0"><input class="bu-field" id="rg-code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" style="flex:1"><button class="bu-btn small" data-h="ring2fa">Verify</button></span></div><div class="row"><button class="bu-btn2 small" data-h="ringback">Start over</button></div>`
          : `<div class="form"><label>Email</label><input class="bu-field" data-cf="ringEmail" id="rg-email" type="email" autocomplete="off" value="${esc(cf.ringEmail)}"><label>Password</label><input class="bu-field" id="rg-pass" type="password" autocomplete="off"></div><div class="row"><button class="bu-btn small" data-h="ringin">Sign in</button></div>
             <p class="muted small">Cameras, doorbells and the Ring alarm. The password is only sent to Ring and never saved; Burrow Hub keeps the sign-in token, encrypted. Ring has no official way in, so Ring can break this.</p>`}
        ${rg.error ? `<p class="warnline">${esc(rg.error)}</p>` : ''}
      </div>
      <div class="bu-card card"><h3>Reolink <small>${dot(ro.hosts.length ? ro.ok : null)} ${ro.hosts.length ? `${ro.cameras.length} camera${ro.cameras.length === 1 ? '' : 's'}` : 'none yet'}</small></h3>
        ${ro.hosts.map(x => `<div class="row"><span style="flex:1">${dot(x.ok)} <b>${esc(x.name)}</b> <span class="muted small">${esc([x.model, x.ip].filter(Boolean).join(' · '))}</span></span><button class="bu-btn2 small" data-h="reodel" data-id="${esc(x.id)}">Remove</button></div>${x.error ? `<p class="warnline">${esc(x.error)}</p>` : ''}`).join('')}${camRooms(ro.cameras)}
        ${ro.hosts.length < v.maxReolink ? `<div class="form"><label>Name</label><input class="bu-field" data-cf="reoName" id="ro-name" maxlength="30" value="${esc(cf.reoName)}" placeholder="Driveway"><label>Address</label><input class="bu-field" data-cf="reoIp" id="ro-ip" value="${esc(cf.reoIp)}" placeholder="192.168.1.70"><label>User name</label><input class="bu-field" data-cf="reoUser" id="ro-user" autocomplete="off" value="${esc(cf.reoUser)}"><label>Password</label><input class="bu-field" id="ro-pass" type="password" autocomplete="off"></div><div class="row"><button class="bu-btn small" data-h="reoadd">Add</button></div>
        <p class="muted small">A camera, a recorder or a Home Hub. Use the user name and password you made for it in the Reolink app. Newer ones also need HTTPS turned on there: the camera's Settings › Network › Advanced › Port Settings. Give it a fixed address on the router. Cameras that run on a battery only work through a Home Hub or recorder. Nothing leaves your network.</p>` : `<p class="muted small">The Hub has room for ${v.maxReolink} of these.</p>`}
      </div>
      <div class="bu-card card"><h3>Google Nest <small>${dot(ne.signedIn ? ne.ok : null)} ${ne.signedIn ? `connected · ${ne.cameras.length} camera${ne.cameras.length === 1 ? '' : 's'}` : 'not connected'}</small></h3>
        ${ne.signedIn ? `${camRooms(ne.cameras)}<p class="muted small">Tap a Nest camera on the Hub to get a picture. Google doesn't let other apps arm these cameras, and the Hub doesn't show their motion.</p><div class="row"><button class="bu-btn2 small" data-h="nestout">Disconnect</button></div>`
          : `<p>Google makes every household set this up itself. It takes about 20 minutes and a <b>US$5</b> payment to Google, once. Use the Google account your cameras are on.</p>
          <ol class="small"><li>Open <a href="https://console.nest.google.com/device-access" target="_blank" rel="noreferrer">Google Device Access</a>, accept the terms and pay the fee. Leave that page open.</li>
          <li>Open <a href="https://console.cloud.google.com/apis/library/smartdevicemanagement.googleapis.com" target="_blank" rel="noreferrer">Google Cloud</a>, make a project and press Enable for the Smart Device Management API. Then open <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">Google Auth Platform</a>, fill in the app name and your email, pick External, and press <b>Publish app</b> under Audience. Without that, Google signs the Hub out every 7 days.</li>
          <li>There, under Clients, make a client of the type <b>Web application</b>. Under Authorized redirect URIs add <b>https://www.google.com</b>. Copy its client ID and secret into the boxes below.</li>
          <li>Back on Device Access, make a project with that client ID. Events can stay off. Copy its project ID below.</li>
          <li>Press Open Google's page and allow your cameras. A warning that the app isn't verified is normal: it's your own app. You end up on the Google home page: copy the whole address from the address bar and paste it in the last box.</li></ol>
          <div class="form"><label>Client ID</label><input class="bu-field" data-cf="nestClient" id="ne-client" autocomplete="off" value="${esc(cf.nestClient || ne.client)}"><label>Client secret</label><input class="bu-field" id="ne-key" type="password" autocomplete="off" placeholder="${ne.keySet ? 'saved' : ''}"><label>Project ID</label><input class="bu-field" data-cf="nestProject" id="ne-project" autocomplete="off" value="${esc(cf.nestProject || ne.project)}"></div>
          <div class="row"><button class="bu-btn small" data-h="nestlink">Open Google's page</button></div>
          ${ne.keySet ? `<div class="form"><label>Address you ended on</label><span class="row" style="margin:0"><input class="bu-field" id="ne-code" autocomplete="off" placeholder="https://www.google.com/?code=…" style="flex:1"><button class="bu-btn small" data-h="nestcode">Connect</button></span></div>` : ''}`}
        ${ne.error ? `<p class="warnline">${esc(ne.error)}</p>` : ''}
      </div>
      <div class="bu-card card"><h3>TVs <small>Sony, Samsung, LG and Roku</small></h3><p class="muted small">Give each TV a fixed address on the router, so the Hub keeps finding it.</p>${tvs || '<p class="muted">No TVs yet. Add one below.</p>'}${addTv}</div>
      <div class="bu-card card"><h3>Game consoles <small>PlayStation, Xbox and Switch</small></h3><p class="muted small">Give each console a fixed address on the router, so the Hub keeps finding it.</p>${cons || '<p class="muted">No consoles yet. Add one below.</p>'}${addCo}</div>`;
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
    if (id === 'hub-colour') return save({ colour: t.value });
    if (id === 'hub-wave') return save({ wave: t.checked });
    if (id === 'hub-ripple') return save({ ripple: t.checked });
    if (id === 'hub-magnetic') return save({ magnetic: t.checked });
    if (id.startsWith('au-')) return save({ auto: { [id.slice(3)]: t.checked } });
    if (t.dataset.cam) return save({ cameraRooms: { ...v.home.cameraRooms, [t.dataset.cam]: t.value } });
    const hg = t.closest('.hg'); if (hg && t.dataset.f) return save({ consoles: v.consoles.map((x) => (x.id === hg.dataset.id ? { ...x, [t.dataset.f]: t.value.trim() } : x)) });
    if (id === 'cal-who') { calWho = t.value; return; }
    const hc = t.closest('.hc'); if (hc) return run({ op: 'calSet', id: hc.dataset.id, [t.dataset.c]: t.value.trim() });
    const hp = t.closest('.hp'), ht = t.closest('.ht');
    if (t.dataset.newco) { newCo[t.dataset.newco] = t.value; if (t.dataset.newco === 'type') paint(); return; }
    if (t.dataset.new) { newTv[t.dataset.new] = t.value; if (t.dataset.new === 'brand') paint(); return; }
    if (hp && t.dataset.f) return save({ people: v.home.people.map((p, i) => (i === +hp.dataset.i ? { ...p, [t.dataset.f]: t.value.trim() } : p)) });
    if (ht && t.dataset.f) return save({ tvs: v.home.tvs.map((x) => (x.id === ht.dataset.id ? { ...x, [t.dataset.f]: t.value.trim() } : x)) });
  });
  // kept as you type, so a repaint or a link that didn't work never empties the boxes
  box.addEventListener('input', (e) => { const t = e.target; if (t.dataset.cf) cf[t.dataset.cf] = t.value; if (t.id === 'cal-url') calUrl = t.value; if (t.id === 'cal-name') calName = t.value; if (t.dataset.new) newTv[t.dataset.new] = t.value; if (t.dataset.newco) newCo[t.dataset.newco] = t.value; if (t.id === 'person-new') newName = t.value; });
  box.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-h]'); if (!t) return; const op = t.dataset.h; t.disabled = true;
    try {
      if (op === 'personadd') { const r = await run({ op: 'personAdd', name: newName }); if (r?.ok) { newName = ''; paint(); } $('#person-new')?.focus(); }
      if (op === 'persondel') { const p = v.home.people.find(x => x.id === t.dataset.id), own = v.calendars.filter(c => c.who === t.dataset.id).length;
        if (p && confirm(`Remove ${p.name}?${own ? ` ${own === 1 ? 'Their calendar goes' : `Their ${own} calendars go`} from the Hub too.` : ''} Shared calendars, chores and list items stay.`)) await run({ op: 'personRemove', id: p.id }); }
      if (op === 'caladd') { const r = await run({ op: 'calAdd', url: calUrl, who: calWho, name: calName }); if (!r) return; calErr = r.ok ? '' : r.msg; if (r.ok) calUrl = calName = ''; paint(); if (calErr) $('#cal-url')?.focus(); }
      if (op === 'caldel') { const c = v.calendars.find(x => x.id === t.dataset.id); if (c && confirm(`Remove ${c.name} from the Hub? The calendar itself isn't touched.`)) await run({ op: 'calRemove', id: c.id }); }
      if (op === 'scan') { const r = await api.invoke('homeSetup', { op: 'presenceScan' }); found = r.devices || []; paint(); }
      if (op === 'place') { const r = await api.invoke('homeSetup', { op: 'place', q: $('#hub-place').value.trim() }); if (r.msg) toast(r.msg); places = r.places || null; paint(); }
      if (op === 'pick') { const r = await run({ op: 'place', pick: +t.dataset.i }); if (r?.ok) places = null; paint(); }
      if (op === 'huefind') { const r = await api.invoke('homeSetup', { op: 'hueFind' }); const ip = r.bridges?.[0]?.ip; if (ip) $('#hue-ip').value = ip; else toast('No bridge found. Check the Hue app for its address.'); }
      if (op === 'huepair') await run({ op: 'huePair', ip: $('#hue-ip').value.trim() });
      if (op === 'hueforget' && confirm('Forget the Hue bridge? You would press its button again to pair.')) await run({ op: 'hueForget' });
      if (op === 'blinkin') { blEmail = $('#bl-email').value.trim(); const r = await run({ op: 'blinkSignIn', email: $('#bl-email').value, password: $('#bl-pass').value }); if (r?.ok === false && !r.msg) toast('Blink said no.'); }
      if (op === 'blink2fa') await run({ op: 'blink2fa', code: $('#bl-code').value.trim() });
      if (op === 'blinkagain') await run({ op: 'blinkResend', method: t.dataset.method });
      if (op === 'blinkback') { await run({ op: 'blinkCancel' }); $('#bl-email')?.focus(); }
      if (op === 'blinkout' && confirm('Sign out of Blink? The cameras leave the Hub until you sign in again.')) await run({ op: 'blinkOut' });
      if (op === 'ringin') await run({ op: 'ringSignIn', email: $('#rg-email').value, password: $('#rg-pass').value });
      if (op === 'ring2fa') await run({ op: 'ring2fa', code: $('#rg-code').value.trim() });
      if (op === 'ringback') { await run({ op: 'ringCancel' }); $('#rg-email')?.focus(); }
      if (op === 'ringout' && confirm('Sign out of Ring? Its cameras and alarm leave the Hub until you sign in again. The alarm itself keeps working.')) await run({ op: 'ringOut' });
      if (op === 'reoadd') { const r = await run({ op: 'reoAdd', name: $('#ro-name').value, ip: $('#ro-ip').value, user: $('#ro-user').value, password: $('#ro-pass').value }); if (r?.ok) { cf.reoName = cf.reoIp = cf.reoUser = ''; paint(); } }
      if (op === 'reodel') { const x = v.reolink.hosts.find(y => y.id === t.dataset.id); if (x && confirm(`Remove ${x.name} from the Hub? Its password goes too. The camera itself isn't touched.`)) await run({ op: 'reoRemove', id: x.id }); }
      if (op === 'nestlink') await run({ op: 'nestLink', client: $('#ne-client').value, key: $('#ne-key').value, project: $('#ne-project').value });
      if (op === 'nestcode') await run({ op: 'nestCode', address: $('#ne-code').value });
      if (op === 'nestout' && confirm('Disconnect Nest? The cameras leave the Hub, and you would paste the three codes again to bring them back.')) await run({ op: 'nestOut' });
      if (op === 'tvkey') await run({ op: 'tvKey', id: t.dataset.id, key: box.querySelector(`[data-psk="${t.dataset.id}"]`).value });
      if (op === 'tvtest') await run({ op: 'tvTest', id: t.dataset.id });
      if (op === 'tvpair') { toast('Look at the TV and pick Allow.'); await run({ op: 'tvPair', id: t.dataset.id }); }
      if (op === 'tvadd') { const r = await run({ op: 'tvAdd', ...newTv, room: $('#tvnew-room').value }); if (!r) return; tvErr = r.ok ? '' : r.msg; if (r.ok) { tvsFound = tvsFound && tvsFound.filter(x => x.ip !== newTv.ip.trim()); newTv = { ...newTv, name: '', ip: '' }; } paint(); }
      if (op === 'tvfind') { t.textContent = 'Looking…'; const r = await api.invoke('homeSetup', { op: 'tvFind' }); tvsFound = r?.found || []; paint(); }
      if (op === 'tvpick') { const f = tvsFound[+t.dataset.i]; newTv = { ...newTv, brand: f.brand, name: f.name, ip: f.ip }; tvErr = ''; paint(); $('#tvnew-name')?.focus(); }
      if (op === 'tvdel') { const x = v.home.tvs.find(y => y.id === t.dataset.id); if (x && confirm(`Remove ${x.name} from the Hub? Its key goes too, so you would pair it again to bring it back.`)) await run({ op: 'tvRemove', id: x.id }); }
      if (op === 'coadd') { const r = await run({ op: 'consoleAdd', ...newCo, type: $('#conew-type').value, room: $('#conew-room').value }); if (!r) return; coErr = r.ok ? '' : r.msg; if (r.ok) { cosFound = cosFound && cosFound.filter(x => x.ip !== newCo.ip.trim()); newCo = { ...newCo, name: '', ip: '' }; } paint(); }
      if (op === 'cofind') { t.textContent = 'Looking…'; const r = await api.invoke('homeSetup', { op: 'consoleFind' }); cosFound = r?.found || []; paint(); }
      if (op === 'copick') { const f = cosFound[+t.dataset.i]; newCo = { ...newCo, type: f.type, name: f.name, ip: f.ip }; coErr = ''; paint(); $('#conew-name')?.focus(); }
      if (op === 'copair') { await run({ op: 'consolePair', id: t.dataset.id }); setTimeout(load, 4000); }
      if (op === 'coaddress') await run({ op: 'consoleAddress', id: t.dataset.id, address: $(`#address-${t.dataset.id}`).value });
      if (op === 'copin') { toast('Asking the console…'); await run({ op: 'consolePin', id: t.dataset.id, pin: $(`#pin-${t.dataset.id}`).value }); }
      if (op === 'counpair') { const x = v.consoles.find(y => y.id === t.dataset.id); if (x && (!x.paired || confirm(`Forget the pairing with ${x.name}?`))) await run({ op: 'consoleForget', id: x.id }); }
      if (op === 'codel') { const x = v.consoles.find(y => y.id === t.dataset.id); if (x && confirm(`Remove ${x.name} from the Hub?${x.paired && x.needsPairing ? ' Its pairing goes too, so you would pair it again to bring it back.' : ''}`)) await run({ op: 'consoleRemove', id: x.id }); }
    } finally { t.disabled = false; }
  });
  window.onHubSettings = () => load();
  setInterval(() => { if ($('#set-hub')?.classList.contains('on') && !box.contains(document.activeElement)) load(); }, 15e3);
})();
