import { describe, expect, it } from "vitest";

import { fitStrength, newcomerPrior, predictGoals, type StrengthMatch } from "../../packages/domain/src/strength/index.js";

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function poisson(lambda: number, next: () => number): number {
  const limit = Math.exp(-lambda);
  let goals = 0;
  for (let product = next(); product > limit; product *= next()) goals += 1;
  return goals;
}

const TRUTH = {
  alpha: { attack: 0.35, defence: 0.25 },
  bravo: { attack: 0.15, defence: 0.05 },
  charlie: { attack: -0.05, defence: -0.05 },
  delta: { attack: -0.15, defence: -0.1 },
  echo: { attack: -0.3, defence: -0.15 },
} as const;
const MU = Math.log(1.25);
const HOME = 0.25;

const day = (offset: number) => new Date(Date.UTC(2020, 0, 1) + offset * 86_400_000).toISOString().slice(0, 10);

function tournament(rounds: number, seed = 7): StrengthMatch[] {
  const next = random(seed);
  const names = Object.keys(TRUTH) as Array<keyof typeof TRUTH>;
  const matches: StrengthMatch[] = [];
  for (let round = 0; round < rounds; round += 1) {
    for (const home of names) for (const away of names) {
      if (home === away) continue;
      matches.push({
        date: day(round), home, away,
        homeGoals: poisson(Math.exp(MU + HOME + TRUTH[home].attack - TRUTH[away].defence), next),
        awayGoals: poisson(Math.exp(MU + TRUTH[away].attack - TRUTH[home].defence), next),
      });
    }
  }
  return matches;
}

const settings = { halfLifeDays: 100_000, ridge: 0.5 } as const;

describe("team strength fit", () => {
  const matches = tournament(120);
  const fit = fitStrength({ matches, asOf: day(500), ...settings });

  it("recovers known strengths and the home advantage", () => {
    for (const [name, truth] of Object.entries(TRUTH)) {
      expect(Math.abs(fit.teams[name]!.attack - truth.attack), `${name} attack`).toBeLessThan(0.1);
      expect(Math.abs(fit.teams[name]!.defence - truth.defence), `${name} defence`).toBeLessThan(0.1);
    }
    expect(Math.abs(fit.homeAdvantage - HOME)).toBeLessThan(0.1);
    expect(Math.abs(fit.mu - MU)).toBeLessThan(0.1);
    expect(fit.matchCount).toBe(matches.length);
  });

  it("ignores every match on or after the as-of date", () => {
    const asOf = day(60);
    const base = fitStrength({ matches, asOf, ...settings });
    const tampered = matches.map((match) => match.date >= asOf ? { ...match, homeGoals: 9, awayGoals: 9 } : match);
    expect(fitStrength({ matches: [...tampered, { date: asOf, home: "alpha", away: "zulu", homeGoals: 7, awayGoals: 0 }], asOf, ...settings })).toEqual(base);
    expect(base.matchCount).toBe(60 * 20);
  });

  it("does not depend on the order of the input", () => {
    expect(fitStrength({ matches: [...matches].reverse(), asOf: day(500), ...settings })).toEqual(fit);
  });

  it("halves a match weight per half-life", () => {
    const old: StrengthMatch[] = [{ date: day(0), home: "a", away: "b", homeGoals: 5, awayGoals: 0 }];
    const recent: StrengthMatch[] = [{ date: day(100), home: "a", away: "b", homeGoals: 0, awayGoals: 5 }, { date: day(100), home: "b", away: "a", homeGoals: 1, awayGoals: 1 }];
    const short = fitStrength({ matches: [...old, ...recent], asOf: day(101), halfLifeDays: 10, ridge: 1 });
    const long = fitStrength({ matches: [...old, ...recent], asOf: day(101), halfLifeDays: 100_000, ridge: 1 });
    expect(short.teams.b!.attack - short.teams.a!.attack).toBeGreaterThan(long.teams.b!.attack - long.teams.a!.attack);
  });

  it("pulls a barely seen club towards its prior as the penalty grows", () => {
    const extra: StrengthMatch[] = [0, 1, 2].map((offset) => ({ date: day(offset), home: "newbie", away: "echo", homeGoals: 4, awayGoals: 0 }));
    const priors = { newbie: { attack: -0.4, defence: -0.3 } };
    const distance = (ridge: number) => Math.abs(fitStrength({ matches: [...matches, ...extra], asOf: day(500), halfLifeDays: 100_000, ridge, priors }).teams.newbie!.attack - priors.newbie.attack);
    expect(distance(50)).toBeLessThan(distance(0.5));
    expect(distance(10_000)).toBeLessThan(0.01);
  });

  it("fails loudly without history or with an unusable setting", () => {
    expect(() => fitStrength({ matches, asOf: day(0), ...settings })).toThrow("STRENGTH_NO_HISTORY");
    expect(() => fitStrength({ matches, asOf: day(500), halfLifeDays: 0, ridge: 1 })).toThrow("STRENGTH_INVALID_SETTING");
    expect(() => fitStrength({ matches, asOf: day(500), halfLifeDays: 100, ridge: 0 })).toThrow("STRENGTH_INVALID_SETTING");
    const goalless: StrengthMatch[] = [{ date: day(0), home: "a", away: "b", homeGoals: 0, awayGoals: 0 }];
    expect(() => fitStrength({ matches: goalless, asOf: day(1), ...settings })).toThrow("STRENGTH_NOT_CONVERGED");
  });
});

describe("newcomer prior", () => {
  const season = (label: string, offset: number, clubs: readonly [string, string, string], weakGoals: number) => ({
    season: label,
    matches: clubs.flatMap((home, index) => clubs.filter((away) => away !== home).map((away, other) => ({
      date: day(offset + index * 2 + other), home, away,
      homeGoals: home === clubs[2] ? weakGoals : 2, awayGoals: away === clubs[2] ? weakGoals : 2,
    }))),
  });
  const first = season("s1", 0, ["a", "b", "c"], 1);
  const second = season("s2", 100, ["a", "b", "weak"], 0);
  const third = season("s3", 200, ["a", "b", "strong"], 6);
  const prior = (asOf: string, seasons = [first, second, third]) => newcomerPrior({ seasons, asOf, ...settings });

  it("is neutral before any completed season with newcomers", () => {
    expect(prior(day(100))).toEqual({ attack: 0, defence: 0 });
    expect(prior(day(102))).toEqual({ attack: 0, defence: 0 });
  });

  it("averages the first-season strength of earlier newcomers only", () => {
    const afterSecond = prior(day(200));
    expect(afterSecond.attack).toBeLessThan(0);
    expect(prior(day(203))).toEqual(afterSecond);
    expect(prior(day(200), [first, second])).toEqual(afterSecond);
    expect(prior(day(300)).attack).toBeGreaterThan(afterSecond.attack);
  });
});

describe("goal expectation", () => {
  const fit = { mu: Math.log(1.2), homeAdvantage: 0.2, teams: { a: { attack: 0.3, defence: 0.1 }, b: { attack: -0.2, defence: -0.4 } }, priors: {}, iterations: 1, matchCount: 1 };

  it("combines attack, defence and home advantage", () => {
    const goals = predictGoals(fit, "a", "b", { attack: 0, defence: 0 });
    expect(goals.home).toBeCloseTo(1.2 * Math.exp(0.2 + 0.3 + 0.4), 12);
    expect(goals.away).toBeCloseTo(1.2 * Math.exp(-0.2 - 0.1), 12);
  });

  it("uses the fallback for an unseen club and stays within the product bounds", () => {
    expect(predictGoals(fit, "a", "unseen", { attack: -9, defence: -9 })).toEqual({ home: 4, away: 0.2 });
  });
});
