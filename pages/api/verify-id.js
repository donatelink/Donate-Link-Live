// Automatic check of a beneficiary's Pakistani ID card. It reads the card
// (tesseract.js), compares the CNIC number with the one in the profile, and
// compares the face on the card with the person's own photo (face-api).
// This is NOT a NADRA check: a well-made fake card could still pass.
import { createHash } from "crypto";
import path from "path";
import sharp from "sharp";
import * as tf from "@tensorflow/tfjs";
import { setWasmPaths } from "@tensorflow/tfjs-backend-wasm";
import * as faceapi from "@vladmandic/face-api/dist/face-api.node-wasm.js";
import { createWorker } from "tesseract.js";
import { getAdminClient, getCaller } from "@/utils/stripeServer";

export const config = {
  maxDuration: 60,
  api: { bodyParser: { sizeLimit: "4mb" } },
};

const BUCKET = "id-cards";
const MAX_FACE_DISTANCE = 0.6; // lower = more alike
const MAX_BACK_FACE_SHARE = 0.1; // a face this big means it is a photo of a person
const MAX_ATTEMPTS_PER_HOUR = 10;
const OCR_BUDGET_MS = 30000;
const MODULES = path.join(process.cwd(), "node_modules");

const DUPLICATE = "This ID card is already registered on another account.";

// A problem the beneficiary can fix (shown to them as it is).
class CheckError extends Error {}

/* ---------- images ---------- */
function decodeImage(dataUrl, label) {
  const match = /^data:image\/(?:jpeg|png|webp);base64,(.+)$/.exec(dataUrl || "");
  if (!match) throw new CheckError(`Please upload the ${label}.`);
  return Buffer.from(match[1], "base64");
}

async function cleanImage(buffer, label) {
  try {
    return await sharp(buffer, { limitInputPixels: 40e6 })
      .rotate()
      .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 90 })
      .toBuffer();
  } catch {
    throw new CheckError(`We could not open the ${label}. Please upload a JPG or PNG photo.`);
  }
}

const sha = (buffer) => createHash("sha256").update(buffer).digest("hex");

/* ---------- reading the card ---------- */
function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    row = next;
  }
  return row[b.length];
}

// Allows two misread letters, so a slightly blurry card still passes.
function hasWord(text, word) {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((w) => w.length >= word.length - 1 && editDistance(w, word) <= 2);
}

function findIdNumbers(text) {
  const d = "[0-9OoIl|SB]";
  const re = new RegExp(`${d}{5}[\\s.\\-–—_~]{0,3}${d}{7}[\\s.\\-–—_~]{0,3}${d}`, "g");
  return (text.match(re) || []).map((m) =>
    m
      .replace(/[Oo]/g, "0")
      .replace(/[Il|]/g, "1")
      .replace(/S/g, "5")
      .replace(/B/g, "8")
      .replace(/\D/g, "")
  );
}

async function readCard(image, expectedNumber) {
  const deadline = Date.now() + OCR_BUDGET_MS;
  const worker = await createWorker("eng", 1, {
    langPath: path.join(MODULES, "@tesseract.js-data/eng/4.0.0_best_int"),
    cacheMethod: "none",
    gzip: true,
  });
  const found = { pakistan: false, identity: false, number: false };
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(resolve, OCR_BUDGET_MS);
  });
  try {
    // Upright first; then a sharper pass; then sideways and upside-down photos.
    const passes = [[0, false], [0, true], [90, false], [270, false], [180, false]];
    for (const [angle, sharpen] of passes) {
      if (Date.now() > deadline) break;
      let img = sharp(image).rotate(angle).resize(1600, 1600, { fit: "inside" }).grayscale().normalise();
      if (sharpen) img = img.sharpen({ sigma: 1.5 });
      const result = await Promise.race([worker.recognize(await img.png().toBuffer()), timeout]);
      if (!result) break;
      const text = result.data.text;
      found.pakistan ||= hasWord(text, "pakistan");
      found.identity ||= hasWord(text, "identity") || hasWord(text, "national");
      found.number ||= findIdNumbers(text).includes(expectedNumber);
      if (found.pakistan && found.identity && found.number) break;
    }
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
  return found;
}

/* ---------- comparing faces ---------- */
let modelsReady = null;
function loadModels() {
  modelsReady ||= (async () => {
    setWasmPaths(path.join(MODULES, "@tensorflow/tfjs-backend-wasm/dist") + path.sep);
    await tf.setBackend("wasm");
    await tf.ready();
    const dir = path.join(MODULES, "@vladmandic/face-api/model");
    await faceapi.nets.ssdMobilenetv1.loadFromDisk(dir);
    await faceapi.nets.faceLandmark68Net.loadFromDisk(dir);
    await faceapi.nets.faceRecognitionNet.loadFromDisk(dir);
  })().catch((err) => {
    modelsReady = null;
    throw err;
  });
  return modelsReady;
}

// The biggest face in the picture, or null. Phone photos of a card may be
// sideways, so the card is also tried at other angles.
async function findFace(image, angles) {
  for (const angle of angles) {
    const upright = await sharp(image).rotate(angle).toBuffer();
    // A margin helps the detector with photos cropped tight around the face.
    const { data, info } = await sharp(upright)
      .resize(900, 900, { fit: "inside", withoutEnlargement: true })
      .extend({ top: 60, bottom: 60, left: 60, right: 60, background: "#808080" })
      .toColourspace("srgb")
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const tensor = tf.tensor3d(new Uint8Array(data), [info.height, info.width, 3], "int32");
    try {
      const faces = await faceapi
        .detectAllFaces(tensor, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.4 }))
        .withFaceLandmarks()
        .withFaceDescriptors();
      if (faces.length) {
        faces.sort((a, b) => b.detection.box.area - a.detection.box.area);
        const { box } = faces[0].detection;
        return {
          descriptor: faces[0].descriptor,
          share: box.area / ((info.width - 120) * (info.height - 120)),
        };
      }
    } finally {
      tensor.dispose();
    }
  }
  return null;
}

/* ---------- the whole check ---------- */
async function runCheck(files, idNumber) {
  const { front, back, selfie } = files;
  if (new Set([sha(front), sha(back), sha(selfie)]).size < 3) {
    throw new CheckError("Please upload three different pictures: ID front, ID back and your own photo.");
  }

  const card = await readCard(front, idNumber);
  if (!card.pakistan || !card.identity) {
    throw new CheckError(
      "The front picture does not look like a Pakistani ID card. Please upload a clear photo of the front of your card."
    );
  }
  if (!card.number) {
    throw new CheckError(
      "We could not find your CNIC number on the card. Check that the number in your profile is correct and the photo is clear."
    );
  }

  await loadModels();
  const backFace = await findFace(back, [0]);
  if (backFace && backFace.share > MAX_BACK_FACE_SHARE) {
    throw new CheckError("The back picture is a photo of a person. Please upload the back of your ID card.");
  }
  const cardFace = await findFace(front, [0, 90, 270, 180]);
  if (!cardFace) throw new CheckError("We could not see the face on the ID card. Please upload a clearer photo.");
  const ownFace = await findFace(selfie, [0]);
  if (!ownFace) throw new CheckError("We could not see your face in your own photo. Please upload a clear photo of your face.");

  const distance = faceapi.euclideanDistance(cardFace.descriptor, ownFace.descriptor);
  if (distance > MAX_FACE_DISTANCE) {
    throw new CheckError("Your photo does not match the face on the ID card.");
  }
  return Number(distance.toFixed(3));
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  let admin;
  try {
    admin = getAdminClient();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }

  const caller = await getCaller(req, admin);
  if (!caller) return res.status(401).json({ error: "Not authenticated" });

  const [profileRes, checkRes] = await Promise.all([
    admin.from("beneficiary_profiles").select("gov_id").eq("user_id", caller.id).maybeSingle(),
    admin.from("beneficiary_id_checks").select("*").eq("user_id", caller.id).maybeSingle(),
  ]);
  if (profileRes.error || checkRes.error) {
    console.error("verify-id read failed", profileRes.error || checkRes.error);
    return res.status(500).json({ error: "The ID check is not available right now." });
  }
  if (!profileRes.data) return res.status(400).json({ error: "Complete your profile first." });

  const previous = checkRes.data;
  if (previous?.status === "verified") return res.status(200).json({ status: "verified" });

  const idNumber = profileRes.data.gov_id.replace(/\D/g, "");
  if (idNumber.length !== 13) {
    return res.status(400).json({ error: "Add your 13-digit CNIC number in Settings first." });
  }

  // Count the try before doing the work, so repeated calls cannot overload the server.
  const now = new Date();
  const sameHour = previous && now - new Date(previous.attempts_since) < 3600000;
  const attempts = sameHour ? previous.attempts + 1 : 1;
  if (attempts > MAX_ATTEMPTS_PER_HOUR) {
    return res.status(429).json({ error: "Too many tries. Please wait an hour and try again." });
  }
  const save = (fields) =>
    admin.from("beneficiary_id_checks").upsert(
      {
        user_id: caller.id,
        id_number: idNumber,
        attempts,
        attempts_since: sameHour ? previous.attempts_since : now.toISOString(),
        updated_at: new Date().toISOString(),
        ...fields,
      },
      { onConflict: "user_id" }
    );
  const { error: startErr } = await save({ status: "failed", reason: null });
  if (startErr) {
    console.error("verify-id save failed", startErr);
    return res.status(500).json({ error: "The ID check is not available right now." });
  }

  const paths = [];
  try {
    const { data: taken, error: takenErr } = await admin
      .from("beneficiary_id_checks")
      .select("user_id")
      .eq("id_number", idNumber)
      .eq("status", "verified")
      .neq("user_id", caller.id)
      .limit(1);
    if (takenErr) throw takenErr;
    if (taken.length) throw new CheckError(DUPLICATE);

    const body = req.body || {};
    const files = {
      front: await cleanImage(decodeImage(body.front, "front of your ID card"), "front of your ID card"),
      back: await cleanImage(decodeImage(body.back, "back of your ID card"), "back of your ID card"),
      selfie: await cleanImage(decodeImage(body.selfie, "photo of yourself"), "photo of yourself"),
    };
    const distance = await runCheck(files, idNumber);

    // Photos are kept only when the check passes.
    for (const [name, file] of Object.entries(files)) {
      const filePath = `${caller.id}/${name}.jpg`;
      const { error } = await admin.storage
        .from(BUCKET)
        .upload(filePath, file, { contentType: "image/jpeg", upsert: true });
      if (error) throw error;
      paths.push(filePath);
    }

    const { error } = await save({
      status: "verified",
      reason: null,
      face_distance: distance,
      verified_at: new Date().toISOString(),
    });
    // The database allows one verified account per card, even if two people try at once.
    if (error?.code === "23505") throw new CheckError(DUPLICATE);
    if (error) throw error;
    return res.status(200).json({ status: "verified" });
  } catch (err) {
    if (paths.length) await admin.storage.from(BUCKET).remove(paths);
    if (err instanceof CheckError) {
      await save({ status: "failed", reason: err.message });
      return res.status(200).json({ status: "failed", reason: err.message });
    }
    console.error("verify-id failed", err);
    return res.status(500).json({ error: "Something went wrong while checking. Please try again." });
  }
}
