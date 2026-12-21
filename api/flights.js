// Aviationstack flight data for the SKYHUNT maps and cards.
let snapshot = null, expires = 0, pending = null;
const TTL = 120000;

function aviationErrorMessage(body, status) {
  const err = body && body.error;
  if (!err) return status === 429
    ? "Aviationstack request allowance reached."
    : "Aviationstack could not return flight data. Check your key and plan.";
  const code = err.code || err.type || "";
  const msg = err.info || err.message || "";
  if (code === "usage_limit_reached" || status === 429) {
    return "Aviationstack monthly request limit reached.";
  }
  if (code === "invalid_access_key" || code === "missing_access_key") {
    return "Aviationstack API key is missing or invalid. Check AVIATIONSTACK_API_KEY on Vercel.";
  }
  if (code === "https_access_restricted") {
    return "Aviationstack free plan blocked HTTPS. SKYHUNT will retry over HTTP.";
  }
  if (code === "function_access_restricted") {
    return "This Aviationstack endpoint is not available on your plan.";
  }
  if (code === "inactive_user") {
    return "Aviationstack account is inactive.";
  }
  return msg
    ? `Aviationstack error (${code || status}): ${msg}`
    : `Aviationstack error (${code || status || "unknown"}).`;
}

async function fetchFlightsPage(key, page, useHttps) {
  const base = useHttps
    ? "https://api.aviationstack.com/v1/flights"
    : "http://api.aviationstack.com/v1/flights";
  const url = new URL(base);
  url.searchParams.set("access_key", key);
  url.searchParams.set("flight_status", "active");
  url.searchParams.set("limit", "100");
  url.searchParams.set("offset", String(page * 100));
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  let body = null;
  try {
    body = await response.json();
  } catch (_) {
    body = null;
  }
  return { response, body };
}

async function getFlights(key) {
  if (snapshot && Date.now() < expires) return snapshot;
  if (pending) return pending;
  pending = (async () => {
    const rows = [];
    // Free plans sometimes restrict HTTPS — try HTTPS first, then HTTP.
    let useHttps = true;
    let httpsRestricted = false;

    // Bound pages to reduce free-plan usage (1 page = 1 Aviationstack request).
    const maxPages = 1;

    for (let page = 0; page < maxPages; page++) {
      let { response, body } = await fetchFlightsPage(key, page, useHttps);

      // Retry once over HTTP if free plan blocks HTTPS
      if (
        body?.error?.code === "https_access_restricted" ||
        (response.status === 403 && String(body?.error?.type || "").includes("https"))
      ) {
        httpsRestricted = true;
        useHttps = false;
        ({ response, body } = await fetchFlightsPage(key, page, false));
      }

      if (!response.ok || body?.error) {
        throw new Error(aviationErrorMessage(body, response.status));
      }

      const data = Array.isArray(body.data) ? body.data : [];
      rows.push(...data.map(normalize).filter(Boolean));
      if (
        data.length < 100 ||
        (body.pagination && (page + 1) * 100 >= body.pagination.total)
      ) {
        break;
      }
    }

    if (!rows.length) {
      // Successful API response but no live positions in the sample
      snapshot = [];
      expires = Date.now() + TTL;
      return snapshot;
    }

    snapshot = rows;
    expires = Date.now() + TTL;
    if (httpsRestricted) {
      console.warn("[SKYHUNT] Aviationstack HTTPS restricted; using HTTP for this deployment.");
    }
    return rows;
  })();
  try {
    return await pending;
  } finally {
    pending = null;
  }
}

function number(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalize(row) {
  const live = row.live;
  const lat = number(live?.latitude),
    lon = number(live?.longitude);
  if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null;
  }
  const a = row.aircraft || {},
    f = row.flight || {};
  const altitude = number(live.altitude),
    speed = number(live.speed_horizontal);
  const dep = row.departure?.iata || row.departure?.icao;
  const arr = row.arrival?.iata || row.arrival?.icao;
  return {
    hex: String(a.icao24 || "").toLowerCase(),
    flight: f.icao || f.iata || "",
    flightIcao: f.icao || "",
    flightIata: f.iata || "",
    r: a.registration || "",
    t: a.icao || a.iata || "",
    desc: dep && arr ? dep + " → " + arr : "",
    lat,
    lon,
    alt_baro: live.is_ground
      ? "ground"
      : altitude === null
        ? null
        : Math.round(altitude * 3.28084),
    gs: speed === null ? null : Math.round(speed * 0.539957),
    track: number(live.direction),
    updated: live.updated || null,
    id: String(a.icao24 || f.icao || f.iata || a.registration || "").toLowerCase()
  };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  if (!process.env.AVIATIONSTACK_API_KEY) {
    return res.status(503).json({
      ok: false,
      error: "Aviationstack API key is not configured on Vercel (AVIATIONSTACK_API_KEY)."
    });
  }
  try {
    const field = req.query?.flight_icao
      ? "flight_icao"
      : req.query?.flight_iata
        ? "flight_iata"
        : null;
    if (field) {
      const value = req.query[field];
      if (typeof value !== "string" || !/^[A-Za-z0-9]{2,10}$/.test(value)) {
        return res.status(400).json({ ok: false, error: "Invalid flight identifier." });
      }
      let useHttps = true;
      let url = new URL("https://api.aviationstack.com/v1/flights");
      url.searchParams.set("access_key", process.env.AVIATIONSTACK_API_KEY);
      url.searchParams.set(field, value);
      url.searchParams.set("flight_status", "active");
      let response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      let body = await response.json().catch(() => null);
      if (body?.error?.code === "https_access_restricted") {
        useHttps = false;
        url = new URL("http://api.aviationstack.com/v1/flights");
        url.searchParams.set("access_key", process.env.AVIATIONSTACK_API_KEY);
        url.searchParams.set(field, value);
        url.searchParams.set("flight_status", "active");
        response = await fetch(url, { signal: AbortSignal.timeout(15000) });
        body = await response.json().catch(() => null);
      }
      if (!response.ok || body?.error) {
        throw new Error(aviationErrorMessage(body, response.status));
      }
      res.setHeader("Cache-Control", "public, s-maxage=120, stale-while-revalidate=60");
      return res.status(200).json({
        ok: true,
        source: "Aviationstack",
        aircraft: (Array.isArray(body.data) ? body.data : []).map(normalize).filter(Boolean),
        transport: useHttps ? "https" : "http"
      });
    }

    const aircraft = await getFlights(process.env.AVIATIONSTACK_API_KEY);
    res.setHeader("Cache-Control", "public, s-maxage=120, stale-while-revalidate=60");
    return res.status(200).json({
      ok: true,
      source: "Aviationstack",
      aircraft,
      updated: new Date().toISOString(),
      positioned: aircraft.length
    });
  } catch (error) {
    const message = error?.message || "Aviationstack request failed. Try again later.";
    return res.status(502).json({ ok: false, error: message });
  }
}
