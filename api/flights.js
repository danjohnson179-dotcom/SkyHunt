// Aviationstack flight data for the SKYHUNT maps and cards.
// Supports both classic host (api.aviationstack.com) and APILayer gateway (api.apilayer.net).
let snapshot = null, expires = 0, pending = null;
const TTL = 120000;

const HOSTS = [
  "https://api.apilayer.net/aviationstack/v1/flights",
  "https://api.aviationstack.com/v1/flights",
  "http://api.aviationstack.com/v1/flights"
];

function aviationErrorMessage(body, status) {
  const err = body && body.error;
  if (!err) {
    return status === 429
      ? "Aviationstack monthly request limit reached."
      : "Aviationstack could not return flight data. Check your key and plan.";
  }
  const code = err.code || err.type || "";
  const msg = err.info || err.message || "";
  if (code === "usage_limit_reached" || status === 429) {
    return "Aviationstack monthly request limit reached.";
  }
  if (code === "invalid_access_key" || code === "missing_access_key" || code === 101) {
    return "Aviationstack API key is missing or invalid for this host. Check AVIATIONSTACK_API_KEY on Vercel.";
  }
  if (code === "https_access_restricted") {
    return "Aviationstack free plan blocked HTTPS on this host.";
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

async function fetchPage(baseUrl, key, page) {
  const url = new URL(baseUrl);
  url.searchParams.set("access_key", key);
  url.searchParams.set("flight_status", "active");
  url.searchParams.set("limit", "100");
  url.searchParams.set("offset", String(page * 100));
  const response = await fetch(url.toString(), {
    signal: AbortSignal.timeout(20000),
    headers: { Accept: "application/json" }
  });
  let body = null;
  try {
    body = await response.json();
  } catch (_) {
    body = null;
  }
  return { response, body, baseUrl };
}

function isInvalidKey(body, status) {
  const code = body?.error?.code ?? body?.error?.type;
  return (
    code === "invalid_access_key" ||
    code === "missing_access_key" ||
    code === 101 ||
    status === 401
  );
}

async function fetchWithHostFallback(key, page) {
  let last = null;
  for (const host of HOSTS) {
    try {
      const result = await fetchPage(host, key, page);
      last = result;
      if (result.body?.error || !result.response.ok) {
        // Try next host on key/auth/HTTPS issues
        if (
          isInvalidKey(result.body, result.response.status) ||
          result.body?.error?.code === "https_access_restricted"
        ) {
          continue;
        }
        // Other errors: stop (real API problem)
        return result;
      }
      return result;
    } catch (e) {
      last = { response: { ok: false, status: 0 }, body: { error: { message: e.message } }, baseUrl: host };
    }
  }
  return last;
}

async function getFlights(key) {
  if (snapshot && Date.now() < expires) return snapshot;
  if (pending) return pending;
  pending = (async () => {
    // 1 page only to conserve free-plan quota
    const { response, body, baseUrl } = await fetchWithHostFallback(key, 0);
    if (!response?.ok || body?.error) {
      throw new Error(aviationErrorMessage(body, response?.status));
    }
    const data = Array.isArray(body.data) ? body.data : [];
    const rows = data.map(normalize).filter(Boolean);
    snapshot = rows;
    expires = Date.now() + TTL;
    console.log("[SKYHUNT] Aviationstack host used:", baseUrl, "positioned:", rows.length);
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
  const lat = number(live?.latitude);
  const lon = number(live?.longitude);
  if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null;
  }
  const a = row.aircraft || {};
  const f = row.flight || {};
  const altitude = number(live.altitude);
  const speed = number(live.speed_horizontal);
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
  const key = process.env.AVIATIONSTACK_API_KEY;
  if (!key) {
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
      let last = null;
      for (const base of HOSTS) {
        const url = new URL(base);
        url.searchParams.set("access_key", key);
        url.searchParams.set(field, value);
        url.searchParams.set("flight_status", "active");
        const response = await fetch(url.toString(), {
          signal: AbortSignal.timeout(15000),
          headers: { Accept: "application/json" }
        });
        const body = await response.json().catch(() => null);
        last = { response, body, base };
        if (response.ok && !body?.error) {
          res.setHeader("Cache-Control", "public, s-maxage=120, stale-while-revalidate=60");
          return res.status(200).json({
            ok: true,
            source: "Aviationstack",
            host: base,
            aircraft: (Array.isArray(body.data) ? body.data : []).map(normalize).filter(Boolean)
          });
        }
        if (!isInvalidKey(body, response.status) && body?.error?.code !== "https_access_restricted") {
          break;
        }
      }
      throw new Error(aviationErrorMessage(last?.body, last?.response?.status));
    }

    const aircraft = await getFlights(key);
    res.setHeader("Cache-Control", "public, s-maxage=120, stale-while-revalidate=60");
    return res.status(200).json({
      ok: true,
      source: "Aviationstack",
      aircraft,
      positioned: aircraft.length,
      updated: new Date().toISOString()
    });
  } catch (error) {
    return res.status(502).json({
      ok: false,
      error: error?.message || "Aviationstack request failed. Try again later."
    });
  }
}
