import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as postForecast } from "./forecasts/route";
import { POST as postOdds } from "./odds/route";
import { POST as postValue } from "./value/route";

const HOST = "web.test:3000";
const context = { params: Promise.resolve({ fixtureId: "fixture-1" }) };

const routes = [
  ["forecasts", postForecast],
  ["odds", postOdds],
  ["value", postValue],
] as const;

function post(path: string, headers: Record<string, string>): NextRequest {
  return new NextRequest(`http://${HOST}/internal-api/fixtures/fixture-1/${path}`, { method: "POST", headers: { host: HOST, ...headers }, body: "{}" });
}

describe.each(routes)("POST /internal-api/fixtures/[fixtureId]/%s", (path, handler) => {
  const upstream = vi.fn(async () => new Response("{}", { status: 201, headers: { "content-type": "application/json" } }));

  beforeEach(() => {
    upstream.mockClear();
    vi.stubGlobal("fetch", upstream);
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["a cross-site fetch", { "sec-fetch-site": "cross-site" }],
    ["a same-site neighbour", { "sec-fetch-site": "same-site" }],
    ["a foreign Origin", { origin: "https://evil.test", "content-type": "text/plain" }],
    ["an opaque Origin", { origin: "null" }],
  ])("refuses %s without calling the API", async (_name, headers) => {
    const response = await handler(post(path, headers), context);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ code: "SAME_ORIGIN_REQUIRED" });
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    ["the page itself", { "sec-fetch-site": "same-origin", origin: `http://${HOST}` }],
    ["the gateway page", { origin: "http://gateway.test:8080", "x-operator-gateway-host": "gateway.test:8080" }],
    ["a local script without browser headers", {}],
  ])("forwards a request from %s", async (_name, headers) => {
    const response = await handler(post(path, headers), context);
    expect(response.status).toBe(201);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});
