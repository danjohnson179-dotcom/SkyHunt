/* SKYHUNT — Supabase client (browser)
   Loads after the Supabase CDN script.
   Requires NEXT_PUBLIC_ or plain env-style vars injected at build time,
   or the two globals set below from your Vercel env via a tiny config.
*/
(function () {
  // These two values come from your Supabase project (Settings → API).
  // On Vercel they are available as process.env only on the server.
  // For the static frontend we inject them via a small config endpoint
  // or you can hard-code the PUBLIC ones (anon key is designed to be public).
  const SUPABASE_URL = window.__SKYHUNT_SUPABASE_URL || "";
  const SUPABASE_ANON_KEY = window.__SKYHUNT_SUPABASE_ANON_KEY || "";

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.warn("[SKYHUNT Auth] Supabase URL / anon key not configured. Auth will be disabled.");
    window.SKYHUNT_SUPABASE = null;
    return;
  }

  // createClient is provided by the CDN script
  const { createClient } = window.supabase;
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storage: window.localStorage
    }
  });

  window.SKYHUNT_SUPABASE = supabase;
})();
