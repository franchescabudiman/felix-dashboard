import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Phase 4 (Electron / Tailscale PWA) can switch to `output: "standalone"` here.
};

export default nextConfig;
