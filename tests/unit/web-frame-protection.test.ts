import { describe, expect, it } from "vitest";

import nextConfig from "../../apps/web/next.config.js";

describe("web frame protection", () => {
  // Port 3000 is reachable without the gateway, so the application itself has to refuse framing.
  it("forbids any page to show a response of the application in a frame", async () => {
    expect(await nextConfig.headers?.()).toEqual([
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
    ]);
  });
});
