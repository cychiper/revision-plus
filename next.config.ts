import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow the dev server to be reached over the Tailscale tailnet
  // (e.g. https://rs-mac-mini-1.<tailnet>.ts.net via `tailscale serve`)
  // and the LAN IP, without Next.js refusing/breaking on those origins.
  allowedDevOrigins: [
    "100.100.72.58",
    "rs-mac-mini-1",
    "192.168.0.57",
  ],
};

export default nextConfig;
