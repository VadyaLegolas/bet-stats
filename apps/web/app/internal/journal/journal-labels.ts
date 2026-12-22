/**
 * Все тексты страницы журнала симуляции и словари кодов (16-UI-SPEC.md, D-19, D-24). Словари типизированы `Record` по
 * union домена: новый код без русской подписи ломает сборку, а неизвестный код из ответа никогда не показывается как есть.
 * Из домена берутся только типы.
 */
import { JOURNAL_VOIDING_FIXTURE_STATUSES } from "@bet-stats/domain";
import type {
  JournalCommand, JournalCorrectionReason, JournalKellyFraction, JournalPolicySplit, JournalRefusalCode, JournalRequestErrorCode, JournalRowStatus,
  JournalStakeMode,
} from "@bet-stats/domain";

import { STATUS_LABELS } from "../../fixtures/status-labels";
import type { JournalSubmitOutcome } from "./journal-types";

export const JOURNAL_COPY = {
  /* Шапка и постоянные пометки */
  title: "Журнал симуляции",
  deck: "Записи симулированных сделок по сохранённым квитанциям value. Суммы указаны в условных юнитах, время в часовом поясе сайта.",
  simulationNotice: "Симуляция: реальные ставки не делаются и деньги не участвуют.",
  refresh: "Обновить журнал",
  refreshing: "Обновление…",

  /* Состояния страницы */
  loading: "Загрузка журнала…",
  unavailableHeading: "Журнал сейчас недоступен",
  unavailableChip: "Недоступно",
  unavailableText: "Не удалось получить данные журнала. Это не значит, что записей нет.",
  unavailableHint: "Откройте страницу через операторский шлюз и повторите запрос.",
  retry: "Повторить запрос",
  staleBeforeTime: "Не удалось обновить журнал. Показаны данные на ",
  staleAfterTime: ". Запись и исправления отключены до успешного обновления.",
  emptyHeading: "В журнале пока нет записей",
  emptyChip: "Пусто",
  emptyText: "Выберите квитанцию в блоке «Новая запись» и запишите первую сделку симуляции.",
  emptyWithoutReceiptsText:
    "Записать пока нечего: квитанций, доступных для записи, нет. Они появляются после ручного ввода коэффициентов на странице матча.",
  openFixtures: "Открыть матчи",

  /* Новая запись */
  newHeading: "Новая запись",
  availableCount: "Квитанций, доступных для записи: ",
  noReceiptsText: "Сейчас нет квитанций, доступных для записи.",
  noReceiptsHint: "Квитанции кандидатов value появляются после ручного ввода коэффициентов на странице матча. Записать можно только до начала матча; прежнее время начала тоже учитывается.",
  addressRefusedPrefix: "Квитанция из адреса недоступна для записи. ",
  receiptField: "Квитанция",
  receiptPlaceholder: "Выберите квитанцию",
  oddsOption: "коэффициент",
  factFixture: "Матч",
  factKickoff: "Начало",
  factPick: "Рынок и выбор",
  factOdds: "Коэффициент из квитанции",
  factProbability: "Вероятность модели",
  factProbabilityAsianHandicap: "Эффективная вероятность выигрыша",
  factForecastKind: "Вид прогноза",
  factReceipt: "Квитанция",
  matchLink: "Страница матча",
  receiptLink: "Квитанция (JSON)",
  stakeModeLegend: "Режим ставки",
  stakeModeFlat: "Фиксированная ставка: 1 юнит",
  stakeModeKelly: "Дробный Келли",
  kellyFractionLegend: "Доля Келли",
  kellyFractionQuarter: "¼ (по умолчанию)",
  kellyFractionEighth: "⅛",
  occupiedMode: "Уже записана в этом режиме",
  occupiedBoth: "Эта квитанция уже записана в обоих режимах.",
  previewNoReceipt: "Чтобы увидеть предпросмотр и записать сделку, выберите квитанцию.",
  previewServerNote: "Окончательное значение рассчитывает сервер в момент записи. Открытые позиции из банкролла-основы не вычитаются.",
  kellyNotAdvice: "Келли это описание модели, а не совет.",
  submit: "Записать сделку в симуляцию",
  submitting: "Запись…",
  appendOnlyNote:
    "Запись нельзя отредактировать. Изменить режим или отменить сделку можно новой записью и только до начала матча; прежнее время начала тоже учитывается. Исключение: сделку, аннулированную по расписанию, можно отменить, пока новое начало матча впереди.",
} as const;

/** Тексты двух серий, кривых и таблицы значений (Section B). Порог и стартовый банкролл подставляются из ответа API. */
export const JOURNAL_SERIES_COPY = {
  countSettled: "Рассчитано",
  countPending: "В ожидании",
  countVoided: "Аннулировано",
  countCancelled: "Отменено оператором",
  countPendingStake: "Сумма ставок в ожидании, юн.",
  noTrades: "В этой серии нет действующих записей.",
  nothingSettledChip: "Ничего не рассчитано",
  nothingSettledText: "Нет ни одной рассчитанной сделки, поэтому кривых, просадки, yield и ROI нет.",
  smallSampleChip: "Малая выборка",
  realizedBankroll: "Реализованный банкролл, юн.",
  maxDrawdownUnits: "Максимальная просадка, юн.",
  maxDrawdownPercent: "Максимальная просадка, % от пика",
  currentDrawdown: "Текущая просадка",
  independentMaxima: "Два максимума просадки считаются независимо и могут относиться к разным точкам кривой.",
  bankrollNotPositive: "Реализованный банкролл серии не больше нуля. Процент просадки может превышать 100.",
  noNewKellyRecords: "Новые записи в режиме Келли не создаются.",
  splitsHeading: "Показатели по правилам расчёта",
  splitCount: "Рассчитано сделок",
  splitStaked: "Сумма рассчитанных ставок, юн.",
  splitResult: "Результат в юнитах",
  splitYield: "Yield",
  splitYieldNote: "результат ÷ сумма рассчитанных ставок",
  splitRoi: "ROI на стартовый банкролл",
  bankrollCurve: "Кривая банкролла",
  unitCurve: "Кривая в юнитах (ставка 1 на сделку)",
  tableSummary: "Значения кривых таблицей",
  columnIndex: "№",
  columnFixture: "Матч",
  columnKickoff: "Начало",
  columnBankroll: "Банкролл, юн.",
  columnUnitResult: "Накоплено на ставку 1, юн.",
  columnDrawdown: "Просадка, юн.",
  startPoint: "Старт",
  notApplicable: "Не применимо",
  methodologyLink: "Как считаются показатели",
} as const;

/** Серии всегда в этом порядке (D-10); `name` называет таблицу значений. */
export const JOURNAL_SERIES_TEXT: Readonly<Record<JournalStakeMode, Readonly<{ heading: string; name: string }>>> = {
  FLAT: { heading: "Серия: фиксированная ставка 1 юнит", name: "Фиксированная ставка" },
  KELLY: { heading: "Серия: дробный Келли", name: "Дробный Келли" },
};

export const JOURNAL_SPLIT_HEADING: Readonly<Record<JournalPolicySplit["policyVersion"], string>> = {
  "flat-one-unit-v1": "Правила v1: 1X2, тотал 2.5, обе забьют",
  "flat-one-unit-v2": "Правила v2: азиатский гандикап и точный счёт",
};

export const gateText = (settled: number, gate: number): string => `Недостаточно данных: ${settled} из ${gate}`;
export const smallSampleText = (settled: number, gate: number): string =>
  `Рассчитано ${settled} из ${gate}. Кривые и просадка показаны как факты и ничего не говорят о качестве модели.`;
export const startNote = (start: string): string => `старт ${start}`;
export const percentOfPeak = (percent: string): string => `${percent} % от пика`;
export const includedPoliciesText = (v1: number, v2: number): string => `В кривых и просадке все рассчитанные сделки серии: правила v1: ${v1}, правила v2: ${v2}.`;
export const splitCountNote = (push: number, half: number): string => `из них возвратов ставки: ${push}, половинных исходов: ${half}`;
export const roiNote = (start: string): string => `результат ÷ ${start}`;

export function curveDescription(input: Readonly<{ title: string; settled: number; start: string; current: string; min: string; max: string }>): string {
  return `${input.title}: рассчитанных сделок ${input.settled}, старт ${input.start}, сейчас ${input.current}, минимум ${input.min}, максимум ${input.max}. Значения приведены в таблице.`;
}
export const curveMaximum = (value: string): string => `Максимум: ${value}`;
export const curveMinimum = (value: string): string => `Минимум: ${value}`;
export const curveCaption = (start: string, zeroLine: boolean): string =>
  `Пунктир: старт ${start}. По горизонтали порядковый номер рассчитанной сделки, не время.${zeroLine ? " Нижний пунктир: ноль." : ""}`;
export const curveTableRegion = (seriesName: string): string => `${seriesName}: значения кривых`;
export const curveTableCaption = (seriesName: string): string => `${seriesName}: точки кривых`;

/** Тексты истории цепочек и панелей исправления (Section C, D-21, D-22). */
export const JOURNAL_TRADES_COPY = {
  heading: "Сделки",
  intro: "Новые цепочки сверху. В статистику входит только действующая запись каждой цепочки.",
  factStake: "Ставка, юн.",
  factOutcome: "Итог",
  factResult: "Результат в юнитах",
  factRecorded: "Записана",
  noOutcome: "Нет итога",
  voidedOutcome: "Аннулирована",
  voidedResult: "Не входит в расчёт",
  excluded: "Не входит в статистику",
  voidedNote: "Расчёт матча признан незачётным: сделка не входит в кривые и знаменатели.",
  replacedNote: "Действует более новая запись этой цепочки.",
  releaseNote: "Запись ещё занимает слот своего режима. Отмена освободит его, но новую запись по этому матчу приложение примет, только если новая дата была известна системе до прежнего времени начала.",
  immutableNote: "Матч начался, прежнее время его начала уже наступило или матч рассчитан: запись неизменна.",
  details: "Подробности записи",
  factOptimalFraction: "f*",
  factBankrollBasis: "Банкролл-основа, юн.",
  factKellyFraction: "Доля Келли",
  factTrade: "Запись",
  factVersions: "Версии",
  resultsLink: "Ведомость результатов",
  changeModeAction: "Изменить режим ставки",
  cancelAction: "Отменить сделку",
  cancelHeading: "Отмена сделки",
  cancelText: "Отмена добавит новую запись. Прежняя запись останется в истории с пометкой и не войдёт в статистику. Отменить отмену нельзя: сделку можно только записать заново, пока матч открыт для записи: прежнее время начала тоже учитывается.",
  /* A trade voided by the schedule: the server refuses a new record unless the new date was known in time. */
  cancelReleasableText: "Отмена добавит новую запись. Прежняя запись останется в истории с пометкой и не войдёт в статистику. Отменить отмену нельзя: новую запись по этому матчу приложение примет, только если новая дата была известна системе до прежнего времени начала.",
  confirmCancel: "Подтвердить отмену сделки",
  keepTrade: "Оставить сделку",
  modeHeading: "Изменение режима ставки",
  modeText: "Будет добавлена новая запись по той же квитанции, ставка рассчитается заново на момент исправления. Квитанцию изменить нельзя: отмените сделку с причиной «не та квитанция» и запишите новую.",
  newModeLegend: "Новый режим",
  reasonLegend: "Причина",
  currentMode: "текущий",
  occupiedByOther: "режим занят другой записью",
  confirmMode: "Подтвердить новый режим",
  keepMode: "Не изменять",
  reasonMissing: "Выберите причину.",
  modeMissing: "Выберите новый режим.",
} as const;

export const JOURNAL_STATUS_CHIP: Readonly<Record<JournalRowStatus, Readonly<{ label: string; tone: "neutral" | "info" | "warning" }>>> = {
  PENDING: { label: "В ожидании", tone: "info" },
  SETTLED: { label: "Рассчитана", tone: "neutral" },
  VOIDED: { label: "Аннулирована", tone: "warning" },
  REPLACED: { label: "Заменена", tone: "neutral" },
  CANCELLED: { label: "Отменена оператором", tone: "neutral" },
  CANCEL_RECORD: { label: "Запись об отмене", tone: "neutral" },
};

export const JOURNAL_REASON_TEXT: Readonly<Record<JournalCorrectionReason, string>> = {
  INPUT_ERROR: "ошибка ввода",
  WRONG_RECEIPT: "не та квитанция",
  CHANGED_MIND: "передумал",
};

/** Статусы матча, по которым приём результатов сейчас не загружает итог; ожидающей сделке по ним называется срок аннулирования (D-13). */
export const JOURNAL_STOPPED_FIXTURE_STATUSES: readonly string[] = JOURNAL_VOIDING_FIXTURE_STATUSES;

export const correctionReasonText = (reason: JournalCorrectionReason): string => `Причина: ${JOURNAL_REASON_TEXT[reason]}`;
export const cancellationReasonText = (reason: JournalCorrectionReason): string => `Причина отмены: ${JOURNAL_REASON_TEXT[reason]}`;
export const fixtureStatusNote = (status: string): string => `Статус матча: ${journalFixtureStatusLabel(status)}.`;

/* Правило аннулирования по расписанию (D-19, D-24): число часов всегда берётся из policy ответа. */
export const stoppedMatchNote = (hours: number): string =>
  `Если матч не будет сыгран в течение ${hours} часов после записанного начала, сделка будет аннулирована. До этого она остаётся в ожидании.`;
export const scheduleVoidedNote = (hours: number): string =>
  `Матч не сыгран в течение ${hours} часов после записанного начала: сделка аннулирована по расписанию и не входит в кривые и знаменатели.`;

const KELLY_FRACTION_SIGN = { QUARTER: "¼", EIGHTH: "⅛" } as const;

export const kellyFractionSign = (fraction: JournalKellyFraction): string => KELLY_FRACTION_SIGN[fraction];

/** Чип режима записи. У записи об отмене Келли доли нет. */
export function stakeModeChip(stakeMode: JournalStakeMode, fraction: JournalKellyFraction | null): string {
  if (stakeMode === "FLAT") return "Фиксированная ставка";
  return fraction === null ? "Келли" : `Келли ${KELLY_FRACTION_SIGN[fraction]}`;
}

/** Вариант нового режима в панели исправления. */
export function newModeLabel(fraction: JournalKellyFraction | null): string {
  return fraction === null ? JOURNAL_COPY.stakeModeFlat : `${JOURNAL_COPY.stakeModeKelly} ${KELLY_FRACTION_SIGN[fraction]}`;
}

/** «Ставка, если записать сейчас: 1.0000 юн.» — значение приходит от сервера готовой строкой. */
export function flatPreviewText(stakeUnits: string): string {
  return `Ставка, если записать сейчас: ${stakeUnits} юн.`;
}

export function kellyPreviewText(input: Readonly<{ stakeUnits: string; fraction: keyof typeof KELLY_FRACTION_SIGN; optimalFraction: string; basisUnits: string }>): string {
  return `${flatPreviewText(input.stakeUnits)} Расчёт: доля ${KELLY_FRACTION_SIGN[input.fraction]} × f* ${input.optimalFraction} × реализованный банкролл серии ${input.basisUnits} юн., округление вниз до 4 знаков.`;
}

const UNANSWERED_TEXT = "Ответ не получен. Запись могла сохраниться: обновите журнал и проверьте список сделок. Повтор того же запроса не создаст вторую запись.";
const MALFORMED_TEXT = "Запрос составлен неверно, запись не создана.";
const NOT_CONFIRMED_TEXT = "Операторский доступ не подтверждён или запись не найдена. Обновите журнал через операторский шлюз.";
const UNKNOWN_REFUSAL_TEXT = "Запись отклонена. Обновите журнал и повторите действие.";

export const JOURNAL_REFUSAL_TEXT: Readonly<Record<JournalRefusalCode | JournalRequestErrorCode, string>> = {
  RECEIPT_NOT_FOUND: "Квитанция не найдена. Обновите журнал и выберите квитанцию из списка.",
  NOT_VALUE_CANDIDATE: "Квитанция не является кандидатом value. Выберите квитанцию из списка доступных для записи.",
  FORECAST_NOT_ISSUED: "Снимок прогноза этой квитанции не выпущен. Введите коэффициенты заново на странице матча, чтобы получить новую квитанцию.",
  FORECAST_NOT_PRODUCTION: "Квитанция относится не к боевому прогнозу.",
  FORECAST_KIND_NOT_SETTLEABLE: "Такой прогноз не рассчитывается. Нужна квитанция по предматчевому прогнозу или по прогнозу с подтверждённым составом.",
  RECEIPT_SUPERSEDED: "Есть более новая квитанция по этому матчу, рынку и выбору. Обновите журнал и выберите новую квитанцию из списка.",
  FIXTURE_NOT_SCHEDULED: "Матч не находится в статусе «запланирован».",
  FIXTURE_STARTED: "Матч начался или прежнее время его начала уже наступило: записать или изменить сделку нельзя.",
  FIXTURE_SETTLED: "По матчу уже есть результат: записать или изменить сделку нельзя.",
  RECEIPT_NOT_SETTLEABLE: "Время квитанции не позволяет рассчитать её для этого матча. Введите коэффициенты заново на странице матча до начала матча. Если это не помогает, нужен новый прогноз по матчу.",
  RECEIPT_DATA_UNAVAILABLE: "В квитанции не хватает данных для записи. Введите коэффициенты заново на странице матча, чтобы получить новую квитанцию.",
  KELLY_NOT_POSITIVE: "Доля Келли по модели не больше нуля: запись в режиме Келли не создаётся.",
  BANKROLL_EXHAUSTED: "Реализованный банкролл серии Келли не больше нуля.",
  STAKE_ROUNDS_TO_ZERO: "Ставка после округления вниз до 4 знаков равна нулю.",
  SLOT_OCCUPIED: "Для этого матча, рынка и выбора в этом режиме уже есть действующая сделка. Измените режим или отмените её в разделе «Сделки».",
  TRADE_NOT_FOUND: "Изменяемая запись не найдена. Обновите журнал.",
  TRADE_NOT_CORRECTABLE: "Эту запись так изменить нельзя. Обновите журнал и выберите действие заново.",
  TRADE_ALREADY_SUPERSEDED: "Эта запись уже изменена другой записью. Обновите журнал.",
  INVALID_JOURNAL_COMMAND: MALFORMED_TEXT,
  SAME_ORIGIN_REQUIRED: "Запрос отклонён проверкой источника. Откройте журнал по адресу операторского шлюза и повторите действие в этой вкладке.",
  JOURNAL_UNAVAILABLE: UNANSWERED_TEXT,
};

function isKnownCode(code: string): code is keyof typeof JOURNAL_REFUSAL_TEXT {
  return Object.hasOwn(JOURNAL_REFUSAL_TEXT, code);
}

/** Текст типизированного кода; всё прочее получает запасной текст без самого кода. */
export function journalRefusalText(code: string | null): string {
  return code !== null && isKnownCode(code) ? JOURNAL_REFUSAL_TEXT[code] : UNKNOWN_REFUSAL_TEXT;
}

export interface JournalMutationMessage {
  readonly tone: "success" | "failure";
  readonly text: string;
}

function successText(command: JournalCommand, created: boolean): string {
  if (!created) return "Такая запись уже есть: вторая не создана.";
  if (command.action === "CANCEL") return "Отмена записана. Сделка не входит в статистику.";
  return command.supersedesPaperTradeId === null ? "Сделка записана в симуляцию." : "Новый режим записан: действует новая запись.";
}

/**
 * Итог записи для оператора. Успехом считается только ответ 2xx с читаемым телом. Если ответа нет, он 5xx или тело
 * успеха не разобрано, запись могла сохраниться: об этом сказано прямо.
 */
export function journalMutationMessage(command: JournalCommand, outcome: JournalSubmitOutcome): JournalMutationMessage {
  const failure = (text: string): JournalMutationMessage => ({ tone: "failure", text });
  if (outcome.kind === "network") return failure(UNANSWERED_TEXT);
  const { status, result, code } = outcome;
  if ((status === 200 || status === 201) && result !== null) return { tone: "success", text: successText(command, result.created) };
  if (status < 400 || status >= 500) return failure(UNANSWERED_TEXT);
  if (code !== null && isKnownCode(code)) return failure(JOURNAL_REFUSAL_TEXT[code]);
  if (status === 400) return failure(MALFORMED_TEXT);
  return failure(status === 404 ? NOT_CONFIRMED_TEXT : UNKNOWN_REFUSAL_TEXT);
}

/** «+1.4000», «−1.0000» (U+2212), ноль без знака. Строка не переводится в число: значения остаются как посчитаны. */
export function signedUnits(value: string): string {
  const magnitude = value.startsWith("-") ? value.slice(1) : value;
  if (/^0+(?:\.0+)?$/.test(magnitude)) return magnitude;
  return value.startsWith("-") ? `−${magnitude}` : `+${magnitude}`;
}

/** Статус матча словами; неизвестный код не показывается. */
export function journalFixtureStatusLabel(status: string): string {
  return Object.hasOwn(STATUS_LABELS, status) ? STATUS_LABELS[status]! : "статус неизвестен";
}
