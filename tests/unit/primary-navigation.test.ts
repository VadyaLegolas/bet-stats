import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { NextRequest } from "../../apps/web/node_modules/next/server.js";
import { GET } from "../../apps/web/app/internal/operations/gateway/route.js";

const navigation = readFileSync(resolve("apps/web/components/release-navigation.tsx"), "utf8");

/** The request URL carries the listen address of the web server; the browser's address is only in the headers. */
const openRaw = async (search: string, headers: Record<string, string> = { host: "127.0.0.1:3000" }): Promise<string> => {
  const response = await GET(new NextRequest(`http://0.0.0.0:3000/internal/operations/gateway${search}`, { headers }));
  return response.headers.get("location") ?? "";
};
const open = async (search: string, headers?: Record<string, string>): Promise<URL> => new URL(await openRaw(search, headers));

describe("primary navigation", () => {
  it("has the journal entry that goes through the operator gateway", () => {
    expect(navigation).toContain('label: "Журнал", href: "/internal/operations/gateway?to=journal"');
  });

  it("has one entry for the fixtures pages", () => {
    expect(navigation).not.toContain('label: "Анализ"');
    expect(navigation).not.toContain("match-analysis");
  });
});

describe("operator gateway entry route", () => {
  afterEach(() => vi.unstubAllEnvs());

  const configure = (secret: string) => {
    vi.stubEnv("OPERATOR_PROXY_SIGNING_SECRET", secret);
    vi.stubEnv("OPERATOR_BASIC_USERNAME", "operator");
    vi.stubEnv("OPERATOR_BASIC_PASSWORD", "operator-password");
    vi.stubEnv("GATEWAY_PORT", "8080");
  };

  it.each([
    ["", "/internal/operations"],
    ["?to=journal", "/internal/journal"],
    ["?to=bets", "/internal/bets"],
    ["?to=settings", "/internal/settings"],
    ["?to=ai", "/internal/ai-review"],
    ["?to=https://example.test/", "/internal/operations"],
    ["?to=constructor", "/internal/operations"],
  ])("opens the allowed page for %j", async (search, pathname) => {
    configure("signing-secret-that-is-long-enough-for-tests");
    const target = await open(search);
    expect(target.port).toBe("8080");
    expect(target.pathname).toBe(pathname);
    expect([...target.searchParams.keys()]).toEqual(["operator_token"]);
  });

  it.each([
    ["192.168.1.4:3000", "192.168.1.4"],
    ["26.191.27.125:3000", "26.191.27.125"],
    ["localhost:3000", "localhost"],
    ["[fd00::4]:3000", "[fd00::4]"],
  ])("sends a browser that opened %s to the gateway on the same address", async (host, hostname) => {
    configure("signing-secret-that-is-long-enough-for-tests");
    const target = await open("?to=journal", { host });
    expect(target.origin).toBe(`http://${hostname}:8080`);
    expect(target.pathname).toBe("/internal/journal");
  });

  it("stays on the gateway, without a token, for a browser that came through it", async () => {
    configure("signing-secret-that-is-long-enough-for-tests");
    const location = await openRaw("?to=journal", { host: "127.0.0.1:3000", "x-operator-gateway-host": "192.168.1.4:8080" });
    expect(location).toBe("/internal/journal");
  });

  it("stays on the address the browser used when the gateway is not configured", async () => {
    configure("");
    expect(await openRaw("?to=journal", { host: "192.168.1.4:3000" })).toBe("/internal/journal");
  });

  it("gives no token when the Host cannot be used", async () => {
    configure("signing-secret-that-is-long-enough-for-tests");
    expect(await openRaw("", { host: "bad host" })).toBe("/internal/operations");
  });
});
