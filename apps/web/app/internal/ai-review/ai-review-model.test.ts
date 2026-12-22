import { describe, expect, it } from "vitest";

import type { ReviewCandidate, ReviewItem } from "@bet-stats/domain/ai-review";

import { checkSummary, experimentalText, isDoubtful, ranked, scoreText, todayIn, verdictText } from "./ai-review-model";

const candidate = (key: string, patch: Partial<ReviewCandidate> = {}): ReviewCandidate => ({
  key, kind: "VALUE", fixtureId: key, kickoffAt: "2026-12-16T19:00:00.000Z", competition: "Serie A", home: "А", away: "Б",
  market: "ONE_X_TWO", selection: "HOME", probability: 0.52, decimalOdds: 2.15, edge: 0.12, expectedValue: null, marketProbability: null, expectedGoals: null, factors: null, experimentalProbability: null, ...patch,
});

describe("ai review model", () => {
  it("compares the second opinion with the app and the odds", () => {
    expect(experimentalText(candidate("c1"))).toBe("эксперимент: нет расчёта");
    expect(experimentalText(candidate("c1", { experimentalProbability: 0.45 }))).toBe("эксперимент 45 %: расходится, по нему перевеса нет");
    expect(experimentalText(candidate("c1", { experimentalProbability: 0.55 }))).toBe("эксперимент 55 %: совпадает");
  });

  it("keeps the order of the server", () => {
    const review: ReviewItem = {
      id: "r", from: "2026-12-14", to: "2026-12-20", model: "m", createdAt: "2026-12-13T10:00:00.000Z", status: "DONE", errorCode: null,
      candidates: [candidate("c1"), candidate("c2"), candidate("c3", { kind: "LIKELY" })],
      answer: { summary: "", picks: [{ key: "c2", why: "да", risks: "нет" }] },
    };
    expect(ranked(review, "VALUE").map((entry) => [entry.candidate.key, entry.why])).toEqual([["c1", ""], ["c2", "да"]]);
    expect(ranked(review, "LIKELY").map((entry) => entry.candidate.key)).toEqual(["c3"]);
  });

  it("shows the verdict with the score and counts only decided predictions", () => {
    expect(verdictText({ verdict: "HIT", score: "2:1" })).toBe("Счёт 2:1. ✓ Сыграл");
    expect(verdictText({ verdict: "PENDING", score: null })).toBe("Результата ещё нет");
    const checks = { c1: { verdict: "HIT", score: "2:1" }, c2: { verdict: "MISS", score: "0:0" }, c3: { verdict: "PUSH", score: "1:0" } } as const;
    expect(checkSummary([candidate("c1"), candidate("c2"), candidate("c3"), candidate("c4")], checks))
      .toBe("Сыграло 1 из 2. Без результата: 1. Загрузите результаты на странице «Матчи» и проверьте ещё раз. Возвратов: 1.");
  });

  it("compares the score of all reviews with the expectation and warns about small samples", () => {
    expect(scoreText({ decided: 23, hit: 15, expected: 13.7, pending: 2 })).toBe("По всем разборам без повторов сыграло 15 из 23, по расчёту ожидалось около 14. Ждут результата: 2. Данных пока мало для выводов.");
    expect(scoreText({ decided: 0, hit: 0, expected: 0, pending: 3 })).toContain("появится");
  });

  it("doubts a large edge, except for a handicap", () => {
    expect(isDoubtful(candidate("c1"))).toBe(true);
    expect(isDoubtful(candidate("c1", { edge: 0.05 }))).toBe(false);
    expect(isDoubtful(candidate("c1", { market: "ASIAN_HANDICAP:-1" }))).toBe(false);
  });

  it("counts days in Warsaw", () => {
    expect(todayIn("Europe/Warsaw", 1, new Date("2026-12-12T23:30:00Z"))).toBe("2026-12-14");
  });
});
