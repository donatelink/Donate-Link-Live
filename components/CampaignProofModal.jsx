import { useEffect, useState } from "react";
import supabase from "@/utils/supabase";

const inputClass =
  "mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm text-black focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200";

const money = (n) => `$${Number(n || 0).toFixed(2)}`;

// After a campaign finishes, the NGO uploads the receipts for what its money was
// spent on and publishes them once. Publishing completes every donation in the
// campaign (Stage 5) and notifies each donor — see supabase/campaign_proofs.sql.
export default function CampaignProofModal({ open, campaign, ngo, readOnly = false, onClose, onPublished }) {
  const [proofs, setProofs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [file, setFile] = useState(null);
  const [amount, setAmount] = useState("");
  const [vendor, setVendor] = useState("");
  const [spentOn, setSpentOn] = useState("");
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const published = !!campaign?.proof_published_at;
  const locked = published || readOnly;

  async function loadProofs() {
    const { data, error } = await supabase
      .from("campaign_proofs")
      .select("*")
      .eq("campaign_id", campaign.id)
      .order("created_at", { ascending: true });
    if (error) setErrorMsg(error.message);
    setProofs(data || []);
    setLoading(false);
  }

  useEffect(() => {
    if (!open || !campaign) return;
    setLoading(true);
    setErrorMsg("");
    setNote("");
    resetForm();
    loadProofs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, campaign?.id]);

  function resetForm() {
    setFile(null);
    setAmount("");
    setVendor("");
    setSpentOn("");
    setDescription("");
  }

  if (!open || !campaign) return null;

  const spent = proofs.reduce((s, p) => s + Number(p.amount_spent), 0);
  const raised = Number(campaign.raised);
  const pct = raised > 0 ? Math.min(100, (spent / raised) * 100) : 0;

  async function addReceipt() {
    setErrorMsg("");
    if (!file) return setErrorMsg("Attach the receipt (photo or PDF).");
    if (!(Number(amount) > 0)) return setErrorMsg("Enter the amount spent.");
    if (!description.trim()) return setErrorMsg("Say what the money was spent on.");

    setBusy(true);
    const ext = (file.name.split(".").pop() || "dat").toLowerCase();
    const path = `campaigns/${campaign.id}/${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from("proofs").upload(path, file, { upsert: false });
    if (upErr) {
      setBusy(false);
      return setErrorMsg(`Upload failed: ${upErr.message}`);
    }
    const fileUrl = supabase.storage.from("proofs").getPublicUrl(path).data.publicUrl;

    const { error } = await supabase.from("campaign_proofs").insert({
      campaign_id: campaign.id,
      ngo_id: ngo.id,
      file_url: fileUrl,
      file_name: file.name,
      amount_spent: Number(amount),
      vendor: vendor.trim() || null,
      spent_on: spentOn || null,
      description: description.trim(),
    });
    setBusy(false);
    if (error) return setErrorMsg(error.message);
    resetForm();
    loadProofs();
  }

  async function removeReceipt(p) {
    if (!window.confirm(`Remove the ${money(p.amount_spent)} receipt?`)) return;
    setErrorMsg("");
    setBusy(true);
    const { error } = await supabase.from("campaign_proofs").delete().eq("id", p.id);
    setBusy(false);
    if (error) return setErrorMsg(error.message);
    loadProofs();
  }

  async function publish() {
    if (
      !window.confirm(
        `Publish ${proofs.length} receipt${proofs.length === 1 ? "" : "s"} to all ${campaign.donor_count} donor(s)?\n\n` +
          "Every paid donation in this campaign moves to Stage 5 (Completed) and each donor is notified. " +
          "Receipts are locked after publishing."
      )
    )
      return;
    setErrorMsg("");
    setBusy(true);
    const { error } = await supabase.rpc("publish_campaign_proof", {
      p_campaign: campaign.id,
      p_note: note.trim() || null,
    });
    setBusy(false);
    if (error) return setErrorMsg(error.message);
    if (onPublished) onPublished();
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 py-8" onClick={onClose}>
      <div
        className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-zinc-200 px-6 py-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-zinc-900">Spending proof · {campaign.title}</h2>
            <button
              onClick={onClose}
              aria-label="Close"
              className="rounded-full p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
          <p className="mt-1 text-sm text-zinc-600">
            {published
              ? `Published ${new Date(campaign.proof_published_at).toLocaleDateString()} — all donors can see these receipts.`
              : "Upload a receipt for each thing the campaign money paid for, then publish once to every donor."}
          </p>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{errorMsg}</div>
          )}

          {/* Spent vs raised */}
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span>
                Spent <span className="font-bold text-emerald-600">{money(spent)}</span>
                <span className="text-zinc-500"> of {money(raised)} raised</span>
              </span>
              {raised - spent > 0.005 && (
                <span className="text-xs text-amber-700">{money(raised - spent)} not yet shown</span>
              )}
              {spent - raised > 0.005 && (
                <span className="text-xs text-zinc-500">{money(spent - raised)} more than raised</span>
              )}
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-100">
              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
            </div>
          </div>

          {/* Receipts */}
          {loading ? (
            <p className="text-sm text-zinc-500">Loading…</p>
          ) : proofs.length === 0 ? (
            <p className="rounded-lg border border-dashed border-zinc-300 px-4 py-6 text-center text-sm text-zinc-500">
              No receipts yet.
            </p>
          ) : (
            <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
              {proofs.map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-zinc-900">{p.description}</p>
                    <p className="text-xs text-zinc-500">
                      {[p.vendor, p.spent_on && new Date(p.spent_on).toLocaleDateString()].filter(Boolean).join(" · ")}
                    </p>
                    <a
                      href={p.file_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-emerald-700 underline"
                    >
                      📎 {p.file_name || "View receipt"}
                    </a>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold text-zinc-900">{money(p.amount_spent)}</p>
                    {!locked && (
                      <button
                        onClick={() => removeReceipt(p)}
                        disabled={busy}
                        className="mt-1 text-xs font-semibold text-red-600 hover:text-red-800 disabled:opacity-50"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* Add a receipt */}
          {!locked && (
            <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-zinc-900">Add a receipt</p>
                <span
                  title="Coming soon: AI will read the receipt and fill these fields in for you."
                  className="rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-xs text-zinc-400"
                >
                  ✨ AI receipt reading — coming soon
                </span>
              </div>
              <input
                type="file"
                accept="image/*,application/pdf"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="block w-full text-sm text-zinc-700 file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-600 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white"
              />
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700">Amount spent (USD)</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="3200"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700">
                    Paid to <span className="text-zinc-400">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={vendor}
                    onChange={(e) => setVendor(e.target.value)}
                    placeholder="Bags Co."
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700">
                    Date <span className="text-zinc-400">(optional)</span>
                  </label>
                  <input type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} className={inputClass} />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700">What it was for</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="200 school bags"
                  className={inputClass}
                />
              </div>
              <button
                onClick={addReceipt}
                disabled={busy}
                className="rounded-lg border border-emerald-600 bg-white px-4 py-2 text-sm font-semibold text-emerald-700 hover:enabled:bg-emerald-50 disabled:opacity-50"
              >
                {busy ? "Saving…" : "+ Add receipt"}
              </button>
            </div>
          )}

          {!locked && proofs.length > 0 && (
            <div>
              <label className="block text-sm font-medium text-zinc-700">
                Message to donors <span className="text-zinc-400">(optional)</span>
              </label>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Thank you! All 200 bags were handed out on 20 Nov."
                className={inputClass}
              />
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50 px-6 py-4">
          <button
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-700 hover:enabled:border-zinc-400 disabled:opacity-50"
          >
            Close
          </button>
          {!locked && (
            <button
              onClick={publish}
              disabled={busy || proofs.length === 0}
              className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:enabled:bg-emerald-700 disabled:opacity-50"
            >
              {busy ? "Working…" : "Publish to donors"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
