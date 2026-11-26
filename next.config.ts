import type { NextConfig } from "next";

// FELIX_TARGET=cloud builds the static phone/cloud site (out/): pages only, no API routes (they are all route.ts,
// pages are .tsx). The cloud worker (src/cloud/worker.ts) serves those files and the /api/cloud routes.
const cloud = process.env.FELIX_TARGET === "cloud";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Local-only server: gzip would only buffer the streamed replies and the live-update stream.
  compress: false,
  // Names the service worker's cache, so each build starts a fresh one (public/sw.js deletes the old).
  env: { NEXT_PUBLIC_BUILD_ID: Date.now().toString(36) },
  ...(cloud ? { output: "export", pageExtensions: ["tsx"], distDir: ".next-cloud", images: { unoptimized: true } } : {}),
};

export default nextConfig;
