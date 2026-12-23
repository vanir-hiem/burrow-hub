// Weather for the Hub: Open-Meteo (free, no account) for now, the next hours and sunrise/sunset, and the US
// National Weather Service for warnings (freeze, winter storm, severe thunderstorm...). Place is set once in
// Settings › Hub (a town name, looked up by Open-Meteo).
let cfg = () => ({}), onChange = () => {};
const st = { ok: false, error: null, now: null, hours: [], today: null, tomorrow: null, alerts: [], place: null, at: 0 };
let t1 = null, t2 = null;
const UA = { 'User-Agent': 'BurrowBuddy-Hub (home dashboard)', Accept: 'application/geo+json' };

// WMO weather codes in plain words
const WMO = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy', 45: 'Fog', 48: 'Freezing fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Showers', 81: 'Showers', 82: 'Heavy showers',
  85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorms', 96: 'Thunderstorms with hail', 99: 'Thunderstorms with hail' };
const wet = (c) => (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow' : (c >= 51 && c <= 67) || (c >= 80 && c <= 82) ? 'rain' : c >= 95 ? 'storm' : null;
const windWord = (mph) => mph >= 25 ? 'windy' : mph >= 12 ? 'breezy' : mph >= 5 ? 'light wind' : 'calm';

async function geocode(name) {
  name = String(name || '').split(',')[0].trim(); // "Dallas, TX" finds nothing; "Dallas" lists every one with its state
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=10&language=en&format=json&name=${encodeURIComponent(name.slice(0, 80))}`, { signal: AbortSignal.timeout(10000) });
  const j = await r.json(); return (j.results || []).map(p => ({ name: [p.name, p.admin1, p.country_code].filter(Boolean).join(', '), lat: p.latitude, lon: p.longitude, tz: p.timezone }));
}
async function forecast() {
  const p = cfg().place; if (!p?.lat) { Object.assign(st, { ok: false, error: null, place: null }); return; }
  const f = cfg().units === 'c' ? 'celsius' : 'fahrenheit', w = cfg().units === 'c' ? 'kmh' : 'mph';
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&timezone=auto&forecast_days=2&temperature_unit=${f}&wind_speed_unit=${w}`
    + '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day&hourly=temperature_2m,weather_code,precipitation_probability&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,weather_code';
  const j = await (await fetch(u, { signal: AbortSignal.timeout(12000) })).json();
  const c = j.current || {};
  st.now = { temp: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature), code: c.weather_code, text: `${WMO[c.weather_code] || 'Weather'}, ${windWord(c.wind_speed_10m)}`, day: !!c.is_day };
  const H = j.hourly || {}, now = Date.now(), unix = (s) => Date.parse(s + (j.utc_offset_seconds != null ? offset(j.utc_offset_seconds) : ''));
  st.hours = (H.time || []).map((t, i) => ({ at: unix(t), temp: Math.round(H.temperature_2m[i]), code: H.weather_code[i], wet: wet(H.weather_code[i]), pop: H.precipitation_probability?.[i] ?? null })).filter(h => h.at > now).slice(0, 24);
  const D = j.daily || {}, day = (i) => D.time?.[i] ? { hi: Math.round(D.temperature_2m_max[i]), lo: Math.round(D.temperature_2m_min[i]), sunrise: unix(D.sunrise[i]), sunset: unix(D.sunset[i]), text: WMO[D.weather_code[i]] || '' } : null;
  st.today = day(0); st.tomorrow = day(1);
  const next = st.hours.find(h => h.wet && (h.pop == null || h.pop >= 40)); st.coming = next ? { kind: next.wet, at: next.at } : null;
  Object.assign(st, { ok: true, error: null, place: p.name, at: Date.now() });
}
const offset = (s) => { const sign = s < 0 ? '-' : '+', a = Math.abs(s); return `${sign}${String(Math.floor(a / 3600)).padStart(2, '0')}:${String(Math.floor(a % 3600 / 60)).padStart(2, '0')}`; };
// a short tip for the alerts people actually act on
const TIPS = [[/freeze|frost|hard freeze/i, 'Bring the patio plants in and cover the outside tap.'], [/winter storm|blizzard|ice storm|winter weather/i, 'Snow and ice coming. Charge the patio camera and park in early.'],
  [/wind chill|extreme cold|cold weather/i, 'Bitter cold. Keep the pets in and drip a tap overnight.'], [/heat/i, 'Hot one. Water the plants early and keep the curtains shut.'],
  [/tornado/i, 'Tornado warning: go to the lowest inside room now.'], [/thunderstorm/i, 'Storms coming. Bring patio cushions in.'], [/flood/i, 'Flooding possible. Don\'t drive through water.'], [/wind/i, 'Strong wind. Tie down or bring in anything loose on the patio.']];
async function alerts() {
  const p = cfg().place; if (!p?.lat || cfg().alerts === false) { st.alerts = []; return; }
  const r = await fetch(`https://api.weather.gov/alerts/active?status=actual&point=${(+p.lat).toFixed(4)},${(+p.lon).toFixed(4)}`, { headers: UA, signal: AbortSignal.timeout(12000) });
  if (r.status === 404 || r.status === 400) { st.alerts = []; return; } // outside the US
  const j = await r.json();
  st.alerts = (j.features || []).map(f => f.properties || {}).filter(a => a.event && !/test/i.test(a.event)).map(a => ({ id: a.id, event: a.event, severity: a.severity, headline: a.headline || a.event,
    starts: Date.parse(a.onset || a.effective) || null, ends: Date.parse(a.ends || a.expires) || null, tip: (TIPS.find(([re]) => re.test(a.event)) || [])[1] || null }))
    .sort((a, b) => ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'].indexOf(a.severity) - ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'].indexOf(b.severity)).slice(0, 3);
}
async function refresh() {
  try { await forecast(); } catch (e) { Object.assign(st, { ok: false, error: `Weather: ${e.message}` }); }
  try { await alerts(); } catch {}
  onChange(st); return st;
}
function start(c) { cfg = c.cfg; onChange = c.onChange || onChange; stop(); refresh(); t1 = setInterval(refresh, 15 * 60e3); }
function stop() { clearInterval(t1); clearInterval(t2); }
module.exports = { start, stop, refresh, geocode, view: () => st, _test: { WMO, offset, TIPS } };
