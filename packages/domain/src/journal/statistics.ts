import { Decimal } from "decimal.js";

import { FLAT_ONE_UNIT_POLICY_VERSION, FLAT_ONE_UNIT_V2_POLICY_VERSION } from "../evaluation/financial.js";
import { AH_RESULTS, type AhResult } from "../markets/asian-handicap.js";
import type { SettlementPolicy } from "../markets/settlement.js";
import { isJournalSlotReleasable, isJournalTradeFrozen, isJournalTradeVoidedBySchedule, type JournalScheduleSighting } from "./admission.js";
import type {
  JournalAction, JournalChain, JournalCorrectionReason, JournalCurvePoint, JournalKellyFraction, JournalPolicySplit, JournalRange,
  JournalRowStatus, JournalSeries, JournalStakeMode, JournalState, JournalTradeRow, JournalVoidReason,
} from "./contract.js";
import { JOURNAL_POLICY_V1 } from "./policy.js";

/**
 * Statuses, series, curves, drawdown, yield, ROI and correction chains of the journal (D-10, D-13..D-17, D-21, D-22).
 * Everything is derived at read time from the stored trade rows, the head settlement receipt of each receipt and the
 * schedule of its fixture: the journal never computes an outcome of its own, and voiding a trade whose match was not
 * played in time settles nothing. Excluded rows stay counted and visible; a stored value that cannot be read is a typed
 * error, never a silently missing trade. There is no total across series or settlement policies. Pure functions only.
 */

export interface JournalSettlementFact {
  readonly result: string;
  /** Result per one unit of stake. */
  readonly profitUnits: string;
  readonly policyVersion: string;
}

export interface JournalTradeFact {
  readonly tradeId: string;
  readonly receiptId: string;
  readonly action: JournalAction;
  readonly stakeMode: JournalStakeMode;
  readonly kellyFraction: JournalKellyFraction | null;
  readonly supersedesPaperTradeId: string | null;
  readonly correctionReason: JournalCorrectionReason | null;
  /** Null for a cancel record. */
  readonly stakeUnits: string | null;
  readonly kellyOptimalFraction: string | null;
  readonly bankrollBasisUnits: string | null;
  readonly policyVersion: string;
  readonly kellyVersion: string | null;
  readonly recordedAt: Date;
  readonly fixtureId: string;
  readonly homeTeam: string;
  readonly awayTeam: string;
  readonly competition: string;
  readonly kickoffAt: Date;
  /** The kickoff the trade was decided by, as stored with it; null for a trade stored without one. */
  readonly recordedKickoffAt: Date | null;
  /** Every kickoff the system saw for the fixture, in no particular order. */
  readonly scheduleSightings: readonly JournalScheduleSighting[];
  readonly fixtureStatus: string;
  /** True when the fixture has any result or settlement receipt. */
  readonly fixtureSettled: boolean;
  /** The kickoff of the match the head settlement receipt scored; null when it scored none. */
  readonly resultKickoffAt: Date | null;
  readonly market: string;
  readonly selection: string;
  readonly decimalOdds: string;
  readonly modelProbability: string;
  /** Scoreability of the head settlement receipt (highest revision), null when there is none. */
  readonly scoreability: string | null;
  /** The value settlement of exactly that head receipt and this value receipt. */
  readonly settlement: JournalSettlementFact | null;
}

/** Sums and products keep every stored digit; rates use the working precision of the forecast domain. */
const AmountDecimal = /*#__PURE__*/ Decimal.clone({ precision: 200, rounding: Decimal.ROUND_HALF_EVEN });
const RateDecimal = /*#__PURE__*/ Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_EVEN });

const UNIT_PLACES = 4;
const PERCENT_PLACES = 2;

/** Display order of the settlement policies; both are always reported. */
const POLICY_ORDER: readonly SettlementPolicy[] = /*#__PURE__*/ Object.freeze([FLAT_ONE_UNIT_POLICY_VERSION, FLAT_ONE_UNIT_V2_POLICY_VERSION] as const);

interface SettledFacts {
  readonly result: AhResult;
  readonly policyVersion: SettlementPolicy;
  readonly stake: Decimal;
  /** Result per one unit of stake. */
  readonly unitResult: Decimal;
  /** Stake times the result per unit. */
  readonly resultUnits: Decimal;
}

interface ClassifiedTrade {
  readonly fact: JournalTradeFact;
  readonly successor: JournalTradeFact | null;
  readonly status: JournalRowStatus;
  readonly voidReason: JournalVoidReason | null;
  readonly settled: SettledFacts | null;
}

function fail(code: string): never {
  throw Object.assign(new Error(code), { code });
}

function amount(value: string | null): Decimal {
  if (value === null) return fail("INVALID_JOURNAL_AMOUNT");
  let parsed: Decimal;
  try {
    parsed = new AmountDecimal(value);
  } catch {
    return fail("INVALID_JOURNAL_AMOUNT");
  }
  return parsed.isFinite() ? parsed : fail("INVALID_JOURNAL_AMOUNT");
}

/** Fixed places, half-even; a value that rounds to zero carries no minus sign. */
function display(value: Decimal, places: number): string {
  const text = value.toFixed(places, Decimal.ROUND_HALF_EVEN);
  return /^-0(?:\.0+)?$/.test(text) ? text.slice(1) : text;
}

const units = (value: Decimal) => display(value, UNIT_PLACES);

function percent(numerator: Decimal, denominator: Decimal): Decimal {
  return new RateDecimal(numerator).times(100).div(denominator);
}

/** Predecessor id to the row that superseded it; a second successor would hide a row, so it is an error. */
function successorsOf(facts: readonly JournalTradeFact[]): ReadonlyMap<string, JournalTradeFact> {
  const successors = new Map<string, JournalTradeFact>();
  for (const fact of facts) {
    if (fact.supersedesPaperTradeId === null) continue;
    if (successors.has(fact.supersedesPaperTradeId)) fail("JOURNAL_CHAIN_BROKEN");
    successors.set(fact.supersedesPaperTradeId, fact);
  }
  return successors;
}

/**
 * Order of the rules (D-13): a cancel record; a superseded record; a non-scored head settlement receipt, which voids the
 * trade even if an older value settlement exists; the schedule void, which wins over a later settlement; then the head
 * receipt: a missing or pending one is pending, and a scoreable one settles the trade only with its own value settlement.
 */
function classify(fact: JournalTradeFact, successor: JournalTradeFact | null, now: Date): ClassifiedTrade {
  const row = (status: JournalRowStatus, settled: SettledFacts | null = null): ClassifiedTrade => ({ fact, successor, status, voidReason: null, settled });
  const voided = (voidReason: JournalVoidReason): ClassifiedTrade => ({ ...row("VOIDED"), voidReason });
  if (fact.action === "CANCEL") return row("CANCEL_RECORD");
  if (successor !== null) return row(successor.action === "CANCEL" ? "CANCELLED" : "REPLACED");
  const stake = amount(fact.stakeUnits);
  switch (fact.scoreability) {
    case "NON_SCORED":
      return voided("RESULT");
    case null:
    case "PENDING":
    case "SCOREABLE":
      break;
    default:
      return fail("UNKNOWN_SCOREABILITY");
  }
  if (isJournalTradeVoidedBySchedule(fact, now)) return voided("SCHEDULE");
  if (fact.scoreability !== "SCOREABLE" || fact.settlement === null) return row("PENDING");
  const policyVersion = POLICY_ORDER.find((known) => known === fact.settlement!.policyVersion) ?? fail("UNKNOWN_SETTLEMENT_POLICY");
  if (fact.settlement.result === "VOID") return voided("RESULT");
  const result = AH_RESULTS.find((known) => known === fact.settlement!.result) ?? fail("UNKNOWN_SETTLEMENT_RESULT");
  const unitResult = amount(fact.settlement.profitUnits);
  return row("SETTLED", { result, policyVersion, stake, unitResult, resultUnits: stake.times(unitResult) });
}

function classifyAll(facts: readonly JournalTradeFact[], now: Date): readonly ClassifiedTrade[] {
  const successors = successorsOf(facts);
  return facts.map((fact) => classify(fact, successors.get(fact.tradeId) ?? null, now));
}

function compareIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Curve order (D-16): kickoff, then record time, then id. */
function byCurveOrder(left: ClassifiedTrade, right: ClassifiedTrade): number {
  return left.fact.kickoffAt.getTime() - right.fact.kickoffAt.getTime()
    || left.fact.recordedAt.getTime() - right.fact.recordedAt.getTime()
    || compareIds(left.fact.tradeId, right.fact.tradeId);
}

type SettledTrade = ClassifiedTrade & { readonly settled: SettledFacts };

function settledOf(trades: readonly ClassifiedTrade[]): readonly SettledTrade[] {
  return trades.filter((trade): trade is SettledTrade => trade.settled !== null).sort(byCurveOrder);
}

function sum(values: readonly Decimal[]): Decimal {
  return values.reduce((total, value) => total.plus(value), new AmountDecimal(0));
}

function realized(settled: readonly SettledTrade[]): Decimal {
  return sum(settled.map((trade) => trade.settled.resultUnits)).plus(JOURNAL_POLICY_V1.startingBankrollUnits);
}

function rangeOf(values: readonly Decimal[]): JournalRange {
  return { min: units(AmountDecimal.min(...values)), max: units(AmountDecimal.max(...values)) };
}

/**
 * The bankroll curve, the result curve per one unit of stake and the drawdown. The peak starts at the starting bankroll,
 * so it is always positive; the maximum in units and the maximum in percent are two independent maxima (D-16).
 */
function curvesOf(settled: readonly SettledTrade[]): Pick<JournalSeries, "drawdown" | "points" | "bankrollRange" | "unitRange"> {
  const start = new AmountDecimal(JOURNAL_POLICY_V1.startingBankrollUnits);
  const zero = new AmountDecimal(0);
  const bankrolls: Decimal[] = [start];
  const unitResults: Decimal[] = [zero];
  const points: JournalCurvePoint[] = [
    { index: 0, fixtureId: null, homeTeam: null, awayTeam: null, kickoffAt: null, bankrollUnits: units(start), unitResult: units(zero), drawdownUnits: units(zero) },
  ];
  let bankroll: Decimal = start;
  let unitResult: Decimal = zero;
  let peak: Decimal = start;
  let drawdown: Decimal = zero;
  let maxDrawdown: Decimal = zero;
  let drawdownPercent: Decimal = new RateDecimal(0);
  let maxPercent: Decimal = drawdownPercent;
  for (const { fact, settled: result } of settled) {
    bankroll = bankroll.plus(result.resultUnits);
    unitResult = unitResult.plus(result.unitResult);
    peak = AmountDecimal.max(peak, bankroll);
    drawdown = peak.minus(bankroll);
    drawdownPercent = percent(drawdown, peak);
    maxDrawdown = AmountDecimal.max(maxDrawdown, drawdown);
    maxPercent = RateDecimal.max(maxPercent, drawdownPercent);
    bankrolls.push(bankroll);
    unitResults.push(unitResult);
    points.push({
      index: points.length, fixtureId: fact.fixtureId, homeTeam: fact.homeTeam, awayTeam: fact.awayTeam, kickoffAt: fact.kickoffAt.toISOString(),
      bankrollUnits: units(bankroll), unitResult: units(unitResult), drawdownUnits: units(drawdown),
    });
  }
  return {
    drawdown: {
      maxUnits: units(maxDrawdown), maxPercent: display(maxPercent, PERCENT_PLACES),
      currentUnits: units(drawdown), currentPercent: display(drawdownPercent, PERCENT_PLACES),
    },
    points,
    bankrollRange: rangeOf(bankrolls),
    unitRange: rangeOf(unitResults),
  };
}

/**
 * One settlement policy inside one series (D-15, D-17). Yield is the result over the sum of settled stakes, ROI the
 * result over the starting bankroll, both in percent and only from the sample gate on.
 */
function splitOf(settled: readonly SettledTrade[], policyVersion: SettlementPolicy): JournalPolicySplit {
  const rows = settled.map((trade) => trade.settled).filter((row) => row.policyVersion === policyVersion);
  const staked = sum(rows.map((row) => row.stake));
  const result = sum(rows.map((row) => row.resultUnits));
  const gateReached = rows.length >= JOURNAL_POLICY_V1.sampleGate;
  return {
    policyVersion,
    settledCount: rows.length,
    pushCount: rows.filter((row) => row.result === "PUSH").length,
    halfCount: rows.filter((row) => row.result === "HALF_WIN" || row.result === "HALF_LOSS").length,
    stakedUnits: units(staked),
    resultUnits: units(result),
    gateReached,
    yieldPercent: gateReached && !staked.isZero() ? display(percent(result, staked), PERCENT_PLACES) : null,
    roiPercent: gateReached ? display(percent(result, new AmountDecimal(JOURNAL_POLICY_V1.startingBankrollUnits)), PERCENT_PLACES) : null,
  };
}

/** One of the two independent series (D-10), each with its own bankroll. */
export function buildJournalSeries(facts: readonly JournalTradeFact[], stakeMode: JournalStakeMode, now: Date): JournalSeries {
  const trades = classifyAll(facts, now).filter((trade) => trade.fact.stakeMode === stakeMode);
  const withStatus = (status: JournalRowStatus) => trades.filter((trade) => trade.status === status);
  const pending = withStatus("PENDING");
  const counts = { settled: withStatus("SETTLED").length, pending: pending.length, voided: withStatus("VOIDED").length, cancelled: withStatus("CANCELLED").length };
  const settled = settledOf(trades);
  // A series holding only replaced rows has no trade of its own.
  const state = counts.settled > 0 ? "AVAILABLE" : counts.pending + counts.voided + counts.cancelled > 0 ? "NOTHING_SETTLED" : "NO_TRADES";
  return {
    stakeMode,
    state,
    counts,
    pendingStakeUnits: units(sum(pending.map((trade) => amount(trade.fact.stakeUnits)))),
    startingBankrollUnits: units(new AmountDecimal(JOURNAL_POLICY_V1.startingBankrollUnits)),
    realizedBankrollUnits: units(realized(settled)),
    belowSampleGate: counts.settled < JOURNAL_POLICY_V1.sampleGate,
    ...(state === "AVAILABLE" ? curvesOf(settled) : { drawdown: null, points: [], bankrollRange: null, unitRange: null }),
    policySplits: POLICY_ORDER.map((policyVersion) => splitOf(settled, policyVersion)),
  };
}

/**
 * The exact realised bankroll of one series: the starting bankroll plus the results of its active settled trades, not
 * rounded. Open positions are not subtracted (D-11).
 */
export function realizedBankrollUnits(facts: readonly JournalTradeFact[], stakeMode: JournalStakeMode, now: Date): string {
  return realized(settledOf(classifyAll(facts, now).filter((trade) => trade.fact.stakeMode === stakeMode))).toFixed();
}

function rowOf({ fact, successor, status, voidReason, settled }: ClassifiedTrade, now: Date): JournalTradeRow {
  // A cancel record carries no stake, odds or probability of its own; the contract keeps the last two as text.
  const cancelRecord = status === "CANCEL_RECORD";
  return {
    tradeId: fact.tradeId,
    receiptId: fact.receiptId,
    action: fact.action,
    status,
    voidReason,
    // D-21 exception: only the active record; false for an unreadable clock.
    releasable: fact.action === "RECORD" && successor === null && isJournalSlotReleasable(fact, now),
    stakeMode: fact.stakeMode,
    kellyFraction: fact.kellyFraction,
    correctionReason: fact.correctionReason,
    cancellationReason: status === "CANCELLED" ? successor!.correctionReason : null,
    stakeUnits: cancelRecord ? null : units(amount(fact.stakeUnits)),
    decimalOdds: cancelRecord ? "" : fact.decimalOdds,
    modelProbability: cancelRecord ? "" : fact.modelProbability,
    outcome: settled?.result ?? null,
    resultUnits: settled === null ? null : units(settled.resultUnits),
    settlementPolicyVersion: settled?.policyVersion ?? null,
    kellyOptimalFraction: cancelRecord ? null : fact.kellyOptimalFraction,
    bankrollBasisUnits: cancelRecord ? null : fact.bankrollBasisUnits,
    policyVersion: fact.policyVersion,
    kellyVersion: fact.kellyVersion,
    recordedAt: fact.recordedAt.toISOString(),
    // D-21: only the active record, not frozen by a kickoff and before any result. False for an unreadable clock.
    correctable: fact.action === "RECORD" && successor === null && !fact.fixtureSettled && !isJournalTradeFrozen(fact, now),
    correctionPreviews: null,
  };
}

/**
 * Every row of the journal, grouped into correction chains keyed by their first record (D-22). Inside a chain the rows
 * follow the supersession order, oldest first; chains come newest first by their latest row.
 */
export function buildJournalChains(facts: readonly JournalTradeFact[], now: Date): readonly JournalChain[] {
  const classified = new Map(classifyAll(facts, now).map((trade) => [trade.fact.tradeId, trade]));
  const successors = successorsOf(facts);
  const chains = facts
    .filter((fact) => fact.supersedesPaperTradeId === null || !classified.has(fact.supersedesPaperTradeId))
    .map((root) => {
      const trades: ClassifiedTrade[] = [];
      for (let next: JournalTradeFact | undefined = root; next !== undefined; next = successors.get(next.tradeId)) trades.push(classified.get(next.tradeId)!);
      return { root, trades, latest: trades[trades.length - 1]!.fact };
    });
  // A row that no chain reaches (a loop) would vanish from the history.
  if (chains.reduce((total, chain) => total + chain.trades.length, 0) !== facts.length) fail("JOURNAL_CHAIN_BROKEN");
  return chains
    .sort((left, right) => right.latest.recordedAt.getTime() - left.latest.recordedAt.getTime() || compareIds(right.latest.tradeId, left.latest.tradeId))
    .map(({ root, trades }) => ({
      chainId: root.tradeId,
      fixtureId: root.fixtureId,
      homeTeam: root.homeTeam,
      awayTeam: root.awayTeam,
      competition: root.competition,
      kickoffAt: root.kickoffAt.toISOString(),
      fixtureStatus: root.fixtureStatus,
      market: root.market,
      selection: root.selection,
      rows: trades.map((trade) => rowOf(trade, now)),
    }));
}

/** The journal as a whole (D-19). "Unavailable" is decided by the page. */
export function journalStateOf(facts: readonly JournalTradeFact[], series: readonly JournalSeries[]): JournalState {
  if (facts.length === 0) return "EMPTY";
  return series.some((entry) => entry.state === "AVAILABLE") ? "AVAILABLE" : "NOTHING_SETTLED";
}
