// Every camera brand as one list. Ids carry the brand (ring:…, reo:…, nest:…); a plain number is a Blink camera, as it
// was before there were other brands, so the rooms people picked keep working.
const blink = require('./blink'), ring = require('./ring'), reolink = require('./reolink'), nest = require('./nest');
const ALL = { Blink: blink, Ring: ring, Reolink: reolink, Nest: nest };
const of = (id) => ({ ring, reo: reolink, nest }[String(id).split(':')[0]] || blink);

function view() {
  const on = Object.entries(ALL).map(([name, m]) => ({ name, v: m.view() })).filter(x => x.v.signedIn), bad = on.find(x => x.v.ok === false);
  return { signedIn: on.length > 0, ok: !bad, error: bad ? bad.v.error : on.length ? null : Object.values(ALL).map(m => m.view().error).find(Boolean) || null,
    brands: on.map(x => x.name), armed: blink.view().armed, alarms: ring.view().alarms,
    cameras: on.flatMap(x => x.v.cameras.map(c => ({ ...c, brand: x.name }))), events: on.flatMap(x => x.v.events).sort((a, b) => b.at - a.at).slice(0, 30) };
}
module.exports = { view, snap: (id) => of(id).snap(String(id)), refresh: () => Promise.all(Object.values(ALL).map(m => m.refresh())), ALL };
