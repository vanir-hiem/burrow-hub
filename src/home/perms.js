// 0.25.0 "Who can do what". One cell per action and person:
// 'yes' (allowed), 'pin' (asks the phone PIN every time) or 'no'. Columns are the Hub's people (the first one is the
// owner) plus 'hub' = anyone tapping the TV. Your PC (panel, buddy bubble) is always the owner and always allowed:
// the owner's column is for the owner's phone. The Hub screen has no keypad, so its cells are 'yes' or 'no'.
const ACTIONS = [
  { id: 'lights', name: 'Lights and rooms', ops: ['light', 'room', 'allOff', 'hueScene'] },
  { id: 'scenes', name: 'Scenes: Movie, Raid, Bedtime', ops: ['scene'] },
  { id: 'leaving', name: 'Leaving scene', ops: [] },
  { id: 'media', name: 'TVs and consoles (power, input, play)', ops: ['tv', 'tvMedia', 'console', 'play', 'picks', 'closePicks'] },
  { id: 'snap', name: 'Camera snapshot', ops: ['snap'] },
  { id: 'arm', name: 'Arm or disarm cameras', ops: ['arm'] },
  { id: 'alarm', name: 'Ring alarm: off, home, away', ops: ['alarm'] },
  { id: 'lists', name: 'Shared list, chores, timers', ops: ['list', 'chore', 'timer'] },
  { id: 'layout', name: 'Arrange the panels', ops: ['layout'] },
  { id: 'server', name: 'Server details', ops: [] },
  { id: 'settings', name: 'Hub settings, pairing, people', ops: [] }
];
const DEF = {
  owner: { lights: 'yes', scenes: 'yes', leaving: 'pin', media: 'yes', snap: 'yes', arm: 'pin', alarm: 'pin', lists: 'yes', layout: 'no', server: 'yes', settings: 'yes' },
  household: { lights: 'yes', scenes: 'yes', leaving: 'pin', media: 'yes', snap: 'yes', arm: 'pin', alarm: 'pin', lists: 'yes', layout: 'no', server: 'no', settings: 'no' },
  hub: { lights: 'yes', scenes: 'yes', leaving: 'no', media: 'yes', snap: 'no', arm: 'no', alarm: 'no', lists: 'yes', layout: 'yes', server: 'no', settings: 'no' }
};
// locked cells: the owner always keeps server details and settings; settings live on this PC only, so nobody else gets them;
// panels are arranged on the Hub screen itself, so phones have nothing to allow
const locked = (col, action, isOwner) => action === 'settings' || (action === 'layout' && col !== 'hub') || (isOwner && action === 'server');
const VALS = ['yes', 'pin', 'no'];

function actionOf(a = {}) {
  if (a.op === 'scene') return a.id === 'leaving' ? 'leaving' : 'scenes';
  return (ACTIONS.find(x => x.ops.includes(a.op)) || {}).id || null; // null = harmless (view, refresh, closing a card)
}
function role(home, col) { return col === 'hub' ? 'hub' : home.people?.[0]?.id === col ? 'owner' : 'household'; }
function cell(home, col, action) {
  const r = role(home, col), def = DEF[r][action] || 'no';
  if (locked(col, action, r === 'owner')) return def;
  let v = home.perms?.[col]?.[action]; if (!VALS.includes(v)) v = def;
  if (r === 'hub' && v === 'pin') v = 'no';
  return v;
}
function grid(home) {
  const cols = [...(home.people || []).map(p => ({ id: p.id, name: p.name, color: p.color, role: role(home, p.id) })), { id: 'hub', name: 'Hub screen', color: '#8a7d70', role: 'hub' }];
  return { cols, rows: ACTIONS.map(a => ({ id: a.id, name: a.name, cells: cols.map(c => ({ col: c.id, v: cell(home, c.id, a.id), locked: locked(c.id, a.id, c.role === 'owner') })) })) };
}
// returns the patch for config.home.perms, or null when the cell can't change
function setCell(home, col, action, v) {
  if (!ACTIONS.some(a => a.id === action) || !VALS.includes(v)) return null;
  if (col !== 'hub' && !(home.people || []).some(p => p.id === col)) return null;
  const r = role(home, col); if (locked(col, action, r === 'owner')) return null;
  if (r === 'hub' && v === 'pin') v = 'no';
  return { ...(home.perms || {}), [col]: { ...(home.perms?.[col] || {}), [action]: v } };
}
const nameOf = (id) => (ACTIONS.find(a => a.id === id) || {}).name || id;
module.exports = { ACTIONS, DEF, actionOf, cell, grid, setCell, role, nameOf };
