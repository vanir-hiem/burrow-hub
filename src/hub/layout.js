// Where the Hub's panels sit: a 24 x 18 grid, each panel [left, top, right, bottom] (approved mock-up v1, 2026-12-22).
// The page and the app both load this. The rules for moving and resizing are burrow-ui's (layout.js there).
const Layout = (() => {
  const makeLayout = typeof module !== 'undefined' ? require('burrow-ui/layout.js') : BurrowUI.makeLayout;
  const NAMES = { cal: 'Calendar', rooms: 'Rooms', cams: 'Cameras', screens: 'Screens', server: 'Server', list: 'Shared list', chores: 'Chores', buddy: 'Buddy' };
  const USUAL = { cal: [0, 0, 24, 4], rooms: [0, 4, 6, 15], cams: [6, 4, 18, 15], screens: [18, 4, 24, 15], server: [0, 15, 3, 18], list: [3, 15, 10, 18], chores: [10, 15, 17, 18], buddy: [17, 15, 24, 18] };
  const MIN = { cal: [10, 4], rooms: [5, 4], cams: [6, 5], screens: [6, 4], server: [3, 3], list: [5, 3], chores: [4, 3], buddy: [4, 2] };
  return { NAMES, ...makeLayout({ W: 24, H: 18, USUAL, MIN }) };
})();
if (typeof module !== 'undefined') module.exports = Layout;
