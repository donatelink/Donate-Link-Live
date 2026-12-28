/** @type {import('next').NextConfig} */
const nextConfig = {
  /* config options here */
  reactStrictMode: true,
  // Files the ID card check reads at run time, so Vercel must include them.
  outputFileTracingIncludes: {
    "/api/verify-id": [
      "./node_modules/@vladmandic/face-api/model/ssd_mobilenetv1_model*",
      "./node_modules/@vladmandic/face-api/model/face_landmark_68_model*",
      "./node_modules/@vladmandic/face-api/model/face_recognition_model*",
      "./node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm",
      "./node_modules/@tesseract.js-data/eng/4.0.0_best_int/*",
      "./node_modules/tesseract.js/src/**/*",
      "./node_modules/tesseract.js-core/*lstm*",
    ],
  },
};

export default nextConfig;
