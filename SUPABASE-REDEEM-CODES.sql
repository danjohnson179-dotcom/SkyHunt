-- SKYHUNT — redeem codes for extra free scans
-- Run once in Supabase → SQL Editor → New query → Run
-- Requires public.profiles + aviationstack_calls from SUPABASE-API-QUOTA.sql

-- 1) Redeem codes table
create table if not exists public.redeem_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  credits integer not null default 6 check (credits > 0),
  is_active boolean not null default true,
  redeemed_by uuid references auth.users (id) on delete set null,
  redeemed_at timestamptz,
  created_at timestamptz not null default now(),
  note text
);

-- Case-insensitive unique code
create unique index if not exists redeem_codes_code_unique
  on public.redeem_codes (lower(code));

create index if not exists redeem_codes_active_idx
  on public.redeem_codes (is_active)
  where is_active = true and redeemed_at is null;

-- 2) RLS — users cannot read/write codes directly (use RPC only)
alter table public.redeem_codes enable row level security;

drop policy if exists "No direct access to redeem_codes" on public.redeem_codes;
-- Intentionally no policies for authenticated/anon: only service role / security definer RPC

-- 3) Atomic redeem: validates code, marks used, grants credits (reduces used scan count)
--    Returns jsonb: { ok, credits, remaining, message } or raises on hard errors
create or replace function public.redeem_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  row public.redeem_codes%rowtype;
  used integer;
  grant_amt integer;
  new_used integer;
begin
  if uid is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'auth_required',
      'message', 'Sign in to redeem a code.'
    );
  end if;

  if p_code is null or length(trim(p_code)) = 0 then
    return jsonb_build_object(
      'ok', false,
      'error', 'empty_code',
      'message', 'Enter a redeem code.'
    );
  end if;

  -- Lock matching active, unused code
  select * into row
  from public.redeem_codes
  where lower(code) = lower(trim(p_code))
    and is_active = true
    and redeemed_at is null
  for update;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'error', 'invalid_code',
      'message', 'This code is invalid or has already been used.'
    );
  end if;

  -- Ensure profile row exists
  insert into public.profiles (id, aviationstack_calls)
  values (uid, 0)
  on conflict (id) do nothing;

  select coalesce(aviationstack_calls, 0) into used
  from public.profiles
  where id = uid;

  grant_amt := greatest(1, coalesce(row.credits, 6));
  new_used := greatest(0, used - grant_amt);

  update public.profiles
  set
    aviationstack_calls = new_used,
    updated_at = now()
  where id = uid;

  update public.redeem_codes
  set
    is_active = false,
    redeemed_by = uid,
    redeemed_at = now()
  where id = row.id;

  return jsonb_build_object(
    'ok', true,
    'credits', grant_amt,
    'used_before', used,
    'used_after', new_used,
    'message', 'Code redeemed. You received ' || grant_amt || ' extra scans.'
  );
end;
$$;

revoke all on function public.redeem_code(text) from public;
grant execute on function public.redeem_code(text) to authenticated;
grant execute on function public.redeem_code(text) to anon;

-- 4) How to create codes (run as project owner in SQL Editor):
--
-- insert into public.redeem_codes (code, credits, note)
-- values
--   ('SKYHUNT-WELCOME', 6, 'Launch promo'),
--   ('EXTRA-SCANS-01', 6, null);
--
-- Deactivate without redeem:
-- update public.redeem_codes set is_active = false where code = 'SKYHUNT-WELCOME';
--
-- List status:
-- select code, credits, is_active, redeemed_at, redeemed_by from public.redeem_codes order by created_at desc;
--
