-- DonateLink — beneficiary ID card check
-- Run this in the Supabase SQL Editor AFTER beneficiary_profiles.sql.
-- A beneficiary must pass the ID check before they can request money, and one
-- ID card can only be verified on one account. Safe to run more than once.

-- 1. The result of each check. Only the server (service role) writes here:
--    there is no insert/update policy, so nobody can mark themselves verified.
create table if not exists public.beneficiary_id_checks (
  user_id          uuid primary key references auth.users(id) on delete cascade,
  id_number        text not null,
  status           text not null check (status in ('failed', 'verified')),
  reason           text,
  face_distance    numeric,
  attempts         int not null default 0,
  attempts_since   timestamptz not null default now(),
  verified_at      timestamptz,
  updated_at       timestamptz not null default now()
);

-- One ID card = one verified account.
create unique index if not exists beneficiary_id_checks_one_account
  on public.beneficiary_id_checks (id_number) where status = 'verified';

alter table public.beneficiary_id_checks enable row level security;

drop policy if exists "beneficiary views own id check" on public.beneficiary_id_checks;
create policy "beneficiary views own id check" on public.beneficiary_id_checks
  for select using (user_id = auth.uid());

drop policy if exists "ngo views id checks of its requesters" on public.beneficiary_id_checks;
create policy "ngo views id checks of its requesters" on public.beneficiary_id_checks
  for select using (
    exists (select 1 from public.beneficiary_requests br
            join public.ngos n on n.id = br.ngo_id
            where br.beneficiary_id = beneficiary_id_checks.user_id
              and n.user_id = auth.uid())
  );

drop policy if exists "admin views all id checks" on public.beneficiary_id_checks;
create policy "admin views all id checks" on public.beneficiary_id_checks
  for select using (
    exists (select 1 from public.users
            where users.id = auth.uid() and users.role = 'admin')
  );

-- 2. Private storage for the photos. No storage policy is added on purpose:
--    only the server can open them.
insert into storage.buckets (id, name, public)
values ('id-cards', 'id-cards', false)
on conflict (id) do update set public = false;

-- 3. Is this person's ID verified, for the number now in their profile?
create or replace function public.beneficiary_id_ok(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.beneficiary_id_checks c
    join public.beneficiary_profiles p on p.user_id = c.user_id
    where c.user_id = uid
      and c.status = 'verified'
      and c.id_number = regexp_replace(p.gov_id, '[^0-9]', '', 'g')
  );
$$;
revoke execute on function public.beneficiary_id_ok(uuid) from public, anon, authenticated;

-- 4. ID number rules. Old profiles are left alone until the number is changed.
create or replace function public.check_profile_id_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  digits text := regexp_replace(new.gov_id, '[^0-9]', '', 'g');
begin
  if tg_op = 'UPDATE' and new.gov_id = old.gov_id and new.user_id = old.user_id then
    return new;
  end if;
  if digits !~ '^[0-9]{13}$' then
    raise exception 'The CNIC number must have 13 digits.';
  end if;
  if exists (select 1 from public.beneficiary_id_checks
             where user_id = new.user_id and status = 'verified' and id_number <> digits) then
    raise exception 'Your ID is already verified, so the CNIC number cannot be changed.';
  end if;
  if exists (select 1 from public.beneficiary_id_checks
             where user_id <> new.user_id and status = 'verified' and id_number = digits) then
    raise exception 'This ID card is already registered.';
  end if;
  return new;
end;
$$;

drop trigger if exists check_profile_id_number on public.beneficiary_profiles;
create trigger check_profile_id_number
  before insert or update on public.beneficiary_profiles
  for each row execute function public.check_profile_id_number();

-- 5. No verified ID = no request, and an NGO cannot verify a request without it.
create or replace function public.require_verified_id()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      -- A new request always starts at the beginning.
      new.status := 'pending';
      new.stage := 1;
      if not public.beneficiary_id_ok(new.beneficiary_id) then
        raise exception 'Verify your ID card before requesting money.';
      end if;
    end if;
  elsif new.status in ('verified', 'funded') and old.status not in ('verified', 'funded')
        and not public.beneficiary_id_ok(new.beneficiary_id) then
    raise exception 'This beneficiary has not verified their ID card yet.';
  end if;
  return new;
end;
$$;

drop trigger if exists require_verified_id on public.beneficiary_requests;
create trigger require_verified_id
  before insert or update on public.beneficiary_requests
  for each row execute function public.require_verified_id();
