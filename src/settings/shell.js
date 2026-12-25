// Helpers the settings screens share.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toast = (msg) => BurrowUI.message(msg);
const mark = (ok, words) => `<span class="bu-state" data-s="${ok === true ? 'ok' : ok === false ? 'bad' : ok || 'off'}">${words}</span>`;
// A section: a line that opens. Which ones are open outlives a repaint.
const openFolds = new Set(['updates']);
const fold = (id, name, small, body) => `<section class="bu-fold" id="f-${id}"><button class="bu-head" data-fold="${id}" aria-expanded="${openFolds.has(id)}"><span>${name}</span><small>${small}</small></button><div class="bu-body"><div><div class="in">${body}</div></div></div></section>`;
function openFold(head, open) { BurrowUI.fold(head, open); openFolds[head.getAttribute('aria-expanded') === 'true' ? 'add' : 'delete'](head.dataset.fold); }
document.addEventListener('click', (e) => { const h = e.target.closest('[data-fold]'); if (h) openFold(h); });
// Repaints a box. What has a thread stays the same element, so the thread can glide, and the focus goes back to where it was.
function fill(box, html) {
  const a = box.contains(document.activeElement) ? document.activeElement : null;
  const sel = a && a.localName + (a.id ? `#${CSS.escape(a.id)}` : [...a.attributes].filter(x => /^data-(?!v$)/.test(x.name)).map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join('')), n = a && [...box.querySelectorAll(sel)].indexOf(a);
  const t = document.createElement('template'); t.innerHTML = html;
  for (const nav of t.content.querySelectorAll('[data-bu-nav]')) { const old = document.getElementById(nav.id); if (old) { old.replaceChildren(...nav.childNodes); nav.replaceWith(old); } }
  box.replaceChildren(t.content);
  if (a) box.querySelectorAll(sel)[n]?.focus({ preventScroll: true });
}
// Asks first: "Remove Sam? What goes with it." Gives true for yes.
const ask = (text, yes) => new Promise((done) => {
  const d = document.createElement('dialog'), [title, ...rest] = text.split(/(?<=\?) /);
  d.className = 'bu-pop'; d.setAttribute('aria-label', title);
  d.innerHTML = `<form method="dialog"><h2 class="bu-title">${esc(title)}</h2>${rest.length ? `<p>${esc(rest.join(' '))}</p>` : ''}<div class="bu-acts"><button class="bu-btn" value="yes">${esc(yes)}</button><button class="bu-btn3" value="">Cancel</button></div></form>`;
  d.onclose = () => { d.remove(); done(d.returnValue === 'yes'); };
  document.body.append(d); d.showModal();
});
// The sentence at the top. hub-settings.js knows the screen, hub-gov.js the last check.
const known = {};
function say(more) {
  Object.assign(known, more); if (known.on === undefined || known.check === undefined) return;
  const n = known.check?.items.filter((x, i) => i && x.ok === true).length; // the first one is the Hub's own window, not a device
  $('#say').innerHTML = `The Hub is ${!known.on ? 'off' : known.shown ? 'showing on the TV' : 'hidden'}, and <a href="#f-check">${known.check ? `${n || 'no'} device${n === 1 ? '' : 's'} answered the last check` : 'no device has been checked yet'}</a>.`;
}
$('#say').addEventListener('click', (e) => { if (!e.target.closest('a')) return; e.preventDefault(); const h = $('[data-fold=check]'); if (h) { openFold(h, true); h.focus(); } });
