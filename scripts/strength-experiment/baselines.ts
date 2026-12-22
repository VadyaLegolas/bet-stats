// Baselines on the same matches: league base rates, and the product models V1 and V2 replayed through the product code.
import { createHash } from "node:crypto";

import { buildTeamEvidence, createForecast, DIXON_COLES_CONFIG, evidenceComponentUnit, isEvidenceComponentKind, parseEvidenceProjection, type DixonColesEstimationRow, type DixonColesProvenance, type EvidenceMatch, type EvidenceProjectionDto, type ForecastDraft } from "@bet-stats/domain";

import { LEAGUES, type LeagueCode, type Match } from "./dataset.ts";
import { DAY_MS, dayBefore, matchKey, rhoByPolicy, type ModelId, type Prediction } from "./walk-forward.ts";

const BASE_RATE_DAYS = 730;
const at = (date: string) => `${date}T00:00:00.000Z`;

export function predictBaseRate(matches: readonly Match[], seasons: readonly string[]): Prediction[] {
  const cache = new Map<string, Pick<Prediction, "oneXTwo" | "over25" | "btts">>();
  return matches.filter((match) => seasons.includes(match.season)).map((match) => {
    const key = `${match.league}|${match.date}`;
    let rates = cache.get(key);
    if (!rates) {
      const from = dayBefore(match.date, BASE_RATE_DAYS);
      const past = matches.filter((other) => other.league === match.league && other.date >= from && other.date < match.date);
      if (past.length === 0) throw new Error(`STRENGTH_NO_BASE_RATE: ${key}`);
      const share = (predicate: (other: Match) => boolean) => past.filter(predicate).length / past.length;
      const home = share((other) => other.homeGoals > other.awayGoals);
      const draw = share((other) => other.homeGoals === other.awayGoals);
      const over = share((other) => other.homeGoals + other.awayGoals > 2);
      const yes = share((other) => other.homeGoals > 0 && other.awayGoals > 0);
      cache.set(key, rates = { oneXTwo: [home, draw, 1 - home - draw], over25: [over, 1 - over], btts: [yes, 1 - yes] });
    }
    return { matchKey: matchKey(match), league: match.league, season: match.season, date: match.date, model: "base-rate", ...rates };
  });
}

/** A played match as the evidence rebuild would return it: the result becomes visible a day after the match. */
function evidenceMatch(match: Match, team: string): EvidenceMatch {
  const home = match.home === team;
  const goalsFor = home ? match.homeGoals : match.awayGoals;
  const goalsAgainst = home ? match.awayGoals : match.homeGoals;
  const visible = new Date(Date.parse(at(match.date)) + DAY_MS).toISOString();
  const key = matchKey(match);
  return {
    fixtureId: key, kickoffUtc: `${match.date}T15:00:00.000Z`, effectiveAt: visible, observedAt: visible, sourceUpdatedAt: null,
    payloadHash: createHash("sha256").update(`${key}|${match.homeGoals}:${match.awayGoals}`).digest("hex"), payloadBytes: 0,
    teamId: team, opponentId: home ? match.away : match.home, venue: home ? "HOME" : "AWAY", goalsFor, goalsAgainst,
    points: goalsFor > goalsAgainst ? 3 : goalsFor === goalsAgainst ? 1 : 0,
  };
}

/** Mirrors the projection the forecast repository builds from a published evidence build. */
export function projectEvidence(team: string, opponent: string, date: string, history: readonly Match[]): EvidenceProjectionDto {
  const asOf = at(date);
  const matches = history.filter((match) => match.date < date && (match.home === team || match.away === team)).map((match) => evidenceMatch(match, team));
  const evidence = buildTeamEvidence({ teamId: team, opponentId: opponent, asOf, matches });
  const components: Record<string, unknown> = {};
  for (const [kind, component] of Object.entries(evidence)) {
    if (!isEvidenceComponentKind(kind)) continue;
    const item = component as { value: unknown; sampleSize: number; limitation: string | null; sourceRefs: unknown };
    components[kind] = { kind, value: item.value, unit: evidenceComponentUnit(kind), sampleSize: item.sampleSize, limitation: item.limitation, sourceRefs: item.sourceRefs };
  }
  return parseEvidenceProjection({ teamId: team, requestedAsOf: asOf, resolvedAsOfUtc: asOf, cutoffBoundary: { observedAt: asOf }, state: "COMPLETE", freshness: "FRESH", buildId: `${team}|${date}`, publishedAt: asOf, receipt: evidence.receipt, coverage: evidence.receipt.sourceWindow, components });
}

export function replayForecast(match: Match, history: readonly Match[], dixonColes?: DixonColesProvenance): ForecastDraft {
  return createForecast({
    fixtureId: matchKey(match), forecastSnapshotId: "replay", cutoff: at(match.date), canonicalIdentityState: "RESOLVED",
    home: projectEvidence(match.home, match.away, match.date, history), away: projectEvidence(match.away, match.home, match.date, history),
    lineupAvailable: false, sourceReliability: 1,
    ...(dixonColes ? { modelVersion: "dixon-coles-ensemble-v1" as const, dixonColes: { rho: dixonColes.rho, provenance: dixonColes } } : { modelVersion: "poisson-ensemble-v1" as const }),
  });
}

function fromDraft(match: Match, model: ModelId, draft: ForecastDraft): Prediction {
  const probability = (market: "ONE_X_TWO" | "OVER_UNDER_2_5" | "BTTS", index: number) => draft.markets[market][index]!.probability;
  return {
    matchKey: matchKey(match), league: match.league, season: match.season, date: match.date, model,
    oneXTwo: [probability("ONE_X_TWO", 0), probability("ONE_X_TWO", 1), probability("ONE_X_TWO", 2)],
    over25: [probability("OVER_UNDER_2_5", 0), probability("OVER_UNDER_2_5", 1)],
    btts: [probability("BTTS", 0), probability("BTTS", 1)],
  };
}

/**
 * V1 and V2 over `seasons`. Earlier seasons listed in `warmUp` are replayed as well, only to give V2 the past forecasts
 * its rho is fitted on. With `fullHistory` the evidence spans every past season instead of the current one.
 */
export function predictProductModels(input: { matches: readonly Match[]; seasons: readonly string[]; warmUp: readonly string[]; fullHistory: boolean; onDraft?: (match: Match, model: ModelId, draft: ForecastDraft) => void }): Prediction[] {
  const suffix = input.fullHistory ? "-full-history" : "";
  const replayed = input.matches.filter((match) => input.seasons.includes(match.season) || input.warmUp.includes(match.season));
  const dates = [...new Set(replayed.map((match) => match.date))].sort();
  const byLeague = new Map(LEAGUES.map((league) => [league, input.matches.filter((match) => match.league === league)]));
  const past = new Map<LeagueCode, { date: string; row: DixonColesEstimationRow }[]>(LEAGUES.map((league) => [league, []]));
  const predictions: Prediction[] = [];
  for (const date of dates) {
    const from = dayBefore(date, DIXON_COLES_CONFIG.dixonColes.estimation.windowDays);
    const rows = (league: LeagueCode) => past.get(league)!.filter((entry) => entry.date >= from && entry.date < date).map((entry) => entry.row);
    const issued: { league: LeagueCode; row: DixonColesEstimationRow }[] = [];
    for (const league of LEAGUES) {
      const today = replayed.filter((match) => match.date === date && match.league === league);
      if (today.length === 0) continue;
      const history = input.fullHistory ? byLeague.get(league)! : byLeague.get(league)!.filter((match) => match.season === today[0]!.season);
      const rho = rhoByPolicy(rows(league), () => LEAGUES.flatMap(rows), date);
      for (const match of today) {
        const v1 = replayForecast(match, history);
        issued.push({ league, row: { lambdaHome: v1.expectedGoals.home, lambdaAway: v1.expectedGoals.away, homeGoals: match.homeGoals, awayGoals: match.awayGoals } });
        if (!input.seasons.includes(match.season)) continue;
        const v2 = replayForecast(match, history, rho);
        input.onDraft?.(match, `v2${suffix}` as ModelId, v2);
        predictions.push(fromDraft(match, `v1${suffix}` as ModelId, v1), fromDraft(match, `v2${suffix}` as ModelId, v2));
      }
    }
    // Added after the date is complete: a forecast of D never trains on D.
    for (const entry of issued) past.get(entry.league)!.push({ date, row: entry.row });
  }
  return predictions;
}
