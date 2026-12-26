import { describe, expect, it, vi } from "vitest";
import type { ReviewCandidate } from "@bet-stats/domain";

import { ReviewResultsLoader } from "../../apps/api/src/modules/ai-review/review-results-loader.js";
import type { ResultsSyncService } from "../../apps/api/src/modules/fixtures/results-sync.service.js";

const now = new Date("2026-12-26T15:00:00Z");
const candidate = (kickoffAt: string, competition: string) => ({ kickoffAt, competition }) as ReviewCandidate;

describe("review results loading", () => {
  it("loads only started matches' leagues and dates and deduplicates requests", async () => {
    let finish!: (value: { results: { league: string; status: "synced"; fixtures: number; results: number }[] }) => void;
    const sync = vi.fn(() => new Promise<Parameters<typeof finish>[0]>((resolve) => { finish = resolve; }));
    const loader = new ReviewResultsLoader({ sync } as unknown as ResultsSyncService);
    const candidates = [candidate("2026-12-24T20:00:00Z", "Лига"), candidate("2026-12-25T20:00:00Z", "Лига"), candidate("2026-12-27T20:00:00Z", "Будущая")];
    expect(loader.start("review", candidates, now)).toEqual({ state: "PENDING" });
    loader.start("review", candidates, now);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledWith({ competitions: ["Лига"], dateFrom: "2026-12-24", dateTo: "2026-12-25", force: true });
    finish({ results: [{ league: "Лига", status: "synced", fixtures: 2, results: 1 }] });
    await Promise.resolve();
    expect(loader.status("review", now)).toMatchObject({ state: "DONE", results: [{ results: 1 }] });
  });

  it("does not spend provider requests for future matches", () => {
    const sync = vi.fn();
    const loader = new ReviewResultsLoader({ sync } as unknown as ResultsSyncService);
    expect(loader.start("review", [candidate("2026-12-27T20:00:00Z", "Лига")], now))
      .toEqual({ state: "DONE", results: [], reason: "NO_STARTED_MATCHES" });
    expect(sync).not.toHaveBeenCalled();
  });

  it("reports provider failures without exposing error details", async () => {
    const sync = vi.fn().mockRejectedValue(new Error("secret"));
    const loader = new ReviewResultsLoader({ sync } as unknown as ResultsSyncService);
    loader.start("review", [candidate("2026-12-25T20:00:00Z", "Лига")], now);
    await Promise.resolve();
    expect(loader.status("review", now)).toEqual({ state: "FAILED", reason: "RESULTS_SYNC_FAILED" });
  });
});
