import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Local-only server: gzip would only buffer the streamed replies and the live-update stream.
  compress: false,
  // Phase 4 (Electron / Tailscale PWA) can switch to `output: "standalone"` here.
};

export default nextConfig;
