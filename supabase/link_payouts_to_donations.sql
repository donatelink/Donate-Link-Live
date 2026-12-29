-- DonateLink — every payment to a beneficiary comes from a real donation
-- Run this in the Supabase SQL Editor AFTER donation_payouts.sql and
-- notifications.sql. Safe to run more than once.
--
-- Before: an NGO could move a beneficiary request through all 5 stages by hand,
-- so no donor knew whose money it was. Now the NGO picks the beneficiary at
-- Stage 4 of a donation, and the request is Completed by itself as soon as the
-- full amount has been received. The donation has its own end: it is Completed
-- once all of its money is given and the delivery proof is uploaded.
-- Old requests that were never paid from a donation keep their stage.

-- What has been given to a request from donations.
create or replace function public.request_received(req_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(amount), 0) from public.donation_payouts where beneficiary_request_id = req_id;
$$;
revoke execute on function public.request_received(uuid) from public, anon, authenticated;

-- ───────────────────────────────────────────── No moving a request by hand
create or replace function public.request_follows_donation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.stage < old.stage then
    raise exception 'A beneficiary request cannot go back to an earlier stage.';
  end if;
  if new.stage > old.stage or (new.status = 'funded' and old.status <> 'funded') then
    if public.request_received(new.id) < new.amount then
      raise exception 'Pay this beneficiary from a donation: move the donation to Stage 4 and choose them there.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists request_follows_donation on public.beneficiary_requests;
create trigger request_follows_donation
  before update on public.beneficiary_requests
  for each row execute function public.request_follows_donation();

-- Updates on a request are now written only by the database itself.
drop policy if exists "ngo inserts request updates" on public.beneficiary_request_updates;

-- ───────────────────────────────────────────── Complete the request by itself
-- Replaces the version in donation_payouts.sql, which stopped at Stage 4.
create or replace function public.donation_payouts_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r      public.beneficiary_requests%rowtype;
  givers int;
begin
  select * into r from public.beneficiary_requests where id = new.beneficiary_request_id;

  if r.status <> 'funded' and public.request_received(r.id) >= r.amount then
    select count(distinct donation_id) into givers
      from public.donation_payouts where beneficiary_request_id = r.id;
    update public.beneficiary_requests
       set status = 'funded', stage = 5, updated_at = now()
     where id = r.id;
    if r.stage < 4 then
      insert into public.beneficiary_request_updates (request_id, stage, note, proof_url)
      values (r.id, 4,
              'You received the full $' || r.amount || ' from ' || givers ||
              case when givers = 1 then ' donation.' else ' donations.' end,
              new.receipt_url);
    end if;
  end if;
  return new;
end;
$$;

-- Not needed any more: a request no longer waits for the donation to finish.
drop trigger if exists donation_completed_requests on public.donations;
drop function if exists public.donation_completed_requests();
drop function if exists public.complete_request_if_done(uuid, uuid);

-- Requests already paid in full from donations are completed now.
update public.beneficiary_requests
   set stage = 5, updated_at = now()
 where status = 'funded' and stage < 5 and public.request_received(id) >= amount;
