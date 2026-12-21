/* Shared Aviationstack snapshot used by the maps and aircraft features. */
(function () {
  "use strict";
  const source = "Aviationstack";
  let snapshot = null, expires = 0, pending = null;
  async function all() {
    if (snapshot && Date.now() < expires) return snapshot;
    if (pending) return pending;
    pending = (async () => {
      const response = await fetch("./api/flights", {signal: AbortSignal.timeout(60000)});
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Aviationstack is unavailable.");
      snapshot = Array.isArray(data.aircraft) ? data.aircraft : [];
      expires = Date.now() + 120000;
      return snapshot;
    })();
    try { return await pending; } finally { pending = null; }
  }
  function distance(a, b, c, d) {
    const r = Math.PI / 180, x = (c-a)*r, y = (d-b)*r;
    const h = Math.sin(x/2)**2 + Math.cos(a*r)*Math.cos(c*r)*Math.sin(y/2)**2;
    return 6880.13 * Math.asin(Math.sqrt(Math.min(1,h)));
  }
  async function point(lat, lon, radius = 50) {
    const aircraft = (await all()).filter(a => distance(lat, lon, a.lat, a.lon) <= radius);
    return {source, aircraft};
  }
  async function hex(id, selected = {}) {
    const key = String(id).toLowerCase();
    let aircraft = (await all()).filter(a => (a.id || a.hex) === key);
    if (!aircraft.length) {
      const field = selected.flightIcao ? "flight_icao" : selected.flightIata ? "flight_iata" : null;
      const value = selected.flightIcao || selected.flightIata;
      if (field && value) {
        const response = await fetch("./api/flights?" + new URLSearchParams({[field]: value}), {signal: AbortSignal.timeout(20000)});
        const data = await response.json();
        if (!response.ok || !data.ok) throw new Error(data.error || "Flight refresh failed.");
        aircraft = (data.aircraft || []).filter(a => (a.id || a.hex) === key);
      }
    }
    return {source, aircraft};
  }
  function friendlyError(error) {
    return error?.message || "Aviationstack could not be reached.";
  }
  window.SKYHUNT_AIRCRAFT_API = {source, all, point, hex, friendlyError};
})();
