-- SKYHUNT — per-account Aviationstack free-call quota (6)
-- Run once in Supabase → SQL Editor → New query → Run
-- Requires public.profiles from SUPABASE-PROFILES.sql

-- 1) Column on profiles
alter table public.profiles
  add column if not exists aviationstack_calls integer not null default 0;

-- Optional safety: never allow negative
alter table public.profiles
  drop constraint if exists profiles_aviationstack_calls_nonneg;
alter table public.profiles
  add constraint profiles_aviationstack_calls_nonneg
  check (aviationstack_calls >= 0);

-- 2) Atomic consume: returns new count, or -1 if limit reached / not signed in
--    Limit is 6 free calls per account.
create or replace function public.consume_aviationstack_call()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  new_count integer;
begin
  if uid is null then
    return -1;
  end if;

  -- Ensure a profile row exists
  insert into public.profiles (id, aviationstack_calls)
  values (uid, 0)
  on conflict (id) do nothing;

  update public.profiles
  set
    aviationstack_calls = aviationstack_calls + 1,
    updated_at = now()
  where id = uid
    and aviationstack_calls < 6
  returning aviationstack_calls into new_count;

  if new_count is null then
    return -1; -- already at or over limit
  end if;

  return new_count;
end;
$$;

revoke all on function public.consume_aviationstack_call() from public;
grant execute on function public.consume_aviationstack_call() to authenticated;
grant execute on function public.consume_aviationstack_call() to anon;

-- 3) Read helper (optional): current count for the signed-in user
create or replace function public.get_aviationstack_calls()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  c integer;
begin
  if uid is null then
    return 0;
  end if;
  select aviationstack_calls into c from public.profiles where id = uid;
  return coalesce(c, 0);
end;
$$;

revoke all on function public.get_aviationstack_calls() from public;
grant execute on function public.get_aviationstack_calls() to authenticated;
grant execute on function public.get_aviationstack_calls() to anon;

-- Done. Check Table Editor → profiles → aviationstack_calls after use.
