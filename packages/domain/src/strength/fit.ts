/**
 * Team attack/defence strengths of one league, fitted by penalised, time-weighted Poisson likelihood:
 *
 *   ln λ_home = mu + homeAdvantage + attack(home) − defence(away)
 *   ln λ_away = mu                 + attack(away) − defence(home)
 *
 * Experimental (phase 17): no product code imports this module. Pure and deterministic.
 */

export interface StrengthMatch { date: string; home: string; away: string; homeGoals: number; awayGoals: number }
export interface TeamStrength { attack: number; defence: number }
export interface StrengthFit {
  mu: number;
  homeAdvantage: number;
  teams: Readonly<Record<string, TeamStrength>>;
  priors: Readonly<Record<string, TeamStrength>>;
  iterations: number;
  matchCount: number;
}

const DAY_MS = 86_400_000;
const TOLERANCE = 1e-8;
const MAX_ITERATIONS = 100;
const MAX_HALVINGS = 50;
const NEUTRAL: TeamStrength = Object.freeze({ attack: 0, defence: 0 });

function fail(code: string): never {
  throw Object.assign(new Error(code), { code });
}

function instant(date: string): number {
  const value = Date.parse(`${date}T00:00:00.000Z`);
  return Number.isFinite(value) ? value : fail("STRENGTH_INVALID_DATE");
}

const stableOrder = (left: StrengthMatch, right: StrengthMatch) =>
  left.date.localeCompare(right.date) || left.home.localeCompare(right.home) || left.away.localeCompare(right.away)
  || left.homeGoals - right.homeGoals || left.awayGoals - right.awayGoals;

/** One expected-goals equation: the goals of one side and the parameters that enter its log rate. */
interface Observation { goals: number; weight: number; indices: readonly number[]; signs: readonly number[] }

/** Solves the symmetric positive definite system by Cholesky; null when it is not positive definite. */
function solve(matrix: Float64Array[], vector: Float64Array): Float64Array | null {
  const size = vector.length;
  const lower = matrix.map(() => new Float64Array(size));
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column <= row; column += 1) {
      let sum = matrix[row]![column]!;
      for (let k = 0; k < column; k += 1) sum -= lower[row]![k]! * lower[column]![k]!;
      if (row === column) {
        if (!(sum > 1e-14)) return null;
        lower[row]![row] = Math.sqrt(sum);
      } else lower[row]![column] = sum / lower[column]![column]!;
    }
  }
  const result = Float64Array.from(vector);
  for (let row = 0; row < size; row += 1) {
    for (let k = 0; k < row; k += 1) result[row]! -= lower[row]![k]! * result[k]!;
    result[row]! /= lower[row]![row]!;
  }
  for (let row = size - 1; row >= 0; row -= 1) {
    for (let k = row + 1; k < size; k += 1) result[row]! -= lower[k]![row]! * result[k]!;
    result[row]! /= lower[row]![row]!;
  }
  return result;
}

export function fitStrength(input: { matches: readonly StrengthMatch[]; asOf: string; halfLifeDays: number; ridge: number; priors?: Readonly<Record<string, TeamStrength>> }): StrengthFit {
  const { halfLifeDays, ridge } = input;
  if (!(halfLifeDays > 0) || !(ridge > 0)) fail("STRENGTH_INVALID_SETTING");
  const asOf = instant(input.asOf);
  const matches = input.matches.filter((match) => instant(match.date) < asOf).sort(stableOrder);
  if (matches.length === 0) fail("STRENGTH_NO_HISTORY");

  const names = [...new Set(matches.flatMap((match) => [match.home, match.away]))].sort();
  const position = new Map(names.map((name, index) => [name, index]));
  // Parameters: mu, home advantage, then attack and defence of every club.
  const size = 2 + names.length * 2;
  const attackAt = (name: string) => 2 + position.get(name)! * 2;
  const defenceAt = (name: string) => 3 + position.get(name)! * 2;
  const priors = Object.fromEntries(names.map((name) => [name, input.priors?.[name] ?? NEUTRAL]));
  const target = new Float64Array(size);
  for (const name of names) {
    target[attackAt(name)] = priors[name]!.attack;
    target[defenceAt(name)] = priors[name]!.defence;
  }

  const observations: Observation[] = [];
  let weightedGoals = 0;
  let weightTotal = 0;
  for (const match of matches) {
    const weight = 0.5 ** ((asOf - instant(match.date)) / DAY_MS / halfLifeDays);
    observations.push({ goals: match.homeGoals, weight, indices: [0, 1, attackAt(match.home), defenceAt(match.away)], signs: [1, 1, 1, -1] });
    observations.push({ goals: match.awayGoals, weight, indices: [0, attackAt(match.away), defenceAt(match.home)], signs: [1, 1, -1] });
    weightedGoals += weight * (match.homeGoals + match.awayGoals);
    weightTotal += weight * 2;
  }
  // Without a single weighted goal the base rate has no finite maximum.
  if (!(weightedGoals > 0)) fail("STRENGTH_NOT_CONVERGED");

  const logRate = (parameters: Float64Array, observation: Observation) =>
    observation.indices.reduce((sum, index, k) => sum + observation.signs[k]! * parameters[index]!, 0);
  const loss = (parameters: Float64Array): number => {
    let value = 0;
    for (const observation of observations) {
      const eta = logRate(parameters, observation);
      value += observation.weight * (Math.exp(eta) - observation.goals * eta);
    }
    for (let index = 2; index < size; index += 1) value += ridge * (parameters[index]! - target[index]!) ** 2;
    return value;
  };

  let parameters = Float64Array.from(target);
  parameters[0] = Math.log(weightedGoals / weightTotal);
  let current = loss(parameters);
  for (let iteration = 1; iteration <= MAX_ITERATIONS; iteration += 1) {
    const gradient = new Float64Array(size);
    const hessian = Array.from({ length: size }, () => new Float64Array(size));
    for (const observation of observations) {
      const expected = observation.weight * Math.exp(logRate(parameters, observation));
      const residual = expected - observation.weight * observation.goals;
      observation.indices.forEach((row, i) => {
        gradient[row]! += observation.signs[i]! * residual;
        observation.indices.forEach((column, j) => { hessian[row]![column]! += observation.signs[i]! * observation.signs[j]! * expected; });
      });
    }
    for (let index = 2; index < size; index += 1) {
      gradient[index]! += 2 * ridge * (parameters[index]! - target[index]!);
      hessian[index]![index]! += 2 * ridge;
    }
    const step = solve(hessian, gradient) ?? fail("STRENGTH_NOT_CONVERGED");
    const largest = step.reduce((worst, value) => Math.max(worst, Math.abs(value)), 0);
    if (!Number.isFinite(largest)) fail("STRENGTH_NOT_CONVERGED");
    if (largest < TOLERANCE) {
      const teams = Object.fromEntries(names.map((name) => [name, { attack: parameters[attackAt(name)]!, defence: parameters[defenceAt(name)]! }]));
      return { mu: parameters[0]!, homeAdvantage: parameters[1]!, teams, priors, iterations: iteration, matchCount: matches.length };
    }
    // Damped Newton: halve the step until the convex loss does not rise.
    let scale = 1;
    let next = parameters;
    let value = Number.POSITIVE_INFINITY;
    for (let halving = 0; halving < MAX_HALVINGS; halving += 1, scale /= 2) {
      next = parameters.map((parameter, index) => parameter - scale * step[index]!);
      value = loss(next);
      if (value <= current + 1e-12 * Math.abs(current)) break;
    }
    if (!Number.isFinite(value)) fail("STRENGTH_NOT_CONVERGED");
    parameters = next;
    current = value;
  }
  return fail("STRENGTH_NOT_CONVERGED");
}

/**
 * The prior of a club that was not in the league last season: the mean strength earlier such clubs had at the end of
 * their first season. Only seasons that were over before `asOf` take part.
 */
export function newcomerPrior(input: { seasons: readonly { season: string; matches: readonly StrengthMatch[] }[]; asOf: string; halfLifeDays: number; ridge: number }): TeamStrength {
  const asOf = instant(input.asOf);
  const seasons = [...input.seasons].sort((left, right) => left.season.localeCompare(right.season));
  const clubs = (matches: readonly StrengthMatch[]) => new Set(matches.flatMap((match) => [match.home, match.away]));
  const seen: StrengthMatch[] = [];
  const found: TeamStrength[] = [];
  let previous: Set<string> | null = null;
  for (const season of seasons) {
    if (season.matches.length === 0 || season.matches.some((match) => instant(match.date) >= asOf)) break;
    seen.push(...season.matches);
    const present = clubs(season.matches);
    const newcomers = previous === null ? [] : [...present].filter((name) => !previous!.has(name)).sort();
    previous = present;
    if (newcomers.length === 0) continue;
    const end = Math.max(...season.matches.map((match) => instant(match.date)));
    const fit = fitStrength({ matches: seen, asOf: new Date(end + DAY_MS).toISOString().slice(0, 10), halfLifeDays: input.halfLifeDays, ridge: input.ridge });
    found.push(...newcomers.map((name) => fit.teams[name]!));
  }
  if (found.length === 0) return { attack: 0, defence: 0 };
  return {
    attack: found.reduce((sum, value) => sum + value.attack, 0) / found.length,
    defence: found.reduce((sum, value) => sum + value.defence, 0) / found.length,
  };
}
