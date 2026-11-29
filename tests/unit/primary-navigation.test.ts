import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { NextRequest } from "../../apps/web/node_modules/next/server.js";
import { GET } from "../../apps/web/app/internal/operations/gateway/route.js";

const navigation = readFileSync(resolve("apps/web/components/release-navigation.tsx"), "utf8");

const open = async (search: string): Promise<URL> => {
  const response = await GET(new NextRequest(`http://127.0.0.1:3000/internal/operations/gateway${search}`));
  return new URL(response.headers.get("location") ?? "");
};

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
    ["?to=https://example.test/", "/internal/operations"],
    ["?to=constructor", "/internal/operations"],
  ])("opens the allowed page for %j", async (search, pathname) => {
    configure("signing-secret-that-is-long-enough-for-tests");
    const target = await open(search);
    expect(target.port).toBe("8080");
    expect(target.pathname).toBe(pathname);
    expect([...target.searchParams.keys()]).toEqual(["operator_token"]);
  });

  it("stays on the app origin when the gateway is not configured", async () => {
    configure("");
    const target = await open("?to=journal");
    expect(target.port).toBe("3000");
    expect(target.pathname).toBe("/internal/journal");
  });
});
