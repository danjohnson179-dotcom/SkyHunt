/* Aviationstack pages are requested only by an invoked feature. */
(function () {
  "use strict";
  const source = "Aviationstack", TTL = 120000;
  const pages = new Map(), pending = new Map();
  function cachedRows() {
    const rows = [], seen = new Set();
    for (const [page, entry] of pages) {
      if (Date.now() >= entry.expires) { pages.delete(page); continue; }
      for (const a of entry.data.aircraft) {
        const id = a.id || a.hex || a.flight || a.lat + "," + a.lon;
        if (!seen.has(id)) { seen.add(id); rows.push(a); }
      }
    }
    return rows;
  }
  async function page(index = 0) {
    const entry = pages.get(index);
    if (entry && Date.now() < entry.expires) return entry.data;
    if (pending.has(index)) return pending.get(index);
    const request = (async () => {
      const response = await fetch("./api/flights" + (index ? "?page=" + index : ""), {
        signal: AbortSignal.timeout(25000)
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Aviationstack is unavailable.");
      const result = {aircraft: Array.isArray(data.aircraft) ? data.aircraft : [], hasMore: !!data.hasMore};
      pages.set(index, {data:result, expires:Date.now()+TTL});
      return result;
    })();
    pending.set(index, request);
    try { return await request; } finally { pending.delete(index); }
  }
  async function all() {
    await page(0);
    return cachedRows();
  }
  function distance(a, b, c, d) {
    const r = Math.PI/180, x=(c-a)*r, y=(d-b)*r;
    const h=Math.sin(x/2)**2+Math.cos(a*r)*Math.cos(c*r)*Math.sin(y/2)**2;
    return 6880.13*Math.asin(Math.sqrt(Math.min(1,h)));
  }
  async function point(lat, lon, radius=50) {
    return {source, aircraft:(await all()).filter(a=>distance(lat,lon,a.lat,a.lon)<=radius)};
  }
  async function hex(id, selected={}) {
    const key=String(id).toLowerCase();
    let aircraft=cachedRows().filter(a=>(a.id||a.hex)===key);
    if (!aircraft.length) {
      const field=selected.flightIcao?"flight_icao":selected.flightIata?"flight_iata":null;
      const value=selected.flightIcao||selected.flightIata;
      if (field && value) {
        const response=await fetch("./api/flights?"+new URLSearchParams({[field]:value}), {signal:AbortSignal.timeout(20000)});
        const data=await response.json();
        if (!response.ok || !data.ok) throw new Error(data.error||"Flight refresh failed.");
        aircraft=(data.aircraft||[]).filter(a=>(a.id||a.hex)===key);
      } else {
        aircraft=(await all()).filter(a=>(a.id||a.hex)===key);
      }
    }
    return {source,aircraft};
  }
  window.SKYHUNT_AIRCRAFT_API={source,all,page,cachedRows,point,hex,
    friendlyError:error=>error?.message||"Aviationstack could not be reached."};
})();
