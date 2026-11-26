-- DonateLink — campaign spending proof (FYP-2)
-- Run this in the Supabase SQL Editor, AFTER notifications.sql and
-- campaign_edit_delete.sql. Safe to re-run.
--
-- A campaign can have hundreds of donors. Instead of proving each donation one by
-- one, the NGO uploads the receipts for what the campaign money was spent on, once,
-- and publishes them. Publishing:
--   * moves every paid donation of the campaign to Stage 5 (Completed),
--   * sends each donor ONE notification,
--   * locks the receipts so they cannot change after donors have seen them.

-- ───────────────────────────────────────────────────────────── 1. Tables
alter table public.campaigns
  add column if not exists proof_published_at timestamptz,
  add column if not exists proof_note text;

create table if not exists public.campaign_proofs (
  id           uuid primary key default gen_random_uuid(),
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  ngo_id       uuid not null references public.ngos(id) on delete cascade,
  file_url     text not null,
  file_name    text,
  amount_spent numeric not null check (amount_spent > 0),
  vendor       text,
  spent_on     date,
  description  text not null check (length(trim(description)) > 0),
  created_at   timestamptz not null default now()
);

create index if not exists campaign_proofs_campaign_idx on public.campaign_proofs (campaign_id);

alter table public.campaign_proofs enable row level security;

-- Receipts are public, like the campaigns themselves: that is the point.
drop policy if exists "anyone views campaign proofs" on public.campaign_proofs;
create policy "anyone views campaign proofs" on public.campaign_proofs
  for select using (true);

drop policy if exists "ngo adds campaign proofs" on public.campaign_proofs;
create policy "ngo adds campaign proofs" on public.campaign_proofs
  for insert with check (
    exists (select 1 from public.ngos where id = ngo_id and user_id = auth.uid())
  );

drop policy if exists "ngo removes campaign proofs" on public.campaign_proofs;
create policy "ngo removes campaign proofs" on public.campaign_proofs
  for delete using (
    exists (select 1 from public.ngos where id = ngo_id and user_id = auth.uid())
  );

-- Receipts can only be added/removed while the campaign has finished raising
-- money and its proof has not been published yet.
create or replace function public.campaign_proofs_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.campaigns%rowtype;
begin
  select * into c from public.campaigns
   where id = coalesce(new.campaign_id, old.campaign_id);
  if not found then
    raise exception 'Campaign not found';
  end if;
  if tg_op = 'INSERT' and c.ngo_id <> new.ngo_id then
    raise exception 'That campaign belongs to a different NGO';
  end if;
  if c.status = 'active' then
    raise exception 'Spending proof can be added once the campaign has finished raising money';
  end if;
  if c.proof_published_at is not null then
    raise exception 'This campaign''s proof is already published and locked';
  end if;
  if tg_op = 'INSERT' then
    new.amount_spent := round(new.amount_spent, 2);
    new.description  := trim(new.description);
    new.created_at   := now();
    return new;
  end if;
  return old;
end;
$$;

drop trigger if exists campaign_proofs_guard on public.campaign_proofs;
create trigger campaign_proofs_guard
  before insert or delete on public.campaign_proofs
  for each row execute function public.campaign_proofs_guard();

-- ───────────────────────────────────────────────────────────── 2. Quiet per-donation notices
-- Same as notifications.sql, plus one line: while a campaign proof is being
-- published, the per-donation "Stage 5" notice is skipped — the donor gets one
-- campaign notice instead.
create or replace function public.notify_donation_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ngo_user uuid;
begin
  if new.stage is not distinct from old.stage then
    return new;
  end if;
  if coalesce(current_setting('donatelink.campaign_proof', true), '') = 'on' then
    return new;
  end if;

  perform public.notify(
    new.donor_id,
    'Your donation is now at Stage ' || new.stage || ' — ' || public.stage_label(new.stage),
    public.usd(new.amount) || ' to ' || coalesce(new.ngo_name, 'the NGO') ||
      case when new.stage = 2 then ': payment confirmed.' else '.' end,
    '/donor/track/' || new.id
  );

  if old.stage = 1 and new.stage = 2 then
    select user_id into ngo_user from public.ngos where id = new.ngo_id;
    perform public.notify(
      ngo_user,
      'New donation: ' || public.usd(new.amount),
      coalesce(new.donor_name, 'A donor') || ' · ' || new.donation_type,
      '/ngo/dashboard?view=donations'
    );
  end if;

  return new;
end;
$$;

-- ───────────────────────────────────────────────────────────── 3. Publish
-- Returns how many donations were completed.
create or replace function public.publish_campaign_proof(p_campaign uuid, p_note text default null)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  c       public.campaigns%rowtype;
  d       public.donations%rowtype;
  spent   numeric;
  n_done  int := 0;
  msg     text;
  donor   record;
begin
  select * into c from public.campaigns where id = p_campaign for update;
  if not found or not exists (
    select 1 from public.ngos where id = c.ngo_id and user_id = auth.uid()
  ) then
    raise exception 'Campaign not found';
  end if;
  if c.status = 'active' then
    raise exception 'Close the campaign (or reach its goal) before publishing proof';
  end if;
  if c.proof_published_at is not null then
    raise exception 'This campaign''s proof is already published';
  end if;

  select coalesce(sum(amount_spent), 0) into spent
    from public.campaign_proofs where campaign_id = c.id;
  if spent = 0 then
    raise exception 'Add at least one receipt before publishing';
  end if;

  msg := 'Campaign "' || c.title || '" spending proof published: ' || public.usd(spent) ||
         ' spent of ' || public.usd(c.raised) || ' raised.' ||
         coalesce(' ' || nullif(trim(p_note), ''), '');

  perform set_config('donatelink.campaign_proof', 'on', true);

  -- Every paid donation that is not finished yet. A donation that was partly
  -- given to beneficiaries at Stage 4 is left for the NGO to finish by hand.
  for d in
    select * from public.donations
     where campaign_id = c.id
       and stage between 2 and 4
       and coalesce(payment_status, 'paid') = 'paid'
       and coalesce(onchain_status, 'confirmed') = 'confirmed'
       and not exists (select 1 from public.donation_payouts p where p.donation_id = donations.id)
  loop
    insert into public.donation_updates (donation_id, stage, note, proof_url)
    values (d.id, 5, msg, null);
    update public.donations
       set stage = 5, note = msg, updated_at = now()
     where id = d.id;
    n_done := n_done + 1;
  end loop;

  perform set_config('donatelink.campaign_proof', 'off', true);

  update public.campaigns
     set proof_published_at = now(),
         proof_note = nullif(trim(coalesce(p_note, '')), '')
   where id = c.id;

  -- One notice per donor, however many times they gave.
  for donor in
    select donor_id, (array_agg(id order by created_at desc))[1] as last_id
      from public.donations
     where campaign_id = c.id and stage = 5 and donor_id is not null
     group by donor_id
  loop
    perform public.notify(
      donor.donor_id,
      '📄 ' || (select org_name from public.ngos where id = c.ngo_id) || ' shared how your campaign donation was spent',
      '"' || c.title || '": ' || public.usd(spent) || ' spent of ' || public.usd(c.raised) || ' raised. See the receipts.',
      '/donor/track/' || donor.last_id || '#campaign-proof'
    );
  end loop;

  return n_done;
end;
$$;

revoke execute on function public.publish_campaign_proof(uuid, text) from public, anon;
grant execute on function public.publish_campaign_proof(uuid, text) to authenticated;
