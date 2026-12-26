// Settings › Hub (approved Hub mock-up v4): the smart home screen on the TV above the desk. Turn it on, pick the
// screen, night dim, TV care, the household view, automations, people (colour, phone), calendars, and pair
// Hue, the cameras (Blink, Ring, Reolink, Nest), the TVs and the game consoles. Loads after shell.js. Saves straight away; there is no Save button here.
(() => {
  const box = $('#hub-set'); if (!box) return;
  let v = null, shows = null, places = null, found = null, calUrl = '', calName = '', calErr = '', calWho = 'both', calHelp = false, newName = '', busy = false, blEmail = '', newTv = { brand: 'sony', room: '', name: '', ip: '' }, tvErr = '', tvsFound = null, newCo = { type: 'ps5', room: '', name: '', ip: '' }, coErr = '', cosFound = null;
  const cf = { ringEmail: '', reoName: '', reoIp: '', reoUser: '', nestClient: '', nestProject: '' }; // the camera boxes, kept through repaints (never passwords)
  // The cyan and the black of before read as the look's own colour.
  const COLOURS = { '': 'Follow the look', '#ff4fd8': 'Pink', '#ffb347': 'Amber', '#7dff6a': 'Lime', '#c78bff': 'Violet', '#ff7a90': 'Rose' };
  const fld = (name, control, tag = 'label') => `<${tag} class="fld"><span>${name}</span>${control}</${tag}>`;
  const sel = (id, opts, cur, more = '') => `<select class="bu-field" id="${esc(id)}" ${more}>${opts.map(([k, t]) => `<option value="${esc(k)}" ${String(k) === String(cur) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const opt = (label, sub, control) => `<label class="bu-opt"><span>${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</span>${control}</label>`;
  const chk = (id, on, label, sub) => opt(label, sub, `<input type="checkbox" role="switch" class="bu-switch" id="${id}" ${on ? 'checked' : ''}>`);
  const alert = (msg) => (msg ? `<div role="alert">${mark(false, esc(msg))}</div>` : '');
  const camRooms = (list) => (list.length ? `<div>${list.map(c => opt(c.name, 'Which room is this camera in?', sel(`camroom-${c.id}`, [['', 'Pick a room'], ...rooms()], c.room || '', `data-cam="${esc(c.id)}"`))).join('')}</div>` : '');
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
    if (!v) return; const h = v.home, a = h.auto || {};
    BurrowUI.setSkin(h.look); const back = BurrowUI.setGlass(h.glassBack, h.glassClear); BurrowUI.set({ magnetic: h.magnetic !== false, colour: h.colour, calm: !!h.calm });
    const n = (x, one, many = one + 's') => (x ? `${x} ${x === 1 ? one : many}` : 'none yet'), colour = BurrowUI.readColour(h.colour || '');
    const answers = (x) => fld('Status', mark(x.ip ? x.ok : null, !x.ip ? 'no address yet' : x.ok === true ? 'answers' : x.ok === false ? 'not answering' : 'checking…'), 'div');
    const people = h.people.map((p, i) => { const w = v.presence?.[p.id]; return `<div class="item hp" data-i="${i}"><h3>${esc(p.name)}</h3><div class="flds">
        ${fld('Name', `<input class="bu-field" data-f="name" value="${esc(p.name)}" maxlength="24">`)}${fld('Colour', `<input class="bu-field" data-f="color" type="color" value="${esc(p.color)}">`)}
        ${fld('Phone address', `<input class="bu-field" data-f="ip" value="${esc(p.ip || '')}" placeholder="192.168.1.50">`)}${fld('Status', mark(w?.tracked && w.home ? true : 'off', w?.tracked ? (w.home ? 'home' : w.home === false ? 'out' : 'checking…') : 'not tracked'), 'div')}</div>
        ${i ? `<div class="bu-acts"><button class="bu-btn3" data-h="persondel" data-id="${esc(p.id)}">Remove ${esc(p.name)}</button></div>` : ''}</div>`; }).join('');
    const whose = [['both', h.people.length === 2 ? 'Both of you' : 'Everyone (shared)'], ...h.people.map(p => [p.id, p.name])];
    if (!whose.some(([k]) => k === calWho)) calWho = 'both';
    const cals = v.calendars.map(c => `<div class="item hc" data-id="${esc(c.id)}"><div class="flds">
        ${fld('Name', `<input class="bu-field" data-c="name" value="${esc(c.name)}" maxlength="40">`)}${fld('Whose is it?', sel(`calwho-${c.id}`, whose, c.who, 'data-c="who"'))}<div class="bu-acts"><button class="bu-btn3" data-h="caldel" data-id="${esc(c.id)}" aria-label="Remove ${esc(c.name)}">Remove</button></div></div>
        ${c.error ? mark(false, esc(c.error)) : ''}</div>`).join('');
    const brands = Object.entries(BRANDS).map(([k, b]) => [k, b.name]);
    const tvs = h.tvs.map((t) => { const s = v.tvs.find(x => x.id === t.id) || {}, brand = BRANDS[t.brand] ? t.brand : 'sony', B = BRANDS[brand], ready = brand === 'roku' ? s.ok : s.keySet, id = esc(t.id);
      return `<div class="item ht" data-id="${id}"><h3>${esc(t.name)}</h3><div class="flds">
        ${fld('Name', `<input class="bu-field" data-f="name" value="${esc(t.name)}" maxlength="30">`)}${fld('Room', sel(`tvroom-${t.id}`, rooms(), t.room, 'data-f="room"'))}
        ${fld('Brand', sel(`tvbrand-${t.id}`, brands, brand, 'data-f="brand"'))}${fld('Address', `<input class="bu-field" data-f="ip" value="${esc(t.ip || '')}" placeholder="192.168.1.60">`)}
        ${fld('Jellyfin', `<input class="bu-field" data-f="jfDevice" value="${esc(t.jfDevice || '')}" placeholder="device name (optional)">`)}
        ${brand === 'sony' ? fld('Pre-shared key', `<input class="bu-field" type="password" data-psk="${id}" placeholder="${s.keySet ? 'Set. Type a new one to change it' : 'The key you typed on the TV'}">`) : ''}${answers({ ip: t.ip, ok: s.ok })}</div>
        ${s.error ? `<p class="bu-quiet">${esc(s.error)}</p>` : ''}${t.ip && !ready ? `<p class="bu-quiet">${B.help}</p>` : ''}
        <div class="bu-acts">${brand === 'sony' ? `<button class="bu-btn2" data-h="tvkey" data-id="${id}">Save key</button>` : ''}${B.pairs ? `<button class="bu-btn2" data-h="tvpair" data-id="${id}" ${t.ip ? '' : 'disabled'}>${s.keySet ? 'Pair again' : 'Pair'}</button>` : ''}<button class="bu-btn2" data-h="tvtest" data-id="${id}" ${t.ip ? '' : 'disabled'}>Test</button><button class="bu-btn3" data-h="tvdel" data-id="${id}">Remove</button></div></div>`; }).join('');
    const addTv = h.tvs.length < v.maxTvs ? `<h3>Add a TV</h3><div class="flds">
          ${fld('Brand', sel('tvnew-brand', brands, newTv.brand, 'data-new="brand"'))}${fld('Room', sel('tvnew-room', rooms(), newTv.room, 'data-new="room"'))}
          ${fld('Name', `<input class="bu-field" id="tvnew-name" data-new="name" value="${esc(newTv.name)}" maxlength="30" placeholder="Living room TV">`)}${fld('Address', `<input class="bu-field" id="tvnew-ip" data-new="ip" value="${esc(newTv.ip)}" placeholder="192.168.1.60">`)}</div>
        <p class="bu-quiet">${BRANDS[newTv.brand].help}</p>${alert(tvErr)}
        <div class="bu-acts"><button class="bu-btn2" data-h="tvadd">Add TV</button><button class="bu-btn2" data-h="tvfind">Find TVs</button></div>
        ${tvsFound ? (tvsFound.length ? `<div class="bu-acts">${tvsFound.map((t, i) => `<button class="bu-btn3" data-h="tvpick" data-i="${i}">${esc([t.name || BRANDS[t.brand].name, BRANDS[t.brand].name, t.ip].join(', '))}</button>`).join('')}</div>` : '<p class="bu-quiet">No new TVs answered. Turn the TV on, check it\'s on the same network as this PC, and try again. Its address is also in its own network settings.</p>') : ''}` : `<p class="bu-quiet">The Hub has room for ${v.maxTvs} TVs.</p>`;
    const cons = v.consoles.map((c) => { const pr = c.pairing || {}, id = esc(c.id), field = (k, label, hold, extra = '') => `<div class="flds add">${fld(label, `<input class="bu-field" id="${k}-${id}" autocomplete="off" placeholder="${hold}" ${extra}>`)}<button class="bu-btn2" data-h="co${k}" data-id="${id}">${k === 'pin' ? 'Pair' : 'Next'}</button></div>`;
      return `<div class="item hg" data-id="${id}"><h3>${esc(c.name)}</h3><div class="flds">
        ${fld('Name', `<input class="bu-field" data-f="name" value="${esc(c.name)}" maxlength="30">`)}${fld('Room', sel(`coroom-${c.id}`, rooms(), c.room, 'data-f="room"'))}
        ${fld('Console', mark(c.ip ? c.ok : null, `${esc(c.typeName)}, ${POWER[c.power]}${c.needsPairing ? (c.paired ? ', paired' : ', not paired') : ''}`), 'div')}${fld('Address', `<input class="bu-field" data-f="ip" value="${esc(c.ip || '')}" placeholder="192.168.1.70">`)}</div>
        ${c.needsPairing && !c.paired ? `<p class="bu-quiet">${pr.step === 'failed' ? `${esc(pr.msg)} ` : ''}${PAIR[c.type][pr.step] || PAIR[c.type].start}</p>` : c.type === 'xbox' && c.locked ? '<p class="bu-quiet">The Hub can turn it on but not off yet. On the Xbox: Settings › Devices & connections › Remote features › Xbox app preferences, and pick "Allow connections from any device".</p>' : ''}
        ${pr.step === 'address' ? field('address', 'Address you ended on', 'https://remoteplay.dl.playstation.net/…') : pr.step === 'pin' ? field('pin', '8-digit code', '12345678', 'inputmode="numeric" maxlength="9"') : ''}
        <div class="bu-acts">${!c.needsPairing ? '' : c.paired || pr.step === 'pin' || pr.step === 'address' ? `<button class="bu-btn3" data-h="counpair" data-id="${id}">${c.paired ? 'Forget pairing' : 'Start over'}</button>` : pr.step === 'app' ? '' : `<button class="bu-btn2" data-h="copair" data-id="${id}" ${c.ip ? '' : 'disabled'}>Pair</button>`}<button class="bu-btn3" data-h="codel" data-id="${id}">Remove</button></div></div>`; }).join('');
    const addCo = v.consoles.length < v.maxConsoles ? `<h3>Add a console</h3><div class="flds">
          ${fld('Console', sel('conew-type', Object.entries(CONSOLES).map(([k, x]) => [k, x.name]), newCo.type, 'data-newco="type"'))}${fld('Room', sel('conew-room', rooms(), newCo.room, 'data-newco="room"'))}
          ${fld('Name', `<input class="bu-field" id="conew-name" data-newco="name" value="${esc(newCo.name)}" maxlength="30" placeholder="${CONSOLES[newCo.type].name.split(' or')[0]}">`)}${fld('Address', `<input class="bu-field" id="conew-ip" data-newco="ip" value="${esc(newCo.ip)}" placeholder="192.168.1.70">`)}</div>
        <p class="bu-quiet">${CONSOLES[newCo.type].help}</p>${alert(coErr)}
        <div class="bu-acts"><button class="bu-btn2" data-h="coadd">Add console</button><button class="bu-btn2" data-h="cofind">Find consoles</button></div>
        ${cosFound ? (cosFound.length ? `<div class="bu-acts">${cosFound.map((c, i) => `<button class="bu-btn3" data-h="copick" data-i="${i}">${esc([c.name, CONSOLES[c.type].name, c.ip].join(', '))}</button>`).join('')}</div>` : '<p class="bu-quiet">No new consoles answered. Turn the console on, check it\'s on the same network as this PC, and try again. A Switch never answers: type its address.</p>') : ''}` : `<p class="bu-quiet">The Hub has room for ${v.maxConsoles} consoles.</p>`;
    const b = v.blink || {}, rg = v.ring, ro = v.reolink, ne = v.nest, cams = (x) => n(x.cameras.length, 'camera').replace('none yet', 'no cameras');
    const signIn = (id, email, go) => `<div class="flds">${fld('Email', `<input class="bu-field" id="${id}-email" type="email" autocomplete="off" ${email}>`)}${fld('Password', `<input class="bu-field" id="${id}-pass" type="password" autocomplete="off">`)}</div><div class="bu-acts"><button class="bu-btn2" data-h="${go}">Sign in</button></div>`;
    const code = (id, from, go) => `<div class="flds add">${fld(`Code from ${from}`, `<input class="bu-field" id="${id}-code" inputmode="numeric" autocomplete="one-time-code" maxlength="8">`)}<button class="bu-btn2" data-h="${go}">Verify</button></div>`;
    say({ on: h.enabled, shown: !!shows?.shown });
    fill(box, `
      ${fold('look', 'Look', 'this window and the TV screen', `<div class="looks" role="radiogroup" aria-label="Look">${Object.entries(BurrowUI.SKINS).map(([k, name]) => `<label class="bu-check"><input type="radio" name="hub-look" value="${k}" ${k === h.look ? 'checked' : ''}><span>${esc(name)}</span></label>`).join('')}</div>
        ${h.look === 'glass' ? `<div><div class="bu-opt"><span>Behind the glass<small>${BurrowUI.BACKS[back]}</small></span><span class="bu-swatches" role="group" aria-label="Behind the glass">${Object.entries(BurrowUI.BACKS).map(([k, name]) => `<button type="button" data-bu-glass="${k}" title="${name}" aria-label="${name}" aria-pressed="${k === back}"></button>`).join('')}</span></div>
        ${chk('hub-clear', h.glassClear, 'Clear glass', 'A lighter tint, so more of the colour shows')}</div>` : ''}
        <div><div class="bu-opt"><span>The thread's colour<small>The line that marks where you are</small></span><span class="bu-swatches">${Object.entries(COLOURS).map(([k, name]) => `<button type="button" data-colour="${k}" aria-label="${name}" aria-pressed="${k === colour}" ${k ? `style="background:${k}"` : ''}></button>`).join('')}</span></div>
        ${chk('hub-calm', h.calm, 'No movement', 'Everything jumps straight to where it ends up')}
        ${chk('hub-magnetic', h.magnetic !== false, 'Magnetic pull', 'In this window, buttons lean toward the pointer a little')}</div>`)}
      ${fold('tv', 'Hub on the TV', h.enabled ? (shows?.shown ? 'showing' : 'hidden') : 'off', `<p class="bu-quiet">A full-screen Burrow Hub window on the TV above your desk. It stays under your other windows and still takes clicks, and comes straight back after Win+D.</p>
        <div>${chk('hub-on', h.enabled, 'Show the Hub', 'Tray menu › Hide the Hub tucks it away for a while')}
        ${opt('Show it on', '', sel('hub-disp', (shows?.list || []).map(d => [d.id, `${d.name}, ${d.size}`]), h.display || shows?.current))}
        ${opt('Night dim', '', `<input class="bu-field" id="hub-night" type="time" value="${esc(h.nightAt || '00:30')}">`)}
        ${opt('Who sees what', '', sel('hub-view', [['household', 'Household view (server details on tap)'], ['everything', 'Everything']], h.view))}
        ${opt('Temperature', '', sel('hub-units', [['f', '°F'], ['c', '°C']], h.weather?.units))}
        ${chk('hub-care', h.care !== false, 'TV care', 'Shift a few pixels every 10 minutes, dim when nobody is home')}</div>
        <h3>Automations</h3>
        <div>${chk('au-patioSun', a.patioSun !== false, 'Patio light follows the sun', 'On at sunset, off with Bedtime')}
        ${chk('au-lightsFollow', a.lightsFollow !== false, 'Lights follow the movie', 'After dark: 15% while a TV plays Jellyfin, 40% on pause')}
        ${chk('au-leftOn', a.leftOn !== false, 'Anything left on at 1 AM?', 'Your buddy asks, with a Bedtime button')}
        ${chk('au-ps4Nudge', a.ps4Nudge !== false, 'Game bedtime nudge', 'After 11 PM when a PlayStation game has run over an hour today')}
        ${chk('au-welcome', a.welcome !== false, 'Welcome home recap', 'When someone gets home after 45 minutes or more out')}</div>`)}
      ${fold('people', 'People', `${n(h.people.length, 'person', 'people').replace('none yet', 'nobody yet')}, up to ${v.maxPeople}`, `<p class="bu-quiet">Colours on the calendar, and who's home from your phones. Phone address: give each phone a fixed address on the router (DHCP reservation), then type it here.</p>
        <div class="its">${people}</div>${h.people.length < v.maxPeople ? `<h3>Add a person</h3><div class="flds add">${fld('Their name', `<input class="bu-field" id="person-new" value="${esc(newName)}" maxlength="24">`)}<button class="bu-btn2" data-h="personadd">Add</button></div>` : `<p class="bu-quiet">The Hub has room for ${v.maxPeople} people.</p>`}
        <div class="bu-acts"><button class="bu-btn2" data-h="scan">Find phones on the Wi-Fi</button></div>
        ${found ? (found.length ? `<div class="bu-rows two">${found.map(d => `<div class="bu-row"><div><b>${esc(d.ip)}</b><small>${esc(d.mac)}</small></div></div>`).join('')}</div>` : '<p class="bu-quiet">Nothing found</p>') : ''}`)}
      ${fold('cals', 'Calendars', `${n(v.calendars.length, 'calendar')}, up to ${v.maxCalendars}`, `<p class="bu-quiet">Google, iCloud, Outlook and Proton, read-only.</p>
        ${cals ? `<div class="its">${cals}</div>` : '<p class="bu-quiet">No calendars yet. Paste a link below.</p>'}
        <h3>Add a calendar</h3><div class="flds">
          ${fld('Calendar link', `<input class="bu-field" id="cal-url" type="password" autocomplete="off" value="${esc(calUrl)}" placeholder="Starts with https:// or webcal://">`)}
          ${fld('Whose is it?', sel('cal-who', whose, calWho))}
          ${fld('Name. Optional, empty uses the calendar\'s own name', `<input class="bu-field" id="cal-name" value="${esc(calName)}" maxlength="40">`)}</div>${alert(calErr)}
        <div class="bu-acts"><button class="bu-btn2" data-h="caladd">Add calendar</button><button class="bu-btn3" data-h="calhelp" aria-expanded="${calHelp}">Where do I find the link?</button></div>
        ${calHelp ? `<p><b>Google</b>: on a computer, open Google Calendar › Settings › click the calendar › Integrate calendar. Copy <b>Secret address in iCal format</b>.</p>
          <p><b>iCloud</b>: open Calendar on your iPhone › Calendars › the (i) beside the calendar. Turn on <b>Public Calendar</b>, then Share Link › Copy.</p>
          <p><b>Outlook</b>: on outlook.com, open Calendar › Settings › Shared calendars › <b>Publish a calendar</b>. Pick "Can view all details", publish, and copy the ICS link.</p>
          <p><b>Proton</b>: on calendar.proton.me, open Settings › Calendars › the calendar › <b>Share with anyone</b> › Create link. Proton may ask for a paid plan.</p>
          <p class="bu-quiet">Anyone who has the link can read that calendar, so don't post it anywhere. The Hub keeps it encrypted on this PC and never changes your calendar.</p>` : ''}`)}
      ${fold('weather', 'Weather', esc(h.weather?.place?.name || 'no town yet'), `<p class="bu-quiet">Open-Meteo and the National Weather Service, no account.</p>
        <div class="flds add">${fld('Town', `<input class="bu-field" id="hub-place" placeholder="${esc(h.weather?.place?.name || 'Type your town')}">`)}<button class="bu-btn2" data-h="place">Find</button></div>
        ${places ? (places.length ? `<div class="bu-acts">${places.map((p, i) => `<button class="bu-btn3" data-h="pick" data-i="${i}">${esc(p.name)}</button>`).join('')}</div>` : '<p class="bu-quiet">No town by that name.</p>') : ''}
        ${h.weather?.place ? mark(v.weather?.ok, `${esc(h.weather.place.name)}${v.weather?.error ? `, ${esc(v.weather.error)}` : ''}`) : ''}`)}
      ${fold('hue', 'Hue', v.hue.paired ? (v.hue.ok ? `paired, ${n(v.hue.lights.length, 'light').replace('none yet', 'no lights')}` : esc(v.hue.error || 'not answering')) : 'not paired', v.hue.paired ? `<div class="bu-rows two">${v.hue.lights.map(l => `<div class="bu-row"><div><b>${esc(l.name)}</b><small>${esc(l.room || 'no room in the Hue app')}</small></div></div>`).join('')}</div><div class="bu-acts"><button class="bu-btn3" data-h="hueforget">Forget the bridge</button></div>`
          : `<p class="bu-quiet">Press the round button on top of the bridge, then press Pair within 30 seconds. Rooms come from the Hue app.</p><div class="flds add">${fld('Bridge address', `<input class="bu-field" id="hue-ip" value="${esc(h.hue?.ip || '')}" placeholder="192.168.1.40">`)}<button class="bu-btn2" data-h="huefind">Find</button><button class="bu-btn2" data-h="huepair">Pair</button></div>`)}
      ${fold('blink', 'Blink', b.signedIn ? `signed in, ${cams(b)}` : b.need2fa ? 'waiting for the code' : 'not signed in', `${b.error ? mark(false, esc(b.error)) : ''}${b.signedIn ? `${camRooms(b.cameras)}<div class="bu-acts"><button class="bu-btn3" data-h="blinkout">Sign out</button></div>`
          : b.need2fa ? `<p>${b.code?.how && b.code.how !== 'push' ? `Your code comes by <b>${esc(HOW[b.code.how])}</b>${b.code.to ? ` to ${esc(b.code.to)}` : ''}.` : 'Pick how Blink should send your code.'}</p>${code('bl', 'Blink', 'blink2fa')}
             <div class="bu-acts">${b.code?.how && !['push', 'totp'].includes(b.code.how) ? '<button class="bu-btn3" data-h="blinkagain">Send the code again</button>' : ''}${(b.code?.methods || []).filter(m => m !== b.code.how && m !== 'push').map(m => `<button class="bu-btn3" data-h="blinkagain" data-method="${esc(m)}">Use ${esc(HOW[m])} instead</button>`).join('')}<button class="bu-btn3" data-h="blinkback">Use a different account</button></div>
             <p class="bu-quiet">Nothing after a minute? Check spam, and check the Blink app for which phone number and email the account has.</p>`
          : `${signIn('bl', `value="${esc(blEmail)}"`, 'blinkin')}
             <p class="bu-quiet">The password is only sent to Blink and never saved; Burrow Hub keeps the sign-in token, encrypted. Blink has no official way in, so Amazon can break this.</p>`}`)}
      ${fold('ring', 'Ring', rg.signedIn ? `signed in, ${cams(rg)}` : rg.need2fa ? 'waiting for the code' : 'not signed in', `${rg.error ? mark(false, esc(rg.error)) : ''}${rg.signedIn ? `${camRooms(rg.cameras)}${rg.alarms.map(a => mark(a.online, `<span>${a.kind === 'alarm' ? 'Alarm' : 'Mode'} at ${esc(a.name)}: <b>${esc(a.online ? a.sounding || { off: 'Off', home: 'Home', away: 'Away' }[a.mode] || 'not known' : 'not answering')}</b></span>`)).join('')}
            ${rg.alarms.length ? '<p class="bu-quiet">Changing the alarm asks for a PIN on phones and is off for the TV screen. Change that under Who can do what. Bedtime and Leaving never touch it.</p>' : ''}<div class="bu-acts"><button class="bu-btn3" data-h="ringout">Sign out</button></div>`
          : rg.need2fa ? `<p>Your code comes from <b>${esc(rg.how)}</b>.</p>${code('rg', 'Ring', 'ring2fa')}<div class="bu-acts"><button class="bu-btn3" data-h="ringback">Start over</button></div>`
          : `${signIn('rg', `data-cf="ringEmail" value="${esc(cf.ringEmail)}"`, 'ringin')}
             <p class="bu-quiet">Cameras, doorbells and the Ring alarm. The password is only sent to Ring and never saved; Burrow Hub keeps the sign-in token, encrypted. Ring has no official way in, so Ring can break this.</p>`}`)}
      ${fold('reolink', 'Reolink', ro.hosts.length ? cams(ro) : 'none yet', `${ro.hosts.length ? `<div class="bu-rows">${ro.hosts.map(x => `<div class="bu-row">${mark(x.ok, '')}<div><b>${esc(x.name)}</b><small>${esc([x.model, x.ip, x.error].filter(Boolean).join(', '))}</small></div><button class="bu-btn3" data-h="reodel" data-id="${esc(x.id)}" aria-label="Remove ${esc(x.name)}">Remove</button></div>`).join('')}</div>` : ''}${camRooms(ro.cameras)}
        ${ro.hosts.length < v.maxReolink ? `<h3>Add a camera</h3><div class="flds">${fld('Name', `<input class="bu-field" data-cf="reoName" id="ro-name" maxlength="30" value="${esc(cf.reoName)}" placeholder="Driveway">`)}${fld('Address', `<input class="bu-field" data-cf="reoIp" id="ro-ip" value="${esc(cf.reoIp)}" placeholder="192.168.1.70">`)}${fld('User name', `<input class="bu-field" data-cf="reoUser" id="ro-user" autocomplete="off" value="${esc(cf.reoUser)}">`)}${fld('Password', '<input class="bu-field" id="ro-pass" type="password" autocomplete="off">')}</div>
        <p class="bu-quiet">A camera, a recorder or a Home Hub. Use the user name and password you made for it in the Reolink app. Newer ones also need HTTPS turned on there: the camera's Settings › Network › Advanced › Port Settings. Give it a fixed address on the router. Cameras that run on a battery only work through a Home Hub or recorder. Nothing leaves your network.</p><div class="bu-acts"><button class="bu-btn2" data-h="reoadd">Add</button></div>` : `<p class="bu-quiet">The Hub has room for ${v.maxReolink} of these.</p>`}`)}
      ${fold('nest', 'Google Nest', ne.signedIn ? `connected, ${cams(ne)}` : 'not connected', `${ne.error ? mark(false, esc(ne.error)) : ''}${ne.signedIn ? `${camRooms(ne.cameras)}<p class="bu-quiet">Tap a Nest camera on the Hub to get a picture. Google doesn't let other apps arm these cameras, and the Hub doesn't show their motion.</p><div class="bu-acts"><button class="bu-btn3" data-h="nestout">Disconnect</button></div>`
          : `<p>Google makes every household set this up itself. It takes about 20 minutes and a <b>US$5</b> payment to Google, once. Use the Google account your cameras are on.</p>
          <ol class="steps"><li>Open <a href="https://console.nest.google.com/device-access" target="_blank" rel="noreferrer">Google Device Access</a>, accept the terms and pay the fee. Leave that page open.</li>
          <li>Open <a href="https://console.cloud.google.com/apis/library/smartdevicemanagement.googleapis.com" target="_blank" rel="noreferrer">Google Cloud</a>, make a project and press Enable for the Smart Device Management API. Then open <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">Google Auth Platform</a>, fill in the app name and your email, pick External, and press <b>Publish app</b> under Audience. Without that, Google signs the Hub out every 7 days.</li>
          <li>There, under Clients, make a client of the type <b>Web application</b>. Under Authorized redirect URIs add <b>https://www.google.com</b>. Copy its client ID and secret into the boxes below.</li>
          <li>Back on Device Access, make a project with that client ID. Events can stay off. Copy its project ID below.</li>
          <li>Press Open Google's page and allow your cameras. A warning that the app isn't verified is normal: it's your own app. You end up on the Google home page: copy the whole address from the address bar and paste it in the last box.</li></ol>
          <div class="flds">${fld('Client ID', `<input class="bu-field" data-cf="nestClient" id="ne-client" autocomplete="off" value="${esc(cf.nestClient || ne.client)}">`)}${fld('Client secret', `<input class="bu-field" id="ne-key" type="password" autocomplete="off" placeholder="${ne.keySet ? 'saved' : ''}">`)}${fld('Project ID', `<input class="bu-field" data-cf="nestProject" id="ne-project" autocomplete="off" value="${esc(cf.nestProject || ne.project)}">`)}</div>
          <div class="bu-acts"><button class="bu-btn2" data-h="nestlink">Open Google's page</button></div>
          ${ne.keySet ? `<div class="flds add">${fld('Address you ended on', '<input class="bu-field" id="ne-code" autocomplete="off" placeholder="https://www.google.com/?code=…">')}<button class="bu-btn2" data-h="nestcode">Connect</button></div>` : ''}`}`)}
      ${fold('tvs', 'TVs', `${n(h.tvs.length, 'TV')}, up to ${v.maxTvs}`, `<p class="bu-quiet">Sony, Samsung, LG and Roku. Give each TV a fixed address on the router, so the Hub keeps finding it.</p>${tvs ? `<div class="its">${tvs}</div>` : '<p class="bu-quiet">No TVs yet. Add one below.</p>'}${addTv}`)}
      ${fold('consoles', 'Game consoles', `${n(v.consoles.length, 'console')}, up to ${v.maxConsoles}`, `<p class="bu-quiet">PlayStation, Xbox and Switch. Give each console a fixed address on the router, so the Hub keeps finding it.</p>${cons ? `<div class="its">${cons}</div>` : '<p class="bu-quiet">No consoles yet. Add one below.</p>'}${addCo}`)}`);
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
    if (t.name === 'hub-look') return save({ look: t.value });
    if (id === 'hub-units') return save({ weather: { units: t.value } });
    if (id === 'hub-care') return save({ care: t.checked });
    if (id === 'hub-clear') return save({ glassClear: t.checked });
    if (id === 'hub-calm') return save({ calm: t.checked });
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
    const g = e.target.closest('[data-bu-glass]'); if (g && g !== document.documentElement) return save({ glassBack: g.dataset.buGlass });
    const c = e.target.closest('[data-colour]'); if (c) return save({ colour: c.dataset.colour });
    const t = e.target.closest('[data-h]'); if (!t || t.ariaDisabled) return; const op = t.dataset.h; t.ariaDisabled = 'true'; // not disabled, so it keeps the focus
    try {
      if (op === 'personadd') { const r = await run({ op: 'personAdd', name: newName }); if (r?.ok) { newName = ''; paint(); } $('#person-new')?.focus(); }
      if (op === 'persondel') { const p = v.home.people.find(x => x.id === t.dataset.id), own = v.calendars.filter(c => c.who === t.dataset.id).length;
        if (p && await ask(`Remove ${p.name}?${own ? ` ${own === 1 ? 'Their calendar goes' : `Their ${own} calendars go`} from the Hub too.` : ''} Shared calendars, chores and list items stay.`, 'Remove')) await run({ op: 'personRemove', id: p.id }); }
      if (op === 'caladd') { const r = await run({ op: 'calAdd', url: calUrl, who: calWho, name: calName }); if (!r) return; calErr = r.ok ? '' : r.msg; if (r.ok) calUrl = calName = ''; paint(); if (calErr) $('#cal-url')?.focus(); }
      if (op === 'caldel') { const c = v.calendars.find(x => x.id === t.dataset.id); if (c && await ask(`Remove ${c.name} from the Hub? The calendar itself isn't touched.`, 'Remove')) await run({ op: 'calRemove', id: c.id }); }
      if (op === 'calhelp') { calHelp = !calHelp; paint(); }
      if (op === 'scan') { const r = await api.invoke('homeSetup', { op: 'presenceScan' }); found = r.devices || []; paint(); }
      if (op === 'place') { const r = await api.invoke('homeSetup', { op: 'place', q: $('#hub-place').value.trim() }); if (r.msg) toast(r.msg); places = r.places || null; paint(); }
      if (op === 'pick') { const r = await run({ op: 'place', pick: +t.dataset.i }); if (r?.ok) places = null; paint(); }
      if (op === 'huefind') { const r = await api.invoke('homeSetup', { op: 'hueFind' }); const ip = r.bridges?.[0]?.ip; if (ip) $('#hue-ip').value = ip; else toast('No bridge found. Check the Hue app for its address.'); }
      if (op === 'huepair') await run({ op: 'huePair', ip: $('#hue-ip').value.trim() });
      if (op === 'hueforget' && await ask('Forget the Hue bridge? You would press its button again to pair.', 'Forget')) await run({ op: 'hueForget' });
      if (op === 'blinkin') { blEmail = $('#bl-email').value.trim(); const r = await run({ op: 'blinkSignIn', email: $('#bl-email').value, password: $('#bl-pass').value }); if (r?.ok === false && !r.msg) toast('Blink said no.'); }
      if (op === 'blink2fa') await run({ op: 'blink2fa', code: $('#bl-code').value.trim() });
      if (op === 'blinkagain') await run({ op: 'blinkResend', method: t.dataset.method });
      if (op === 'blinkback') { await run({ op: 'blinkCancel' }); $('#bl-email')?.focus(); }
      if (op === 'blinkout' && await ask('Sign out of Blink? The cameras leave the Hub until you sign in again.', 'Sign out')) await run({ op: 'blinkOut' });
      if (op === 'ringin') await run({ op: 'ringSignIn', email: $('#rg-email').value, password: $('#rg-pass').value });
      if (op === 'ring2fa') await run({ op: 'ring2fa', code: $('#rg-code').value.trim() });
      if (op === 'ringback') { await run({ op: 'ringCancel' }); $('#rg-email')?.focus(); }
      if (op === 'ringout' && await ask('Sign out of Ring? Its cameras and alarm leave the Hub until you sign in again. The alarm itself keeps working.', 'Sign out')) await run({ op: 'ringOut' });
      if (op === 'reoadd') { const r = await run({ op: 'reoAdd', name: $('#ro-name').value, ip: $('#ro-ip').value, user: $('#ro-user').value, password: $('#ro-pass').value }); if (r?.ok) { cf.reoName = cf.reoIp = cf.reoUser = ''; paint(); } }
      if (op === 'reodel') { const x = v.reolink.hosts.find(y => y.id === t.dataset.id); if (x && await ask(`Remove ${x.name} from the Hub? Its password goes too. The camera itself isn't touched.`, 'Remove')) await run({ op: 'reoRemove', id: x.id }); }
      if (op === 'nestlink') await run({ op: 'nestLink', client: $('#ne-client').value, key: $('#ne-key').value, project: $('#ne-project').value });
      if (op === 'nestcode') await run({ op: 'nestCode', address: $('#ne-code').value });
      if (op === 'nestout' && await ask('Disconnect Nest? The cameras leave the Hub, and you would paste the three codes again to bring them back.', 'Disconnect')) await run({ op: 'nestOut' });
      if (op === 'tvkey') await run({ op: 'tvKey', id: t.dataset.id, key: box.querySelector(`[data-psk="${t.dataset.id}"]`).value });
      if (op === 'tvtest') await run({ op: 'tvTest', id: t.dataset.id });
      if (op === 'tvpair') { toast('Look at the TV and pick Allow.'); await run({ op: 'tvPair', id: t.dataset.id }); }
      if (op === 'tvadd') { const r = await run({ op: 'tvAdd', ...newTv, room: $('#tvnew-room').value }); if (!r) return; tvErr = r.ok ? '' : r.msg; if (r.ok) { tvsFound = tvsFound && tvsFound.filter(x => x.ip !== newTv.ip.trim()); newTv = { ...newTv, name: '', ip: '' }; } paint(); }
      if (op === 'tvfind') { t.textContent = 'Looking…'; const r = await api.invoke('homeSetup', { op: 'tvFind' }); tvsFound = r?.found || []; paint(); }
      if (op === 'tvpick') { const f = tvsFound[+t.dataset.i]; newTv = { ...newTv, brand: f.brand, name: f.name, ip: f.ip }; tvErr = ''; paint(); $('#tvnew-name')?.focus(); }
      if (op === 'tvdel') { const x = v.home.tvs.find(y => y.id === t.dataset.id); if (x && await ask(`Remove ${x.name} from the Hub? Its key goes too, so you would pair it again to bring it back.`, 'Remove')) await run({ op: 'tvRemove', id: x.id }); }
      if (op === 'coadd') { const r = await run({ op: 'consoleAdd', ...newCo, type: $('#conew-type').value, room: $('#conew-room').value }); if (!r) return; coErr = r.ok ? '' : r.msg; if (r.ok) { cosFound = cosFound && cosFound.filter(x => x.ip !== newCo.ip.trim()); newCo = { ...newCo, name: '', ip: '' }; } paint(); }
      if (op === 'cofind') { t.textContent = 'Looking…'; const r = await api.invoke('homeSetup', { op: 'consoleFind' }); cosFound = r?.found || []; paint(); }
      if (op === 'copick') { const f = cosFound[+t.dataset.i]; newCo = { ...newCo, type: f.type, name: f.name, ip: f.ip }; coErr = ''; paint(); $('#conew-name')?.focus(); }
      if (op === 'copair') { await run({ op: 'consolePair', id: t.dataset.id }); setTimeout(load, 4000); }
      if (op === 'coaddress') await run({ op: 'consoleAddress', id: t.dataset.id, address: $(`#address-${t.dataset.id}`).value });
      if (op === 'copin') { toast('Asking the console…'); await run({ op: 'consolePin', id: t.dataset.id, pin: $(`#pin-${t.dataset.id}`).value }); }
      if (op === 'counpair') { const x = v.consoles.find(y => y.id === t.dataset.id); if (x && (!x.paired || await ask(`Forget the pairing with ${x.name}?`, 'Forget'))) await run({ op: 'consoleForget', id: x.id }); }
      if (op === 'codel') { const x = v.consoles.find(y => y.id === t.dataset.id); if (x && await ask(`Remove ${x.name} from the Hub?${x.paired && x.needsPairing ? ' Its pairing goes too, so you would pair it again to bring it back.' : ''}`, 'Remove')) await run({ op: 'consoleRemove', id: x.id }); }
    } finally { t.ariaDisabled = null; }
  });
  window.onHubSettings = () => load();
  // never while something is typed in a box and not saved yet
  setInterval(() => { if ($('#set-hub')?.classList.contains('on') && !box.contains(document.activeElement) && ![...box.querySelectorAll('input')].some(x => x.value !== x.defaultValue)) load(); }, 15e3);
})();
