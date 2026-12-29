-- DonateLink — a contact number for each beneficiary a donation is given to
-- Run this in the Supabase SQL Editor AFTER donation_payouts.sql. Safe to re-run.
--
-- The donor sees the number next to the person's amount and receipt, and whether
-- it is the one in the beneficiary's own profile or one typed by the NGO.
-- Older payouts have no number (null), which is allowed.

alter table public.donation_payouts
  add column if not exists contact text,
  add column if not exists contact_from_profile boolean not null default false;

-- Digits only, 11, 12 or 14 long (same rule as beneficiary_contacts).
alter table public.donation_payouts drop constraint if exists payout_contact_format;
alter table public.donation_payouts add constraint payout_contact_format
  check (contact is null or contact ~ '^([0-9]{11}|[0-9]{12}|[0-9]{14})$');

-- 03001234567, 923001234567 and 00923001234567 are the same number.
create or replace function public.phone_core(n text)
returns text
language sql
immutable
as $$
  select regexp_replace(regexp_replace(coalesce(n, ''), '[^0-9]', '', 'g'), '^(0092|92|0)', '');
$$;

-- The database decides where the number came from, whatever the page sends.
create or replace function public.payout_contact_source()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.contact_from_profile := new.contact is not null and exists (
    select 1
    from public.beneficiary_requests r
    join public.beneficiary_profiles p on p.user_id = r.beneficiary_id
    where r.id = new.beneficiary_request_id
      and public.phone_core(p.phone) = public.phone_core(new.contact)
  );
  return new;
end;
$$;

drop trigger if exists payout_contact_source on public.donation_payouts;
create trigger payout_contact_source
  before insert on public.donation_payouts
  for each row execute function public.payout_contact_source();

-- Make the new columns visible to the app straight away.
notify pgrst, 'reload schema';
