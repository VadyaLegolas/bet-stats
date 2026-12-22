// The product forecast as a fast pure function of its weights, so that thousands of settings can be scored.
// run.ts proves on real matches that with the current weights it equals `createForecast`.
import { FORECAST_CONFIG } from "@bet-stats/domain";

import type { Match } from "../strength-experiment/dataset.ts";
import { DAY_MS } from "../strength-experiment/walk-forward.ts";

export const WEIGHTS = ["baseHome", "baseAway", "goalRates", "elo", "form", "venue", "rest", "h2h"] as const;
export type Weights = readonly number[];
export const CURRENT: Weights = [
  FORECAST_CONFIG.baselineGoals.home, FORECAST_CONFIG.baselineGoals.away, FORECAST_CONFIG.coefficients.goalRates, FORECAST_CONFIG.coefficients.elo,
  FORECAST_CONFIG.coefficients.form, FORECAST_CONFIG.coefficients.venue, FORECAST_CONFIG.coefficients.rest, FORECAST_CONFIG.coefficients.h2h,
];

export interface Bounds { readonly signal: readonly [number, number]; readonly h2h: readonly [number, number]; readonly total: readonly [number, number] }
export const CURRENT_BOUNDS: Bounds = { signal: FORECAST_CONFIG.transformBounds, h2h: FORECAST_CONFIG.h2hBounds, total: FORECAST_CONFIG.multiplierBounds };
/** Wide enough for a clear favourite; still stops a broken signal. */
export const WIDE_BOUNDS: Bounds = { signal: [-0.6, 0.6], h2h: FORECAST_CONFIG.h2hBounds, total: [0.3, 2.2] };

/** Signals of one side in the order goalRates, elo, form, venue, rest, h2h. */
export interface Row { readonly match: Match; readonly home: readonly number[]; readonly away: readonly number[] }

interface Played { day: number; atHome: boolean; opponent: string; goalsFor: number; goalsAgainst: number; points: number }
const dayOf = (date: string) => Date.parse(`${date}T00:00:00.000Z`) / DAY_MS;
const clamp = (value: number, [low, high]: readonly [number, number]) => Math.min(high, Math.max(low, value));

function sideOf(history: readonly Played[], day: number, halfLifeDays: number | null, venueHome: boolean, opponent: string) {
  const mean = (list: readonly Played[], value: (match: Played) => number): number | null => {
    let sum = 0;
    let total = 0;
    for (const match of list) {
      const weight = halfLifeDays === null ? 1 : 0.5 ** ((day - match.day) / halfLifeDays);
      sum += weight * value(match);
      total += weight;
    }
    return total === 0 ? null : sum / total;
  };
  let elo = 1500;
  for (const match of history) {
    const expected = 1 / (1 + 10 ** ((1500 - elo - (match.atHome ? 65 : 0)) / 400));
    elo += 20 * ((match.points === 3 ? 1 : match.points === 1 ? 0.5 : 0) - expected);
  }
  const last = history.slice(-5);
  let form = 0;
  let formWeight = 0;
  last.forEach((match, index) => { const weight = 0.85 ** (last.length - index - 1); form += weight * match.points; formWeight += weight; });
  const meetings = history.filter((match) => match.opponent === opponent).slice(-10);
  return {
    goalsFor: mean(history, (match) => match.goalsFor), goalsAgainst: mean(history, (match) => match.goalsAgainst), elo,
    form: formWeight === 0 ? 1.5 : form / formWeight,
    venue: mean(history.filter((match) => match.atHome === venueHome), (match) => match.points) ?? 1.5,
    // The replay puts every kickoff at 15:00 and the cutoff at the midnight before the match.
    rest: history.length === 0 ? 5 : Math.max(0, day - history.at(-1)!.day - 15 / 24),
    h2h: meetings.length === 0 ? 1.5 : meetings.reduce((sum, match) => sum + match.points, 0) / meetings.length,
  };
}

/** `historySeasons` earlier seasons plus the current one; a forecast of day D sees only matches before D. */
export function buildRows(matches: readonly Match[], seasons: readonly string[], allSeasons: readonly string[], historySeasons: number, halfLifeDays: number | null): Row[] {
  const byTeam = new Map<string, (Played & { season: number })[]>();
  const ordered = [...matches].sort((left, right) => left.date.localeCompare(right.date));
  for (const match of ordered) {
    for (const atHome of [true, false]) {
      const team = `${match.league}|${atHome ? match.home : match.away}`;
      const goalsFor = atHome ? match.homeGoals : match.awayGoals;
      const goalsAgainst = atHome ? match.awayGoals : match.homeGoals;
      if (!byTeam.has(team)) byTeam.set(team, []);
      byTeam.get(team)!.push({ season: allSeasons.indexOf(match.season), day: dayOf(match.date), atHome, opponent: atHome ? match.away : match.home, goalsFor, goalsAgainst, points: goalsFor > goalsAgainst ? 3 : goalsFor === goalsAgainst ? 1 : 0 });
    }
  }
  return ordered.filter((match) => seasons.includes(match.season)).map((match) => {
    const day = dayOf(match.date);
    const oldest = allSeasons.indexOf(match.season) - historySeasons;
    const past = (team: string) => (byTeam.get(`${match.league}|${team}`) ?? []).filter((entry) => entry.day < day && entry.season >= oldest);
    const home = sideOf(past(match.home), day, halfLifeDays, true, match.away);
    const away = sideOf(past(match.away), day, halfLifeDays, false, match.home);
    const signals = (team: typeof home, opponent: typeof home) => [
      team.goalsFor === null || opponent.goalsAgainst === null ? 0 : ((team.goalsFor + opponent.goalsAgainst) / 2 - 1.35) / 1.35,
      (team.elo - opponent.elo) / 400, (team.form - 1.5) / 1.5, (team.venue - 1.5) / 1.5, (team.rest - opponent.rest) / 7, (team.h2h - 1.5) / 1.5,
    ];
    return { match, home: signals(home, away), away: signals(away, home) };
  });
}

export function expectedGoals(row: Row, weights: Weights, bounds: Bounds = CURRENT_BOUNDS): { home: number; away: number } {
  const side = (base: number, signals: readonly number[]) => {
    let total = 1;
    for (let index = 0; index < signals.length; index += 1) total += clamp(signals[index]! * weights[index + 2]!, index === 5 ? bounds.h2h : bounds.signal);
    return clamp(base * clamp(total, bounds.total), FORECAST_CONFIG.lambdaBounds);
  };
  return { home: side(weights[0]!, row.home), away: side(weights[1]!, row.away) };
}

export interface Markets { oneXTwo: [number, number, number]; over25: [number, number]; btts: [number, number] }

/** The 0..7 grid of independent Poisson counts with the low-score correction, normalized. */
export function marketsFrom(lambda: { home: number; away: number }, rho: number): Markets {
  const poisson = (mean: number) => { const list = [Math.exp(-mean)]; for (let goals = 1; goals <= 7; goals += 1) list.push(list[goals - 1]! * mean / goals); return list; };
  const home = poisson(lambda.home);
  const away = poisson(lambda.away);
  let mass = 0, win = 0, draw = 0, over = 0, yes = 0;
  for (let h = 0; h <= 7; h += 1) for (let a = 0; a <= 7; a += 1) {
    let p = home[h]! * away[a]!;
    if (h < 2 && a < 2) p *= h === 0 ? (a === 0 ? 1 - lambda.home * lambda.away * rho : 1 + lambda.home * rho) : a === 0 ? 1 + lambda.away * rho : 1 - rho;
    mass += p;
    if (h > a) win += p; else if (h === a) draw += p;
    if (h + a > 2) over += p;
    if (h > 0 && a > 0) yes += p;
  }
  win /= mass; draw /= mass; over /= mass; yes /= mass;
  return { oneXTwo: [win, draw, 1 - win - draw], over25: [over, 1 - over], btts: [yes, 1 - yes] };
}

/** Sum of the mean log losses of the three markets. */
export function loss(rows: readonly Row[], weights: Weights, rho: number, bounds: Bounds = CURRENT_BOUNDS): number {
  let total = 0;
  for (const row of rows) {
    const { oneXTwo, over25, btts } = marketsFrom(expectedGoals(row, weights, bounds), rho);
    const { homeGoals: h, awayGoals: a } = row.match;
    total -= Math.log(oneXTwo[h > a ? 0 : h === a ? 1 : 2]) + Math.log(over25[h + a > 2 ? 0 : 1]) + Math.log(btts[h > 0 && a > 0 ? 0 : 1]);
  }
  return total / rows.length;
}

/** Deterministic coordinate search with shrinking steps; the weights of the signals never go negative. */
export function tune(rows: readonly Row[], start: Weights, rho: number, bounds: Bounds = CURRENT_BOUNDS): { weights: Weights; loss: number } {
  let best = [...start];
  let value = loss(rows, best, rho, bounds);
  const steps = [0.08, 0.08, 0.12, 0.12, 0.06, 0.06, 0.03, 0.03];
  for (let round = 0; round < 60 && steps[0]! > 0.002; round += 1) {
    let improved = false;
    for (let index = 0; index < best.length; index += 1) for (const direction of [1, -1]) {
      const next = [...best];
      next[index] = Math.max(index < 2 ? 0.5 : 0, next[index]! + direction * steps[index]!);
      const score = loss(rows, next, rho, bounds);
      if (score < value - 1e-7) { best = next; value = score; improved = true; break; }
    }
    if (!improved) for (let index = 0; index < steps.length; index += 1) steps[index]! /= 2;
  }
  return { weights: best, loss: value };
}
