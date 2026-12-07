-- DonateLink — anchor Stage 4 & 5 proofs on the blockchain (FYP-2)
-- Run this in the Supabase SQL Editor. Safe to re-run.

-- Each stage update of a Polygon donation can carry the fingerprint (keccak256)
-- of its proof file and the hash of the transaction that saved it on-chain.
-- Only the server writes these columns (with the service role key), so no new
-- RLS policy is needed; the existing read policies already cover them.
alter table public.donation_updates
  add column if not exists proof_hash     text,
  add column if not exists chain_tx_hash  text,
  add column if not exists chain_error    text;
