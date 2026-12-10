// Saves a Stage 4 or 5 proof of a crypto donation on the DonationRegistry
// contract of the chain it was paid on (Polygon Amoy or Ethereum Sepolia). The browser calls this right after the NGO (or an admin) advances
// the stage; the server signs with the stage-updater wallet, so the NGO never
// needs MetaMask or gas. What goes on-chain is the keccak256 fingerprint of the
// proof file: anyone holding the file can re-hash it and compare.
import { Contract, JsonRpcProvider, Wallet, ZeroHash, keccak256 } from "ethers";
import registryArtifact from "@/utils/contract/DonationRegistry.json";
import { getChain } from "@/utils/chain";
import { chainOf } from "@/utils/amount";
import { getAdminClient, getCaller } from "@/utils/stripeServer";

export const config = { maxDuration: 60 };

const ANCHORED_STAGES = [4, 5];

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const key = process.env.STAGE_UPDATER_PRIVATE_KEY;
  if (!key) {
    return res.status(500).json({ error: "Server not configured: add STAGE_UPDATER_PRIVATE_KEY." });
  }

  let admin;
  try {
    admin = getAdminClient();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }

  const caller = await getCaller(req, admin);
  if (!caller) return res.status(401).json({ error: "Not authenticated" });

  const { updateId } = req.body || {};
  const { data: update } = await admin
    .from("donation_updates")
    .select("id, donation_id, stage, proof_url, chain_tx_hash")
    .eq("id", updateId)
    .maybeSingle();
  if (!update) return res.status(404).json({ error: "Stage update not found" });
  if (update.chain_tx_hash) {
    return res.status(200).json({ txHash: update.chain_tx_hash, already: true });
  }
  if (!ANCHORED_STAGES.includes(update.stage)) {
    return res.status(400).json({ error: "Only Stage 4 and 5 proofs are saved on-chain." });
  }

  const { data: donation } = await admin
    .from("donations")
    .select("id, ngo_id, onchain_donation_id, onchain_status, payment_method, chain")
    .eq("id", update.donation_id)
    .maybeSingle();
  if (!donation) return res.status(404).json({ error: "Donation not found" });
  const chainKey = chainOf(donation);
  if (!chainKey || donation.onchain_donation_id == null || donation.onchain_status !== "confirmed") {
    return res.status(400).json({ error: "This donation was not paid on-chain." });
  }
  const chain = getChain(chainKey);
  if (!chain.contractAddress) {
    return res.status(500).json({ error: `Server not configured: no ${chain.label} contract address.` });
  }

  // Only the NGO that owns the donation, or an admin, may anchor its proof.
  const [{ data: profile }, { data: ngo }] = await Promise.all([
    admin.from("users").select("role").eq("id", caller.id).maybeSingle(),
    admin.from("ngos").select("user_id").eq("id", donation.ngo_id).maybeSingle(),
  ]);
  if (profile?.role !== "admin" && ngo?.user_id !== caller.id) {
    return res.status(403).json({ error: "Not allowed" });
  }

  // Fingerprint the proof file itself. A split at Stage 4 has per-beneficiary
  // receipts instead of one file, so it is anchored with an empty hash.
  let proofHash = ZeroHash;
  if (update.proof_url) {
    try {
      const fileRes = await fetch(update.proof_url);
      if (!fileRes.ok) throw new Error(`HTTP ${fileRes.status}`);
      proofHash = keccak256(new Uint8Array(await fileRes.arrayBuffer()));
    } catch (err) {
      return fail(res, admin, update.id, `Could not read the proof file: ${err.message}`);
    }
  }

  try {
    const provider = new JsonRpcProvider(chain.rpcUrls[0], chain.chainId);
    const wallet = new Wallet(key.startsWith("0x") ? key : `0x${key}`, provider);
    const registry = new Contract(chain.contractAddress, registryArtifact.abi, wallet);
    const tx = await registry.recordStage(donation.onchain_donation_id, update.stage, proofHash);
    const receipt = await tx.wait(1);

    await admin
      .from("donation_updates")
      .update({ proof_hash: proofHash, chain_tx_hash: receipt.hash, chain_error: null })
      .eq("id", update.id);

    return res.status(200).json({ txHash: receipt.hash, proofHash });
  } catch (err) {
    const reason = err?.revert?.name || err?.shortMessage || err?.message || "Transaction failed";
    return fail(res, admin, update.id, reason);
  }
}

async function fail(res, admin, updateId, message) {
  await admin.from("donation_updates").update({ chain_error: message }).eq("id", updateId);
  return res.status(502).json({ error: message });
}
