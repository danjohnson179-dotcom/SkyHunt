/* Shared Aviationstack snapshot for maps and aircraft features.
   Free tier: 6 successful live "scans" per Supabase account.
   A scan is one network load of flight data (shared cache does not count again).
*/
(function () {
  "use strict";
  const source = "Aviationstack";
  const FREE_SCAN_LIMIT = 6;

  let snapshot = null, expires = 0, pending = null;

  function getSupabase() {
    return window.SKYHUNT_SUPABASE || null;
  }

  function getUser() {
    try {
      return window.SKYHUNT_AUTH && window.SKYHUNT_AUTH.getUser
        ? window.SKYHUNT_AUTH.getUser()
        : null;
    } catch (_) {
      return null;
    }
  }

  async function getScanCount() {
    const sb = getSupabase();
    const user = getUser();
    if (!sb || !user) return 0;
    try {
      const { data, error } = await sb.rpc("get_aviationstack_calls");
      if (!error && data !== null && data !== undefined) {
        return Math.max(0, Number(data) || 0);
      }
      const res = await sb
        .from("profiles")
        .select("aviationstack_calls")
        .eq("id", user.id)
        .maybeSingle();
      if (res.error) {
        console.warn("[SKYHUNT Quota] read failed:", res.error.message);
        return 0;
      }
      return Math.max(0, Number(res.data?.aviationstack_calls) || 0);
    } catch (e) {
      console.warn("[SKYHUNT Quota] getScanCount failed", e);
      return 0;
    }
  }

  async function remainingScans() {
    return Math.max(0, FREE_SCAN_LIMIT - (await getScanCount()));
  }

  async function isQuotaExhausted() {
    return (await getScanCount()) >= FREE_SCAN_LIMIT;
  }

  /**
   * Record one successful scan on the account.
   * Returns the new count, or throws AVIATIONSTACK_QUOTA only when really at limit.
   */
  async function recordSuccessfulScan() {
    const sb = getSupabase();
    const user = getUser();
    if (!sb || !user) {
      const err = new Error("Sign in to use live flight tracking.");
      err.code = "AUTH_REQUIRED";
      throw err;
    }

    // Prefer atomic RPC
    try {
      const { data, error } = await sb.rpc("consume_aviationstack_call");
      if (!error && data !== null && data !== undefined) {
        const n = Number(data);
        if (Number.isFinite(n) && n > 0) return n;
        if (n === -1 || n === 0) {
          // Distinguish real limit vs session/RPC issue
          const used = await getScanCount();
          if (used >= FREE_SCAN_LIMIT) {
            const err = new Error(
              "You have used all " + FREE_SCAN_LIMIT +
              " free scans on this account. Live radar, hunting and tracking are paused."
            );
            err.code = "AVIATIONSTACK_QUOTA";
            throw err;
          }
          // Under limit but RPC returned -1 → usually auth.uid() missing; do not block
          console.warn("[SKYHUNT Quota] consume RPC returned", data, "with used=", used);
          return used;
        }
      }
      if (error) console.warn("[SKYHUNT Quota] consume RPC:", error.message);
    } catch (e) {
      if (e && e.code === "AVIATIONSTACK_QUOTA") throw e;
      console.warn("[SKYHUNT Quota] consume RPC exception", e);
    }

    // Fallback: read + update column
    const used = await getScanCount();
    if (used >= FREE_SCAN_LIMIT) {
      const err = new Error(
        "You have used all " + FREE_SCAN_LIMIT +
        " free scans on this account. Live radar, hunting and tracking are paused."
      );
      err.code = "AVIATIONSTACK_QUOTA";
      throw err;
    }
    const next = used + 1;
    const { error: upErr } = await sb
      .from("profiles")
      .update({
        aviationstack_calls: next,
        updated_at: new Date().toISOString()
      })
      .eq("id", user.id);
    if (upErr) {
      console.warn("[SKYHUNT Quota] profile update failed:", upErr.message);
      // Do not hard-block the product if accounting fails
      return next;
    }
    return next;
  }

  function showLimitNotice() {
    const backdrop = document.getElementById("apiLimitBackdrop");
    if (backdrop) {
      backdrop.classList.add("show");
      backdrop.setAttribute("aria-hidden", "false");
      return;
    }
    const t = document.querySelector("#collectorToast");
    if (t) {
      t.textContent = "Free scan limit reached (" + FREE_SCAN_LIMIT + "). Tracking is paused.";
      t.classList.add("show");
      clearTimeout(t._t);
      t._t = setTimeout(function () {
        t.classList.remove("show");
      }, 4000);
    }
  }

  function hideLimitNotice() {
    const backdrop = document.getElementById("apiLimitBackdrop");
    if (backdrop) {
      backdrop.classList.remove("show");
      backdrop.setAttribute("aria-hidden", "true");
    }
  }

  async function assertCanScan() {
    const user = getUser();
    if (!user) {
      if (window.SKYHUNT_AUTH && typeof window.SKYHUNT_AUTH.requireAuth === "function") {
        window.SKYHUNT_AUTH.requireAuth("live tracking");
      }
      const err = new Error("Sign in to use live flight tracking.");
      err.code = "AUTH_REQUIRED";
      throw err;
    }
    if (await isQuotaExhausted()) {
      showLimitNotice();
      const err = new Error(
        "You have used all " + FREE_SCAN_LIMIT +
        " free scans on this account. Live radar, hunting and tracking are paused."
      );
      err.code = "AVIATIONSTACK_QUOTA";
      throw err;
    }
  }

  async function all() {
    if (snapshot && Date.now() < expires) return snapshot;
    if (pending) return pending;
    pending = (async () => {
      await assertCanScan();
      const response = await fetch("./api/flights", {
        signal: AbortSignal.timeout(60000)
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Aviationstack is unavailable.");
      }
      // Count only after a successful load
      try {
        await recordSuccessfulScan();
      } catch (e) {
        if (e && e.code === "AVIATIONSTACK_QUOTA") {
          showLimitNotice();
          throw e;
        }
        // Accounting glitch should not discard good flight data
        console.warn("[SKYHUNT Quota] record after success failed", e);
      }
      snapshot = Array.isArray(data.aircraft) ? data.aircraft : [];
      expires = Date.now() + 120000;
      return snapshot;
    })();
    try {
      return await pending;
    } finally {
      pending = null;
    }
  }

  function distance(a, b, c, d) {
    const r = Math.PI / 180,
      x = (c - a) * r,
      y = (d - b) * r;
    const h =
      Math.sin(x / 2) ** 2 +
      Math.cos(a * r) * Math.cos(c * r) * Math.sin(y / 2) ** 2;
    return 6880.13 * Math.asin(Math.sqrt(Math.min(1, h)));
  }

  async function point(lat, lon, radius) {
    radius = radius == null ? 50 : radius;
    const aircraft = (await all()).filter(function (a) {
      return distance(lat, lon, a.lat, a.lon) <= radius;
    });
    return { source: source, aircraft: aircraft };
  }

  async function hex(id, selected) {
    selected = selected || {};
    const key = String(id).toLowerCase();
    // Prefer cached snapshot first (no extra scan)
    let aircraft = [];
    try {
      if (snapshot && Date.now() < expires) {
        aircraft = snapshot.filter(function (a) {
          return (a.id || a.hex) === key;
        });
      } else {
        aircraft = (await all()).filter(function (a) {
          return (a.id || a.hex) === key;
        });
      }
    } catch (e) {
      if (e && e.code === "AVIATIONSTACK_QUOTA") throw e;
      // fall through to targeted fetch if possible
    }

    if (!aircraft.length) {
      const field = selected.flightIcao
        ? "flight_icao"
        : selected.flightIata
          ? "flight_iata"
          : null;
      const value = selected.flightIcao || selected.flightIata;
      if (field && value) {
        await assertCanScan();
        const response = await fetch(
          "./api/flights?" + new URLSearchParams({ [field]: value }),
          { signal: AbortSignal.timeout(20000) }
        );
        const data = await response.json();
        if (!response.ok || !data.ok) {
          throw new Error(data.error || "Flight refresh failed.");
        }
        try {
          await recordSuccessfulScan();
        } catch (e) {
          if (e && e.code === "AVIATIONSTACK_QUOTA") {
            showLimitNotice();
            throw e;
          }
          console.warn("[SKYHUNT Quota] record after follow failed", e);
        }
        aircraft = (data.aircraft || []).filter(function (a) {
          return (a.id || a.hex) === key;
        });
      }
    }
    return { source: source, aircraft: aircraft };
  }

  function friendlyError(error) {
    if (error && (error.code === "AVIATIONSTACK_QUOTA" || error.code === "AUTH_REQUIRED")) {
      return error.message;
    }
    return (error && error.message) || "Aviationstack could not be reached.";
  }

  function wireLimitModal() {
    const backdrop = document.getElementById("apiLimitBackdrop");
    const closeBtn = document.getElementById("apiLimitClose");
    const okBtn = document.getElementById("apiLimitOk");
    if (closeBtn) closeBtn.addEventListener("click", hideLimitNotice);
    if (okBtn) okBtn.addEventListener("click", hideLimitNotice);
    if (backdrop) {
      backdrop.addEventListener("click", function (e) {
        if (e.target === backdrop) hideLimitNotice();
      });
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", wireLimitModal);
  } else {
    wireLimitModal();
  }

  window.SKYHUNT_AIRCRAFT_API = {
    source: source,
    all: all,
    point: point,
    hex: hex,
    friendlyError: friendlyError,
    getCallCount: getScanCount,
    getScanCount: getScanCount,
    remainingCalls: remainingScans,
    remainingScans: remainingScans,
    isQuotaExhausted: isQuotaExhausted,
    FREE_CALL_LIMIT: FREE_SCAN_LIMIT,
    FREE_SCAN_LIMIT: FREE_SCAN_LIMIT,
    showLimitNotice: showLimitNotice
  };
})();
