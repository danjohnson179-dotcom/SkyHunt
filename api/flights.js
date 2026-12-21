// SKYHUNT — Aviationstack flight API

const API_URL =
  "https://api.apilayer.net/aviationstack/v1/flights";

const TTL = 120000;

let snapshot = null;
let expires = 0;
let pending = null;

function providerError(body, status) {
  const code = body?.error?.code;

  const messages = {
    invalid_access_key:
      "Aviationstack: invalid API key.",
    missing_access_key:
      "Aviationstack: API key missing.",
    inactive_user:
      "Aviationstack: account is inactive.",
    usage_limit_reached:
      "Aviationstack: monthly request limit reached.",
    rate_limit_reached:
      "Aviationstack: request rate limit reached.",
    function_access_restricted:
      "Aviationstack: request not included in your plan.",
    validation_error:
      "Aviationstack: invalid request parameters."
  };

  if (messages[code]) {
    return new Error(messages[code]);
  }

  if (status === 401) {
    return new Error(
      "Aviationstack: API key rejected."
    );
  }

  if (status === 429) {
    return new Error(
      "Aviationstack: request limit reached."
    );
  }

  return new Error(
    "Aviationstack request failed (HTTP " + status + ")."
  );
}

async function fetchFlights(key, parameters = {}) {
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

async function getFlights(key) {
  if (snapshot && Date.now() < expires) {
    return snapshot;
  }

  if (pending) {
    return pending;
  }

  pending = (async () => {
    const rows = [];

    for (let page = 0; page < 3; page++) {
      const body = await fetchFlights(key, {
        flight_status: "active",
        limit: 100,
        offset: page * 100
      });

      const data = Array.isArray(body.data)
        ? body.data
        : [];

      rows.push(...data.map(normalize).filter(Boolean));

      if (
        data.length < 100 ||
        (
          body.pagination &&
          (page + 1) * 100 >= body.pagination.total
        )
      ) {
        break;
      }
    }

    snapshot = rows;
    expires = Date.now() + TTL;

    return rows;
  })();

  try {
    return await pending;
  } finally {
    pending = null;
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
  if (!row || !row.live) {
    return null;
  }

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

  const aircraft = row.aircraft || {};
  const flight = row.flight || {};

  const altitude = number(live.altitude);
  const speed = number(live.speed_horizontal);

  const departure =
    row.departure?.iata ||
    row.departure?.icao;

  const arrival =
    row.arrival?.iata ||
    row.arrival?.icao;

  return {
    hex: String(
      aircraft.icao24 || ""
    ).toLowerCase(),

    flight:
      flight.icao || flight.iata || "",

    flightIcao: flight.icao || "",
    flightIata: flight.iata || "",

    r: aircraft.registration || "",
    t: aircraft.icao || aircraft.iata || "",

    desc:
      departure && arrival
        ? departure + " → " + arrival
        : "",

    lat,
    lon,

    alt_baro: live.is_ground
      ? "ground"
      : altitude === null
        ? null
        : Math.round(altitude * 3.28084),

    gs:
      speed === null
        ? null
        : Math.round(speed * 0.539957),

    track: number(live.direction),

    updated: live.updated || null,

    id: String(
      aircraft.icao24 ||
      flight.icao ||
      flight.iata ||
      aircraft.registration ||
      ""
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

  const key = String(
    process.env.AVIATIONSTACK_API_KEY || ""
  ).trim();

  if (!key) {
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

      const body = await fetchFlights(key, {
        [field]: value,
        flight_status: "active"
      });

      const aircraft = (
        Array.isArray(body.data)
          ? body.data
          : []
      ).map(normalize).filter(Boolean);

      res.setHeader(
        "Cache-Control",
        "public, s-maxage=120, stale-while-revalidate=60"
      );

      return res.status(200).json({
        ok: true,
        source: "Aviationstack",
        aircraft
      });
    }

    const aircraft = await getFlights(key);

    res.setHeader(
      "Cache-Control",
      "public, s-maxage=120, stale-while-revalidate=60"
    );

    return res.status(200).json({
      ok: true,
      source: "Aviationstack",
      aircraft,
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
