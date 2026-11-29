import type { ForecastKind } from "../forecast/contract.js";
import type { AhResult } from "../markets/asian-handicap.js";
import type { SettlementPolicy } from "../markets/settlement.js";

/**
 * Pure contract of the operator paper-trading journal (Phase 16): closed enumerations, the DTOs of
 * `/internal/journal` and the strict parser of a write command. Every amount travels as a decimal string.
 * A command carries identifiers and enumeration values only: odds, probability, stake and time are decided by the
 * server from the stored receipt (D-01, D-06).
 */

/** Identifiers the journal accepts from a request. */
export const JOURNAL_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

// Pure annotations on the frozen constants: client files import the barrel, and an unannotated call stays in their chunk.
export const JOURNAL_ACTIONS = /*#__PURE__*/ Object.freeze(["RECORD", "CANCEL"] as const);
export type JournalAction = (typeof JOURNAL_ACTIONS)[number];

export const JOURNAL_STAKE_MODES = /*#__PURE__*/ Object.freeze(["FLAT", "KELLY"] as const);
export type JournalStakeMode = (typeof JOURNAL_STAKE_MODES)[number];

export const JOURNAL_KELLY_FRACTIONS = /*#__PURE__*/ Object.freeze(["QUARTER", "EIGHTH"] as const);
export type JournalKellyFraction = (typeof JOURNAL_KELLY_FRACTIONS)[number];

export const JOURNAL_CORRECTION_REASONS = /*#__PURE__*/ Object.freeze(["INPUT_ERROR", "WRONG_RECEIPT", "CHANGED_MIND"] as const);
export type JournalCorrectionReason = (typeof JOURNAL_CORRECTION_REASONS)[number];

/** Rule refusals of a write, in the order they are checked. */
export const JOURNAL_REFUSAL_CODES = /*#__PURE__*/ Object.freeze([
  "RECEIPT_NOT_FOUND",
  "NOT_VALUE_CANDIDATE",
  "FORECAST_NOT_ISSUED",
  "FORECAST_NOT_PRODUCTION",
  "FORECAST_KIND_NOT_SETTLEABLE",
  "RECEIPT_SUPERSEDED",
  "FIXTURE_NOT_SCHEDULED",
  "FIXTURE_STARTED",
  "FIXTURE_SETTLED",
  "RECEIPT_NOT_SETTLEABLE",
  "RECEIPT_DATA_UNAVAILABLE",
  "KELLY_NOT_POSITIVE",
  "BANKROLL_EXHAUSTED",
  "STAKE_ROUNDS_TO_ZERO",
  "SLOT_OCCUPIED",
  "TRADE_NOT_FOUND",
  "TRADE_NOT_CORRECTABLE",
  "TRADE_ALREADY_SUPERSEDED",
] as const);
export type JournalRefusalCode = (typeof JOURNAL_REFUSAL_CODES)[number];

/** Errors of the request itself or of the service, not of a journal rule. */
export const JOURNAL_REQUEST_ERROR_CODES = /*#__PURE__*/ Object.freeze(["INVALID_JOURNAL_COMMAND", "SAME_ORIGIN_REQUIRED", "JOURNAL_UNAVAILABLE"] as const);
export type JournalRequestErrorCode = (typeof JOURNAL_REQUEST_ERROR_CODES)[number];

export const JOURNAL_ROW_STATUSES = /*#__PURE__*/ Object.freeze(["PENDING", "SETTLED", "VOIDED", "REPLACED", "CANCELLED", "CANCEL_RECORD"] as const);
export type JournalRowStatus = (typeof JOURNAL_ROW_STATUSES)[number];

/** Why a row is voided: its result is not scored, or its match was not played in time (the schedule void rule). */
export const JOURNAL_VOID_REASONS = /*#__PURE__*/ Object.freeze(["RESULT", "SCHEDULE"] as const);
export type JournalVoidReason = (typeof JOURNAL_VOID_REASONS)[number];

/** "Unavailable" is decided by the page, never by the API (D-19). */
export const JOURNAL_STATES = /*#__PURE__*/ Object.freeze(["EMPTY", "NOTHING_SETTLED", "AVAILABLE"] as const);
export type JournalState = (typeof JOURNAL_STATES)[number];

export const JOURNAL_SERIES_STATES = /*#__PURE__*/ Object.freeze(["NO_TRADES", "NOTHING_SETTLED", "AVAILABLE"] as const);
export type JournalSeriesState = (typeof JOURNAL_SERIES_STATES)[number];

/** Settlement result of a trade as stored by the settlement pipeline. */
export type JournalOutcome = AhResult | "VOID";

export interface JournalCommand {
  readonly action: JournalAction;
  readonly valueReceiptId: string;
  readonly stakeMode: JournalStakeMode;
  readonly kellyFraction: JournalKellyFraction | null;
  readonly supersedesPaperTradeId: string | null;
  readonly reasonCode: JournalCorrectionReason | null;
}

export interface JournalPolicyInfo {
  readonly version: string;
  readonly kellyVersion: string;
  readonly startingBankrollUnits: string;
  readonly flatStakeUnits: string;
  readonly sampleGate: number;
  readonly scheduleVoidVersion: string;
  readonly scheduleVoidWindowHours: number;
}

export interface JournalStakePreview {
  readonly stakeMode: JournalStakeMode;
  readonly kellyFraction: JournalKellyFraction | null;
  readonly stakeUnits: string | null;
  readonly kellyOptimalFraction: string | null;
  readonly bankrollBasisUnits: string | null;
  readonly refusal: JournalRefusalCode | null;
  readonly occupied: boolean;
  readonly current: boolean;
}

export interface JournalReceiptOption {
  readonly receiptId: string;
  readonly fixtureId: string;
  /** ISO instant, UTC. */
  readonly kickoffAt: string;
  readonly competition: string;
  readonly homeTeam: string;
  readonly awayTeam: string;
  readonly market: string;
  readonly selection: string;
  readonly decimalOdds: string;
  readonly modelProbability: string;
  readonly forecastKind: ForecastKind;
  readonly previews: readonly JournalStakePreview[];
}

export interface JournalRequestedReceipt {
  readonly receiptId: string;
  readonly refusal: JournalRefusalCode | null;
}

export interface JournalSeriesCounts {
  readonly settled: number;
  readonly pending: number;
  readonly voided: number;
  readonly cancelled: number;
}

export interface JournalDrawdown {
  readonly maxUnits: string;
  readonly maxPercent: string;
  readonly currentUnits: string;
  readonly currentPercent: string;
}

export interface JournalRange {
  readonly min: string;
  readonly max: string;
}

export interface JournalCurvePoint {
  readonly index: number;
  /** The fixture facts are null at the starting point of a curve. */
  readonly fixtureId: string | null;
  readonly homeTeam: string | null;
  readonly awayTeam: string | null;
  readonly kickoffAt: string | null;
  readonly bankrollUnits: string;
  readonly unitResult: string;
  readonly drawdownUnits: string;
}

export interface JournalPolicySplit {
  readonly policyVersion: SettlementPolicy;
  readonly settledCount: number;
  readonly pushCount: number;
  readonly halfCount: number;
  readonly stakedUnits: string;
  readonly resultUnits: string;
  readonly gateReached: boolean;
  readonly yieldPercent: string | null;
  readonly roiPercent: string | null;
}

export interface JournalSeries {
  readonly stakeMode: JournalStakeMode;
  readonly state: JournalSeriesState;
  readonly counts: JournalSeriesCounts;
  readonly pendingStakeUnits: string;
  readonly startingBankrollUnits: string;
  readonly realizedBankrollUnits: string;
  readonly belowSampleGate: boolean;
  readonly drawdown: JournalDrawdown | null;
  readonly points: readonly JournalCurvePoint[];
  readonly bankrollRange: JournalRange | null;
  readonly unitRange: JournalRange | null;
  readonly policySplits: readonly JournalPolicySplit[];
}

export interface JournalTradeRow {
  readonly tradeId: string;
  readonly receiptId: string;
  readonly action: JournalAction;
  readonly status: JournalRowStatus;
  /** Null unless the status is VOIDED. */
  readonly voidReason: JournalVoidReason | null;
  /** True for a record voided by schedule that a cancel may still close to free its slot. */
  readonly releasable: boolean;
  readonly stakeMode: JournalStakeMode;
  readonly kellyFraction: JournalKellyFraction | null;
  readonly correctionReason: JournalCorrectionReason | null;
  readonly cancellationReason: JournalCorrectionReason | null;
  /** Null for a cancel record. */
  readonly stakeUnits: string | null;
  readonly decimalOdds: string;
  readonly modelProbability: string;
  readonly outcome: JournalOutcome | null;
  readonly resultUnits: string | null;
  readonly settlementPolicyVersion: SettlementPolicy | null;
  readonly kellyOptimalFraction: string | null;
  readonly bankrollBasisUnits: string | null;
  readonly policyVersion: string;
  readonly kellyVersion: string | null;
  readonly recordedAt: string;
  readonly correctable: boolean;
  readonly correctionPreviews: readonly JournalStakePreview[] | null;
}

export interface JournalChain {
  readonly chainId: string;
  readonly fixtureId: string;
  readonly homeTeam: string;
  readonly awayTeam: string;
  readonly competition: string;
  readonly kickoffAt: string;
  readonly fixtureStatus: string;
  readonly market: string;
  readonly selection: string;
  readonly rows: readonly JournalTradeRow[];
}

export interface JournalResponse {
  readonly state: JournalState;
  readonly generatedAt: string;
  readonly policy: JournalPolicyInfo;
  readonly availableReceipts: readonly JournalReceiptOption[];
  readonly requestedReceipt: JournalRequestedReceipt | null;
  readonly series: readonly JournalSeries[];
  /** Already in display order; consumers must not sort. */
  readonly chains: readonly JournalChain[];
}

export type JournalTradesSnapshot = Pick<JournalResponse, "state" | "generatedAt" | "chains">;

export interface JournalMutationResult {
  /** False when the identical trade already existed. */
  readonly created: boolean;
  readonly tradeId: string;
  readonly action: JournalAction;
  readonly stakeMode: JournalStakeMode;
  readonly stakeUnits: string | null;
}

const COMMAND_KEYS = /*#__PURE__*/ Object.freeze(["action", "valueReceiptId", "stakeMode", "kellyFraction", "supersedesPaperTradeId", "reasonCode"] as const);

function oneOf<T extends string>(allowed: readonly T[], value: string | undefined): T | null {
  return allowed.find((entry) => entry === value) ?? null;
}

/**
 * Strict parse of the query of a write request. Unknown keys, repeated keys (an array value), empty or malformed
 * identifiers and values outside the closed enumerations yield null. `kellyFraction` is required exactly for a Kelly
 * record and forbidden otherwise; the predecessor and the reason come only together; a cancel requires both.
 */
export function parseJournalCommand(query: unknown): JournalCommand | null {
  if (typeof query !== "object" || query === null || Array.isArray(query)) return null;
  const input = query as Readonly<Record<string, unknown>>;
  const values: Partial<Record<(typeof COMMAND_KEYS)[number], string>> = {};
  for (const key of Object.keys(input)) {
    const known = oneOf(COMMAND_KEYS, key);
    const value = input[key];
    if (known === null || typeof value !== "string") return null;
    values[known] = value;
  }

  const action = oneOf(JOURNAL_ACTIONS, values.action);
  const stakeMode = oneOf(JOURNAL_STAKE_MODES, values.stakeMode);
  const valueReceiptId = values.valueReceiptId;
  if (action === null || stakeMode === null || valueReceiptId === undefined || !JOURNAL_ID_PATTERN.test(valueReceiptId)) return null;

  const needsFraction = action === "RECORD" && stakeMode === "KELLY";
  if (needsFraction !== (values.kellyFraction !== undefined)) return null;
  const kellyFraction = oneOf(JOURNAL_KELLY_FRACTIONS, values.kellyFraction);
  if (needsFraction && kellyFraction === null) return null;

  const { supersedesPaperTradeId, reasonCode: rawReason } = values;
  if ((supersedesPaperTradeId === undefined) !== (rawReason === undefined)) return null;
  if (supersedesPaperTradeId !== undefined && !JOURNAL_ID_PATTERN.test(supersedesPaperTradeId)) return null;
  const reasonCode = oneOf(JOURNAL_CORRECTION_REASONS, rawReason);
  if (rawReason !== undefined && reasonCode === null) return null;
  if (action === "CANCEL" && supersedesPaperTradeId === undefined) return null;

  return { action, valueReceiptId, stakeMode, kellyFraction, supersedesPaperTradeId: supersedesPaperTradeId ?? null, reasonCode };
}
