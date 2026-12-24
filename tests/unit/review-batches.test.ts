import { describe, expect, it } from "vitest";
import { buildReviewMessages, type ReviewCandidate } from "@bet-stats/domain";

import { reviewBatches } from "../../apps/api/src/modules/ai-review/review-batches.js";

const candidates = Array.from({ length: 21 }, (_, index) => ({
  key: `c${index + 1}`, home: "Хозяева", away: "Гости", competition: "Лига", kickoffAt: "2026-12-24T12:00:00Z",
}) as ReviewCandidate);

describe("review batches", () => {
  it("limits batch size and concurrency while preserving candidate keys and order", async () => {
    let active = 0;
    let peak = 0;
    const sizes: number[] = [];
    const result = await reviewBatches(candidates, async (batch) => {
      sizes.push(batch.length);
      active += 1;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active -= 1;
      return JSON.stringify({ summary: "Разбор.", picks: batch.map(({ key }) => ({ key, why: "Причина.", risks: "Риск." })) });
    });
    expect(sizes).toEqual([8, 8, 5]);
    expect(peak).toBe(2);
    expect(result?.picks.map((pick) => pick.key)).toEqual(candidates.map((candidate) => candidate.key));
  });

  it("rejects malformed batches instead of saving an incomplete review", async () => {
    await expect(reviewBatches(candidates, async () => "не JSON")).resolves.toBeNull();
  });

  it("uses a key from the current batch in the response example", () => {
    expect(buildReviewMessages(candidates.slice(8, 16))[0]?.content).toContain('"key":"c9"');
  });
});
