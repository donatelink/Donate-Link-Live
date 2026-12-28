import Link from "next/link";
import { useState } from "react";
import supabase from "@/utils/supabase";

const FIELDS = [
  { key: "front", label: "ID card front" },
  { key: "back", label: "ID card back" },
  { key: "selfie", label: "Your own photo", hint: "Clear photo of your face" },
];
const MIN_CHECK_MS = 30000;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Shrinks the photo in the browser so three pictures fit in one request.
async function toSmallJpeg(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

export default function IdVerification({ idNumber, lastReason, onVerified }) {
  const [photos, setPhotos] = useState({});
  const [checking, setChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState(lastReason || "");

  const numberOk = (idNumber || "").replace(/\D/g, "").length === 13;
  const ready = FIELDS.every((f) => photos[f.key]);

  async function pick(key, file) {
    if (!file) return;
    setErrorMsg("");
    try {
      const url = await toSmallJpeg(file);
      setPhotos((prev) => ({ ...prev, [key]: url }));
    } catch {
      setErrorMsg("We could not open that file. Please choose a JPG or PNG photo.");
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMsg("");
    setChecking(true);
    const started = Date.now();
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const res = await fetch("/api/verify-id", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify(photos),
      });
      const body = await res.json().catch(() => ({}));
      if (body.status === "verified") {
        await wait(Math.max(0, MIN_CHECK_MS - (Date.now() - started)));
        onVerified();
        return;
      }
      setErrorMsg(body.reason || body.error || "Something went wrong. Please try again.");
    } catch {
      setErrorMsg("Could not reach the server. Check your internet and try again.");
    }
    setChecking(false);
  }

  return (
    <section className="mt-6 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-6">
      <h2 className="text-base font-semibold text-zinc-900">Verify your ID card</h2>
      <p className="mt-1 text-sm text-zinc-600">
        Upload your Pakistani ID card and a photo of yourself. You can request money after your ID
        is verified. Your pictures are private.
      </p>

      {errorMsg && !checking && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {!numberOk ? (
        <p className="mt-4 text-sm text-zinc-700">
          First add your 13-digit CNIC number in{" "}
          <Link href="/beneficiary/settings" className="font-semibold text-emerald-700 underline">
            Settings
          </Link>
          .
        </p>
      ) : checking ? (
        <div role="status" className="mt-6 flex items-center gap-3 text-sm font-medium text-zinc-700">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
          Checking your ID… please keep this page open.
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4">
          <div className="grid gap-4 sm:grid-cols-3">
            {FIELDS.map((f) => (
              <label key={f.key} className="block cursor-pointer text-sm font-medium text-zinc-700">
                {f.label}
                <span className="mt-1 flex h-36 items-center justify-center overflow-hidden rounded-lg border border-dashed border-zinc-300 bg-zinc-50 text-xs font-normal text-zinc-500 focus-within:ring-2 focus-within:ring-emerald-300 hover:border-emerald-500">
                  {photos[f.key] ? (
                    <img src={photos[f.key]} alt={f.label} className="h-full w-full object-contain" />
                  ) : (
                    f.hint || "Choose a photo"
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => pick(f.key, e.target.files?.[0])}
                  />
                </span>
              </label>
            ))}
          </div>
          <button
            type="submit"
            disabled={!ready}
            className="mt-5 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:enabled:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-zinc-300"
          >
            Verify my ID
          </button>
        </form>
      )}
    </section>
  );
}
