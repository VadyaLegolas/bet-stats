import { describe, expect, it } from "vitest";

import { buildReviewMessages, checkPrediction, parseReviewAnswer, parseReviewRequest, selectReviewCandidates, type ReviewFixture } from "@bet-stats/domain";

const fixture = (id: string, patch: Partial<ReviewFixture> = {}): ReviewFixture => ({
  fixtureId: id, kickoffAt: "2026-12-16T19:00:00.000Z", competition: "Serie A", home: `Home ${id}`, away: `Away ${id}`,
  probabilities: {
    ONE_X_TWO: [{ selection: "HOME", probability: 0.6 }, { selection: "DRAW", probability: 0.25 }, { selection: "AWAY", probability: 0.15 }],
    OVER_UNDER_2_5: [{ selection: "OVER_2_5", probability: 0.52 }, { selection: "UNDER_2_5", probability: 0.48 }],
  },
  receipts: [],
  experimental: null,
  ...patch,
});
const receipt = (patch = {}) => ({ market: "ONE_X_TWO", selection: "HOME", outcome: "VALUE_CANDIDATE", modelProbability: 0.6, decimalOdds: 2.15, edge: 0.12, expectedValue: 0.29, ...patch });
const experimental = { oneXTwo: { home: 0.45, draw: 0.3, away: 0.25 }, over25: 0.5, bothTeamsScore: 0.5 };

describe("parseReviewRequest", () => {
  const request = { from: "2026-12-14", to: "2026-12-20", model: "google/gemma-4-31b-it:free" };
  it("accepts a period of up to 14 days with a free model", () => {
    expect(parseReviewRequest(request)).toEqual(request);
    expect(parseReviewRequest({ ...request, to: "2026-12-27" })).not.toBeNull();
  });
  it.each([
    ["a paid model", { model: "openai/gpt-5" }],
    ["reversed dates", { to: "2026-12-13" }],
    ["15 days", { to: "2026-12-28" }],
    ["an impossible date", { from: "2026-02-30" }],
    ["an extra key", { key: "x" }],
  ])("refuses %s", (_name, patch) => {
    expect(parseReviewRequest({ ...request, ...patch })).toBeNull();
  });
});

describe("selectReviewCandidates", () => {
  it("takes value receipts with an edge, and likely outcomes only for matches without odds", () => {
    const candidates = selectReviewCandidates([
      fixture("a", { receipts: [receipt()], experimental }),
      fixture("b", { receipts: [receipt({ outcome: "NO_VALUE" })] }),
      fixture("c"),
    ]);
    expect(candidates.map((entry) => [entry.key, entry.kind, entry.fixtureId, entry.selection])).toEqual([
      ["c1", "VALUE", "a", "HOME"],
      ["c2", "LIKELY", "c", "HOME"],
    ]);
    expect(candidates[0]).toMatchObject({ probability: 0.6, decimalOdds: 2.15, edge: 0.12, experimentalProbability: 0.45 });
    expect(candidates[1]).toMatchObject({ decimalOdds: null, edge: null, experimentalProbability: null });
  });

  it("leaves out outcomes below 55 %", () => {
    expect(selectReviewCandidates([fixture("a", { probabilities: { ONE_X_TWO: [{ selection: "HOME", probability: 0.54 }] } })])).toEqual([]);
  });
});

describe("model answer", () => {
  const candidates = selectReviewCandidates([fixture("a", { receipts: [receipt()], experimental }), fixture("b")]);

  it("sends only numbers of the candidates and asks for keys", () => {
    const [system, user] = buildReviewMessages(candidates);
    expect(system!.content).toContain("JSON");
    expect(user!.content).toContain('"key":"c1"');
    expect(user!.content).toContain('"experimentalPercent":45');
  });

  it("keeps known keys in the model order and drops invented numbers", () => {
    const answer = 'Вот ответ:\n```json\n{"summary":"Два варианта. Шанс 99 %!","picks":[{"key":"c2","why":"Хозяева сильнее.","risks":"Без коэффициента."},{"key":"zz","why":"x"},{"key":"c2","why":"again"},{"key":"c1","why":"Тотал 2,5 ни при чём. Выиграли 7 из 8 матчей.","risks":""}]}\n```';
    expect(parseReviewAnswer(answer, candidates)).toEqual({
      summary: "Два варианта.",
      picks: [
        { key: "c2", why: "Хозяева сильнее.", risks: "Без коэффициента." },
        { key: "c1", why: "Тотал 2,5 ни при чём.", risks: "" },
      ],
    });
  });

  it.each(["no json here", "{}", '{"picks":[{"key":"zz"}]}', "{broken"])("refuses %j", (answer) => {
    expect(parseReviewAnswer(answer, candidates)).toBeNull();
  });
});

describe("checkPrediction", () => {
  const result = (homeGoals: number | null, awayGoals: number | null, status = "FINISHED") => ({ status, homeGoals, awayGoals });
  it.each([
    ["ONE_X_TWO", "HOME", 2, 1, "HIT"],
    ["ONE_X_TWO", "DRAW", 2, 1, "MISS"],
    ["ONE_X_TWO", "AWAY", 0, 1, "HIT"],
    ["OVER_UNDER_2_5", "OVER_2_5", 2, 1, "HIT"],
    ["OVER_UNDER_2_5", "UNDER_2_5", 2, 1, "MISS"],
    ["BTTS", "NO", 2, 0, "HIT"],
    ["ASIAN_HANDICAP:-1", "HOME", 2, 1, "PUSH"],
    ["ASIAN_HANDICAP:-0.75", "HOME", 2, 1, "HALF_HIT"],
    ["ASIAN_HANDICAP:-1.25", "HOME", 2, 1, "HALF_MISS"],
    ["EXACT_SCORE", "2-1", 2, 1, "HIT"],
  ])("grades %s %s at %i:%i as %s", (market, selection, home, away, verdict) => {
    expect(checkPrediction(market, selection, result(home, away))).toEqual({ verdict, score: `${home}:${away}` });
  });

  it("says when there is nothing to compare with", () => {
    expect(checkPrediction("ONE_X_TWO", "HOME", null)).toEqual({ verdict: "PENDING", score: null });
    expect(checkPrediction("ONE_X_TWO", "HOME", result(null, null, "POSTPONED"))).toEqual({ verdict: "PENDING", score: null });
    expect(checkPrediction("ONE_X_TWO", "HOME", result(1, 0, "ABANDONED"))).toEqual({ verdict: "VOID", score: null });
    expect(checkPrediction("CORNERS", "OVER", result(1, 0))).toEqual({ verdict: "UNKNOWN", score: "1:0" });
  });
});
