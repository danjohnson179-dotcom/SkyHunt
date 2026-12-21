/* SKYHUNT Auth — email/password + magic link via Supabase
   Exposes window.SKYHUNT_AUTH with helpers used by the UI.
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

  async function init() {
    // Load public config from our own API so keys never need to be hard-coded
    try {
      const res = await fetch("/api/config");
      const cfg = await res.json();
      if (!cfg.ok) {
        console.warn("[SKYHUNT Auth]", cfg.error || "Config unavailable");
        return;
      }
      window.__SKYHUNT_SUPABASE_URL = cfg.supabaseUrl;
      window.__SKYHUNT_SUPABASE_ANON_KEY = cfg.supabaseAnonKey;
    } catch (e) {
      console.warn("[SKYHUNT Auth] Could not load /api/config", e);
      return;
    }

    // Now create the client (supabase-client.js must already be loaded)
    if (typeof window.supabase === "undefined" || !window.supabase.createClient) {
      console.warn("[SKYHUNT Auth] Supabase JS library not loaded");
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

    // Restore session
    const { data: { session } } = await supabase.auth.getSession();
    currentUser = session?.user ?? null;
    ready = true;
    notify();

    // Keep UI in sync
    supabase.auth.onAuthStateChange((_event, session) => {
      currentUser = session?.user ?? null;
      notify();
    });
  }

  function openModal(mode = "signin") {
    const modal = document.getElementById(AUTH_UI_ID);
    const backdrop = document.getElementById("authBackdrop");
    if (!modal || !backdrop) return;
    modal.dataset.mode = mode;
    modal.classList.add("open");
    backdrop.classList.add("open");
    document.getElementById("authError")?.classList.remove("show");
    document.getElementById("authSuccess")?.classList.remove("show");
    // focus email
    setTimeout(() => document.getElementById("authEmail")?.focus(), 50);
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

  async function signUp(email, password) {
    if (!supabase) throw new Error("Auth not ready");
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    return data;
  }

  async function signIn(email, password) {
    if (!supabase) throw new Error("Auth not ready");
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  }

  async function signInWithMagicLink(email) {
    if (!supabase) throw new Error("Auth not ready");
    const { data, error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: window.location.origin
      }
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
    return () => listeners.delete(fn);
  }

  // Wire UI once DOM is ready
  function wireUI() {
    document.getElementById("authLoginBtn")?.addEventListener("click", () => openModal("signin"));
    document.getElementById("authCloseBtn")?.addEventListener("click", closeModal);
    document.getElementById("authBackdrop")?.addEventListener("click", (e) => {
      if (e.target.id === "authBackdrop") closeModal();
    });

    // Mode toggles
    document.getElementById("authSwitchToSignUp")?.addEventListener("click", (e) => {
      e.preventDefault();
      openModal("signup");
    });
    document.getElementById("authSwitchToSignIn")?.addEventListener("click", (e) => {
      e.preventDefault();
      openModal("signin");
    });
    document.getElementById("authSwitchToMagic")?.addEventListener("click", (e) => {
      e.preventDefault();
      openModal("magic");
    });

    // Forms
    document.getElementById("authSignInForm")?.addEventListener("submit", async (e) => {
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

    document.getElementById("authSignUpForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = document.getElementById("authEmail")?.value?.trim();
      const password = document.getElementById("authPassword")?.value;
      if (!email || !password) return showError("Email and password required.");
      if (password.length < 6) return showError("Password must be at least 6 characters.");
      try {
        const { user } = await signUp(email, password);
        if (user?.identities?.length === 0) {
          showError("An account with this email already exists.");
        } else {
          showSuccess("Check your email to confirm your account, then sign in.");
        }
      } catch (err) {
        showError(err.message || "Sign up failed");
      }
    });

    document.getElementById("authMagicForm")?.addEventListener("submit", async (e) => {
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

    document.getElementById("authSignOutBtn")?.addEventListener("click", async () => {
      await signOut();
    });
  }

  // Public API
  window.SKYHUNT_AUTH = {
    init,
    openModal,
    closeModal,
    signUp,
    signIn,
    signInWithMagicLink,
    signOut,
    onAuthChange,
    getUser: () => currentUser,
    isReady: () => ready
  };

  // Boot
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      wireUI();
      init();
    });
  } else {
    wireUI();
    init();
  }
})();
