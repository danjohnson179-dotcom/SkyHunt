# Free scans (per Supabase account)

Each signed-in account gets **6 free scans**.

A **scan** is one successful network load of live flight data. It is shared across:

- Discover / Start Hunt
- Global Radar
- Nearby
- Sky Lens
- AI Finder
- Live follow refresh (when it needs a new network fetch)

Cached data (about 2 minutes) does **not** use another scan.

The counter is stored on `public.profiles.aviationstack_calls`.

## Setup

1. Run `SUPABASE-PROFILES.sql` (if you have not already).
2. Run `SUPABASE-API-QUOTA.sql`.
3. Optional: run `SUPABASE-REDEEM-CODES.sql` for one-time redeem codes (see `REDEEM-SETUP.md`).
4. Deploy the website files.

## Check usage

**Table Editor → profiles → aviationstack_calls**

## Reset a user (testing)

```sql
update public.profiles
set aviationstack_calls = 0
where email = 'user@example.com';
```
