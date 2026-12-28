/** @type {import('next').NextConfig} */
const nextConfig = {
  /* config options here */
  reactStrictMode: true,
  // Files the ID card check reads at run time, so Vercel must include them.
  outputFileTracingIncludes: {
    "/api/verify-id": [
      "./node_modules/@img/sharp-linux-x64/**/*",
      "./node_modules/@img/sharp-libvips-linux-x64/**/*",
      "./node_modules/@vladmandic/face-api/model/ssd_mobilenetv1_model*",
      "./node_modules/@vladmandic/face-api/model/face_landmark_68_model*",
      "./node_modules/@vladmandic/face-api/model/face_recognition_model*",
      "./node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm",
      "./node_modules/@tesseract.js-data/eng/4.0.0_best_int/*",
      "./node_modules/tesseract.js/src/**/*",
      "./node_modules/bmp-js/**/*",
      "./node_modules/idb-keyval/**/*",
      "./node_modules/is-url/**/*",
      "./node_modules/node-fetch/**/*",
      "./node_modules/whatwg-url/**/*",
      "./node_modules/tr46/**/*",
      "./node_modules/webidl-conversions/**/*",
      "./node_modules/regenerator-runtime/**/*",
      "./node_modules/wasm-feature-detect/**/*",
      "./node_modules/zlibjs/**/*",
      "./node_modules/tesseract.js-core/*",
    ],
  },
};

export default nextConfig;
