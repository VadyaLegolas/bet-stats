import { describe, expect, it } from "vitest";

import type { ReviewCandidate, ReviewItem } from "@bet-stats/domain/ai-review";

import { checkSummary, experimentalText, ranked, todayWarsaw, verdictText } from "./ai-review-model";

const candidate = (key: string, patch: Partial<ReviewCandidate> = {}): ReviewCandidate => ({
  key, kind: "VALUE", fixtureId: key, kickoffAt: "2026-12-16T19:00:00.000Z", competition: "Serie A", home: "А", away: "Б",
  market: "ONE_X_TWO", selection: "HOME", probability: 0.52, decimalOdds: 2.15, edge: 0.12, expectedValue: null, experimentalProbability: null, ...patch,
});

describe("ai review model", () => {
  it("compares the second opinion with the app and the odds", () => {
    expect(experimentalText(candidate("c1"))).toBe("эксперимент: нет расчёта");
    expect(experimentalText(candidate("c1", { experimentalProbability: 0.45 }))).toBe("эксперимент 45 %: расходится, по нему перевеса нет");
    expect(experimentalText(candidate("c1", { experimentalProbability: 0.55 }))).toBe("эксперимент 55 %: совпадает");
  });

  it("orders by the model and keeps what it skipped at the end", () => {
    const review: ReviewItem = {
      id: "r", from: "2026-12-14", to: "2026-12-20", model: "m", createdAt: "2026-12-13T10:00:00.000Z", status: "DONE", errorCode: null,
      candidates: [candidate("c1"), candidate("c2"), candidate("c3", { kind: "LIKELY" })],
      answer: { summary: "", picks: [{ key: "c2", why: "да", risks: "нет" }] },
    };
    expect(ranked(review, "VALUE").map((entry) => [entry.candidate.key, entry.why])).toEqual([["c2", "да"], ["c1", ""]]);
    expect(ranked(review, "LIKELY").map((entry) => entry.candidate.key)).toEqual(["c3"]);
  });

  it("shows the verdict with the score and counts only decided predictions", () => {
    expect(verdictText({ verdict: "HIT", score: "2:1" })).toBe("Счёт 2:1. ✓ Сыграл");
    expect(verdictText({ verdict: "PENDING", score: null })).toBe("Результата ещё нет");
    const checks = { c1: { verdict: "HIT", score: "2:1" }, c2: { verdict: "MISS", score: "0:0" }, c3: { verdict: "PUSH", score: "1:0" } } as const;
    expect(checkSummary([candidate("c1"), candidate("c2"), candidate("c3"), candidate("c4")], checks))
      .toBe("Сыграло 1 из 2. Без результата: 1. Загрузите результаты на странице «Матчи» и проверьте ещё раз. Возвратов: 1.");
  });

  it("counts days in Warsaw", () => {
    expect(todayWarsaw(1, new Date("2026-12-12T23:30:00Z"))).toBe("2026-12-14");
  });
});
