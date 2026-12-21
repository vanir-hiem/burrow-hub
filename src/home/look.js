'use strict';
// Which looks the Hub can wear: every skin burrow-ui has.
require('burrow-ui/burrow-ui.js'); // a page script, so it sets globalThis.BurrowUI
const LOOKS = Object.keys(globalThis.BurrowUI.SKINS);
// "clear" was a second Glass until 0.3.0
const lookOf = (id) => (LOOKS.includes(id) ? id : id === 'clear' ? 'glass' : 'classic');
module.exports = { LOOKS, lookOf };
