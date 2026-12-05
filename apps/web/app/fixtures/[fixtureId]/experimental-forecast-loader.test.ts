import { describe, expect, it } from "vitest";

import { loadExperimentalForecast } from "./experimental-forecast-loader";

const available = { state: "AVAILABLE", generatedAt: "2026-12-05T03:00:00.000Z", codeCommit: "abc1234", stale: false, leagueMissingResults: 0, oneXTwo: { home: 0.5, draw: 0.3, away: 0.2 }, over25: 0.6, bothTeamsScore: 0.55 };
const load = (fetchImpl: typeof fetch) => loadExperimentalForecast({ apiOrigin: "http://api", fixtureId: "fixture 1", headers: { "x-eligibility-region": "DE" }, fetchImpl });
const answering = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;

describe("experimental forecast loader", () => {
  it("passes a served view through and sends the eligibility headers", async () => {
    let seen: { url: string; init: RequestInit | undefined } | undefined;
    const view = await load((async (url: string, init?: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify(available)); }) as unknown as typeof fetch);
    expect(view).toEqual(available);
    expect(seen?.url).toBe("http://api/fixtures/fixture%201/experimental-forecast");
    expect(seen?.init).toMatchObject({ cache: "no-store", headers: { "x-eligibility-region": "DE" } });
  });

  it.each(["NOT_COVERED", "OUTDATED", "UNAVAILABLE", "STARTED"])("keeps the %s state", async (state) => {
    await expect(load(answering(JSON.stringify({ state })))).resolves.toEqual({ state });
  });

  it.each([
    ["a network failure", (async () => { throw new Error("down"); }) as unknown as typeof fetch],
    ["a refused request", answering(JSON.stringify(available), 403)],
    ["a body that is not JSON", answering("<html>")],
    ["an unknown state", answering(JSON.stringify({ state: "MAYBE" }))],
    ["numbers outside their range", answering(JSON.stringify({ ...available, over25: 2 }))],
    ["missing numbers", answering(JSON.stringify({ state: "AVAILABLE" }))],
  ])("is unavailable after %s", async (_name, fetchImpl) => {
    await expect(load(fetchImpl)).resolves.toEqual({ state: "UNAVAILABLE" });
  });
});
