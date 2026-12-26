'use strict';
// Which looks the Hub can wear: every skin burrow-ui has.
require('burrow-ui/burrow-ui.js'); // a page script, so it sets globalThis.BurrowUI
const LOOKS = Object.keys(globalThis.BurrowUI.SKINS), BACKS = Object.keys(globalThis.BurrowUI.BACKS); // BACKS: what lies behind Glass
// "clear" was a second Glass until 0.3.0
const lookOf = (id) => (LOOKS.includes(id) ? id : id === 'clear' ? 'glass' : 'classic');
// the thread's; '' is the look's own, and so are the last two, which only settings from before 0.12.0 have. The names are in settings/hub-settings.js
const COLOURS = ['', '#ff4fd8', '#ffb347', '#7dff6a', '#c78bff', '#ff7a90', '#3ef0ff', '#000000'];
const FRESH = { look: 'burrow', magnetic: false }; // only for a first start: anyone who already has settings keeps what they had
module.exports = { LOOKS, BACKS, COLOURS, FRESH, lookOf };
