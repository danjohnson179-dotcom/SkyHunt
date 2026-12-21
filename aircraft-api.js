/* Shared Aviationstack snapshot used by the maps and aircraft features.
   Free tier: 6 network calls to /api/flights per Supabase account.
*/
(function () {
  "use strict";
  const source = "Aviationstack";
  const FREE_CALL_LIMIT = 6;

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

  async function getCallCount() {
    const sb = getSupabase();
    const user = getUser();
    if (!sb || !user) return 0;
    try {
      const { data, error } = await sb.rpc("get_aviationstack_calls");
      if (error) {
        // Fallback: read column directly
        const res = await sb
          .from("profiles")
          .select("aviationstack_calls")
          .eq("id", user.id)
          .maybeSingle();
        if (res.error) {
          console.warn("[SKYHUNT Quota]", res.error.message || error.message);
          return 0;
        }
        return Number(res.data?.aviationstack_calls) || 0;
      }
      return Number(data) || 0;
    } catch (e) {
      console.warn("[SKYHUNT Quota] getCallCount failed", e);
      return 0;
    }
  }

  async function remainingCalls() {
    const used = await getCallCount();
    return Math.max(0, FREE_CALL_LIMIT - used);
  }

  async function isQuotaExhausted() {
    return (await getCallCount()) >= FREE_CALL_LIMIT;
  }

  /** Atomically consume one call in Supabase. Returns new count or throws on limit. */
  async function consumeCall() {
    const sb = getSupabase();
    const user = getUser();
    if (!sb || !user) {
      const err = new Error("Sign in to use live Aviationstack tracking.");
      err.code = "AVIATIONSTACK_QUOTA";
      throw err;
    }
    try {
      const { data, error } = await sb.rpc("consume_aviationstack_call");
      if (error) {
        console.warn("[SKYHUNT Quota] consume RPC failed:", error.message);
        // Fallback: manual read + update (less atomic)
        const used = await getCallCount();
        if (used >= FREE_CALL_LIMIT) {
          const err = new Error(
            "You have used your 6 free Aviationstack requests. Tracking and live radar refreshes are paused on the free allowance."
          );
          err.code = "AVIATIONSTACK_QUOTA";
          throw err;
        }
        const { error: upErr } = await sb
          .from("profiles")
          .update({
            aviationstack_calls: used + 1,
            updated_at: new Date().toISOString()
          })
          .eq("id", user.id);
        if (upErr) throw upErr;
        return used + 1;
      }
      const n = Number(data);
      if (n < 0 || !Number.isFinite(n)) {
        const err = new Error(
          "You have used your 6 free Aviationstack requests. Tracking and live radar refreshes are paused on the free allowance."
        );
        err.code = "AVIATIONSTACK_QUOTA";
        throw err;
      }
      return n;
    } catch (e) {
      if (e && e.code === "AVIATIONSTACK_QUOTA") throw e;
      console.warn("[SKYHUNT Quota] consumeCall error", e);
      throw e;
    }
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
      t.textContent = "Free Aviationstack limit reached (6 calls). Tracking is paused.";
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

  async function assertQuota() {
    if (await isQuotaExhausted()) {
      showLimitNotice();
      const err = new Error(
        "You have used your 6 free Aviationstack requests. Tracking and live radar refreshes are paused on the free allowance."
      );
      err.code = "AVIATIONSTACK_QUOTA";
      throw err;
    }
  }

  async function all() {
    if (snapshot && Date.now() < expires) return snapshot;
    if (pending) return pending;
    pending = (async () => {
      await assertQuota();
      // Reserve the call in Supabase before hitting Aviationstack
      await consumeCall();
      const response = await fetch("./api/flights", {
        signal: AbortSignal.timeout(60000)
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Aviationstack is unavailable.");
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
    let aircraft = (await all()).filter(function (a) {
      return (a.id || a.hex) === key;
    });
    if (!aircraft.length) {
      const field = selected.flightIcao
        ? "flight_icao"
        : selected.flightIata
          ? "flight_iata"
          : null;
      const value = selected.flightIcao || selected.flightIata;
      if (field && value) {
        await assertQuota();
        await consumeCall();
        const response = await fetch(
          "./api/flights?" + new URLSearchParams({ [field]: value }),
          { signal: AbortSignal.timeout(20000) }
        );
        const data = await response.json();
        if (!response.ok || !data.ok) {
          throw new Error(data.error || "Flight refresh failed.");
        }
        aircraft = (data.aircraft || []).filter(function (a) {
          return (a.id || a.hex) === key;
        });
      }
    }
    return { source: source, aircraft: aircraft };
  }

  function friendlyError(error) {
    if (error && error.code === "AVIATIONSTACK_QUOTA") return error.message;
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
    getCallCount: getCallCount,
    remainingCalls: remainingCalls,
    isQuotaExhausted: isQuotaExhausted,
    FREE_CALL_LIMIT: FREE_CALL_LIMIT,
    showLimitNotice: showLimitNotice
  };
})();
