// Aviationstack flight data for the SKYHUNT maps and cards.

const API_URL = "https://api.apilayer.net/aviationstack/v1/flights";

const snapshots = new Map();
const requests = new Map();
const TTL = 120000;

function providerError(body, status) {
  const code = body?.error?.code;

  const messages = {
    invalid_access_key: "Aviationstack: invalid API key. Check the key in Vercel.",
    usage_limit_reached: "Aviationstack: monthly request limit reached.",
    function_access_restricted: "Aviationstack: this request is not included in your plan.",
    https_access_restricted: "Aviationstack: HTTPS access is unavailable for this key.",
    validation_error: "Aviationstack: the flight request parameters were rejected."
  };

  return new Error(
    messages[code] ||
    (status === 429
      ? "Aviationstack: request limit reached."
      : "Aviationstack request failed (HTTP " + status + ").")
  );
}

async function fetchFlights(key, parameters) {
  const url = new URL(API_URL);

  url.searchParams.set("access_key", key);

  for (const [name, value] of Object.entries(parameters)) {
    url.searchParams.set(name, String(value));
  }

  const response = await fetch(url, {
    signal: AbortSignal.timeout(15000)
  });

  const body = await response.json();

  if (!response.ok || body.error || body.success === false) {
    throw providerError(body, response.status);
  }

  return body;
}

async function getPage(key, page) {
  const cached = snapshots.get(page);

  if (cached && Date.now() < cached.expires) {
    return cached.data;
  }

  if (requests.has(page)) {
    return requests.get(page);
  }

  const request = (async () => {
    const body = await fetchFlights(key, {
      flight_status: "active",
      limit: 100,
      offset: page * 100
    });

    const raw = Array.isArray(body.data) ? body.data : [];
    const total = number(body.pagination?.total);

    const data = {
      aircraft: raw.map(normalize).filter(Boolean),
      hasMore:
        page < 2 &&
        raw.length === 100 &&
        (total === null || (page + 1) * 100 < total)
    };

    snapshots.set(page, {
      data,
      expires: Date.now() + TTL
    });

    return data;
  })();

  requests.set(page, request);

  try {
    return await request;
  } finally {
    requests.delete(page);
  }
}

function number(value) {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return null;
  }

  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalize(row) {
  if (!row || !row.live) return null;

  const live = row.live;
  const lat = number(live.latitude);
  const lon = number(live.longitude);

  if (
    lat === null ||
    lon === null ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  ) {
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
    gs: speed === null
      ? null
      : Math.round(speed * 0.539957),
    track: number(live.direction),
    updated: live.updated || null,
    id: String(
      a.icao24 || f.icao || f.iata || a.registration || ""
    ).toLowerCase()
  };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      ok: false,
      error: "Method not allowed"
    });
  }

  if (!process.env.AVIATIONSTACK_API_KEY) {
    return res.status(503).json({
      ok: false,
      error: "Aviationstack API key is not configured."
    });
  }

  try {
    const field = req.query?.flight_icao
      ? "flight_icao"
      : req.query?.flight_iata
        ? "flight_iata"
        : null;

    // Individual aircraft follow requests.
    if (field) {
      const value = req.query[field];

      if (
        typeof value !== "string" ||
        !/^[A-Za-z0-9]{2,10}$/.test(value)
      ) {
        return res.status(400).json({
          ok: false,
          error: "Invalid flight identifier."
        });
      }

      const body = await fetchFlights(
        process.env.AVIATIONSTACK_API_KEY,
        {
          [field]: value,
          flight_status: "active"
        }
      );

      res.setHeader(
        "Cache-Control",
        "public, s-maxage=120, stale-while-revalidate=60"
      );

      return res.status(200).json({
        ok: true,
        source: "Aviationstack",
        aircraft: (Array.isArray(body.data) ? body.data : [])
          .map(normalize)
          .filter(Boolean)
      });
    }

    // Only request the page explicitly requested.
    const page = Number(req.query?.page ?? 0);

    if (!Number.isInteger(page) || page < 0 || page > 2) {
      return res.status(400).json({
        ok: false,
        error: "Invalid page."
      });
    }

    const { aircraft, hasMore } = await getPage(
      process.env.AVIATIONSTACK_API_KEY,
      page
    );

    res.setHeader(
      "Cache-Control",
      "public, s-maxage=120, stale-while-revalidate=60"
    );

    return res.status(200).json({
      ok: true,
      source: "Aviationstack",
      aircraft,
      page,
      hasMore,
      updated: new Date().toISOString()
    });

  } catch (error) {
    return res.status(502).json({
      ok: false,
      error: error.message?.startsWith("Aviationstack")
        ? error.message
        : "Aviationstack request failed. Try again later."
    });
  }
}
