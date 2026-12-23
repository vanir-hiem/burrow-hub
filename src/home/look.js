'use strict';
// Which looks the Hub can wear: every skin burrow-ui has.
require('burrow-ui/burrow-ui.js'); // a page script, so it sets globalThis.BurrowUI
const LOOKS = Object.keys(globalThis.BurrowUI.SKINS);
// "clear" was a second Glass until 0.3.0
const lookOf = (id) => (LOOKS.includes(id) ? id : id === 'clear' ? 'glass' : 'classic');
const COLOURS = ['#3ef0ff', '#ff4fd8', '#ffb347', '#7dff6a', '#000000']; // the outline's; the names are in settings/hub-settings.js
module.exports = { LOOKS, COLOURS, lookOf };
