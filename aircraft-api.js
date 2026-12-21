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

  /**
   * Redeem a one-time code managed in Supabase (public.redeem_codes).
   * On success, reduces aviationstack_calls (min 0), granting more free scans.
   * Returns { ok, credits, message, ... } or throws on network/auth issues.
   */
  async function redeemCode(code) {
    const sb = getSupabase();
    const user = getUser();
    if (!sb || !user) {
      const err = new Error("Sign in to redeem a code.");
      err.code = "AUTH_REQUIRED";
      throw err;
    }
    const trimmed = String(code || "").trim();
    if (!trimmed) {
      return { ok: false, error: "empty_code", message: "Enter a redeem code." };
    }
    const { data, error } = await sb.rpc("redeem_code", { p_code: trimmed });
    if (error) {
      console.warn("[SKYHUNT Redeem] RPC failed:", error.message);
      return {
        ok: false,
        error: "rpc_error",
        message: error.message || "Could not redeem code. Try again."
      };
    }
    // data is jsonb from the function
    if (data && typeof data === "object") {
      return data;
    }
    return { ok: false, error: "unknown", message: "Unexpected response from server." };
  }

  function showRedeemModal() {
    hideLimitNotice();
    const backdrop = document.getElementById("redeemBackdrop");
    if (!backdrop) return;
    const input = document.getElementById("redeemCodeInput");
    const errEl = document.getElementById("redeemError");
    const okEl = document.getElementById("redeemSuccess");
    if (input) input.value = "";
    if (errEl) {
      errEl.textContent = "";
      errEl.classList.remove("show");
    }
    if (okEl) {
      okEl.textContent = "";
      okEl.classList.remove("show");
    }
    backdrop.classList.add("show");
    backdrop.setAttribute("aria-hidden", "false");
    if (input) setTimeout(function () { input.focus(); }, 50);
  }

  function hideRedeemModal() {
    const backdrop = document.getElementById("redeemBackdrop");
    if (backdrop) {
      backdrop.classList.remove("show");
      backdrop.setAttribute("aria-hidden", "true");
    }
  }

  function wireLimitModal() {
    const backdrop = document.getElementById("apiLimitBackdrop");
    const closeBtn = document.getElementById("apiLimitClose");
    const okBtn = document.getElementById("apiLimitOk");
    const redeemOpenBtn = document.getElementById("apiLimitRedeemBtn");
    if (closeBtn) closeBtn.addEventListener("click", hideLimitNotice);
    if (okBtn) okBtn.addEventListener("click", hideLimitNotice);
    if (redeemOpenBtn) {
      redeemOpenBtn.addEventListener("click", function () {
        showRedeemModal();
      });
    }
    if (backdrop) {
      backdrop.addEventListener("click", function (e) {
        if (e.target === backdrop) hideLimitNotice();
      });
    }
  }

  function wireRedeemModal() {
    const backdrop = document.getElementById("redeemBackdrop");
    const closeBtn = document.getElementById("redeemClose");
    const form = document.getElementById("redeemForm");
    const input = document.getElementById("redeemCodeInput");
    const errEl = document.getElementById("redeemError");
    const okEl = document.getElementById("redeemSuccess");
    const submitBtn = document.getElementById("redeemSubmitBtn");

    function setError(msg) {
      if (okEl) {
        okEl.textContent = "";
        okEl.classList.remove("show");
      }
      if (errEl) {
        errEl.textContent = msg || "";
        if (msg) errEl.classList.add("show");
        else errEl.classList.remove("show");
      }
    }
    function setSuccess(msg) {
      if (errEl) {
        errEl.textContent = "";
        errEl.classList.remove("show");
      }
      if (okEl) {
        okEl.textContent = msg || "";
        if (msg) okEl.classList.add("show");
        else okEl.classList.remove("show");
      }
    }

    if (closeBtn) closeBtn.addEventListener("click", hideRedeemModal);
    if (backdrop) {
      backdrop.addEventListener("click", function (e) {
        if (e.target === backdrop) hideRedeemModal();
      });
    }
    if (form) {
      form.addEventListener("submit", async function (e) {
        e.preventDefault();
        const code = input ? input.value : "";
        setError("");
        setSuccess("");
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = "Redeeming…";
        }
        try {
          const user = getUser();
          if (!user) {
            hideRedeemModal();
            if (window.SKYHUNT_AUTH && typeof window.SKYHUNT_AUTH.requireAuth === "function") {
              window.SKYHUNT_AUTH.requireAuth("redeem a code");
            }
            return;
          }
          const result = await redeemCode(code);
          if (result && result.ok) {
            setSuccess(result.message || ("+" + (result.credits || 6) + " scans added."));
            if (input) input.value = "";
            // Soft refresh of limit UI state is automatic on next scan
          } else {
            setError((result && result.message) || "Could not redeem this code.");
          }
        } catch (err) {
          if (err && err.code === "AUTH_REQUIRED") {
            hideRedeemModal();
            if (window.SKYHUNT_AUTH && typeof window.SKYHUNT_AUTH.requireAuth === "function") {
              window.SKYHUNT_AUTH.requireAuth("redeem a code");
            }
            return;
          }
          setError((err && err.message) || "Something went wrong. Try again.");
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = "Redeem";
          }
        }
      });
    }

    // Optional entry points elsewhere in the UI
    document.querySelectorAll("[data-open-redeem]").forEach(function (el) {
      el.addEventListener("click", function (e) {
        e.preventDefault();
        showRedeemModal();
      });
    });
  }

  function wireAllModals() {
    wireLimitModal();
    wireRedeemModal();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", wireAllModals);
  } else {
    wireAllModals();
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
    showLimitNotice: showLimitNotice,
    redeemCode: redeemCode,
    showRedeemModal: showRedeemModal,
    hideRedeemModal: hideRedeemModal
  };
})();
