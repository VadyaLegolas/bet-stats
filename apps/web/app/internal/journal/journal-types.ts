/**
 * Строгий разбор ответов журнала и отправка записи (16-UI-SPEC.md «Page States», D-01, D-19). Из домена берутся только
 * типы: в клиентский код не попадает ничего из его сборки. Схемы объявлены как `Record` по ключам и кодам контракта,
 * поэтому новое поле или новый код ломают сборку, пока разбор их не знает. Всё неожиданное даёт null: страница
 * показывает «Недоступно», а не пустой журнал.
 */
import type {
  ForecastKind, JournalAction, JournalChain, JournalCommand, JournalCorrectionReason, JournalCurvePoint, JournalDrawdown, JournalKellyFraction,
  JournalMutationResult, JournalOutcome, JournalPolicyInfo, JournalPolicySplit, JournalRange, JournalReceiptOption, JournalRefusalCode,
  JournalRequestedReceipt, JournalResponse, JournalRowStatus, JournalSeries, JournalSeriesCounts, JournalSeriesState, JournalStakeMode,
  JournalStakePreview, JournalState, JournalTradeRow, JournalVoidReason,
} from "@bet-stats/domain";

type Check = (value: unknown) => boolean;
type Schema<T> = Readonly<Record<keyof T, Check>>;
type Codes<T extends string> = Readonly<Record<T, true>>;

const STATES: Codes<JournalState> = { EMPTY: true, NOTHING_SETTLED: true, AVAILABLE: true };
const SERIES_STATES: Codes<JournalSeriesState> = { NO_TRADES: true, NOTHING_SETTLED: true, AVAILABLE: true };
const ROW_STATUSES: Codes<JournalRowStatus> = { PENDING: true, SETTLED: true, VOIDED: true, REPLACED: true, CANCELLED: true, CANCEL_RECORD: true };
const VOID_REASONS: Codes<JournalVoidReason> = { RESULT: true, SCHEDULE: true };
const ACTIONS: Codes<JournalAction> = { RECORD: true, CANCEL: true };
const STAKE_MODES: Codes<JournalStakeMode> = { FLAT: true, KELLY: true };
const KELLY_FRACTIONS: Codes<JournalKellyFraction> = { QUARTER: true, EIGHTH: true };
const CORRECTION_REASONS: Codes<JournalCorrectionReason> = { INPUT_ERROR: true, WRONG_RECEIPT: true, CHANGED_MIND: true };
const FORECAST_KINDS: Codes<ForecastKind> = { INITIAL: true, PRE_MATCH: true, LINEUP_CONFIRMED: true };
const OUTCOMES: Codes<JournalOutcome> = { WIN: true, HALF_WIN: true, PUSH: true, HALF_LOSS: true, LOSS: true, VOID: true };
const SETTLEMENT_POLICIES: Codes<JournalPolicySplit["policyVersion"]> = { "flat-one-unit-v1": true, "flat-one-unit-v2": true };
const REFUSAL_CODES: Codes<JournalRefusalCode> = {
  RECEIPT_NOT_FOUND: true, NOT_VALUE_CANDIDATE: true, FORECAST_NOT_ISSUED: true, FORECAST_NOT_PRODUCTION: true, FORECAST_KIND_NOT_SETTLEABLE: true,
  RECEIPT_SUPERSEDED: true, FIXTURE_NOT_SCHEDULED: true, FIXTURE_STARTED: true, FIXTURE_SETTLED: true, RECEIPT_NOT_SETTLEABLE: true,
  RECEIPT_DATA_UNAVAILABLE: true, KELLY_NOT_POSITIVE: true, BANKROLL_EXHAUSTED: true, STAKE_ROUNDS_TO_ZERO: true, SLOT_OCCUPIED: true,
  TRADE_NOT_FOUND: true, TRADE_NOT_CORRECTABLE: true, TRADE_ALREADY_SUPERSEDED: true,
};

/** Порядок трёх настроек предпросмотра, двух серий и двух разрезов задан API; другой порядок это неизвестная форма. */
const PREVIEW_ORDER = ["FLAT:null", "KELLY:QUARTER", "KELLY:EIGHTH"] as const;
const SERIES_ORDER: readonly JournalStakeMode[] = ["FLAT", "KELLY"];
const SPLIT_ORDER: readonly JournalPolicySplit["policyVersion"][] = ["flat-one-unit-v1", "flat-one-unit-v2"];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

const text: Check = (value) => typeof value === "string";
const flag: Check = (value) => typeof value === "boolean";
const count: Check = (value) => typeof value === "number" && Number.isInteger(value) && value >= 0;
const nullable = (check: Check): Check => (value) => value === null || check(value);
const code = <T extends string>(codes: Codes<T>): Check => (value) => typeof value === "string" && Object.hasOwn(codes, value);
const list = (check: Check): Check => (value) => Array.isArray(value) && value.every((entry) => check(entry));

/** Ровно ключи схемы, каждый нужного вида; `consistent` проверяет связи полей уже разобранной записи. */
function record<T>(schema: Schema<T>, consistent: (entry: T) => boolean = () => true): Check {
  const fields = Object.entries(schema) as [string, Check][];
  return (value) => isPlainObject(value)
    && Object.keys(value).length === fields.length
    && fields.every(([key, check]) => Object.hasOwn(value, key) && check(value[key]))
    && consistent(value as T);
}

/** Список в заданном порядке: ровно столько записей, сколько ожидаемых ключей, и ключ каждой на своём месте. */
function ordered<T>(item: Check, keys: readonly string[], keyOf: (entry: T) => string): Check {
  return (value) => Array.isArray(value) && value.length === keys.length && value.every((entry, index) => item(entry) && keyOf(entry as T) === keys[index]);
}

const preview = record<JournalStakePreview>(
  {
    stakeMode: code(STAKE_MODES), kellyFraction: nullable(code(KELLY_FRACTIONS)), stakeUnits: nullable(text), kellyOptimalFraction: nullable(text),
    bankrollBasisUnits: nullable(text), refusal: nullable(code(REFUSAL_CODES)), occupied: flag, current: flag,
  },
  // Предпросмотр без отказа обязан нести всё, что страница показывает вместо отказа.
  (entry) => entry.refusal !== null || (entry.stakeUnits !== null && (entry.stakeMode === "FLAT" || (entry.kellyOptimalFraction !== null && entry.bankrollBasisUnits !== null))),
);
const previews = ordered<JournalStakePreview>(preview, PREVIEW_ORDER, (entry) => `${entry.stakeMode}:${entry.kellyFraction}`);

const policy = record<JournalPolicyInfo>({
  version: text, kellyVersion: text, startingBankrollUnits: text, flatStakeUnits: text, sampleGate: count,
  scheduleVoidVersion: text, scheduleVoidWindowHours: count,
});

const receiptOption = record<JournalReceiptOption>({
  receiptId: text, fixtureId: text, kickoffAt: text, competition: text, homeTeam: text, awayTeam: text, market: text, selection: text,
  decimalOdds: text, modelProbability: text, forecastKind: code(FORECAST_KINDS), previews,
});

const requestedReceipt = record<JournalRequestedReceipt>({ receiptId: text, refusal: nullable(code(REFUSAL_CODES)) });

const counts = record<JournalSeriesCounts>({ settled: count, pending: count, voided: count, cancelled: count });
const drawdown = record<JournalDrawdown>({ maxUnits: text, maxPercent: text, currentUnits: text, currentPercent: text });
const range = record<JournalRange>({ min: text, max: text });
const point = record<JournalCurvePoint>({
  index: count, fixtureId: nullable(text), homeTeam: nullable(text), awayTeam: nullable(text), kickoffAt: nullable(text),
  bankrollUnits: text, unitResult: text, drawdownUnits: text,
});
const split = record<JournalPolicySplit>({
  policyVersion: code(SETTLEMENT_POLICIES), settledCount: count, pushCount: count, halfCount: count, stakedUnits: text, resultUnits: text,
  gateReached: flag, yieldPercent: nullable(text), roiPercent: nullable(text),
});

const series = record<JournalSeries>(
  {
    stakeMode: code(STAKE_MODES), state: code(SERIES_STATES), counts, pendingStakeUnits: text, startingBankrollUnits: text, realizedBankrollUnits: text,
    belowSampleGate: flag, drawdown: nullable(drawdown), points: list(point), bankrollRange: nullable(range), unitRange: nullable(range),
    policySplits: ordered<JournalPolicySplit>(split, SPLIT_ORDER, (entry) => entry.policyVersion),
  },
  // Кривые, диапазоны и просадка есть ровно у серии с расчётами.
  (entry) => {
    const available = entry.state === "AVAILABLE";
    return [entry.drawdown !== null, entry.bankrollRange !== null, entry.unitRange !== null, entry.points.length > 0].every((present) => present === available);
  },
);

const tradeRow = record<JournalTradeRow>(
  {
    tradeId: text, receiptId: text, action: code(ACTIONS), status: code(ROW_STATUSES), voidReason: nullable(code(VOID_REASONS)), releasable: flag,
    stakeMode: code(STAKE_MODES),
    kellyFraction: nullable(code(KELLY_FRACTIONS)), correctionReason: nullable(code(CORRECTION_REASONS)),
    cancellationReason: nullable(code(CORRECTION_REASONS)), stakeUnits: nullable(text), decimalOdds: text, modelProbability: text,
    outcome: nullable(code(OUTCOMES)), resultUnits: nullable(text), settlementPolicyVersion: nullable(code(SETTLEMENT_POLICIES)),
    kellyOptimalFraction: nullable(text), bankrollBasisUnits: nullable(text), policyVersion: text, kellyVersion: nullable(text), recordedAt: text,
    correctable: flag, correctionPreviews: nullable(previews),
  },
  // Без ставки бывает только запись об отмене; причина аннулирования есть ровно у аннулированной строки, а освободить
  // слот можно только у записи, аннулированной по расписанию.
  (entry) => (entry.status === "CANCEL_RECORD") === (entry.stakeUnits === null)
    && (entry.status === "VOIDED") === (entry.voidReason !== null)
    && (!entry.releasable || entry.voidReason === "SCHEDULE"),
);

const chain = record<JournalChain>(
  {
    chainId: text, fixtureId: text, homeTeam: text, awayTeam: text, competition: text, kickoffAt: text, fixtureStatus: text, market: text,
    selection: text, rows: list(tradeRow),
  },
  (entry) => entry.rows.length > 0,
);

const journal = record<JournalResponse>(
  {
    state: code(STATES), generatedAt: text, policy, availableReceipts: list(receiptOption), requestedReceipt: nullable(requestedReceipt),
    series: ordered<JournalSeries>(series, SERIES_ORDER, (entry) => entry.stakeMode), chains: list(chain),
  },
  // Пустой журнал это ровно отсутствие записей.
  (entry) => (entry.state === "EMPTY") === (entry.chains.length === 0),
);

const mutationResult = record<JournalMutationResult>({
  created: flag, tradeId: text, action: code(ACTIONS), stakeMode: code(STAKE_MODES), stakeUnits: nullable(text),
});

/** Тело `GET /internal-api/journal`. Лишний или отсутствующий ключ и любой неизвестный код дают null. */
export function parseJournalResponse(input: unknown): JournalResponse | null {
  return journal(input) ? (input as JournalResponse) : null;
}

/** Тело ответа на запись; неизвестная форма это null. */
export function parseJournalMutationResult(input: unknown): JournalMutationResult | null {
  return mutationResult(input) ? (input as JournalMutationResult) : null;
}

/** Тот же шаблон идентификатора, что принимает API: другое значение из адреса не отправляется (T-16-22). */
const RECEIPT_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

export interface JournalAddress {
  readonly receiptId: string | null;
  /** В адресе есть `receipt`, но это не идентификатор. */
  readonly invalid: boolean;
}

export function readJournalAddress(search: string): JournalAddress {
  const value = new URLSearchParams(search).get("receipt");
  if (value === null) return { receiptId: null, invalid: false };
  return RECEIPT_ID_PATTERN.test(value) ? { receiptId: value, invalid: false } : { receiptId: null, invalid: true };
}

const COMMAND_ORDER = ["action", "valueReceiptId", "stakeMode", "kellyFraction", "supersedesPaperTradeId", "reasonCode"] as const;

/** Параметры записи: только заданные поля команды. Коэффициент, вероятность, ставку и время определяет сервер (D-06). */
export function buildJournalTradeSearch(command: JournalCommand): string {
  const search = new URLSearchParams();
  for (const key of COMMAND_ORDER) {
    const value = command[key];
    if (value !== null) search.set(key, value);
  }
  return search.toString();
}

export type JournalSubmitOutcome =
  | { readonly kind: "network" }
  | { readonly kind: "response"; readonly status: number; readonly result: JournalMutationResult | null; readonly code: string | null };

/**
 * Запись, смена режима и отмена: POST без тела, всё передаётся в query, который покрыт подписью шлюза (D-01).
 * Коды ответа не толкуются здесь; сбой сети и нечитаемое тело не скрываются.
 */
export async function submitJournalTrade(fetchImpl: typeof fetch, command: JournalCommand): Promise<JournalSubmitOutcome> {
  let response: Response;
  try {
    response = await fetchImpl(`/internal-api/journal/trades?${buildJournalTradeSearch(command)}`, { method: "POST", cache: "no-store" });
  } catch {
    return { kind: "network" };
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const errorCode = isPlainObject(body) && typeof body.code === "string" ? body.code : null;
  return { kind: "response", status: response.status, result: response.ok ? parseJournalMutationResult(body) : null, code: response.ok ? null : errorCode };
}
