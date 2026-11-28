import { Decimal } from "decimal.js";

import type { JournalAdmission, JournalPricing } from "./admission.js";
import { JOURNAL_KELLY_FRACTIONS, type JournalKellyFraction, type JournalRefusalCode, type JournalStakeMode, type JournalStakePreview } from "./contract.js";
import { JOURNAL_POLICY_V1 } from "./policy.js";

/**
 * Rule `kelly-v1` (D-11, D-12). The optimal fraction f* maximises the expected logarithm of the bankroll under the
 * probabilities of the stored receipt: the closed form for a binary market, a bisection of the derivative for the five
 * outcomes of an Asian handicap. It describes the model and is not advice. Pure functions only.
 */

/** Own clones: the forecast config changes the global Decimal settings on import. */
const KellyDecimal = /*#__PURE__*/ Decimal.clone({ precision: 60, rounding: Decimal.ROUND_HALF_EVEN });
/** The stake product is truncated at the working precision, so rounding down can never be undone by an earlier round up. */
const StakeDecimal = /*#__PURE__*/ Decimal.clone({ precision: 60, rounding: Decimal.ROUND_DOWN });

const ITERATIONS = 128;
/** f* is quantised, so that the bisection and the closed form give the same stake. */
const FRACTION_PLACES = 18;
const PREVIEW_FRACTION_PLACES = 6;

export interface KellyOutcome {
  readonly probability: string;
  /** Return on one unit of stake: -1 loses the whole stake. */
  readonly returnPerUnit: string;
}

export type JournalStakeDecision =
  /** The Kelly facts are exact strings, and null for a flat stake. */
  | Readonly<{ ok: true; stakeUnits: string; kellyOptimalFraction: string | null; bankrollBasisUnits: string | null }>
  | Readonly<{ ok: false; code: JournalRefusalCode; kellyOptimalFraction: string; bankrollBasisUnits: string }>;

function fail(code: string): never {
  throw Object.assign(new Error(code), { code });
}

function quantised(fraction: Decimal): string {
  return fraction.toDecimalPlaces(FRACTION_PLACES, Decimal.ROUND_HALF_EVEN).toFixed();
}

/**
 * The fraction in [0, 1] that maximises sum(p * ln(1 + f * r)). Zero when the derivative at zero is not positive; one
 * when no outcome loses the whole stake and the derivative at one is still not negative. The bisection never evaluates
 * the ends of the interval, where a full loss would divide by zero.
 */
export function kellyFromOutcomes(outcomes: readonly KellyOutcome[]): string {
  const terms = outcomes.map(({ probability, returnPerUnit }) => ({ p: new KellyDecimal(probability), r: new KellyDecimal(returnPerUnit) })).filter(({ p }) => !p.isZero());
  const slope = (fraction: Decimal) => terms.reduce((sum, { p, r }) => sum.plus(p.times(r).div(fraction.times(r).plus(1))), new KellyDecimal(0));
  if (slope(new KellyDecimal(0)).lte(0)) return "0";
  if (!terms.some(({ r }) => r.eq(-1)) && slope(new KellyDecimal(1)).gte(0)) return "1";
  let low: Decimal = new KellyDecimal(0);
  let high: Decimal = new KellyDecimal(1);
  for (let step = 0; step < ITERATIONS; step += 1) {
    const middle = low.plus(high).div(2);
    if (slope(middle).gt(0)) low = middle;
    else high = middle;
  }
  return quantised(low.plus(high).div(2));
}

/** f* of an admitted receipt as a plain decimal string with at most 18 places. */
export function journalOptimalFraction(pricing: JournalPricing): string {
  const odds = new KellyDecimal(pricing.decimalOdds);
  if (!odds.isFinite() || odds.lte(1)) fail("INVALID_JOURNAL_PRICING");
  const net = odds.minus(1);
  if (pricing.kind === "BINARY") {
    const fraction = new KellyDecimal(pricing.probability).times(odds).minus(1).div(net);
    return fraction.lte(0) ? "0" : quantised(KellyDecimal.min(fraction, 1));
  }
  const { WIN, HALF_WIN, PUSH, HALF_LOSS, LOSS } = pricing.breakdown;
  return kellyFromOutcomes([
    { probability: WIN, returnPerUnit: net.toFixed() },
    { probability: HALF_WIN, returnPerUnit: net.div(2).toFixed() },
    { probability: PUSH, returnPerUnit: "0" },
    { probability: HALF_LOSS, returnPerUnit: "-0.5" },
    { probability: LOSS, returnPerUnit: "-1" },
  ]);
}

/**
 * The stake of one trade (D-09, D-11). Flat is the policy stake and is never refused. Kelly is fraction * f* * bankroll
 * basis, rounded down to the policy places; the refusals are checked in a fixed order: f* not positive, bankroll basis
 * not positive, stake rounded to zero.
 */
export function decideJournalStake(input: Readonly<{ stakeMode: JournalStakeMode; kellyFraction: JournalKellyFraction | null; pricing: JournalPricing; bankrollUnits: string }>): JournalStakeDecision {
  if (input.stakeMode === "FLAT") return { ok: true, stakeUnits: JOURNAL_POLICY_V1.flatStakeUnits, kellyOptimalFraction: null, bankrollBasisUnits: null };
  const fraction = JOURNAL_KELLY_FRACTIONS.find((known) => known === input.kellyFraction);
  if (fraction === undefined) fail("INVALID_KELLY_FRACTION");
  const bankroll = new KellyDecimal(input.bankrollUnits);
  if (!bankroll.isFinite()) fail("INVALID_BANKROLL");

  const kellyOptimalFraction = journalOptimalFraction(input.pricing);
  const facts = { kellyOptimalFraction, bankrollBasisUnits: bankroll.toFixed() };
  const optimal = new StakeDecimal(kellyOptimalFraction);
  if (!optimal.gt(0)) return { ok: false, code: "KELLY_NOT_POSITIVE", ...facts };
  if (!bankroll.gt(0)) return { ok: false, code: "BANKROLL_EXHAUSTED", ...facts };
  const stake = new StakeDecimal(JOURNAL_POLICY_V1.kellyFractions[fraction])
    .times(optimal)
    .times(facts.bankrollBasisUnits)
    .toDecimalPlaces(JOURNAL_POLICY_V1.stakeDecimalPlaces, Decimal.ROUND_DOWN);
  if (stake.isZero()) return { ok: false, code: "STAKE_ROUNDS_TO_ZERO", ...facts };
  return { ok: true, stakeUnits: stake.toFixed(), ...facts };
}

/** Fixed places for display; a value that rounds to zero carries no minus sign. */
function display(value: string, places: number): string {
  const text = new KellyDecimal(value).toFixed(places, Decimal.ROUND_HALF_EVEN);
  return /^-0(?:\.0+)?$/.test(text) ? text.slice(1) : text;
}

const PREVIEW_CONFIGURATIONS: readonly Readonly<{ stakeMode: JournalStakeMode; kellyFraction: JournalKellyFraction | null }>[] = [
  { stakeMode: "FLAT", kellyFraction: null },
  { stakeMode: "KELLY", kellyFraction: "QUARTER" },
  { stakeMode: "KELLY", kellyFraction: "EIGHTH" },
];

/**
 * What a write would store right now, for flat, quarter Kelly and eighth Kelly (U-07). An admission refusal repeats in
 * every configuration. `occupied` refers to the slot of the stake mode, `current` to the configuration being corrected.
 * The stored stake is decided again at the moment of the write.
 */
export function previewJournalStakes(input: Readonly<{
  admission: JournalAdmission;
  bankrollUnits: string;
  occupiedModes: readonly JournalStakeMode[];
  current: Readonly<{ stakeMode: JournalStakeMode; kellyFraction: JournalKellyFraction | null }> | null;
}>): readonly JournalStakePreview[] {
  const { admission, bankrollUnits, occupiedModes, current } = input;
  return PREVIEW_CONFIGURATIONS.map(({ stakeMode, kellyFraction }): JournalStakePreview => {
    const slot = {
      occupied: occupiedModes.includes(stakeMode),
      current: current !== null && current.stakeMode === stakeMode && current.kellyFraction === kellyFraction,
    };
    if (!admission.ok) return { stakeMode, kellyFraction, stakeUnits: null, kellyOptimalFraction: null, bankrollBasisUnits: null, refusal: admission.code, ...slot };
    const decision = decideJournalStake({ stakeMode, kellyFraction, pricing: admission.pricing, bankrollUnits });
    return {
      stakeMode,
      kellyFraction,
      stakeUnits: decision.ok ? display(decision.stakeUnits, JOURNAL_POLICY_V1.stakeDecimalPlaces) : null,
      kellyOptimalFraction: decision.kellyOptimalFraction === null ? null : display(decision.kellyOptimalFraction, PREVIEW_FRACTION_PLACES),
      bankrollBasisUnits: decision.bankrollBasisUnits === null ? null : display(decision.bankrollBasisUnits, JOURNAL_POLICY_V1.stakeDecimalPlaces),
      refusal: decision.ok ? null : decision.code,
      ...slot,
    };
  });
}
