# Aviationstack free quota (per Supabase account)

Each signed-in account gets **6 free Aviationstack network calls**.
The count is stored on `public.profiles.aviationstack_calls` (not localStorage).

## Setup

1. Ensure you already ran `SUPABASE-PROFILES.sql`.
2. Run `SUPABASE-API-QUOTA.sql` in **SQL Editor**.
3. Deploy the website files from this package.

## Check usage

**Table Editor → profiles → aviationstack_calls**

## Reset a user (testing)

```sql
update public.profiles
set aviationstack_calls = 0
where email = 'user@example.com';
```
