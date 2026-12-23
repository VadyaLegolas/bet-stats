import { describe, expect, it, vi } from "vitest";

import { fillRow, latestForecastId, loadSts, readRow, saveRow } from "./quick-odds-model";

describe("readRow", () => {
  it("takes only fully filled markets and canonicalizes the odds", () => {
    expect(readRow({ HOME: "2,10", DRAW: "3.40", AWAY: "3" })).toEqual({
      books: [{ market: "ONE_X_TWO", selections: [{ selection: "HOME", decimalOdds: "2.1" }, { selection: "DRAW", decimalOdds: "3.4" }, { selection: "AWAY", decimalOdds: "3" }] }],
      error: null,
    });
    expect(readRow({})).toEqual({ books: [], error: null });
  });

  it("refuses a half-filled market and odds of one or less", () => {
    expect(readRow({ HOME: "2.1" }).error).toContain("1X2");
    expect(readRow({ YES: "1", NO: "2" }).error).toContain("Обе забьют");
    expect(readRow({ OVER_2_5: "abc", UNDER_2_5: "2" }).books).toEqual([]);
  });
});

describe("latestForecastId", () => {
  it("picks the newest cutoff", () => {
    expect(latestForecastId([{ id: "a", cutoff: "2026-12-01T00:00:00.000Z" }, { id: "b", cutoff: "2026-12-02T00:00:00.000Z" }])).toBe("b");
    expect(latestForecastId([])).toBeNull();
  });
});

describe("saveRow", () => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const books = readRow({ YES: "1.9", NO: "1.9" }).books;

  it("stores the book, then compares every selection with the latest forecast", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/forecasts")) return reply([{ id: "f1", cutoff: "2026-12-01T00:00:00.000Z" }]);
      if (url.endsWith("/odds")) return reply({ oddsSnapshotId: "o1" }, 201);
      const { selection } = JSON.parse(String(init?.body)) as { selection: string };
      return reply({ outcome: selection === "YES" ? "VALUE_CANDIDATE" : "NO_VALUE", edge: selection === "YES" ? "0.2" : "-0.2" });
    });
    const result = await saveRow(fetchImpl as unknown as typeof fetch, "fx 1", "book", books);
    expect(result).toEqual({ ok: true, candidates: 1, suspicious: true });
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      "/internal-api/fixtures/fx%201/forecasts", "/internal-api/fixtures/fx%201/odds", "/internal-api/fixtures/fx%201/value", "/internal-api/fixtures/fx%201/value",
    ]);
  });

  it("reports the server code of a refusal", async () => {
    const fetchImpl = async (url: string) => (url.endsWith("/forecasts") ? reply([{ id: "f1", cutoff: "x" }]) : reply({ code: "FIXTURE_STARTED" }, 409));
    expect(await saveRow(fetchImpl as unknown as typeof fetch, "a", "book", books)).toEqual({ ok: false, code: "FIXTURE_STARTED" });
  });
});

describe("fillRow", () => {
  const odds = { HOME: "2.25", DRAW: "3.25", AWAY: "3.20", OVER_2_5: "1.90", UNDER_2_5: "1.90" };
  it("fills empty markets and leaves an absent one empty", () => {
    const row = fillRow({}, {}, odds);
    expect(row).toMatchObject({ filled: 2, kept: 0, fields: { ...odds, YES: "", NO: "" } });
    expect(readRow(row.fields).books).toHaveLength(2);
  });
  it("keeps a market with any typed value whole", () => {
    expect(fillRow({ HOME: "2.5" }, {}, odds)).toMatchObject({ filled: 1, kept: 1, fields: { HOME: "2.5", OVER_2_5: "1.90" } });
    expect(fillRow({ HOME: "2.5" }, {}, odds).fields.DRAW).toBeUndefined();
  });
  it("refreshes loaded prices, removes withdrawn ones and keeps an edited one", () => {
    const first = fillRow({}, {}, odds);
    expect(fillRow(first.fields, first.loaded, { ...odds, HOME: "2.30" }).fields.HOME).toBe("2.30");
    expect(fillRow(first.fields, first.loaded, {}).fields).toMatchObject({ HOME: "", OVER_2_5: "" });
    expect(fillRow({ ...first.fields, HOME: "2.40" }, first.loaded, { ...odds, HOME: "2.30" }).fields.HOME).toBe("2.40");
  });
});

describe("loadSts", () => {
  const answer = (body: unknown, status: number) => loadSts((async () => new Response(JSON.stringify(body), { status })) as typeof fetch);
  it("returns the items or a message for the operator", async () => {
    expect(await answer({ items: [] }, 200)).toEqual({ items: [] });
    expect(await answer({ code: "NOT_CONFIGURED" }, 503)).toEqual({ error: expect.stringContaining("PROPLINE_API_KEY") });
    expect(await answer({ message: "Not found" }, 404)).toEqual({ error: expect.stringContaining("Не удалось") });
    expect(await answer({ message: "Cannot POST /internal/sts-odds", statusCode: 404 }, 404)).toEqual({ error: expect.stringContaining("Перезапустите") });
    expect(await loadSts((async () => { throw new Error("offline"); }) as typeof fetch)).toEqual({ error: expect.stringContaining("Не удалось") });
  });
});
