import { Decimal } from "decimal.js";

import { AH_RESULTS, type AhResult } from "../markets/asian-handicap.js";
import { marketFamilyOf } from "../markets/registry.js";
import type { JournalAction, JournalCommand, JournalKellyFraction, JournalRefusalCode, JournalStakeMode } from "./contract.js";

/**
 * The one selection rule of the journal (D-05) and the rules of a correction (D-21). The list of recordable receipts,
 * the write and the stake preview all ask this module, so they cannot disagree. Time arrives only through `now`, and the
 * order of the checks is part of the contract (pinned by tests). Stored values are untrusted until validated here.
 * Pure functions only.
 */

export interface JournalReceiptFacts {
  readonly receiptId: string;
  readonly fixtureId: string;
  readonly homeTeam: string;
  readonly awayTeam: string;
  readonly competition: string;
  readonly outcome: string;
  readonly forecastState: string;
  readonly forecastOrigin: string;
  readonly forecastKind: string;
  /** True when a newer receipt exists for the same fixture, market and selection, or one points at this receipt. */
  readonly superseded: boolean;
  readonly fixtureStatus: string;
  readonly kickoffAt: Date;
  readonly forecastCutoff: Date;
  readonly oddsSubmittedAt: Date;
  /** True when the fixture has any result or settlement receipt. */
  readonly fixtureSettled: boolean;
  readonly market: string;
  readonly selection: string;
  readonly decimalOdds: string | null;
  readonly modelProbability: string | null;
  /** The stored five-way breakdown of an Asian handicap receipt, not yet validated. */
  readonly ahBreakdown: unknown;
}

export type JournalPricing =
  | Readonly<{ kind: "BINARY"; probability: string; decimalOdds: string }>
  | Readonly<{ kind: "ASIAN_HANDICAP"; breakdown: Readonly<Record<AhResult, string>>; decimalOdds: string }>;

export type JournalAdmission = Readonly<{ ok: true; pricing: JournalPricing }> | Readonly<{ ok: false; code: JournalRefusalCode }>;

export interface JournalCorrectionTarget {
  readonly tradeId: string;
  readonly valueReceiptId: string;
  readonly action: JournalAction;
  readonly stakeMode: JournalStakeMode;
  readonly kellyFraction: JournalKellyFraction | null;
  readonly superseded: boolean;
  readonly kickoffAt: Date;
  /** The kickoff the trade was decided by, as stored with it; null for a trade stored without one. */
  readonly recordedKickoffAt: Date | null;
  readonly fixtureSettled: boolean;
}

export type JournalCorrectionDecision = Readonly<{ ok: true }> | Readonly<{ ok: false; code: JournalRefusalCode }>;

/** The settlement pipeline settles only these forecast kinds, so a trade on another kind would stay pending for ever. */
const SETTLEABLE_FORECAST_KINDS: readonly string[] = /*#__PURE__*/ Object.freeze(["PRE_MATCH", "LINEUP_CONFIRMED"]);

/** Unsigned decimal text, with the short exponent that Decimal prints for very small or very large values. */
const STORED_DECIMAL_PATTERN = /^\d+(?:\.\d+)?(?:[eE][+-]?\d{1,3})?$/;
const STORED_DECIMAL_MAX_LENGTH = 200;

/** Tolerance of the sum of the five handicap probabilities: the score matrix is normalised to its retained mass. */
const BREAKDOWN_SUM_TOLERANCE = "0.000000001";
const SumDecimal = /*#__PURE__*/ Decimal.clone({ precision: 60, rounding: Decimal.ROUND_HALF_EVEN });

function storedDecimal(value: unknown): Decimal | null {
  if (typeof value !== "string" || value.length > STORED_DECIMAL_MAX_LENGTH || !STORED_DECIMAL_PATTERN.test(value)) return null;
  return new SumDecimal(value);
}

function storedProbability(value: unknown): Decimal | null {
  const parsed = storedDecimal(value);
  return parsed !== null && parsed.lte(1) ? parsed : null;
}

/** Exactly the five outcomes, each a probability, summing to one within the tolerance. */
function storedBreakdown(value: unknown): Readonly<Record<AhResult, string>> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const input = value as Readonly<Record<string, unknown>>;
  if (Object.keys(input).length !== AH_RESULTS.length) return null;
  const breakdown: Record<AhResult, string> = { WIN: "", HALF_WIN: "", PUSH: "", HALF_LOSS: "", LOSS: "" };
  let sum = new SumDecimal(0);
  for (const result of AH_RESULTS) {
    const raw = Object.hasOwn(input, result) ? input[result] : undefined;
    const probability = storedProbability(raw);
    if (probability === null) return null;
    breakdown[result] = raw as string;
    sum = sum.plus(probability);
  }
  return sum.minus(1).abs().lte(BREAKDOWN_SUM_TOLERANCE) ? breakdown : null;
}

/**
 * A handicap is priced from its breakdown only: the stored model probability of such a receipt is WIN + HALF_WIN/2 and
 * is not an input of any formula, but every trade row shows it, so it is required for every market.
 */
function pricingOf(facts: JournalReceiptFacts): JournalPricing | null {
  const family = marketFamilyOf(facts.market);
  const odds = storedDecimal(facts.decimalOdds);
  const { decimalOdds, modelProbability } = facts;
  if (family === null || odds === null || !odds.gt(1) || decimalOdds === null) return null;
  if (modelProbability === null || storedProbability(modelProbability) === null) return null;
  if (family !== "ASIAN_HANDICAP") return { kind: "BINARY", probability: modelProbability, decimalOdds };
  const breakdown = storedBreakdown(facts.ahBreakdown);
  return breakdown === null ? null : { kind: "ASIAN_HANDICAP", breakdown, decimalOdds };
}

/** False for an unreadable instant, so every time rule fails closed. */
function isBefore(instant: Date, limit: Date): boolean {
  return instant.getTime() < limit.getTime();
}

function refuse(code: JournalRefusalCode): Readonly<{ ok: false; code: JournalRefusalCode }> {
  return { ok: false, code };
}

/** The first violated rule in the order of `JOURNAL_REFUSAL_CODES`, or the pricing facts of an admitted receipt. */
export function evaluateJournalAdmission(facts: JournalReceiptFacts | null, now: Date): JournalAdmission {
  if (facts === null) return refuse("RECEIPT_NOT_FOUND");
  if (facts.outcome !== "VALUE_CANDIDATE") return refuse("NOT_VALUE_CANDIDATE");
  if (facts.forecastState !== "ISSUED") return refuse("FORECAST_NOT_ISSUED");
  if (facts.forecastOrigin !== "PRODUCTION") return refuse("FORECAST_NOT_PRODUCTION");
  if (!SETTLEABLE_FORECAST_KINDS.includes(facts.forecastKind)) return refuse("FORECAST_KIND_NOT_SETTLEABLE");
  if (facts.superseded) return refuse("RECEIPT_SUPERSEDED");
  if (facts.fixtureStatus !== "SCHEDULED") return refuse("FIXTURE_NOT_SCHEDULED");
  if (!isBefore(now, facts.kickoffAt)) return refuse("FIXTURE_STARTED");
  if (facts.fixtureSettled) return refuse("FIXTURE_SETTLED");
  // The settlement triggers require both instants before kickoff; a rescheduled fixture can break that for ever.
  if (!isBefore(facts.forecastCutoff, facts.kickoffAt) || !isBefore(facts.oddsSubmittedAt, facts.kickoffAt)) return refuse("RECEIPT_NOT_SETTLEABLE");
  const pricing = pricingOf(facts);
  return pricing === null ? refuse("RECEIPT_DATA_UNAVAILABLE") : { ok: true, pricing };
}

/**
 * A trade is immutable once the kickoff stored with it or the current kickoff is reached (D-21). Synchronisation rewrites
 * the kickoff of a fixture, so a started match that is moved into the future must not open its trades again. This also
 * holds for a postponement announced in advance: after the previous time the journal does not reopen a stored trade. A
 * trade stored without a kickoff is judged by the current one.
 */
export function isJournalTradeFrozen(trade: Pick<JournalCorrectionTarget, "kickoffAt" | "recordedKickoffAt">, now: Date): boolean {
  return !isBefore(now, trade.kickoffAt) || (trade.recordedKickoffAt !== null && !isBefore(now, trade.recordedKickoffAt));
}

/**
 * Whether `target` may be corrected by `command` (D-21): only the active end of a chain, on the same receipt, while the
 * trade is not frozen by a kickoff and before any result. A cancel keeps the stake mode; a replacement changes the mode
 * or the Kelly fraction. The fixture status is deliberately not asked: a postponed fixture that has not started can still
 * be cancelled.
 */
export function evaluateJournalCorrection(target: JournalCorrectionTarget | null, command: JournalCommand, now: Date): JournalCorrectionDecision {
  if (target === null) return refuse("TRADE_NOT_FOUND");
  if (target.action !== "RECORD") return refuse("TRADE_NOT_CORRECTABLE");
  if (target.superseded) return refuse("TRADE_ALREADY_SUPERSEDED");
  const sameMode = command.stakeMode === target.stakeMode;
  const unchanged = sameMode && command.kellyFraction === target.kellyFraction;
  if (command.valueReceiptId !== target.valueReceiptId || (command.action === "CANCEL" ? !sameMode : unchanged)) return refuse("TRADE_NOT_CORRECTABLE");
  if (isJournalTradeFrozen(target, now)) return refuse("FIXTURE_STARTED");
  if (target.fixtureSettled) return refuse("FIXTURE_SETTLED");
  return { ok: true };
}
