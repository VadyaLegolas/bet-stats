import { describe, expect, it } from "vitest";

import { buildTeamEvidence, createForecast, parseEvidenceReceipt } from "../../packages/domain/src/index.js";
import { predictBaseRate, projectEvidence, replayForecast } from "../../scripts/strength-experiment/baselines.ts";
import type { Match } from "../../scripts/strength-experiment/dataset.ts";
import { rhoByPolicy } from "../../scripts/strength-experiment/walk-forward.ts";

const match = (date: string, home: string, away: string, homeGoals: number, awayGoals: number): Match => ({ league: "en.1", season: "2024-25", date, home, away, homeGoals, awayGoals });
const history = [
  match("2024-08-01", "a", "b", 2, 0), match("2024-08-08", "b", "c", 1, 1), match("2024-08-15", "c", "a", 0, 3),
  match("2024-08-22", "a", "c", 1, 0), match("2024-08-29", "b", "a", 2, 2), match("2024-09-05", "c", "b", 0, 1),
];
const target = match("2024-09-12", "a", "b", 1, 0);

describe("product model replay", () => {
  it("builds the projection the product path would: same evidence, a valid receipt and the opponent's meetings", () => {
    const projection = projectEvidence("a", "b", target.date, history);
    expect(parseEvidenceReceipt(projection.receipt)).not.toBeNull();
    expect(projection.receipt!.inputs).toHaveLength(4);
    expect(projection.components.h2h?.value).toMatchObject({ pointsPerMatch: 2 });
    expect(projection.components.goalRates?.value).toEqual({ for: 2, against: 0.5 });
    expect(projection.resolvedAsOfUtc).toBe("2024-09-12T00:00:00.000Z");
  });

  it("matches createForecast on evidence assembled directly from the rebuild's shape", () => {
    const asOf = "2024-09-12T00:00:00.000Z";
    const direct = (team: string, opponent: string) => {
      const matches = history.filter((entry) => entry.home === team || entry.away === team).map((entry) => {
        const home = entry.home === team;
        const goalsFor = home ? entry.homeGoals : entry.awayGoals;
        const goalsAgainst = home ? entry.awayGoals : entry.homeGoals;
        const visible = new Date(Date.parse(`${entry.date}T00:00:00.000Z`) + 86_400_000).toISOString();
        return { fixtureId: `${entry.date}${entry.home}`, kickoffUtc: `${entry.date}T15:00:00.000Z`, effectiveAt: visible, observedAt: visible, sourceUpdatedAt: null, payloadHash: "hash", payloadBytes: 0, teamId: team, opponentId: home ? entry.away : entry.home, venue: home ? "HOME" as const : "AWAY" as const, goalsFor, goalsAgainst, points: goalsFor > goalsAgainst ? 3 as const : goalsFor === goalsAgainst ? 1 as const : 0 as const };
      });
      const evidence = buildTeamEvidence({ teamId: team, opponentId: opponent, asOf, matches });
      const components = Object.fromEntries((["form5", "form10", "elo", "homeStrength", "awayStrength", "goalRates", "restDays", "h2h"] as const).map((kind) => [kind, { kind, ...evidence[kind] }]));
      return { teamId: team, requestedAsOf: asOf, resolvedAsOfUtc: asOf, cutoffBoundary: { observedAt: asOf }, state: "COMPLETE" as const, freshness: "FRESH" as const, buildId: team, publishedAt: asOf, receipt: evidence.receipt, coverage: evidence.receipt.sourceWindow, components: components as never };
    };
    const expected = createForecast({ fixtureId: "x", forecastSnapshotId: "x", cutoff: asOf, canonicalIdentityState: "RESOLVED", home: direct("a", "b"), away: direct("b", "a"), lineupAvailable: false, sourceReliability: 1 });
    const actual = replayForecast(target, history);
    expect(actual.expectedGoals).toEqual(expected.expectedGoals);
    expect(actual.markets).toEqual(expected.markets);
    expect(actual.modelVersion).toBe("poisson-ensemble-v1");
  });

  it("does not skip a club without history", () => {
    expect(replayForecast(match("2024-09-12", "a", "newcomer", 0, 0), history).expectedGoals.away).toBeGreaterThan(0);
  });
});

describe("base rate and rho policy", () => {
  it("counts only the league's matches strictly before the date", () => {
    const [prediction] = predictBaseRate([...history, { ...target, season: "2025-26" }, match("2024-09-12", "c", "a", 9, 0)], ["2025-26"]);
    prediction!.oneXTwo.forEach((value) => expect(value).toBeCloseTo(2 / 6, 12));
  });

  it("falls back from league to pooled to zero", () => {
    const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ lambdaHome: 1.4, lambdaAway: 1.1, homeGoals: index % 3, awayGoals: (index * 7) % 3 }));
    expect(rhoByPolicy(rows(10), () => rows(20), "2024-09-12")).toMatchObject({ rho: 0, method: "insufficient-sample-zero", sampleSize: 10 });
    expect(["pooled-fallback-v1", "insufficient-sample-zero"]).toContain(rhoByPolicy(rows(149), () => rows(400), "2024-09-12").method);
    expect(["mle-low-score-v1", "insufficient-sample-zero"]).toContain(rhoByPolicy(rows(150), () => [], "2024-09-12").method);
  });
});
