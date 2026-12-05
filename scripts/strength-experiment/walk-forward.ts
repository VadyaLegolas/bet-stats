// Walk-forward predictions of the strength model: every forecast of date D sees only matches strictly before D.
import { buildScoreMatrix, estimateDixonColesRho, isDixonColesRhoWithinBounds, dixonColesRhoBounds, DIXON_COLES_CONFIG, type DixonColesEstimationRow, type DixonColesProvenance } from "@bet-stats/domain";
import { fitStrength, newcomerPrior, predictGoals, type StrengthFit, type TeamStrength } from "@bet-stats/domain/strength";

import { LEAGUES, type LeagueCode, type Match } from "./dataset.ts";

export type ModelId = "strength" | "base-rate" | "v1" | "v2" | "v1-full-history" | "v2-full-history";
export interface Prediction { matchKey: string; league: LeagueCode; season: string; date: string; model: ModelId; oneXTwo: [number, number, number]; over25: [number, number]; btts: [number, number] }
export interface Settings { halfLifeDays: number; ridge: number }

export const DAY_MS = 86_400_000;
export const matchKey = (match: Match) => `${match.league}|${match.season}|${match.date}|${match.home}|${match.away}`;
export const dayBefore = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00.000Z`) - days * DAY_MS).toISOString().slice(0, 10);

type Grid = readonly Readonly<{ homeGoals: number; awayGoals: number; probability: number }>[];

export function marketsOf(grid: Grid): Pick<Prediction, "oneXTwo" | "over25" | "btts"> {
  let home = 0;
  let draw = 0;
  let over = 0;
  let yes = 0;
  for (const cell of grid) {
    if (cell.homeGoals > cell.awayGoals) home += cell.probability;
    else if (cell.homeGoals === cell.awayGoals) draw += cell.probability;
    if (cell.homeGoals + cell.awayGoals > 2) over += cell.probability;
    if (cell.homeGoals > 0 && cell.awayGoals > 0) yes += cell.probability;
  }
  return { oneXTwo: [home, draw, 1 - home - draw], over25: [over, 1 - over], btts: [yes, 1 - yes] };
}

/**
 * The product policy of rho (V2): a league estimate over the last 730 days from 150 rows, otherwise a pooled estimate
 * from 300 rows, otherwise zero. `rows` are expected goals of earlier dates paired with what happened.
 */
export function rhoByPolicy(leagueRows: readonly DixonColesEstimationRow[], pooledRows: () => readonly DixonColesEstimationRow[], asOf: string): DixonColesProvenance {
  const estimation = DIXON_COLES_CONFIG.dixonColes.estimation;
  const window = { windowFrom: `${dayBefore(asOf, estimation.windowDays)}T00:00:00.000Z`, windowTo: `${asOf}T00:00:00.000Z` };
  const zero: DixonColesProvenance = { rho: 0, convention: "tau-1x2-v1", method: "insufficient-sample-zero", ...window, sampleSize: leagueRows.length, tauMin: 1 };
  if (leagueRows.length >= estimation.minLeagueMatches) {
    const fitted = estimateDixonColesRho(leagueRows, { ...window, minSamples: estimation.minLeagueMatches });
    return fitted.method === "mle-low-score-v1" ? fitted : zero;
  }
  const pooled = pooledRows();
  if (pooled.length < estimation.minPooledMatches) return zero;
  const fitted = estimateDixonColesRho(pooled, { ...window, minSamples: estimation.minPooledMatches });
  return fitted.method === "mle-low-score-v1" ? { ...fitted, method: "pooled-fallback-v1", sampleSize: leagueRows.length } : zero;
}

interface LeagueState {
  readonly matches: readonly Match[];
  readonly seasons: readonly { season: string; matches: Match[] }[];
  readonly priors: Map<string, TeamStrength>;
}

function leagueState(all: readonly Match[], league: LeagueCode): LeagueState {
  const matches = all.filter((match) => match.league === league);
  const labels = [...new Set(matches.map((match) => match.season))].sort();
  return { matches, seasons: labels.map((season) => ({ season, matches: matches.filter((match) => match.season === season) })), priors: new Map() };
}

const clubs = (matches: readonly Match[]) => new Set(matches.flatMap((match) => [match.home, match.away]));

function fitAt(state: LeagueState, season: string, date: string, settings: Settings): { fit: StrengthFit; prior: TeamStrength; newcomers: ReadonlySet<string> } {
  const index = state.seasons.findIndex((entry) => entry.season === season);
  // Which clubs play this season is calendar knowledge, available before the first match.
  const previous = index > 0 ? clubs(state.seasons[index - 1]!.matches) : null;
  const newcomers = new Set(previous === null || index < 0 ? [] : [...clubs(state.seasons[index]!.matches)].filter((name) => !previous.has(name)));
  let prior = state.priors.get(season);
  if (!prior) {
    prior = newcomerPrior({ seasons: state.seasons.slice(0, Math.max(0, index)), asOf: date, ...settings });
    state.priors.set(season, prior);
  }
  const priors = Object.fromEntries([...newcomers].map((name) => [name, prior!]));
  return { fit: fitStrength({ matches: state.matches, asOf: date, priors, ...settings }), prior, newcomers };
}

const NEUTRAL: TeamStrength = { attack: 0, defence: 0 };

export function goalsFor(fitted: ReturnType<typeof fitAt>, home: string, away: string): { home: number; away: number } {
  const withFallback = { ...fitted.fit.teams };
  for (const name of [home, away]) if (!withFallback[name]) withFallback[name] = fitted.newcomers.has(name) ? fitted.prior : NEUTRAL;
  return predictGoals({ ...fitted.fit, teams: withFallback }, home, away, NEUTRAL);
}

export function predictStrength(input: { matches: readonly Match[]; seasons: readonly string[]; settings: Settings; only?: (match: Match) => boolean }): Prediction[] {
  const states = new Map(LEAGUES.map((league) => [league, leagueState(input.matches, league)]));
  const evaluated = input.matches.filter((match) => input.seasons.includes(match.season) && (input.only?.(match) ?? true));
  const dates = [...new Set(evaluated.map((match) => match.date))].sort();
  const predictions: Prediction[] = [];
  for (const date of dates) {
    for (const league of LEAGUES) {
      const today = evaluated.filter((match) => match.date === date && match.league === league);
      if (today.length === 0) continue;
      const state = states.get(league)!;
      const season = today[0]!.season;
      const fitted = fitAt(state, season, date, input.settings);
      const rows = (source: LeagueState, current: ReturnType<typeof fitAt>): DixonColesEstimationRow[] => {
        const from = dayBefore(date, DIXON_COLES_CONFIG.dixonColes.estimation.windowDays);
        return source.matches.filter((match) => match.date >= from && match.date < date).map((match) => {
          const goals = goalsFor(current, match.home, match.away);
          return { lambdaHome: goals.home, lambdaAway: goals.away, homeGoals: match.homeGoals, awayGoals: match.awayGoals };
        });
      };
      const rho = rhoByPolicy(rows(state, fitted), () => LEAGUES.flatMap((other) => {
        const source = states.get(other)!;
        if (!source.matches.some((match) => match.date < date)) return [];
        const latest = source.matches.filter((match) => match.date < date).at(-1)!;
        return rows(source, other === league ? fitted : fitAt(source, latest.season, date, input.settings));
      }), date).rho;
      for (const match of today) {
        const goals = goalsFor(fitted, match.home, match.away);
        const feasible = isDixonColesRhoWithinBounds(rho, dixonColesRhoBounds(goals.home, goals.away));
        const { scoreMatrix } = buildScoreMatrix({ expectedGoals: goals, rho: feasible ? rho : 0 });
        predictions.push({ matchKey: matchKey(match), league, season, date, model: "strength", ...marketsOf(scoreMatrix) });
      }
    }
  }
  return predictions;
}
