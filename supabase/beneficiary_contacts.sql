-- DonateLink — beneficiary contact numbers sent with a Stage 4 / 5 proof
-- Run this in the Supabase SQL Editor. Safe to re-run.

alter table public.donation_updates
  add column if not exists beneficiary_contacts text[];

-- Digits only, each 11, 12 or 14 long. Older updates have none (null), which is allowed.
alter table public.donation_updates
  drop constraint if exists beneficiary_contacts_format;
alter table public.donation_updates
  add constraint beneficiary_contacts_format check (
    beneficiary_contacts is null
    or array_to_string(beneficiary_contacts, ',')
       ~ '^([0-9]{11}|[0-9]{12}|[0-9]{14})(,([0-9]{11}|[0-9]{12}|[0-9]{14}))*$'
  );

-- Make the new column visible to the app straight away.
notify pgrst, 'reload schema';
