'use strict';
// Default settings for a new install. People, rooms and devices are samples to edit in Settings; addresses,
// keys and calendar links are never stored here (keys go to the encrypted secrets file).
module.exports = {
  muted: false,
  quietHours: { enabled: false, start: 23, end: 7, allowOutages: true },
  home: {
    enabled: false, display: null, nightAt: '00:30', view: 'household', care: true, look: 'classic', wave: true, ripple: true, magnetic: true, colour: '#3ef0ff', calm: false,
    auto: { patioSun: true, lightsFollow: true, leftOn: true, ps4Nudge: true, welcome: true },
    people: [{ id: 'alex', name: 'Alex', color: '#e0a35a', ip: '' }, { id: 'sam', name: 'Sam', color: '#5fcf5f', ip: '' }],
    tvs: [{ id: 'living', name: 'Living room TV', room: 'Living room', ip: '', jfDevice: '' }, { id: 'bedroom', name: 'Bedroom TV', room: 'Bedroom', ip: '', jfDevice: '' }],
    // consoles are added in Settings (home.consoles); ps4 is the one from before 0.9.0 and only counts while there is no list
    ps4: { ip: '', room: 'Living room' }, hue: { ip: '', id: '', room: 'Living room' }, rooms: ['Living room', 'Patio', 'Bedroom'],
    cameraRooms: {}, lightRooms: {}, weather: { place: null, units: 'f', alerts: true }, dismissed: [], pcRoom: 'Living room', patioBri: 40,
    scenes: { movieRoom: 'Living room' },
  },
};
