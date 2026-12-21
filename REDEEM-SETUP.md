# Redeem codes (extra free scans)

Users can enter a one-time code to receive **6 extra free scans** (or another amount you set on the code). After a successful redeem, the code is invalidated.

## 1. Run SQL in Supabase

1. Open your project → **SQL Editor** → **New query**
2. Paste and run `SUPABASE-REDEEM-CODES.sql`
3. Confirm the function exists: Table Editor / Database → Functions → `redeem_code`

Requires `public.profiles` and `aviationstack_calls` (from `SUPABASE-PROFILES.sql` + `SUPABASE-API-QUOTA.sql`).

## 2. Create codes

In **SQL Editor**:

```sql
insert into public.redeem_codes (code, credits, note)
values
  ('SKYHUNT-DEMO', 6, 'Test code'),
  ('EXTRA-SCANS-01', 6, null);
```

- `code` — what the user types (matched case-insensitively)
- `credits` — how many scans to grant (default 6)
- `is_active` — set `false` to disable without redeeming

## 3. How granting works

Redeem lowers `profiles.aviationstack_calls` by `credits` (not below 0).  
The free limit remains 6 used scans max, so reducing the used count restores remaining scans.

Example: user has used 6/6 → redeem 6 → used becomes 0 → 6 scans available again.

## 4. Deploy site files

Changed / added:

- `SUPABASE-REDEEM-CODES.sql` — table + `redeem_code()` RPC
- `aircraft-api.js` — redeem RPC client + modal wiring
- `index.html` — redeem modal + “Have a redeem code?” on limit dialog + small Redeem card on Flight ID
- `styles.css` — styles for secondary button and redeem card
- `REDEEM-SETUP.md` — this guide

## 5. Test

1. Sign in
2. Exhaust free scans (or set `aviationstack_calls = 6` on the profile)
3. Open the limit dialog → **Have a redeem code?**  
   or Collection → Flight ID → **Redeem code**
4. Enter an active code → success message
5. In Supabase: code row shows `redeemed_at` / `redeemed_by`; profile `aviationstack_calls` is lower

## Admin checks

```sql
-- Status of codes
select code, credits, is_active, redeemed_at, redeemed_by
from public.redeem_codes
order by created_at desc;

-- Disable a code
update public.redeem_codes
set is_active = false
where lower(code) = lower('SKYHUNT-DEMO');
```
