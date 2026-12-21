/**
 * Public config endpoint.
 * Returns only the safe, public Supabase values so the browser can initialise the client.
 * Never put the service_role key here.
 */
export default function handler(req, res) {
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=60");
  res.setHeader("Access-Control-Allow-Origin", "*");

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const anon = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  if (!url || !anon) {
    return res.status(503).json({
      ok: false,
      error: "Supabase environment variables are not configured on this deployment."
    });
  }

  return res.status(200).json({
    ok: true,
    supabaseUrl: url,
    supabaseAnonKey: anon
  });
}
