import { hostname, networkInterfaces } from "node:os";
import type { NextConfig } from "next";

// The operator opens the app from other devices of the network (by address or machine name).
const localNames = [
  hostname().toLowerCase(),
  ...Object.values(networkInterfaces()).flatMap((entries) => (entries ?? []).filter((entry) => entry.family === "IPv4").map((entry) => entry.address)),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Next dev blocks requests whose Origin host differs from the initialization hostname
  // (localhost by default): opening the app via 127.0.0.1 would 403 all dev chunks/HMR.
  // Allow both local hosts so either URL works for users and tooling alike, and this machine's own network
  // addresses (read when the dev server starts) for other devices. Production builds ignore the option.
  allowedDevOrigins: ["127.0.0.1", ...localNames],
  // Port 3000 is reachable without the gateway: refuse framing here too, so a foreign page cannot borrow a click.
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
    ] }];
  },
  // Next 16 refuses a second `next dev` per dist directory (exclusive lockfile),
  // so E2E/CI stacks point NEXT_DIST_DIR at their own directory and never
  // contend with — or kill — the developer's running server on `.next`.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
};

export default nextConfig;
