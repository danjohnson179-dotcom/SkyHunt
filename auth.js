/* SKYHUNT Auth — email/password + magic link via Supabase
   Collects profile fields on sign-up and stores them in public.profiles.
*/
(function () {
  const AUTH_UI_ID = "skyhuntAuthModal";
  let supabase = null;
  let currentUser = null;
  let ready = false;
  const listeners = new Set();

  function notify() {
    listeners.forEach((fn) => {
      try { fn(currentUser); } catch (_) {}
    });
    updateChrome();
    updateGate();
  }

  function updateChrome() {
    const loginBtn = document.getElementById("authLoginBtn");
    const userChip = document.getElementById("authUserChip");
    const emailEl = document.getElementById("authUserEmail");
    if (!loginBtn || !userChip) return;

    if (currentUser) {
      loginBtn.style.display = "none";
      userChip.style.display = "flex";
      if (emailEl) emailEl.textContent = currentUser.email || "Account";
    } else {
      loginBtn.style.display = "";
      userChip.style.display = "none";
    }
  }

  function updateGate() {
    const gate = document.getElementById("landingGate");
    if (currentUser) {
      document.body.classList.remove("auth-gated");
      if (gate) gate.setAttribute("aria-hidden", "true");
    } else {
      document.body.classList.add("auth-gated");
      if (gate) gate.setAttribute("aria-hidden", "false");
    }
  }

  function requireAuth(featureName) {
    if (currentUser) return true;
    openModal("signin");
    const t = document.querySelector("#collectorToast");
    if (t) {
      t.textContent = featureName
        ? "Sign in to use " + featureName
        : "Sign in to continue";
      t.classList.add("show");
      clearTimeout(t._t);
      t._t = setTimeout(function () { t.classList.remove("show"); }, 2500);
    }
    return false;
  }

  function readProfileFields() {
    return {
      full_name: (document.getElementById("authFullName")?.value || "").trim(),
      phone: (document.getElementById("authPhone")?.value || "").trim(),
      address: (document.getElementById("authAddress")?.value || "").trim()
    };
  }

  function clearProfileFields() {
    const name = document.getElementById("authFullName");
    const phone = document.getElementById("authPhone");
    const address = document.getElementById("authAddress");
    if (name) name.value = "";
    if (phone) phone.value = "";
    if (address) address.value = "";
  }

  async function saveProfile(userId, email, profile) {
    if (!supabase || !userId) return { ok: false, error: "No session" };
    const row = {
      id: userId,
      email: email || null,
      full_name: profile.full_name || null,
      phone: profile.phone || null,
      address: profile.address || null,
      updated_at: new Date().toISOString()
    };
    const { error } = await supabase.from("profiles").upsert(row, { onConflict: "id" });
    if (error) {
      console.warn("[SKYHUNT Auth] Profile save failed:", error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  }

  async function ensureProfileFromMetadata(user) {
    if (!supabase || !user) return;
    const meta = user.user_metadata || {};
    if (!meta.full_name && !meta.phone && !meta.address) return;
    // Only fill missing profile once
    const { data } = await supabase.from("profiles").select("id,full_name").eq("id", user.id).maybeSingle();
    if (data && data.full_name) return;
    await saveProfile(user.id, user.email, {
      full_name: meta.full_name || "",
      phone: meta.phone || "",
      address: meta.address || ""
    });
  }

  async function init() {
    try {
      const res = await fetch("/api/config");
      const cfg = await res.json();
      if (!cfg.ok) {
        console.warn("[SKYHUNT Auth]", cfg.error || "Config unavailable");
        ready = true;
        notify();
        return;
      }
      window.__SKYHUNT_SUPABASE_URL = cfg.supabaseUrl;
      window.__SKYHUNT_SUPABASE_ANON_KEY = cfg.supabaseAnonKey;
    } catch (e) {
      console.warn("[SKYHUNT Auth] Could not load /api/config", e);
      ready = true;
      notify();
      return;
    }

    if (typeof window.supabase === "undefined" || !window.supabase.createClient) {
      console.warn("[SKYHUNT Auth] Supabase JS library not loaded");
      ready = true;
      notify();
      return;
    }

    const { createClient } = window.supabase;
    supabase = createClient(
      window.__SKYHUNT_SUPABASE_URL,
      window.__SKYHUNT_SUPABASE_ANON_KEY,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storage: window.localStorage
        }
      }
    );
    window.SKYHUNT_SUPABASE = supabase;

    const { data: { session } } = await supabase.auth.getSession();
    currentUser = session?.user ?? null;
    ready = true;
    notify();
    if (currentUser) {
      try { await ensureProfileFromMetadata(currentUser); } catch (_) {}
    }

    supabase.auth.onAuthStateChange(async (_event, session) => {
      currentUser = session?.user ?? null;
      notify();
      if (currentUser) {
        try { await ensureProfileFromMetadata(currentUser); } catch (_) {}
      }
    });
  }

  function openModal(mode) {
    mode = mode || "signin";
    const modal = document.getElementById(AUTH_UI_ID);
    const backdrop = document.getElementById("authBackdrop");
    if (!modal || !backdrop) return;
    modal.dataset.mode = mode;
    modal.classList.add("open");
    backdrop.classList.add("open");
    document.getElementById("authError")?.classList.remove("show");
    document.getElementById("authSuccess")?.classList.remove("show");

    // Title / subtitle per mode
    const title = document.getElementById("authTitle");
    const sub = document.querySelector(".authSub");
    if (mode === "signup") {
      if (title) title.textContent = "Create your SKYHUNT account";
      if (sub) sub.textContent = "Tell us a little about yourself, then choose email and password.";
    } else if (mode === "magic") {
      if (title) title.textContent = "Magic link sign in";
      if (sub) sub.textContent = "We will email you a one-time link — no password needed.";
    } else {
      if (title) title.textContent = "Sign in to SKYHUNT";
      if (sub) sub.textContent = "Save your collection across devices (coming soon) and unlock account features.";
    }

    setTimeout(function () {
      const focusId = mode === "signup" ? "authFullName" : "authEmail";
      document.getElementById(focusId)?.focus();
    }, 50);
  }

  function closeModal() {
    document.getElementById(AUTH_UI_ID)?.classList.remove("open");
    document.getElementById("authBackdrop")?.classList.remove("open");
  }

  function showError(msg) {
    const el = document.getElementById("authError");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    document.getElementById("authSuccess")?.classList.remove("show");
  }

  function showSuccess(msg) {
    const el = document.getElementById("authSuccess");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    document.getElementById("authError")?.classList.remove("show");
  }

  async function signUp(email, password, profile) {
    if (!supabase) throw new Error("Auth not ready");
    const { data, error } = await supabase.auth.signUp({
      email: email,
      password: password,
      options: {
        data: {
          full_name: profile.full_name || "",
          phone: profile.phone || "",
          address: profile.address || ""
        }
      }
    });
    if (error) throw error;

    // If email confirmation is off, we already have a session — write profile now
    const user = data.user;
    if (user && data.session) {
      await saveProfile(user.id, email, profile);
    }
    return data;
  }

  async function signIn(email, password) {
    if (!supabase) throw new Error("Auth not ready");
    const { data, error } = await supabase.auth.signInWithPassword({ email: email, password: password });
    if (error) throw error;
    return data;
  }

  async function signInWithMagicLink(email) {
    if (!supabase) throw new Error("Auth not ready");
    const { data, error } = await supabase.auth.signInWithOtp({
      email: email,
      options: { emailRedirectTo: window.location.origin }
    });
    if (error) throw error;
    return data;
  }

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    currentUser = null;
    notify();
  }

  function onAuthChange(fn) {
    listeners.add(fn);
    if (ready) fn(currentUser);
    return function () { listeners.delete(fn); };
  }

  function wireUI() {
    document.getElementById("authLoginBtn")?.addEventListener("click", function () { openModal("signin"); });
    document.getElementById("authCloseBtn")?.addEventListener("click", closeModal);
    document.getElementById("authBackdrop")?.addEventListener("click", function (e) {
      if (e.target.id === "authBackdrop") closeModal();
    });

    document.getElementById("landingSignInBtn")?.addEventListener("click", function () { openModal("signin"); });
    document.getElementById("landingSignUpBtn")?.addEventListener("click", function () { openModal("signup"); });

    document.getElementById("authSwitchToSignUp")?.addEventListener("click", function (e) {
      e.preventDefault();
      openModal("signup");
    });
    document.getElementById("authSwitchToSignIn")?.addEventListener("click", function (e) {
      e.preventDefault();
      openModal("signin");
    });
    document.getElementById("authSwitchToMagic")?.addEventListener("click", function (e) {
      e.preventDefault();
      openModal("magic");
    });

    document.getElementById("authSignInForm")?.addEventListener("submit", async function (e) {
      e.preventDefault();
      const email = document.getElementById("authEmail")?.value?.trim();
      const password = document.getElementById("authPassword")?.value;
      if (!email || !password) return showError("Email and password required.");
      try {
        await signIn(email, password);
        closeModal();
      } catch (err) {
        showError(err.message || "Sign in failed");
      }
    });

    document.getElementById("authSignUpForm")?.addEventListener("submit", async function (e) {
      e.preventDefault();
      const email = document.getElementById("authEmail")?.value?.trim();
      const password = document.getElementById("authPassword")?.value;
      const profile = readProfileFields();

      if (!profile.full_name) return showError("Please enter your full name.");
      if (!profile.phone) return showError("Please enter your phone number.");
      if (!profile.address) return showError("Please enter your address.");
      if (!email || !password) return showError("Email and password required.");
      if (password.length < 6) return showError("Password must be at least 6 characters.");

      try {
        const result = await signUp(email, password, profile);
        const user = result.user;
        if (user && user.identities && user.identities.length === 0) {
          showError("An account with this email already exists.");
        } else if (result.session) {
          clearProfileFields();
          closeModal();
        } else {
          clearProfileFields();
          showSuccess("Account created. Check your email to confirm, then sign in.");
        }
      } catch (err) {
        showError(err.message || "Sign up failed");
      }
    });

    document.getElementById("authMagicForm")?.addEventListener("submit", async function (e) {
      e.preventDefault();
      const email = document.getElementById("authEmail")?.value?.trim();
      if (!email) return showError("Email required.");
      try {
        await signInWithMagicLink(email);
        showSuccess("Magic link sent — check your email.");
      } catch (err) {
        showError(err.message || "Could not send magic link");
      }
    });

    document.getElementById("authSignOutBtn")?.addEventListener("click", async function () {
      await signOut();
    });
  }

  window.SKYHUNT_AUTH = {
    init: init,
    openModal: openModal,
    closeModal: closeModal,
    signUp: signUp,
    signIn: signIn,
    signInWithMagicLink: signInWithMagicLink,
    signOut: signOut,
    onAuthChange: onAuthChange,
    requireAuth: requireAuth,
    getUser: function () { return currentUser; },
    isReady: function () { return ready; }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      wireUI();
      init();
    });
  } else {
    wireUI();
    init();
  }
})();
