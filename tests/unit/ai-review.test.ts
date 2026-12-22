import { describe, expect, it } from "vitest";

import { buildReviewMessages, checkPrediction, completeReviewAnswer, parseReviewAnswer, parseReviewRequest, readReviewWhy, reviewFactors, scoreReviews, selectReviewCandidates, type ReviewFixture } from "@bet-stats/domain";

const fixture = (id: string, patch: Partial<ReviewFixture> = {}): ReviewFixture => ({
  fixtureId: id, kickoffAt: "2026-12-16T19:00:00.000Z", competition: "Serie A", home: `Home ${id}`, away: `Away ${id}`,
  probabilities: {
    ONE_X_TWO: [{ selection: "HOME", probability: 0.6 }, { selection: "DRAW", probability: 0.25 }, { selection: "AWAY", probability: 0.15 }],
    OVER_UNDER_2_5: [{ selection: "OVER_2_5", probability: 0.52 }, { selection: "UNDER_2_5", probability: 0.48 }],
  },
  receipts: [],
  experimental: null,
  why: null,
  market: {},
  ...patch,
});
const receipt = (patch = {}) => ({ market: "ONE_X_TWO", selection: "HOME", outcome: "VALUE_CANDIDATE", modelProbability: 0.6, decimalOdds: 2.15, edge: 0.06, expectedValue: 0.29, marketProbability: 0.54, ...patch });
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
    expect(candidates[0]).toMatchObject({ probability: 0.6, decimalOdds: 2.15, edge: 0.06, marketProbability: 0.54, experimentalProbability: 0.45 });
    expect(candidates[1]).toMatchObject({ decimalOdds: null, edge: null, experimentalProbability: null });
  });

  it("orders by the more cautious of the two estimates and puts a large edge last", () => {
    const candidates = selectReviewCandidates([
      fixture("huge", { receipts: [receipt({ modelProbability: 0.8, edge: 0.2, marketProbability: 0.6 })] }),
      fixture("low", { receipts: [receipt({ modelProbability: 0.4, edge: 0.09, marketProbability: 0.31 })] }),
      fixture("high", { receipts: [receipt({ modelProbability: 0.6, edge: 0.04, marketProbability: 0.56 })] }),
      fixture("doubted", { probabilities: { BTTS: [{ selection: "YES", probability: 0.7 }] }, market: { BTTS: { YES: 0.5 } } }),
      fixture("plain"),
    ]);
    expect(candidates.map((entry) => entry.fixtureId)).toEqual(["high", "low", "huge", "plain", "doubted"]);
    expect(candidates.at(-1)!.marketProbability).toBe(0.5);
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

describe("reasons of the forecast", () => {
  const side = (values: Record<string, number>) => ({ multiplier: 1, components: Object.fromEntries(Object.entries(values).map(([key, applied]) => [key, { applied }])) });
  const why = readReviewWhy({ receipt: { expectedGoals: { home: 1.2, away: 1.4 }, adjustments: { home: side({ elo: 0.03, form: -0.09, goalRates: 0.05 }), away: side({ elo: -0.03, form: 0.01, goalRates: 0.02 }) } } });

  it("splits them into for and against the chosen outcome, the largest first", () => {
    expect(reviewFactors(why, "ONE_X_TWO", "AWAY")).toEqual({ for: ["недавняя форма лучше у гостей"], against: ["рейтинг силы выше у хозяев", "забитые и пропущенные голы в пользу хозяев", "обычное преимущество своего поля у хозяев"] });
    expect(reviewFactors(why, "OVER_UNDER_2_5", "UNDER_2_5")).toEqual({ for: ["недавняя форма обещает меньше голов"], against: ["забитые и пропущенные голы обещают больше голов"] });
  });

  it("has none for a draw, an exact score or an old receipt", () => {
    expect(reviewFactors(why, "ONE_X_TWO", "DRAW").for).toEqual([]);
    expect(reviewFactors(why, "EXACT_SCORE", "2-1").against).toEqual([]);
    expect(readReviewWhy({ receipt: {} })).toBeNull();
    expect(readReviewWhy(null)).toBeNull();
  });

  it("reach the model, and the app writes what the model left out in its own order", () => {
    const candidates = selectReviewCandidates([fixture("a", { why }), fixture("b", { receipts: [receipt({ marketProbability: 0.5, edge: 0.09 })], why })]);
    expect(buildReviewMessages(candidates)[1]!.content).toContain('"reasonsAgainst":["недавняя форма лучше у гостей"]');
    const completed = completeReviewAnswer({ summary: "Кратко.", picks: [{ key: "c2", why: "Своё.", risks: "" }] }, candidates);
    expect(completed.picks.map((pick) => pick.key)).toEqual(["c1", "c2"]);
    expect(completed.picks[0]!.why).toBe("Рейтинг силы выше у хозяев, забитые и пропущенные голы в пользу хозяев, обычное преимущество своего поля у хозяев.");
    expect(completed.picks[0]!.risks).toContain("Букмекер оценивает этот исход заметно ниже");
    expect(completed.picks[1]).toMatchObject({ why: "Своё.", risks: "Недавняя форма лучше у гостей. Коэффициент не сравнивался, выгодность неизвестна." });
  });
});

describe("scoreReviews", () => {
  it("counts a repeated prediction once and compares with the expected number", () => {
    const first = selectReviewCandidates([fixture("a"), fixture("b"), fixture("c")]);
    const results = new Map([["a", { status: "FINISHED", homeGoals: 1, awayGoals: 0 }], ["b", { status: "FINISHED", homeGoals: 0, awayGoals: 0 }]]);
    const score = scoreReviews([first, first], results);
    expect(score).toMatchObject({ decided: 2, hit: 1, pending: 1 });
    expect(score.expected).toBeCloseTo(1.2, 10);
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
