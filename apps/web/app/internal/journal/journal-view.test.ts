import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  JOURNAL_KELLY_VERSION, JOURNAL_POLICY_V1, JOURNAL_REFUSAL_CODES, JOURNAL_REQUEST_ERROR_CODES, JOURNAL_STAKE_MODES,
  buildJournalChains, buildJournalSeries, evaluateJournalAdmission, journalStateOf, parseJournalCommand, previewJournalStakes, realizedBankrollUnits,
  type JournalCommand, type JournalReceiptFacts, type JournalReceiptOption, type JournalResponse, type JournalTradeFact,
} from "@bet-stats/domain";
import { createElement, type FormEvent, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { curveGeometry } from "./journal-charts";
import { fetchJournal, isCorrectable, nextJournalView } from "./journal-client";
import { JournalEntryForm, defaultStakeChoice, type JournalEntryFormProps, type JournalEntryState } from "./journal-entry-form";
import { JOURNAL_COPY, JOURNAL_REFUSAL_TEXT, journalFixtureStatusLabel, journalMutationMessage, journalRefusalText, signedUnits } from "./journal-labels";
import { buildJournalTradeSearch, parseJournalMutationResult, parseJournalResponse, readJournalAddress, submitJournalTrade, type JournalSubmitOutcome } from "./journal-types";
import { JournalCorrectionPanel, type JournalCorrectionDraft, type JournalCorrectionPanelProps, type JournalCorrectionState } from "./journal-trades";
import { JournalView, type JournalViewState } from "./journal-view";

/* Фикстуры строятся теми же функциями домена, что и ответ API: строгий разбор обязан принимать настоящую форму. */

const NOW = new Date("2026-12-01T12:00:00.000Z");
const KICKOFF = new Date("2026-12-02T18:00:00.000Z");
const RECORDED = new Date("2026-12-01T10:00:00.000Z");

function receiptFacts(receiptId: string, overrides: Partial<JournalReceiptFacts> = {}): JournalReceiptFacts {
  return {
    receiptId, fixtureId: "fixture_a", homeTeam: "Arsenal", awayTeam: "Chelsea", competition: "Premier League", outcome: "VALUE_CANDIDATE",
    forecastState: "ISSUED", forecastOrigin: "PRODUCTION", forecastKind: "PRE_MATCH", superseded: false, fixtureStatus: "SCHEDULED",
    kickoffAt: KICKOFF, forecastCutoff: RECORDED, oddsSubmittedAt: RECORDED, fixtureSettled: false, market: "ONE_X_TWO", selection: "HOME",
    decimalOdds: "2.4", modelProbability: "0.6", ahBreakdown: null, scheduleSightings: [],
    ...overrides,
  };
}

function option(facts: JournalReceiptFacts, occupiedModes: readonly ("FLAT" | "KELLY")[] = [], bankrollUnits = "100"): JournalReceiptOption {
  return {
    receiptId: facts.receiptId, fixtureId: facts.fixtureId, kickoffAt: facts.kickoffAt.toISOString(), competition: facts.competition,
    homeTeam: facts.homeTeam, awayTeam: facts.awayTeam, market: facts.market, selection: facts.selection, decimalOdds: facts.decimalOdds!,
    modelProbability: facts.modelProbability!, forecastKind: "PRE_MATCH",
    previews: previewJournalStakes({ admission: evaluateJournalAdmission(facts, NOW), bankrollUnits, occupiedModes, current: null }),
  };
}

function trade(tradeId: string, overrides: Partial<JournalTradeFact> = {}): JournalTradeFact {
  return {
    tradeId, receiptId: `value_${tradeId}`, action: "RECORD", stakeMode: "FLAT", kellyFraction: null, supersedesPaperTradeId: null, correctionReason: null,
    stakeUnits: "1", kellyOptimalFraction: null, bankrollBasisUnits: null, policyVersion: "journal-policy-v1", kellyVersion: null, recordedAt: RECORDED,
    fixtureId: `fixture_${tradeId}`, homeTeam: "Home", awayTeam: "Away", competition: "League", kickoffAt: KICKOFF, recordedKickoffAt: null, scheduleSightings: [], fixtureStatus: "SCHEDULED", fixtureSettled: false, resultKickoffAt: null,
    market: "ONE_X_TWO", selection: "HOME", decimalOdds: "2.4", modelProbability: "0.6", scoreability: null, settlement: null,
    ...overrides,
  };
}

const SETTLED: Partial<JournalTradeFact> = {
  fixtureStatus: "FINISHED", fixtureSettled: true, scoreability: "SCOREABLE", settlement: { result: "WIN", profitUnits: "1.4", policyVersion: "flat-one-unit-v1" },
};

function response(trades: readonly JournalTradeFact[] = [], receipts: readonly JournalReceiptOption[] = [option(receiptFacts("value_one"))]): JournalResponse {
  const bankrollUnits = realizedBankrollUnits(trades, "KELLY", NOW);
  const series = JOURNAL_STAKE_MODES.map((stakeMode) => buildJournalSeries(trades, stakeMode, NOW));
  const chains = buildJournalChains(trades, NOW).map((chain) => ({
    ...chain,
    rows: chain.rows.map((row) => row.correctable
      ? { ...row, correctionPreviews: previewJournalStakes({ admission: evaluateJournalAdmission(receiptFacts(row.receiptId), NOW), bankrollUnits, occupiedModes: [], current: { stakeMode: row.stakeMode, kellyFraction: row.kellyFraction } }) }
      : row),
  }));
  return {
    state: journalStateOf(trades, series),
    generatedAt: NOW.toISOString(),
    policy: { version: JOURNAL_POLICY_V1.version, kellyVersion: JOURNAL_KELLY_VERSION, startingBankrollUnits: "100", flatStakeUnits: "1", sampleGate: 30, scheduleVoidVersion: "schedule-void-v1", scheduleVoidWindowHours: 48 },
    availableReceipts: receipts,
    requestedReceipt: null,
    series,
    chains,
  };
}

/** Ответ API проходит через JSON, как по сети. */
const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

const cancelled = trade("c");
const FULL_TRADES: readonly JournalTradeFact[] = [
  trade("a"),
  trade("b", SETTLED),
  cancelled,
  { ...cancelled, tradeId: "d", action: "CANCEL", supersedesPaperTradeId: "c", correctionReason: "INPUT_ERROR", stakeUnits: null, decimalOdds: "2.4", recordedAt: new Date("2026-12-01T11:00:00.000Z") },
  trade("e", { stakeMode: "KELLY", kellyFraction: "QUARTER", stakeUnits: "7.8571", kellyOptimalFraction: "0.314285714285714286", bankrollBasisUnits: "100", kellyVersion: "kelly-v1", ...SETTLED }),
];

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- намеренная порча формы ответа

function broken(mutate: (body: Json) => void): unknown {
  const body = wire(full()) as Json;
  mutate(body);
  return body;
}

function full(): JournalResponse {
  return { ...response(FULL_TRADES, [option(receiptFacts("value_one")), option(receiptFacts("value_two", { selection: "DRAW", modelProbability: "0.2" }))]), requestedReceipt: { receiptId: "value_missing", refusal: "RECEIPT_NOT_FOUND" } };
}

describe("parseJournalResponse: strict parsing of the read (D-19)", () => {
  it("accepts the full valid response and returns the same object", () => {
    const body = wire(full());
    expect(parseJournalResponse(body)).toEqual(full());
    const fixture = full();
    expect(fixture.state).toBe("AVAILABLE");
    expect(fixture.chains.flatMap((chain) => chain.rows.map((row) => row.status)).sort()).toEqual(["CANCELLED", "CANCEL_RECORD", "PENDING", "SETTLED", "SETTLED"]);
  });

  it("accepts an empty journal and one with nothing settled", () => {
    expect(parseJournalResponse(wire(response()))?.state).toBe("EMPTY");
    expect(parseJournalResponse(wire(response([], [])))?.availableReceipts).toEqual([]);
    expect(parseJournalResponse(wire(response([trade("a")])))?.state).toBe("NOTHING_SETTLED");
  });

  it("accepts rows voided by their result and by the schedule, releasable or not", () => {
    const passed = new Date("2026-11-26T12:00:00.000Z");
    const data = response([
      trade("moved", { recordedKickoffAt: passed, kickoffAt: new Date("2026-12-09T18:00:00.000Z"), recordedAt: new Date("2026-12-01T10:02:00.000Z") }),
      trade("off", { kickoffAt: passed, fixtureStatus: "CANCELLED", recordedAt: new Date("2026-12-01T10:01:00.000Z") }),
      trade("void", { ...VOIDED, fixtureSettled: true }),
    ]);
    expect(data.chains.flatMap((chain) => chain.rows.map((row) => [row.tradeId, row.status, row.voidReason, row.releasable]))).toEqual([
      ["moved", "VOIDED", "SCHEDULE", true],
      ["off", "VOIDED", "SCHEDULE", false],
      ["void", "VOIDED", "RESULT", false],
    ]);
    expect(parseJournalResponse(wire(data))).toEqual(data);
  });

  /** Изменяет первую строку в ожидании: у неё есть ставка, поэтому ломается только проверяемое поле или сочетание. */
  const onPendingRow = (mutate: (row: Json) => void) => (body: Json): void => {
    mutate((body.chains as Json[]).flatMap((chain) => chain.rows as Json[]).find((row) => row.status === "PENDING")!);
  };

  it.each<[string, (body: Json) => void]>([
    ["a row without a void reason key", onPendingRow((row) => { delete row.voidReason; })],
    ["a row without a releasable key", onPendingRow((row) => { delete row.releasable; })],
    ["an unknown void reason", onPendingRow((row) => { row.status = "VOIDED"; row.voidReason = "WEATHER"; })],
    ["a voided row without a void reason", onPendingRow((row) => { row.status = "VOIDED"; })],
    ["a void reason on a row that is not voided", onPendingRow((row) => { row.voidReason = "SCHEDULE"; })],
    ["a releasable row that is not voided", onPendingRow((row) => { row.releasable = true; })],
    ["a releasable row voided by its result", onPendingRow((row) => { row.status = "VOIDED"; row.voidReason = "RESULT"; row.releasable = true; })],
    ["a releasable flag that is not a boolean", onPendingRow((row) => { row.releasable = "no"; })],
    ["a policy without the schedule void version", (body) => { delete body.policy.scheduleVoidVersion; }],
    ["a policy without the schedule void window", (body) => { delete body.policy.scheduleVoidWindowHours; }],
    ["a textual schedule void window", (body) => { body.policy.scheduleVoidWindowHours = "48"; }],
    ["a fractional schedule void window", (body) => { body.policy.scheduleVoidWindowHours = 1.5; }],
    ["an extra top-level key", (body) => { body.total = "1"; }],
    ["a missing top-level key", (body) => { delete body.policy; }],
    ["an unknown journal state", (body) => { body.state = "UNAVAILABLE"; }],
    ["an extra policy key", (body) => { body.policy.currency = "EUR"; }],
    ["a numeric amount", (body) => { body.series[0].realizedBankrollUnits = 100; }],
    ["a missing receipt key", (body) => { delete body.availableReceipts[0].decimalOdds; }],
    ["an unknown forecast kind", (body) => { body.availableReceipts[0].forecastKind = "LIVE"; }],
    ["an unknown preview refusal", (body) => { body.availableReceipts[0].previews[1].refusal = "NEW_CODE"; }],
    ["an unrefused preview without a stake", (body) => { body.availableReceipts[0].previews[0].stakeUnits = null; }],
    ["an unrefused Kelly preview without a basis", (body) => { body.availableReceipts[0].previews[1].bankrollBasisUnits = null; }],
    ["a missing preview configuration", (body) => { body.availableReceipts[0].previews.pop(); }],
    ["an unknown requested refusal", (body) => { body.requestedReceipt.refusal = "NEW_CODE"; }],
    ["one series only", (body) => { body.series.pop(); }],
    ["series in another order", (body) => { body.series.reverse(); }],
    ["an unknown series state", (body) => { body.series[0].state = "PARTIAL"; }],
    ["an available series without a drawdown", (body) => { body.series[0].drawdown = null; }],
    ["an extra count", (body) => { body.series[0].counts.open = 0; }],
    ["a fractional count", (body) => { body.series[0].counts.pending = 0.5; }],
    ["an extra curve point key", (body) => { body.series[0].points[0].label = "x"; }],
    ["an unknown settlement policy", (body) => { body.series[0].policySplits[0].policyVersion = "flat-one-unit-v3"; }],
    ["an unknown row status", (body) => { body.chains[0].rows[0].status = "OPEN"; }],
    ["an unknown outcome", (body) => { body.chains[0].rows[0].outcome = "DRAWN"; }],
    ["an extra row key", (body) => { body.chains[0].rows[0].note = "x"; }],
    ["a missing chain key", (body) => { delete body.chains[0].fixtureStatus; }],
    ["a chain without rows", (body) => { body.chains[0].rows = []; }],
    ["an empty state beside stored chains", (body) => { body.state = "EMPTY"; }],
    ["a non-array receipt list", (body) => { body.availableReceipts = {}; }],
  ])("returns null for %s", (_label, mutate) => {
    expect(parseJournalResponse(wire(full()))).not.toBeNull();
    expect(parseJournalResponse(broken(mutate))).toBeNull();
  });

  it.each([null, undefined, 1, "journal", [], {}, { chains: [] }])("returns null for %j", (input) => {
    expect(parseJournalResponse(input)).toBeNull();
  });

  it("parses a mutation result strictly", () => {
    const result = { created: true, tradeId: "paper_1", action: "RECORD", stakeMode: "FLAT", stakeUnits: "1" };
    expect(parseJournalMutationResult(result)).toEqual(result);
    expect(parseJournalMutationResult({ ...result, action: "CANCEL", stakeUnits: null })).not.toBeNull();
    for (const bad of [{ ...result, extra: 1 }, { ...result, created: "yes" }, { ...result, action: "DELETE" }, { ...result, stakeUnits: 1 }, null]) {
      expect(parseJournalMutationResult(bad)).toBeNull();
    }
  });
});

const record: JournalCommand = { action: "RECORD", valueReceiptId: "value_one", stakeMode: "FLAT", kellyFraction: null, supersedesPaperTradeId: null, reasonCode: null };
const kellyRecord: JournalCommand = { ...record, stakeMode: "KELLY", kellyFraction: "EIGHTH" };
const modeChange: JournalCommand = { ...kellyRecord, supersedesPaperTradeId: "paper_1", reasonCode: "CHANGED_MIND" };
const cancel: JournalCommand = { ...record, action: "CANCEL", supersedesPaperTradeId: "paper_1", reasonCode: "INPUT_ERROR" };

const keysOf = (command: JournalCommand) => [...new URLSearchParams(buildJournalTradeSearch(command)).keys()];

describe("write command (D-01, D-06)", () => {
  it("puts only the set fields into the query", () => {
    expect(keysOf(kellyRecord)).toEqual(["action", "valueReceiptId", "stakeMode", "kellyFraction"]);
    expect(keysOf(record)).toEqual(["action", "valueReceiptId", "stakeMode"]);
    expect(keysOf(cancel)).toEqual(["action", "valueReceiptId", "stakeMode", "supersedesPaperTradeId", "reasonCode"]);
    expect(new URLSearchParams(buildJournalTradeSearch(modeChange)).get("kellyFraction")).toBe("EIGHTH");
  });

  it("posts to the journal proxy without a body or a content type", async () => {
    const calls: { input: string; init: RequestInit | undefined }[] = [];
    const result = { created: true, tradeId: "paper_1", action: "RECORD", stakeMode: "KELLY", stakeUnits: "3.9285" };
    const outcome = await submitJournalTrade(async (input, init) => {
      calls.push({ input: String(input), init });
      return new Response(JSON.stringify(result), { status: 201 });
    }, kellyRecord);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.input).toBe(`/internal-api/journal/trades?${buildJournalTradeSearch(kellyRecord)}`);
    expect(calls[0]!.init).toEqual({ method: "POST", cache: "no-store" });
    expect(Object.keys(calls[0]!.init!)).not.toContain("body");
    expect(JSON.stringify(calls[0]!.init).toLowerCase()).not.toContain("content-type");
    expect(outcome).toEqual({ kind: "response", status: 201, result, code: null });
  });

  it("reads the typed code of a refusal and survives a body that is not JSON", async () => {
    await expect(submitJournalTrade(async () => new Response(JSON.stringify({ code: "SLOT_OCCUPIED" }), { status: 409 }), record))
      .resolves.toEqual({ kind: "response", status: 409, result: null, code: "SLOT_OCCUPIED" });
    await expect(submitJournalTrade(async () => new Response("<html>", { status: 502 }), record))
      .resolves.toEqual({ kind: "response", status: 502, result: null, code: null });
    await expect(submitJournalTrade(async () => new Response("<html>", { status: 200 }), record))
      .resolves.toEqual({ kind: "response", status: 200, result: null, code: null });
  });

  it("reports a network failure", async () => {
    await expect(submitJournalTrade(async () => { throw new TypeError("failed to fetch"); }, record)).resolves.toEqual({ kind: "network" });
  });

  it.each<[string, ReturnType<typeof readJournalAddress>]>([
    ["", { receiptId: null, invalid: false }],
    ["?other=1", { receiptId: null, invalid: false }],
    ["?receipt=value_one-2", { receiptId: "value_one-2", invalid: false }],
    ["?receipt=", { receiptId: null, invalid: true }],
    ["?receipt=a%20b", { receiptId: null, invalid: true }],
    ["?receipt=..%2Ftrades", { receiptId: null, invalid: true }],
    [`?receipt=${"a".repeat(201)}`, { receiptId: null, invalid: true }],
  ])("reads the receipt of the address %j", (search, expected) => {
    expect(readJournalAddress(search)).toEqual(expected);
  });
});

const FALLBACK = "Запись отклонена. Обновите журнал и повторите действие.";
const UNANSWERED = "Ответ не получен. Запись могла сохраниться: обновите журнал и проверьте список сделок. Повтор того же запроса не создаст вторую запись.";

describe("refusal and result texts (D-19, D-24)", () => {
  it.each([...JOURNAL_REFUSAL_CODES, ...JOURNAL_REQUEST_ERROR_CODES])("has a Russian text for %s without the raw code", (code) => {
    const text = journalRefusalText(code);
    expect(text).toBe(JOURNAL_REFUSAL_TEXT[code]);
    expect(text).toMatch(/[а-яё]{3,}/iu);
    expect(text).not.toBe(FALLBACK);
    expect(text).not.toContain(code);
  });

  it.each([
    ["RECEIPT_NOT_FOUND", "Квитанция не найдена. Обновите журнал и выберите квитанцию из списка."],
    ["NOT_VALUE_CANDIDATE", "Квитанция не является кандидатом value. Выберите квитанцию из списка доступных для записи."],
    ["FORECAST_NOT_ISSUED", "Снимок прогноза этой квитанции не выпущен. Введите коэффициенты заново на странице матча, чтобы получить новую квитанцию."],
    ["RECEIPT_SUPERSEDED", "Есть более новая квитанция по этому матчу, рынку и выбору. Обновите журнал и выберите новую квитанцию из списка."],
    ["RECEIPT_NOT_SETTLEABLE", "Время квитанции не позволяет рассчитать её для этого матча. Введите коэффициенты заново на странице матча до начала матча. Если это не помогает, нужен новый прогноз по матчу."],
    ["RECEIPT_DATA_UNAVAILABLE", "В квитанции не хватает данных для записи. Введите коэффициенты заново на странице матча, чтобы получить новую квитанцию."],
    ["SLOT_OCCUPIED", "Для этого матча, рынка и выбора в этом режиме уже есть действующая сделка. Измените режим или отмените её в разделе «Сделки»."],
  ])("names the next step for %s", (code, text) => {
    expect(journalRefusalText(code)).toBe(text);
  });

  it.each([null, "", "NEW_CODE", "constructor", "toString"])("uses the fallback text for the unknown code %j", (code) => {
    expect(journalRefusalText(code)).toBe(FALLBACK);
  });

  const answered = (status: number, code: string | null = null, created: boolean | null = null): JournalSubmitOutcome => ({
    kind: "response", status, code,
    result: created === null ? null : { created, tradeId: "paper_1", action: "RECORD", stakeMode: "FLAT", stakeUnits: "1" },
  });

  it.each<[string, JournalCommand, JournalSubmitOutcome, "success" | "failure", string]>([
    ["a new record", record, answered(201, null, true), "success", "Сделка записана в симуляцию."],
    ["a mode change", modeChange, answered(201, null, true), "success", "Новый режим записан: действует новая запись."],
    ["a cancel", cancel, answered(201, null, true), "success", "Отмена записана. Сделка не входит в статистику."],
    ["a replay", record, answered(200, null, false), "success", "Такая запись уже есть: вторая не создана."],
    ["a source check refusal", record, answered(403, "SAME_ORIGIN_REQUIRED"), "failure", "Запрос отклонён проверкой источника. Откройте журнал по адресу операторского шлюза и повторите действие в этой вкладке."],
    ["an unconfirmed access", record, answered(404), "failure", "Операторский доступ не подтверждён или запись не найдена. Обновите журнал через операторский шлюз."],
    ["a malformed request", record, answered(400), "failure", "Запрос составлен неверно, запись не создана."],
    ["a typed malformed request", record, answered(400, "INVALID_JOURNAL_COMMAND"), "failure", "Запрос составлен неверно, запись не создана."],
    ["a rule refusal", record, answered(422, "FIXTURE_STARTED"), "failure", "Матч начался или прежнее время его начала уже наступило: записать или изменить сделку нельзя."],
    ["an unknown refusal", record, answered(418), "failure", FALLBACK],
    ["a network failure", record, { kind: "network" }, "failure", UNANSWERED],
    ["a server failure", record, answered(500), "failure", UNANSWERED],
    ["a typed unavailability", record, answered(503, "JOURNAL_UNAVAILABLE"), "failure", UNANSWERED],
    ["a success without a readable body", record, answered(201), "failure", UNANSWERED],
  ])("describes %s", (_label, command, outcome, tone, text) => {
    expect(journalMutationMessage(command, outcome)).toEqual({ tone, text });
  });

  it("keeps the permanent simulation notice verbatim", () => {
    expect(JOURNAL_COPY.simulationNotice).toBe("Симуляция: реальные ставки не делаются и деньги не участвуют.");
  });

  it.each([
    ["1.4000", "+1.4000"],
    ["-1.0000", "−1.0000"],
    ["0.0000", "0.0000"],
    ["0", "0"],
    ["-0.0000", "0.0000"],
    ["0.0001", "+0.0001"],
    ["-12.50", "−12.50"],
  ])("signs %s as %s", (value, expected) => {
    expect(signedUnits(value)).toBe(expected);
  });

  it("labels a fixture status and never shows an unknown code", () => {
    expect(journalFixtureStatusLabel("POSTPONED")).toBe("перенесён");
    expect(journalFixtureStatusLabel("ABANDONED")).toBe("статус неизвестен");
    expect(journalFixtureStatusLabel("toString")).toBe("статус неизвестен");
  });
});

const NOTICE = "Симуляция: реальные ставки не делаются и деньги не участвуют.";
const DISCLOSURE = "Вероятности — это оценки, а не гарантии. Вы можете потерять деньги при ставках.";

const entryState = (overrides: Partial<JournalEntryState> = {}): JournalEntryState => ({
  selectedReceiptId: null, choice: null, addressInvalid: false, pending: false, result: null,
  onSelect: () => {}, onChoose: () => {}, onSubmit: () => {},
  ...overrides,
});

const ready = (data: JournalResponse, stale = false): JournalViewState => ({ kind: "ready", data, stale });

const correctionState = (overrides: Partial<JournalCorrectionState> = {}): JournalCorrectionState => ({
  draft: null, pending: false, result: null,
  onOpen: () => {}, onClose: () => {}, onChange: () => {}, onSubmit: () => {},
  ...overrides,
});

const page = (view: JournalViewState, overrides: Partial<JournalEntryState> = {}, refreshing = false, correction: Partial<JournalCorrectionState> = {}): string =>
  renderToStaticMarkup(createElement(JournalView, { view, refreshing, onRefresh: () => {}, entry: entryState(overrides), correction: correctionState(correction) }));

const SELECTED = { selectedReceiptId: "value_one" } as const;
const submitButton = (markup: string): string => /<button[^>]*type="submit"[^>]*>[^<]*<\/button>/.exec(markup)?.[0] ?? "";
const isDisabled = (element: string): boolean => element.includes('disabled=""');
const previewOf = (markup: string): string => /<p id="journal-preview"[^>]*>(.*?)<\/p>/.exec(markup)?.[1] ?? "";
const radio = (markup: string, value: string): string => new RegExp(`<input[^>]*value="${value}"[^>]*>`).exec(markup)?.[0] ?? "";
const alerts = (markup: string): number => markup.split('role="alert"').length - 1;

const FIVE_STATES: readonly (readonly [string, JournalViewState])[] = [
  ["loading", { kind: "loading" }],
  ["empty", ready(response())],
  ["nothing settled", ready(response([trade("a")]))],
  ["data", ready(response(FULL_TRADES))],
  ["unavailable", { kind: "unavailable" }],
];

describe("JournalView: page states (D-19, D-24)", () => {
  it.each(FIVE_STATES)("keeps the simulation notice and the risk disclosure in the %s state", (_label, view) => {
    const markup = page(view);
    expect(markup).toContain('<h1 class="page-title">Журнал симуляции</h1>');
    expect(markup).toContain(NOTICE);
    expect(markup).toContain("state-notice tone-info");
    expect(markup).toContain(DISCLOSURE);
    expect(markup).toContain("время в часовом поясе сайта");
  });

  it.each(FIVE_STATES)("raises an alert only when the journal is unavailable: %s", (label, view) => {
    expect(alerts(page(view))).toBe(label === "unavailable" ? 1 : 0);
  });

  it("announces the first load and shows neither a form nor an empty journal", () => {
    const markup = page({ kind: "loading" });
    expect(markup).toMatch(/<p role="status">Загрузка журнала…<\/p>/);
    expect(markup).not.toContain("<form");
    expect(markup).not.toContain("В журнале пока нет записей");
    expect(markup).not.toContain("Журнал сейчас недоступен");
  });

  it("shows only the header, the notices and the error block when the journal is unavailable", () => {
    const markup = page({ kind: "unavailable" });
    for (const copy of ["Журнал сейчас недоступен", "Недоступно", "Не удалось получить данные журнала. Это не значит, что записей нет.", "Откройте страницу через операторский шлюз и повторите запрос.", "Повторить запрос"]) {
      expect(markup).toContain(copy);
    }
    expect(markup).not.toContain("<form");
    expect(markup).not.toContain("Новая запись");
    expect(markup).not.toContain("В журнале пока нет записей");
  });

  it("invites to the first record in an empty journal with recordable receipts", () => {
    const markup = page(ready(response()));
    expect(markup).toContain("В журнале пока нет записей");
    expect(markup).toContain("Пусто");
    expect(markup).toContain("Выберите квитанцию в блоке «Новая запись» и запишите первую сделку симуляции.");
    expect(markup).not.toContain("Записать пока нечего");
    expect(markup).toContain("<form");
    expect(markup.indexOf("Новая запись")).toBeLessThan(markup.indexOf("В журнале пока нет записей"));
  });

  it("uses another text for an empty journal without receipts and renders no form", () => {
    const markup = page(ready(response([], [])));
    expect(markup).toContain("В журнале пока нет записей");
    expect(markup).toContain("Записать пока нечего: квитанций, доступных для записи, нет. Они появляются после ручного ввода коэффициентов на странице матча.");
    expect(markup).not.toContain("запишите первую сделку симуляции");
    expect(markup).toContain("Квитанций, доступных для записи: 0");
    expect(markup).toContain("Сейчас нет квитанций, доступных для записи.");
    expect(markup).toContain("Квитанции кандидатов value появляются после ручного ввода коэффициентов на странице матча. Записать можно только до начала матча; прежнее время начала тоже учитывается.");
    expect(markup).toContain('<a href="/fixtures">Открыть матчи</a>');
    expect(markup).not.toContain("<form");
    expect(markup).not.toContain("<select");
  });

  it("shows no empty section once there are stored trades", () => {
    for (const trades of [[trade("a")], FULL_TRADES]) expect(page(ready(response(trades)))).not.toContain("В журнале пока нет записей");
  });

  it("keeps the data during a refresh and marks the busy button", () => {
    const markup = page(ready(response()), {}, true);
    expect(markup).toContain("<form");
    expect(markup).toMatch(/<button[^>]*aria-busy="true"[^>]*>Обновление…<\/button>/);
    expect(page(ready(response()))).toMatch(/<button[^>]*>Обновить журнал<\/button>/);
    expect(page(ready(response()))).not.toContain("aria-busy");
  });

  it("keeps stale data with an alert and the data time, and disables the record", () => {
    const markup = page(ready(response(), true), SELECTED);
    expect(alerts(markup)).toBe(1);
    expect(markup).toContain("Не удалось обновить журнал. Показаны данные на ");
    expect(markup).toContain(`<time dateTime="${NOW.toISOString()}">01.12.2026, 13:00</time>`);
    expect(markup).toContain("Запись и исправления отключены до успешного обновления.");
    expect(markup).toContain("<form");
    expect(isDisabled(submitButton(markup))).toBe(true);
    expect(submitButton(markup)).toContain('aria-describedby="journal-stale-alert"');
    expect(markup).toContain('id="journal-stale-alert"');
  });

  it("gives every state chip the medium size", () => {
    for (const [, view] of FIVE_STATES) {
      for (const [, classes] of page(view).matchAll(/class="([^"]*\bstate-chip\b[^"]*)"/g)) expect(classes).toContain("state-chip--md");
    }
    expect(page({ kind: "unavailable" })).toContain("state-chip state-chip--md tone-warning");
    expect(page(ready(response()))).toContain("state-chip state-chip--md tone-neutral");
  });
});

const TWO_FIXTURES: readonly JournalReceiptOption[] = [
  option(receiptFacts("value_one")),
  option(receiptFacts("value_ah", { market: "ASIAN_HANDICAP:-0.75", decimalOdds: "1.9", ahBreakdown: { WIN: "0.5", HALF_WIN: "0.1", PUSH: "0", HALF_LOSS: "0.1", LOSS: "0.3" } })),
  option(receiptFacts("value_late", { fixtureId: "fixture_b", homeTeam: "Inter", awayTeam: "Milan", kickoffAt: new Date("2026-12-03T19:45:00.000Z"), selection: "AWAY" })),
];

const formPage = (receipts: readonly JournalReceiptOption[], overrides: Partial<JournalEntryState> = {}) => page(ready(response([], receipts)), overrides);
const entrySection = (markup: string): string => /<section[^>]*aria-labelledby="journal-new-heading"[^>]*>[\s\S]*?<\/section>/.exec(markup)?.[0] ?? "";

describe("JournalEntryForm: a new record (Section A, D-06, D-08)", () => {
  it("offers the receipts grouped by fixture in the order of the API without a preselection", () => {
    const markup = formPage(TWO_FIXTURES);
    expect(markup).toContain("Квитанций, доступных для записи: 3");
    expect([...markup.matchAll(/<optgroup label="([^"]*)"/g)].map((match) => match[1])).toEqual(["ср, 2 декабря, 19:00 · Arsenal — Chelsea", "чт, 3 декабря, 20:45 · Inter — Milan"]);
    expect([...markup.matchAll(/<option value="([^"]*)"/g)].map((match) => match[1])).toEqual(["", "value_one", "value_ah", "value_late"]);
    expect(markup).toContain("1X2 · Хозяева · коэффициент 2.4");
    expect(markup).toContain('<option value="" selected="">Выберите квитанцию</option>');
    expect(markup).not.toContain("journal-facts");
    expect(previewOf(markup)).toBe("Чтобы увидеть предпросмотр и записать сделку, выберите квитанцию.");
    expect(isDisabled(submitButton(markup))).toBe(true);
    expect(submitButton(markup)).toContain('aria-describedby="journal-preview"');
  });

  it("shows the stored facts of the selected receipt with both links", () => {
    const markup = formPage(TWO_FIXTURES, SELECTED);
    for (const label of ["Матч", "Начало", "Рынок и выбор", "Коэффициент из квитанции", "Вероятность модели", "Вид прогноза", "Квитанция"]) expect(markup).toContain(`<dt>${label}</dt>`);
    expect(markup).toContain('<a href="/fixtures/fixture_a">Arsenal — Chelsea</a>');
    expect(markup).toContain('<a href="/fixtures/fixture_a">Страница матча</a>');
    expect(markup).toContain('<time dateTime="2026-12-02T18:00:00.000Z">ср, 2 декабря, 19:00</time>');
    expect(markup).toContain("<dd>2.4</dd>");
    expect(markup).toContain("<dd>0.6</dd>");
    expect(markup).toContain("<dd>предматчевый</dd>");
    expect(markup).toContain("<code>value_one</code>");
    expect(markup).toMatch(/<a href="\/internal-api\/value\/value_one" target="_blank" rel="noopener noreferrer">Квитанция \(JSON\)<\/a>/);
    expect(formPage(TWO_FIXTURES, { selectedReceiptId: "value_ah" })).toContain("<dt>Эффективная вероятность выигрыша</dt>");
  });

  it("has only a select and radio buttons: no odds, probability, stake, time or free text field", () => {
    for (const choice of [null, { stakeMode: "KELLY", kellyFraction: "EIGHTH" } as const]) {
      const markup = formPage(TWO_FIXTURES, { ...SELECTED, choice });
      const inputs = [...markup.matchAll(/<input\b[^>]*>/g)].map((match) => match[0]);
      expect(inputs.length).toBeGreaterThanOrEqual(2);
      for (const input of inputs) expect(input).toContain('type="radio"');
      expect(markup).not.toMatch(/<textarea|contenteditable|type="(?:text|number|datetime-local|date|time|hidden)"/i);
      expect(markup).not.toMatch(/<form[^>]*method=/i);
    }
  });

  it("previews the flat stake from the response and enables the button", () => {
    // Ниже формы на странице есть серия Келли со своей подписью, поэтому проверяется только раздел «Новая запись».
    const markup = entrySection(formPage(TWO_FIXTURES, SELECTED));
    expect(markup).toContain('<p id="journal-preview" aria-live="polite">');
    expect(previewOf(markup)).toBe("Ставка, если записать сейчас: 1.0000 юн.");
    expect(markup).toContain("Окончательное значение рассчитывает сервер в момент записи. Открытые позиции из банкролла-основы не вычитаются.");
    expect(markup).not.toContain("Келли это описание модели, а не совет.");
    expect(markup).not.toContain("Доля Келли");
    expect(radio(markup, "FLAT")).toContain('checked=""');
    expect(isDisabled(submitButton(markup))).toBe(false);
    expect(submitButton(markup)).toContain("Записать сделку в симуляцию");
    expect(markup).toContain("Запись нельзя отредактировать. Изменить режим или отменить сделку можно новой записью и только до начала матча; прежнее время начала тоже учитывается. Исключение: сделку, аннулированную по расписанию, можно отменить, пока новое начало матча впереди.</p>");
    expect(markup).toContain('<div role="status" class="status-line"></div>');
  });

  it.each([["QUARTER", "¼", "7.8571"], ["EIGHTH", "⅛", "3.9285"]] as const)("previews the Kelly stake %s with its fraction, f* and basis", (fraction, sign, stake) => {
    const markup = formPage(TWO_FIXTURES, { ...SELECTED, choice: { stakeMode: "KELLY", kellyFraction: fraction } });
    expect(previewOf(markup)).toBe(`Ставка, если записать сейчас: ${stake} юн. Расчёт: доля ${sign} × f* 0.314286 × реализованный банкролл серии 100.0000 юн., округление вниз до 4 знаков.`);
    expect(markup).toContain("Келли это описание модели, а не совет.");
    expect(markup).toContain("Доля Келли");
    expect(markup).toContain("¼ (по умолчанию)");
    expect(radio(markup, fraction)).toContain('checked=""');
    expect(isDisabled(submitButton(markup))).toBe(false);
  });

  it("chooses flat first, then quarter Kelly, then nothing", () => {
    const facts = receiptFacts("value_one");
    expect(defaultStakeChoice(option(facts))).toEqual({ stakeMode: "FLAT", kellyFraction: null });
    expect(defaultStakeChoice(option(facts, ["KELLY"]))).toEqual({ stakeMode: "FLAT", kellyFraction: null });
    expect(defaultStakeChoice(option(facts, ["FLAT"]))).toEqual({ stakeMode: "KELLY", kellyFraction: "QUARTER" });
    expect(defaultStakeChoice(option(facts, ["FLAT", "KELLY"]))).toBeNull();
  });

  it("disables an occupied mode with a caption and falls back to quarter Kelly", () => {
    const markup = formPage([option(receiptFacts("value_one"), ["FLAT"])], SELECTED);
    expect(isDisabled(radio(markup, "FLAT"))).toBe(true);
    expect(markup).toContain("Уже записана в этом режиме");
    expect(radio(markup, "QUARTER")).toContain('checked=""');
    expect(isDisabled(submitButton(markup))).toBe(false);
  });

  it("keeps an explicit choice that became occupied: no silent switch to another mode", () => {
    const markup = formPage([option(receiptFacts("value_one"), ["FLAT"])], { ...SELECTED, choice: { stakeMode: "FLAT", kellyFraction: null } });
    expect(radio(markup, "FLAT")).toContain('checked=""');
    expect(previewOf(markup)).toBe("Уже записана в этом режиме");
    expect(isDisabled(submitButton(markup))).toBe(true);
    expect(submitButton(markup)).toContain('aria-describedby="journal-preview"');
  });

  it("selects nothing when both modes are occupied", () => {
    const markup = formPage([option(receiptFacts("value_one"), ["FLAT", "KELLY"])], { ...SELECTED, choice: { stakeMode: "FLAT", kellyFraction: null } });
    expect(previewOf(markup)).toBe("Эта квитанция уже записана в обоих режимах.");
    expect(markup).not.toContain('checked=""');
    expect(isDisabled(radio(markup, "FLAT"))).toBe(true);
    expect(isDisabled(radio(markup, "KELLY"))).toBe(true);
    expect(isDisabled(submitButton(markup))).toBe(true);
    expect(submitButton(markup)).toContain('aria-describedby="journal-preview"');
  });

  it.each([
    ["KELLY_NOT_POSITIVE", option(receiptFacts("value_one", { modelProbability: "0.2" }))],
    ["BANKROLL_EXHAUSTED", option(receiptFacts("value_one"), [], "0")],
  ] as const)("shows the refusal %s instead of the preview and disables the button", (code, receipt) => {
    const markup = formPage([receipt], { ...SELECTED, choice: { stakeMode: "KELLY", kellyFraction: "QUARTER" } });
    expect(previewOf(markup)).toBe(JOURNAL_REFUSAL_TEXT[code]);
    expect(markup).not.toContain(code);
    expect(markup).not.toContain("Ставка, если записать сейчас");
    expect(isDisabled(submitButton(markup))).toBe(true);
    expect(submitButton(markup)).toContain('aria-describedby="journal-preview"');
    expect(alerts(markup)).toBe(0);
  });

  it("shows «Запись…» and disables every mutation control while a write is in flight", () => {
    const markup = formPage(TWO_FIXTURES, { ...SELECTED, pending: true });
    expect(submitButton(markup)).toContain("Запись…");
    expect(isDisabled(submitButton(markup))).toBe(true);
    expect(markup).toMatch(/<select[^>]*disabled=""/);
    expect(markup).toMatch(/<fieldset[^>]*disabled=""/);
  });

  it("puts a success into the status area and a refusal into an alert inside it", () => {
    const success = formPage(TWO_FIXTURES, { result: { tone: "success", text: "Сделка записана в симуляцию." } });
    expect(success).toMatch(/<div role="status" class="status-line"><p[^>]*tabindex="-1"[^>]*>Сделка записана в симуляцию\.<\/p><\/div>/i);
    expect(alerts(success)).toBe(0);
    const failure = formPage(TWO_FIXTURES, { result: { tone: "failure", text: "Матч начался или прежнее время его начала уже наступило: записать или изменить сделку нельзя." } });
    expect(failure).toMatch(/<div role="status" class="status-line"><p[^>]*role="alert"[^>]*>Матч начался или прежнее время/);
    expect(alerts(failure)).toBe(1);
  });

  it("keeps the result visible when no receipt is left", () => {
    const markup = formPage([], { result: { tone: "success", text: "Сделка записана в симуляцию." } });
    expect(markup).not.toContain("<form");
    expect(markup).toContain("Сделка записана в симуляцию.");
  });

  it("explains why the receipt of the address cannot be recorded", () => {
    const data: JournalResponse = { ...response([], TWO_FIXTURES), requestedReceipt: { receiptId: "value_old", refusal: "RECEIPT_SUPERSEDED" } };
    const markup = page(ready(data));
    expect(markup).toContain(`<p class="state-notice tone-warning">Квитанция из адреса недоступна для записи. ${JOURNAL_REFUSAL_TEXT.RECEIPT_SUPERSEDED}</p>`);
    expect(markup).toContain('<option value="" selected="">');
    expect(page(ready(response([], TWO_FIXTURES)), { addressInvalid: true })).toContain(`Квитанция из адреса недоступна для записи. ${JOURNAL_REFUSAL_TEXT.RECEIPT_NOT_FOUND}`);
    expect(page(ready({ ...data, requestedReceipt: { receiptId: "value_one", refusal: null } }))).not.toContain("Квитанция из адреса");
  });

  it("treats a selected receipt that left the list as no selection", () => {
    const markup = formPage(TWO_FIXTURES, { selectedReceiptId: "value_gone" });
    expect(markup).toContain('<option value="" selected="">');
    expect(isDisabled(submitButton(markup))).toBe(true);
  });

  /** Форма без состояния: обработчик берётся из дерева элементов, без браузера. */
  function submit(overrides: Partial<JournalEntryFormProps>): { commands: JournalCommand[]; prevented: number } {
    const commands: JournalCommand[] = [];
    let prevented = 0;
    const tree = JournalEntryForm({ ...entryState(SELECTED), receipts: TWO_FIXTURES, requestedReceipt: null, staleAlertId: null, onSubmit: (command) => commands.push(command), ...overrides });
    type FormLike = ReactElement<{ children?: ReactNode; onSubmit(event: FormEvent): void }>;
    const find = (node: ReactNode): FormLike | null => {
      if (Array.isArray(node)) return node.map(find).find((found) => found !== null) ?? null;
      if (typeof node !== "object" || node === null || !("props" in node)) return null;
      const element = node as FormLike;
      return element.type === "form" ? element : find(element.props.children);
    };
    find(tree)!.props.onSubmit({ preventDefault: () => { prevented += 1; } } as unknown as FormEvent);
    return { commands, prevented };
  }

  it("submits the identifiers and enumeration values only, never natively", () => {
    expect(submit({})).toEqual({ commands: [record], prevented: 1 });
    expect(submit({ choice: { stakeMode: "KELLY", kellyFraction: "EIGHTH" } }).commands).toEqual([kellyRecord]);
  });

  it.each<[string, Partial<JournalEntryFormProps>]>([
    ["no receipt is selected", { selectedReceiptId: null }],
    ["a write is in flight", { pending: true }],
    ["the data are stale", { staleAlertId: "journal-stale-alert" }],
    ["the mode is occupied", { receipts: [option(receiptFacts("value_one"), ["FLAT"])], choice: { stakeMode: "FLAT", kellyFraction: null } }],
    ["the preview refuses", { receipts: [option(receiptFacts("value_one"), [], "0")], choice: { stakeMode: "KELLY", kellyFraction: "QUARTER" } }],
  ])("sends nothing while %s", (_label, overrides) => {
    expect(submit(overrides)).toEqual({ commands: [], prevented: 1 });
  });
});

describe("journal client: reading and refreshing (D-19)", () => {
  const answer = (body: string, status = 200): typeof fetch => async () => new Response(body, { status });

  it("reads through the journal proxy without a cache and passes the receipt of the address", async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push([String(input), init]);
      return new Response(JSON.stringify(response()), { status: 200 });
    };
    await expect(fetchJournal(fetchImpl, null)).resolves.toEqual(wire(response()));
    await fetchJournal(fetchImpl, "value_one");
    expect(calls).toEqual([["/internal-api/journal", { cache: "no-store" }], ["/internal-api/journal?receipt=value_one", { cache: "no-store" }]]);
  });

  it.each<[string, typeof fetch]>([
    ["a status outside 2xx", answer(JSON.stringify(response()), 404)],
    ["a server failure", answer('{"code":"JOURNAL_UNAVAILABLE"}', 503)],
    ["a body that is not JSON", answer("<html>")],
    ["an unknown shape", answer('{"chains":[]}')],
    ["a network failure", async () => { throw new TypeError("failed to fetch"); }],
  ])("treats %s as unavailable", async (_label, fetchImpl) => {
    await expect(fetchJournal(fetchImpl, null)).resolves.toBeNull();
  });

  it("keeps the earlier data and marks them stale when a refresh fails", () => {
    const data = response();
    expect(nextJournalView({ kind: "loading" }, null)).toEqual({ kind: "unavailable" });
    expect(nextJournalView({ kind: "unavailable" }, null)).toEqual({ kind: "unavailable" });
    expect(nextJournalView(ready(data), null)).toEqual(ready(data, true));
    expect(nextJournalView(ready(data, true), null)).toEqual(ready(data, true));
    expect(nextJournalView(ready(data, true), data)).toEqual(ready(data));
  });
});

describe("journal page sources (D-01, D-08)", () => {
  const source = (file: string) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8");

  it("reads the address in an effect and never redirects away from the web port", () => {
    const client = source("./journal-client.tsx");
    expect(client).toContain("window.location.search");
    for (const forbidden of ["useSearchParams", "window.location.href", "window.location.port", "3000"]) expect(client).not.toContain(forbidden);
  });

  it("reads nothing on the server", () => {
    expect(source("./page.tsx")).not.toMatch(/fetch\(|async|searchParams|cookies|headers/);
  });
});

type SeriesName = "flat" | "kelly";

/** Разметка одной серии: вложенных section внутри неё нет. */
const seriesOf = (markup: string, name: SeriesName): string =>
  new RegExp(`<section[^>]*aria-labelledby="journal-series-${name}-heading"[^>]*>[\\s\\S]*?</section>`).exec(markup)?.[0] ?? "";
const escaped = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Тексты всех значений с этой подписью; несколько dd одной подписи соединяются через « | ». */
const factsOf = (markup: string, label: string): string[] =>
  [...markup.matchAll(new RegExp(`<dt>${escaped(label)}</dt>((?:<dd[^>]*>(?:(?!</dd>)[\\s\\S])*</dd>)+)`, "g"))]
    .map((match) => [...match[1]!.matchAll(/<dd[^>]*>([\s\S]*?)<\/dd>/g)].map((value) => value[1]!.replace(/<[^>]*>/g, "")).join(" | "));
const occurrences = (markup: string, needle: string): number => markup.split(needle).length - 1;
const svgsOf = (markup: string): string[] => markup.match(/<svg[\s\S]*?<\/svg>/g) ?? [];

const LOSS: Partial<JournalTradeFact> = { ...SETTLED, settlement: { result: "LOSS", profitUnits: "-1", policyVersion: "flat-one-unit-v1" } };
const AH_WIN: Partial<JournalTradeFact> = { ...SETTLED, market: "ASIAN_HANDICAP:-0.75", settlement: { result: "HALF_WIN", profitUnits: "0.45", policyVersion: "flat-one-unit-v2" } };
const VOIDED: Partial<JournalTradeFact> = { scoreability: "NON_SCORED" };
const KELLY: Partial<JournalTradeFact> = { stakeMode: "KELLY", kellyFraction: "QUARTER", stakeUnits: "2", kellyOptimalFraction: "0.08", bankrollBasisUnits: "100", kellyVersion: "kelly-v1" };

/** `count` рассчитанных сделок с разными матчами и временем начала по порядку. */
const settledRun = (count: number, prefix: string, overrides: Partial<JournalTradeFact> = {}): JournalTradeFact[] =>
  Array.from({ length: count }, (_, index) => trade(`${prefix}${String(index).padStart(2, "0")}`, {
    ...SETTLED, kickoffAt: new Date(KICKOFF.getTime() + index * 60_000), ...overrides,
  }));

const seriesPage = (trades: readonly JournalTradeFact[]): string => page(ready(response(trades)));

const GATE_NOTE = "Кривые и просадка показаны как факты и ничего не говорят о качестве модели.";
const NOTHING_SETTLED_TEXT = "Нет ни одной рассчитанной сделки, поэтому кривых, просадки, yield и ROI нет.";
const NOT_POSITIVE = "Реализованный банкролл серии не больше нуля. Процент просадки может превышать 100.";

describe("JournalSeriesSection: counts and states (D-10, D-14, D-19)", () => {
  it("shows both series in a fixed order after the form, with zero counts in an empty journal", () => {
    const markup = seriesPage([]);
    const order = ["Новая запись", "В журнале пока нет записей", "Серия: фиксированная ставка 1 юнит", "Серия: дробный Келли", "Как считаются показатели"].map((text) => markup.indexOf(`>${text}<`));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((left, right) => left - right)).toEqual(order);
    for (const name of ["flat", "kelly"] as const) {
      const series = seriesOf(markup, name);
      expect(series).toContain('<dl class="journal-counts">');
      for (const label of ["Рассчитано", "В ожидании", "Аннулировано", "Отменено оператором"]) expect(factsOf(series, label)).toEqual(["0"]);
      expect(factsOf(series, "Сумма ставок в ожидании, юн.")).toEqual(["0.0000"]);
      expect(series).toContain("В этой серии нет действующих записей.");
      for (const absent of ["journal-facts", "<svg", "Yield", "ROI", "Ничего не рассчитано", "Малая выборка"]) expect(series).not.toContain(absent);
    }
    expect(seriesOf(markup, "kelly")).toContain("Келли это описание модели, а не совет.");
    expect(seriesOf(markup, "flat")).not.toContain("Келли это описание модели");
  });

  it("keeps the series states independent and tells nothing settled from no records", () => {
    const markup = seriesPage([trade("a")]);
    const flat = seriesOf(markup, "flat");
    expect(flat).toContain("Ничего не рассчитано");
    expect(flat).toContain(NOTHING_SETTLED_TEXT);
    expect(flat).not.toContain("В этой серии нет действующих записей.");
    expect(factsOf(flat, "В ожидании")).toEqual(["1"]);
    expect(factsOf(flat, "Сумма ставок в ожидании, юн.")).toEqual(["1.0000"]);
    for (const absent of ["journal-facts", "<svg", "<dt>Yield</dt>", "<dt>ROI", "Значения кривых таблицей"]) expect(flat).not.toContain(absent);
    const kelly = seriesOf(markup, "kelly");
    expect(kelly).toContain("В этой серии нет действующих записей.");
    expect(kelly).not.toContain("Ничего не рассчитано");
    expect(markup).not.toContain("Журнал сейчас недоступен");
    expect(markup).not.toContain("В журнале пока нет записей");
  });

  it("shows no series while loading or unavailable and links the methodology only beside the data", () => {
    for (const view of [{ kind: "loading" }, { kind: "unavailable" }] as const) {
      const markup = page(view);
      expect(markup).not.toContain("Серия:");
      expect(markup).not.toContain("Как считаются показатели");
    }
    expect(seriesPage([])).toContain('<a href="/methodology#journal">Как считаются показатели</a>');
  });

  it("counts pending, voided and cancelled trades but keeps them out of the curves", () => {
    const stopped = trade("c");
    const flat = seriesOf(seriesPage([
      ...settledRun(1, "w"), trade("p"), trade("v", VOIDED), stopped,
      { ...stopped, tradeId: "x", action: "CANCEL", supersedesPaperTradeId: "c", correctionReason: "CHANGED_MIND", stakeUnits: null },
    ]), "flat");
    for (const label of ["Рассчитано", "В ожидании", "Аннулировано", "Отменено оператором"]) expect(factsOf(flat, label)).toEqual(["1"]);
    expect(occurrences(flat, '<th scope="row">')).toBe(2);
    expect(svgsOf(flat)[0]).toContain("рассчитанных сделок 1,");
  });
});

describe("JournalSeriesSection: figures and the sample gate (D-15, D-16, D-17)", () => {
  it("shows «Недостаточно данных: 29 из 30» instead of yield and ROI below the gate, with the sums visible", () => {
    const flat = seriesOf(seriesPage(settledRun(29, "w")), "flat");
    expect(factsOf(flat, "Yield")).toEqual(["Недостаточно данных: 29 из 30 | результат ÷ сумма рассчитанных ставок", "Недостаточно данных: 0 из 30 | результат ÷ сумма рассчитанных ставок"]);
    expect(factsOf(flat, "ROI на стартовый банкролл")).toEqual(["Недостаточно данных: 29 из 30 | результат ÷ 100.0000", "Недостаточно данных: 0 из 30 | результат ÷ 100.0000"]);
    expect(flat).not.toMatch(/140\.00|40\.60 %/);
    expect(flat).toContain("Малая выборка");
    expect(flat).toContain(`Рассчитано 29 из 30. ${GATE_NOTE}`);
    expect(factsOf(flat, "Сумма рассчитанных ставок, юн.")).toEqual(["29.0000", "0.0000"]);
    expect(factsOf(flat, "Результат в юнитах")).toEqual(["+40.6000", "0.0000"]);
    expect(svgsOf(flat)).toHaveLength(2);
    expect(flat).not.toMatch(/<dd class="journal-key">Недостаточно/);
  });

  it("shows the figures from 30 settled trades in a split and keeps the other split gated", () => {
    const flat = seriesOf(seriesPage(settledRun(30, "w")), "flat");
    expect(factsOf(flat, "Yield")).toEqual(["+140.00 % | результат ÷ сумма рассчитанных ставок", "Недостаточно данных: 0 из 30 | результат ÷ сумма рассчитанных ставок"]);
    expect(factsOf(flat, "ROI на стартовый банкролл")).toEqual(["+42.00 % | результат ÷ 100.0000", "Недостаточно данных: 0 из 30 | результат ÷ 100.0000"]);
    expect(flat).not.toContain("Малая выборка");
  });

  it("takes the threshold from the response and shows no figure for a split below it", () => {
    const data = response(settledRun(30, "w"));
    const flat = seriesOf(page(ready({ ...data, policy: { ...data.policy, sampleGate: 50 } })), "flat");
    expect(factsOf(flat, "Yield")[0]).toBe("Недостаточно данных: 30 из 50 | результат ÷ сумма рассчитанных ставок");
    expect(factsOf(flat, "ROI на стартовый банкролл")[0]).toBe("Недостаточно данных: 30 из 50 | результат ÷ 100.0000");
    expect(flat).not.toContain("140.00");
  });

  it("signs a losing result with the minus sign", () => {
    const flat = seriesOf(seriesPage(settledRun(30, "l", LOSS)), "flat");
    expect(factsOf(flat, "Результат в юнитах")[0]).toBe("−30.0000");
    expect(factsOf(flat, "Yield")[0]).toBe("−100.00 % | результат ÷ сумма рассчитанных ставок");
  });

  it("names both settlement policies in order with their versions and the counts behind the denominator", () => {
    const flat = seriesOf(seriesPage([...settledRun(1, "w"), trade("h", { ...AH_WIN, kickoffAt: new Date(KICKOFF.getTime() + 3_600_000) })]), "flat");
    expect(flat).toContain("<h3>Показатели по правилам расчёта</h3>");
    expect([...flat.matchAll(/<h4>([^<]*)<\/h4>/g)].map((match) => match[1])).toEqual(["Правила v1: 1X2, тотал 2.5, обе забьют", "Правила v2: азиатский гандикап и точный счёт"]);
    expect([...flat.matchAll(/<code>(flat-one-unit-v\d)<\/code>/g)].map((match) => match[1])).toEqual(["flat-one-unit-v1", "flat-one-unit-v2"]);
    expect(factsOf(flat, "Рассчитано сделок")).toEqual(["1 | из них возвратов ставки: 0, половинных исходов: 0", "1 | из них возвратов ставки: 0, половинных исходов: 1"]);
    expect(flat).toContain("В кривых и просадке все рассчитанные сделки серии: правила v1: 1, правила v2: 1.");
  });

  it("shows the realised bankroll large and four drawdown values with the note about two maxima", () => {
    const flat = seriesOf(seriesPage([...settledRun(1, "w"), trade("l", { ...LOSS, kickoffAt: new Date(KICKOFF.getTime() + 3_600_000) })]), "flat");
    expect(flat).toContain('<dt>Реализованный банкролл, юн.</dt><dd class="journal-key">100.4000</dd>');
    expect(factsOf(flat, "Реализованный банкролл, юн.")).toEqual(["100.4000 | старт 100.0000"]);
    expect(factsOf(flat, "Максимальная просадка, юн.")).toEqual(["1.0000"]);
    expect(factsOf(flat, "Максимальная просадка, % от пика")).toEqual(["0.99"]);
    expect(factsOf(flat, "Текущая просадка")).toEqual(["1.0000 юн. | 0.99 % от пика"]);
    expect(flat).toContain("Два максимума просадки считаются независимо и могут относиться к разным точкам кривой.");
    expect(flat).not.toContain(NOT_POSITIVE);
    expect(flat).not.toContain("Нижний пунктир");
  });

  it.each([["-50.0000", "150"], ["0.0000", "100"]])("warns and draws a zero line when the realised bankroll is %s", (bankroll, stake) => {
    const markup = seriesPage([trade("f", { ...LOSS, stakeUnits: stake }), trade("k", { ...LOSS, ...KELLY, stakeUnits: stake })]);
    const flat = seriesOf(markup, "flat");
    expect(factsOf(flat, "Реализованный банкролл, юн.")[0]).toBe(`${bankroll} | старт 100.0000`);
    expect(flat).toContain(`<p class="state-notice tone-warning">${NOT_POSITIVE}</p>`);
    expect(flat).not.toContain("Новые записи в режиме Келли не создаются.");
    expect(seriesOf(markup, "kelly")).toContain(`<p class="state-notice tone-warning">${NOT_POSITIVE} Новые записи в режиме Келли не создаются.</p>`);
    const [bankrollSvg, unitSvg] = svgsOf(flat);
    expect(occurrences(bankrollSvg ?? "", 'class="journal-baseline"')).toBe(2);
    expect(occurrences(unitSvg ?? "", 'class="journal-baseline"')).toBe(1);
    expect(occurrences(flat, "Нижний пунктир: ноль.")).toBe(1);
  });

  it("has no common yield, ROI or sum of the two series", () => {
    const markup = seriesPage([...settledRun(30, "w"), ...settledRun(30, "k", KELLY)]);
    expect(occurrences(markup, "<dt>Yield</dt>")).toBe(4);
    expect(occurrences(markup, "<dt>ROI на стартовый банкролл</dt>")).toBe(4);
    expect(factsOf(markup, "Реализованный банкролл, юн.")).toEqual(["142.0000 | старт 100.0000", "184.0000 | старт 100.0000"]);
    for (const total of ["326.0000", "126.0000", "Итого", "Всего", "Общий"]) expect(markup).not.toContain(total);
  });

  it("colours no result and gives every chip the medium size", () => {
    const markup = seriesPage([...settledRun(2, "w"), trade("l", { ...LOSS, ...KELLY }), trade("p")]);
    expect(markup).not.toMatch(/tone-(?:positive|danger)/);
    const chips = [...markup.matchAll(/class="([^"]*\bstate-chip\b[^"]*)"/g)];
    expect(chips.length).toBeGreaterThan(0);
    for (const [, classes] of chips) expect(classes).toContain("state-chip--md");
    expect(seriesOf(markup, "flat")).toContain("state-chip state-chip--md tone-warning");
  });
});

describe("curveGeometry: pure curve geometry (D-16)", () => {
  const bankroll = (values: readonly string[], min: string, max: string) => curveGeometry({ values, min, max, start: "100.0000", markZero: true });

  it("draws one settled trade as two points from the start, two units inside the view box", () => {
    expect(bankroll(["100.0000", "101.4000"], "100.0000", "101.4000")).toEqual({ points: [{ x: 2, y: 38 }, { x: 98, y: 2 }], baselineY: 38, zeroY: null });
  });

  it("spaces the points evenly by their number", () => {
    expect(bankroll(["100", "110", "100", "120", "120"], "100", "120")?.points.map((point) => point.x)).toEqual([2, 26, 50, 74, 98]);
  });

  it("widens a flat curve to plus and minus one", () => {
    expect(curveGeometry({ values: ["0.0000", "0.0000", "0.0000"], min: "0.0000", max: "0.0000", start: "0.0000", markZero: false }))
      .toEqual({ points: [{ x: 2, y: 20 }, { x: 50, y: 20 }, { x: 98, y: 20 }], baselineY: 20, zeroY: null });
  });

  it("marks zero on the bankroll curve only when the minimum is not above zero", () => {
    expect(bankroll(["100", "-50"], "-50", "100")).toEqual({ points: [{ x: 2, y: 2 }, { x: 98, y: 38 }], baselineY: 2, zeroY: 26 });
    expect(bankroll(["100", "0"], "0", "100")?.zeroY).toBe(38);
    expect(bankroll(["100", "1"], "1", "100")?.zeroY).toBeNull();
    expect(curveGeometry({ values: ["0", "-1"], min: "-1", max: "0", start: "0", markZero: false })?.zeroY).toBeNull();
  });

  it("keeps the starting value inside the drawn range", () => {
    expect(curveGeometry({ values: ["1", "2"], min: "1", max: "2", start: "0", markZero: false })?.baselineY).toBe(38);
  });

  it.each<[string, readonly string[], string]>([
    ["no points", [], "101"],
    ["the starting point alone", ["100"], "100"],
    ["an unreadable value", ["100", "abc"], "101"],
    ["an empty value", ["100", ""], "101"],
    ["an unreadable range", ["100", "101"], "Infinity"],
  ])("draws nothing for %s", (_label, values, max) => {
    expect(curveGeometry({ values, min: "100", max, start: "100", markZero: true })).toBeNull();
  });
});

describe("JournalCurves: graphs and the table (D-16, D-19)", () => {
  const trades = [
    ...settledRun(1, "w", { homeTeam: "Arsenal", awayTeam: "Chelsea" }),
    trade("l", { ...LOSS, homeTeam: "Inter", awayTeam: "Milan", kickoffAt: new Date("2026-12-03T19:45:00.000Z") }),
  ];
  const flat = () => seriesOf(seriesPage(trades), "flat");

  it("labels each graph for assistive technology and keeps all text outside the SVG", () => {
    const svgs = svgsOf(flat());
    expect(svgs).toHaveLength(2);
    expect(svgs[0]).toContain('role="img"');
    expect(svgs[0]).toContain('viewBox="0 0 100 40"');
    expect(svgs[0]).toContain('preserveAspectRatio="none"');
    expect(svgs[0]).toContain('aria-label="Кривая банкролла: рассчитанных сделок 2, старт 100.0000, сейчас 100.4000, минимум 100.0000, максимум 101.4000. Значения приведены в таблице."');
    expect(svgs[1]).toContain('aria-label="Кривая в юнитах (ставка 1 на сделку): рассчитанных сделок 2, старт 0.0000, сейчас +0.4000, минимум 0.0000, максимум +1.4000. Значения приведены в таблице."');
    for (const svg of svgs) {
      expect(svg).not.toMatch(/<text|<title|<animate|onmouse|onpointer/i);
      expect(occurrences(svg, 'vector-effect="non-scaling-stroke"')).toBe(occurrences(svg, "<path"));
      expect(svg).toMatch(/<path class="journal-line" d="M [\d. L]+" stroke-width="2"/);
      // Последняя точка: отрезок нулевой длины с круглым концом.
      expect(svg).toMatch(/<path class="journal-line" d="M ([\d.]+) ([\d.]+) L \1 \2" stroke-width="8" stroke-linecap="round"/);
    }
  });

  it("puts the extremes and the captions in HTML around each graph", () => {
    const markup = flat();
    expect(markup).toContain("<h3>Кривая банкролла</h3>");
    expect(markup).toContain("<h3>Кривая в юнитах (ставка 1 на сделку)</h3>");
    expect([...markup.matchAll(/<figure class="journal-chart"><p[^>]*>([^<]*)<\/p><svg[\s\S]*?<\/svg><p[^>]*>([^<]*)<\/p><figcaption[^>]*>([^<]*)<\/figcaption><\/figure>/g)].map((match) => match.slice(1, 4))).toEqual([
      ["Максимум: 101.4000", "Минимум: 100.0000", "Пунктир: старт 100.0000. По горизонтали порядковый номер рассчитанной сделки, не время."],
      ["Максимум: +1.4000", "Минимум: 0.0000", "Пунктир: старт 0.0000. По горизонтали порядковый номер рассчитанной сделки, не время."],
    ]);
  });

  it("repeats every point in one table per series, including the start", () => {
    const markup = flat();
    expect(occurrences(markup, "<details")).toBe(1);
    expect(markup).toContain("<summary>Значения кривых таблицей</summary>");
    expect(markup).toMatch(/<div class="scroll-x journal-scroll" role="region" aria-label="Фиксированная ставка: значения кривых" tabindex="0"><table class="journal-table">/i);
    expect(markup).toContain("<caption>Фиксированная ставка: точки кривых</caption>");
    expect([...markup.matchAll(/<th scope="col">([^<]*)<\/th>/g)].map((match) => match[1])).toEqual(["№", "Матч", "Начало", "Банкролл, юн.", "Накоплено на ставку 1, юн.", "Просадка, юн."]);
    const rows = [...(/<tbody>([\s\S]*)<\/tbody>/.exec(markup)?.[1] ?? "").matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
      .map((row) => [...(row[1] ?? "").matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((cell) => (cell[1] ?? "").replace(/<[^>]*>/g, "")));
    expect(rows).toEqual([
      ["0", "Старт", "Не применимо", "100.0000", "0.0000", "0.0000"],
      ["1", "Arsenal — Chelsea", "ср, 2 декабря, 19:00", "101.4000", "+1.4000", "0.0000"],
      ["2", "Inter — Milan", "чт, 3 декабря, 20:45", "100.4000", "+0.4000", "1.0000"],
    ]);
    expect(occurrences(markup, '<th scope="row">')).toBe(rows.length);
  });

  it("gives the Kelly series its own table", () => {
    const kelly = seriesOf(seriesPage([trade("k", { ...SETTLED, ...KELLY })]), "kelly");
    expect(kelly).toContain('aria-label="Дробный Келли: значения кривых"');
    expect(occurrences(kelly, '<th scope="row">')).toBe(2);
  });
});

const rowOf = (markup: string, tradeId: string): string => new RegExp(`<li class="journal-row" id="trade-${tradeId}">[\\s\\S]*?</li>`).exec(markup)?.[0] ?? "";
const buttonOf = (markup: string, label: string): string => new RegExp(`<button[^>]*>${escaped(label)}</button>`).exec(markup)?.[0] ?? "";
const panelOf = (markup: string): string => /<section class="journal-correction"[\s\S]*?<\/section>/.exec(markup)?.[0] ?? "";
const noteOf = (markup: string, value: string): string => {
  const id = /aria-describedby="([^"]*)"/.exec(radio(markup, value))?.[1] ?? "missing";
  return new RegExp(`<p class="journal-note" id="${id}">([^<]*)</p>`).exec(markup)?.[1] ?? "";
};

const before = (minutes: number): Date => new Date(RECORDED.getTime() - minutes * 60_000);
const PAST: Partial<JournalTradeFact> = { kickoffAt: new Date("2026-12-01T11:30:00.000Z") };

/** Все шесть статусов: ожидание, расчёт, незачёт, замена и отмена вместе с отменяющей записью. */
const HISTORY: readonly JournalTradeFact[] = [
  trade("pending", { ...PAST, fixtureStatus: "POSTPONED", homeTeam: "Arsenal", awayTeam: "Chelsea" }),
  trade("settled", { ...SETTLED, ...PAST }),
  trade("voided", { ...VOIDED, ...PAST }),
  trade("old", { recordedAt: before(30) }),
  trade("new", { ...KELLY, fixtureId: "fixture_old", receiptId: "value_old", supersedesPaperTradeId: "old", correctionReason: "CHANGED_MIND" }),
  trade("dropped", { recordedAt: before(20) }),
  trade("cancel", { action: "CANCEL", fixtureId: "fixture_dropped", receiptId: "value_dropped", supersedesPaperTradeId: "dropped", correctionReason: "INPUT_ERROR", stakeUnits: null }),
];

const history = (): string => page(ready(response(HISTORY)));

const ROW_EXPECTATIONS: readonly (readonly [string, string, string, string | null, string | null, string | null])[] = [
  // id, chip, tone, "Итог", "Результат в юнитах", примечание
  ["pending", "В ожидании", "info", "Нет итога", "Нет итога", "Статус матча: перенесён."],
  ["settled", "Рассчитана", "neutral", "выигрыш", "+1.4000", null],
  ["voided", "Аннулирована", "warning", "Аннулирована", "Не входит в расчёт", "Расчёт матча признан незачётным: сделка не входит в кривые и знаменатели."],
  ["old", "Заменена", "neutral", "Не входит в статистику", "Не входит в статистику", "Действует более новая запись этой цепочки."],
  ["dropped", "Отменена оператором", "neutral", "Не входит в статистику", "Не входит в статистику", "Причина отмены: ошибка ввода"],
  ["cancel", "Запись об отмене", "neutral", null, null, null],
];

/* Тексты аннулирования по расписанию: число часов приходит из policy ответа. */
const stoppedNote = (hours: number): string => `Если матч не будет сыгран в течение ${hours} часов после записанного начала, сделка будет аннулирована. До этого она остаётся в ожидании.`;
const scheduleVoidNote = (hours: number): string => `Матч не сыгран в течение ${hours} часов после записанного начала: сделка аннулирована по расписанию и не входит в кривые и знаменатели.`;
const RESULT_VOID_NOTE = "Расчёт матча признан незачётным: сделка не входит в кривые и знаменатели.";
const RELEASE_NOTE = "Запись ещё занимает слот своего режима. Отмена освободит его, но новую запись по этому матчу приложение примет, только если новая дата была известна системе до прежнего времени начала.";
const POSTPONED_NOTE = stoppedNote(48);
const IMMUTABLE_NOTE = "Матч начался, прежнее время его начала уже наступило или матч рассчитан: запись неизменна.";

describe("JournalTrades: correction chains (D-13, D-14, D-21, D-22)", () => {
  it.each(ROW_EXPECTATIONS)("shows the %s row with its chip, outcome, result and note", (id, chip, tone, outcome, result, note) => {
    const row = rowOf(history(), id);
    expect(row).toContain(`<span class="state-chip state-chip--md tone-${tone}"><span class="state-dot"></span>${chip}</span>`);
    expect(factsOf(row, "Итог")).toEqual(outcome === null ? [] : [outcome]);
    expect(factsOf(row, "Результат в юнитах")).toEqual(result === null ? [] : [result]);
    expect(factsOf(row, "Записана")).toHaveLength(1);
    if (note !== null) expect(row).toContain(`>${note}</p>`);
  });

  it("shows no stake or odds block on a cancel record, only the time and the reason", () => {
    const row = rowOf(history(), "cancel");
    expect(row).toContain("Причина: ошибка ввода");
    for (const absent of ["Ставка, юн.", "Коэффициент из квитанции", "Вероятность модели", "Ведомость результатов", IMMUTABLE_NOTE, "<button"]) expect(row).not.toContain(absent);
  });

  it("keeps every replaced and cancelled row visible with the reason, in chronological order inside the chain", () => {
    const markup = history();
    expect(rowOf(markup, "new")).toContain("Причина: передумал");
    expect(rowOf(markup, "old")).not.toContain("Причина");
    expect(rowOf(markup, "dropped")).not.toContain("Причина: ");
    expect(markup.indexOf('id="trade-old"')).toBeLessThan(markup.indexOf('id="trade-new"'));
    expect(markup.indexOf('id="trade-dropped"')).toBeLessThan(markup.indexOf('id="trade-cancel"'));
    expect(occurrences(markup, '<li class="journal-row"')).toBe(HISTORY.length);
    expect(markup).not.toMatch(/<details[^>]*>(?:(?!<\/details>)[\s\S])*journal-row/);
  });

  it("keeps the chain order of the response", () => {
    const data = response(HISTORY);
    const ids = (markup: string) => [...markup.matchAll(/<li class="journal-row" id="trade-([^"]*)"/g)].map((match) => match[1]);
    const expected = (chains: JournalResponse["chains"]) => chains.flatMap((chain) => chain.rows.map((row) => row.tradeId));
    expect(ids(page(ready(data)))).toEqual(expected(data.chains));
    const reversed = { ...data, chains: [...data.chains].reverse() };
    expect(ids(page(ready(reversed)))).toEqual(expected(reversed.chains));
  });

  it("heads each chain with the match link, the competition, the kickoff and the pick", () => {
    const markup = history();
    expect(markup).toContain("<h2 id=\"journal-trades-heading\">Сделки</h2>");
    expect(markup).toContain("Новые цепочки сверху. В статистику входит только действующая запись каждой цепочки.");
    expect(markup).toContain('<ol class="journal-chains">');
    expect(markup).toContain('<h3><a href="/fixtures/fixture_pending">Arsenal — Chelsea</a></h3>');
    expect(markup).toContain('<p>League · <time dateTime="2026-12-01T11:30:00.000Z">вт, 1 декабря, 12:30</time></p>');
    expect(markup).toContain('<p class="journal-pick">1X2 · Хозяева</p>');
    expect(occurrences(markup, '<li class="panel panel--grid journal-chain">')).toBe(5);
  });

  it("shows the match status of a pending trade and the explanation only for a stopped match", () => {
    expect(rowOf(history(), "pending")).toContain(POSTPONED_NOTE);
    expect(rowOf(page(ready(response([trade("a", { fixtureStatus: "CANCELLED" })]))), "a")).toContain(POSTPONED_NOTE);
    // The schedule voids only postponed and cancelled matches, so no other status may promise it.
    expect(rowOf(page(ready(response([trade("a", { fixtureStatus: "SUSPENDED" })]))), "a")).not.toContain(POSTPONED_NOTE);
    const scheduled = rowOf(page(ready(response([trade("a")]))), "a");
    expect(scheduled).toContain("Статус матча: запланирован.");
    expect(scheduled).not.toContain(POSTPONED_NOTE);
    expect(scheduled).not.toContain("аннулирована");
    const unknown = rowOf(page(ready(response([trade("a", { fixtureStatus: "ABANDONED" })]))), "a");
    expect(unknown).toContain("Статус матча: статус неизвестен.");
    expect(unknown).not.toContain("ABANDONED");
  });

  it("shows the stored values verbatim in the row and its details", () => {
    const longId = `paper_${"x".repeat(150)}`;
    const markup = page(ready(response([
      trade("k", { ...KELLY, ...SETTLED, kellyOptimalFraction: "0.314285714285714286", decimalOdds: "2.4000000001" }),
      trade(longId),
    ])));
    const row = rowOf(markup, "k");
    expect(row).toContain("Келли ¼");
    expect(factsOf(row, "Ставка, юн.")).toEqual(["2.0000"]);
    expect(factsOf(row, "Коэффициент из квитанции")).toEqual(["2.4000000001"]);
    expect(row).toContain("<summary>Подробности записи</summary>");
    expect(factsOf(row, "Вероятность модели")).toEqual(["0.6"]);
    expect(factsOf(row, "f*")).toEqual(["0.314285714285714286"]);
    expect(factsOf(row, "Банкролл-основа, юн.")).toEqual(["100"]);
    expect(factsOf(row, "Доля Келли")).toEqual(["¼"]);
    expect(row).toContain("<code>value_k</code>");
    expect(row).toContain("<code>k</code>");
    for (const version of ["journal-policy-v1", "kelly-v1", "flat-one-unit-v1"]) expect(row).toContain(`<code>${version}</code>`);
    expect(factsOf(row, "Записана")).toEqual(["01.12.2026, 11:00"]);
    const flat = rowOf(markup, longId);
    expect(flat).toContain("Фиксированная ставка");
    expect(flat).toContain(`<code>${longId}</code>`);
    for (const absent of ["f*", "Банкролл-основа", "Доля Келли", "kelly-v1", "flat-one-unit"]) expect(flat).not.toContain(absent);
  });

  it("names the links of each row and offers the results ledger only for settled trades", () => {
    const markup = history();
    const suffix = '<span class="sr-only"> Arsenal — Chelsea, 1X2, Хозяева</span>';
    const row = rowOf(markup, "pending");
    expect(row).toContain(`<a href="/fixtures/fixture_pending">Страница матча${suffix}</a>`);
    expect(row).toContain(`<a href="/internal-api/value/value_pending" target="_blank" rel="noopener noreferrer">Квитанция (JSON)${suffix}</a>`);
    expect(rowOf(markup, "settled")).toContain('<a href="/scorecards">Ведомость результатов<span class="sr-only"> Home — Away, 1X2, Хозяева</span></a>');
    expect(occurrences(markup, 'href="/scorecards"')).toBe(1);
  });

  it("offers the correction buttons only where the API marks the row correctable", () => {
    const markup = history();
    const correctable = response(HISTORY).chains.flatMap((chain) => chain.rows.filter((row) => row.correctable).map((row) => row.tradeId));
    expect(correctable).toEqual(["new"]);
    const row = rowOf(markup, "new");
    for (const label of ["Изменить режим ставки", "Отменить сделку"]) {
      expect(buttonOf(row, label)).toContain('type="button"');
      expect(buttonOf(row, label)).toContain('class="btn-secondary btn-compact"');
      expect(buttonOf(row, label)).toContain('aria-expanded="false"');
      expect(isDisabled(buttonOf(row, label))).toBe(false);
      expect(occurrences(markup, `>${label}</button>`)).toBe(1);
    }
    expect(panelOf(markup)).toBe("");
    for (const id of ["pending", "settled", "voided"]) expect(rowOf(markup, id)).toContain(IMMUTABLE_NOTE);
    for (const id of ["old", "new", "dropped", "cancel"]) expect(rowOf(markup, id)).not.toContain(IMMUTABLE_NOTE);
    const closed = { ...response([trade("a")]) };
    const chains = closed.chains.map((chain) => ({ ...chain, rows: chain.rows.map((entry) => ({ ...entry, correctable: false, correctionPreviews: null })) }));
    const locked = page(ready({ ...closed, chains }));
    expect(locked).not.toContain("<button type=\"button\" id=\"journal-trigger");
    expect(rowOf(locked, "a")).toContain(IMMUTABLE_NOTE);
  });

  it("uses one markup for none, one and many records", () => {
    expect(page(ready(response()))).not.toContain(">Сделки</h2>");
    for (const count of [1, 40]) expect(occurrences(page(ready(response(settledRun(count, "w")))), '<li class="journal-row"')).toBe(count);
  });

  it("disables every correction control during a write and while the data are stale", () => {
    const busy = page(ready(response([trade("a")])), {}, false, { pending: true });
    for (const label of ["Изменить режим ставки", "Отменить сделку"]) expect(isDisabled(buttonOf(busy, label))).toBe(true);
    const stale = page(ready(response([trade("a")]), true));
    for (const label of ["Изменить режим ставки", "Отменить сделку"]) {
      expect(isDisabled(buttonOf(stale, label))).toBe(true);
      expect(buttonOf(stale, label)).toContain('aria-describedby="journal-stale-alert"');
    }
  });

  it("puts the result inside its own chain, focusable, with an alert only for a failure", () => {
    const data = response([trade("a", { recordedAt: before(5) }), trade("b")]);
    const chainOf = (markup: string, id: string) => markup.split('<li class="panel panel--grid journal-chain">').find((part) => part.includes(`id="trade-${id}"`)) ?? "";
    expect(occurrences(page(ready(data)), '<div role="status" class="status-line"></div>')).toBe(3);
    const success = page(ready(data), {}, false, { result: { chainId: "a", message: { tone: "success", text: "Отмена записана. Сделка не входит в статистику." } } });
    expect(chainOf(success, "a")).toMatch(/<div role="status" class="status-line"><p tabindex="-1" class="state-notice tone-info">Отмена записана\. Сделка не входит в статистику\.<\/p><\/div>/i);
    expect(chainOf(success, "b")).not.toContain("Отмена записана");
    expect(alerts(success)).toBe(0);
    const failure = page(ready(data), {}, false, { result: { chainId: "b", message: { tone: "failure", text: JOURNAL_REFUSAL_TEXT.FIXTURE_STARTED } } });
    expect(chainOf(failure, "b")).toMatch(/<p tabindex="-1" role="alert" class="state-notice tone-warning">Матч начался или прежнее время/i);
    expect(alerts(failure)).toBe(1);
  });
});

const draftFor = (kind: JournalCorrectionDraft["kind"], overrides: Partial<JournalCorrectionDraft> = {}): JournalCorrectionDraft =>
  ({ tradeId: "a", kind, reason: null, mode: null, problem: null, ...overrides });

const openPage = (draft: JournalCorrectionDraft, data: JournalResponse = response([trade("a")]), overrides: Partial<JournalCorrectionState> = {}) =>
  page(ready(data), {}, false, { draft, ...overrides });

/** Данные, в которых предпросмотр исправления строки «a» построен с заданными занятыми режимами и банкроллом. */
function withPreviews(occupiedModes: readonly ("FLAT" | "KELLY")[], bankrollUnits = "100"): JournalResponse {
  const data = response([trade("a")]);
  const previews = previewJournalStakes({ admission: evaluateJournalAdmission(receiptFacts("value_a"), NOW), bankrollUnits, occupiedModes, current: { stakeMode: "FLAT", kellyFraction: null } });
  return { ...data, chains: data.chains.map((chain) => ({ ...chain, rows: chain.rows.map((row) => ({ ...row, correctionPreviews: previews })) })) };
}

describe("JournalCorrectionPanel: cancel and mode change (D-21)", () => {
  it("expands one panel under its row and marks the trigger", () => {
    const data = response([trade("a"), trade("b")]);
    const markup = openPage(draftFor("cancel"), data);
    expect(occurrences(markup, '<section class="journal-correction"')).toBe(1);
    expect(rowOf(markup, "a")).toContain("journal-correction");
    expect(buttonOf(rowOf(markup, "a"), "Отменить сделку")).toContain('aria-expanded="true"');
    expect(buttonOf(rowOf(markup, "a"), "Изменить режим ставки")).toContain('aria-expanded="false"');
    expect(buttonOf(rowOf(markup, "b"), "Отменить сделку")).toContain('aria-expanded="false"');
    expect(panelOf(markup)).toMatch(/<h4 id="journal-correction-heading" tabindex="-1">/i);
  });

  it("shows no panel for a row that stopped being correctable", () => {
    const data = response([trade("a", PAST)]);
    expect(panelOf(openPage(draftFor("cancel"), data))).toBe("");
  });

  it("explains a cancel, offers three reasons without a default and two buttons", () => {
    const panel = panelOf(openPage(draftFor("cancel")));
    expect(panel).toContain(">Отмена сделки</h4>");
    expect(panel).toContain("Отмена добавит новую запись. Прежняя запись останется в истории с пометкой и не войдёт в статистику. Отменить отмену нельзя: сделку можно только записать заново, пока матч открыт для записи: прежнее время начала тоже учитывается.");
    expect(panel).toContain("<legend>Причина</legend>");
    expect([...panel.matchAll(/<span>([^<]*)<\/span>/g)].map((match) => match[1])).toEqual(["ошибка ввода", "не та квитанция", "передумал"]);
    expect(panel).not.toContain('checked=""');
    expect(panel).not.toContain("Новый режим");
    const confirm = buttonOf(panel, "Подтвердить отмену сделки");
    expect(confirm).toContain('type="submit"');
    expect(confirm).toContain('class="btn-compact journal-danger"');
    expect(buttonOf(panel, "Оставить сделку")).toContain('class="btn-secondary btn-compact"');
    expect(panel).toContain('<div role="alert" class="status-line"></div>');
  });

  it("offers three modes with a preview each and disables the current one", () => {
    const panel = panelOf(openPage(draftFor("mode")));
    expect(panel).toContain(">Изменение режима ставки</h4>");
    expect(panel).toContain("Будет добавлена новая запись по той же квитанции, ставка рассчитается заново на момент исправления. Квитанцию изменить нельзя: отмените сделку с причиной «не та квитанция» и запишите новую.");
    expect(panel).toContain("<legend>Новый режим</legend>");
    for (const label of ["Фиксированная ставка: 1 юнит", "Дробный Келли ¼", "Дробный Келли ⅛"]) expect(panel).toContain(`<span>${label}</span>`);
    expect(panel).not.toContain('checked=""');
    expect(isDisabled(radio(panel, "FLAT"))).toBe(true);
    expect(noteOf(panel, "FLAT")).toBe("текущий");
    expect(isDisabled(radio(panel, "QUARTER"))).toBe(false);
    expect(noteOf(panel, "QUARTER")).toBe("Ставка, если записать сейчас: 7.8571 юн. Расчёт: доля ¼ × f* 0.314286 × реализованный банкролл серии 100.0000 юн., округление вниз до 4 знаков.");
    expect(noteOf(panel, "EIGHTH")).toContain("Ставка, если записать сейчас: 3.9285 юн.");
    expect(panel).toContain("Келли это описание модели, а не совет.");
    const confirm = buttonOf(panel, "Подтвердить новый режим");
    expect(confirm).toContain('class="btn-compact"');
    expect(buttonOf(panel, "Не изменять")).toContain('class="btn-secondary btn-compact"');
    expect(occurrences(panel, "<button")).toBe(2);
  });

  it("disables a mode occupied by another record with its caption and blocks the confirmation when nothing is left", () => {
    const panel = panelOf(openPage(draftFor("mode"), withPreviews(["KELLY"])));
    for (const value of ["QUARTER", "EIGHTH"]) {
      expect(isDisabled(radio(panel, value))).toBe(true);
      expect(noteOf(panel, value)).toBe("режим занят другой записью");
    }
    expect(isDisabled(buttonOf(panel, "Подтвердить новый режим"))).toBe(true);
    expect(isDisabled(buttonOf(panel, "Не изменять"))).toBe(false);
  });

  it("shows the reason instead of a preview for a refused mode", () => {
    const panel = panelOf(openPage(draftFor("mode"), withPreviews([], "0")));
    expect(isDisabled(radio(panel, "QUARTER"))).toBe(true);
    expect(noteOf(panel, "QUARTER")).toBe(JOURNAL_REFUSAL_TEXT.BANKROLL_EXHAUSTED);
    expect(panel).not.toContain("BANKROLL_EXHAUSTED");
  });

  it("checks the chosen reason and mode and announces a missing one", () => {
    const panel = panelOf(openPage(draftFor("mode", { reason: "WRONG_RECEIPT", mode: { stakeMode: "KELLY", kellyFraction: "EIGHTH" }, problem: "Выберите причину." })));
    expect(radio(panel, "WRONG_RECEIPT")).toContain('checked=""');
    expect(radio(panel, "EIGHTH")).toContain('checked=""');
    expect(radio(panel, "QUARTER")).not.toContain('checked=""');
    expect(panel).toContain('<div role="alert" class="status-line"><p class="state-notice tone-warning">Выберите причину.</p></div>');
  });

  it("shows «Запись…» and disables the whole panel while a write is in flight", () => {
    const panel = panelOf(openPage(draftFor("cancel"), response([trade("a")]), { pending: true }));
    expect(isDisabled(buttonOf(panel, "Запись…"))).toBe(true);
    expect(isDisabled(buttonOf(panel, "Оставить сделку"))).toBe(true);
    expect(panel).toMatch(/<fieldset[^>]*disabled=""/);
  });

  /** Панель без состояния: обработчик берётся из дерева элементов. */
  function confirm(draft: JournalCorrectionDraft, overrides: Partial<JournalCorrectionPanelProps> = {}) {
    const commands: JournalCommand[] = [];
    const patches: unknown[] = [];
    let prevented = 0;
    const row = response([trade("a")]).chains[0]!.rows[0]!;
    const tree = JournalCorrectionPanel({
      row, draft, pending: false, staleAlertId: null, onClose: () => {}, onChange: (patch) => patches.push(patch), onSubmit: (command) => commands.push(command), ...overrides,
    });
    type FormLike = ReactElement<{ children?: ReactNode; onSubmit(event: FormEvent): void }>;
    const find = (node: ReactNode): FormLike | null => {
      if (Array.isArray(node)) return node.map(find).find((found) => found !== null) ?? null;
      if (typeof node !== "object" || node === null || !("props" in node)) return null;
      const element = node as FormLike;
      return element.type === "form" ? element : find(element.props.children);
    };
    find(tree)?.props.onSubmit({ preventDefault: () => { prevented += 1; } } as unknown as FormEvent);
    return { commands, patches, prevented };
  }

  it("sends a cancel command with the identifiers, the mode of the row and the reason", () => {
    const { commands, prevented } = confirm(draftFor("cancel", { reason: "INPUT_ERROR" }));
    expect(prevented).toBe(1);
    expect(commands).toEqual([{ action: "CANCEL", valueReceiptId: "value_a", stakeMode: "FLAT", kellyFraction: null, supersedesPaperTradeId: "a", reasonCode: "INPUT_ERROR" }]);
    expect(keysOf(commands[0]!)).toEqual(["action", "valueReceiptId", "stakeMode", "supersedesPaperTradeId", "reasonCode"]);
    expect(parseJournalCommand(Object.fromEntries(new URLSearchParams(buildJournalTradeSearch(commands[0]!))))).toEqual(commands[0]);
  });

  it("sends a record command with the new mode, the fraction, the predecessor and the reason", () => {
    const { commands } = confirm(draftFor("mode", { reason: "CHANGED_MIND", mode: { stakeMode: "KELLY", kellyFraction: "EIGHTH" } }));
    expect(commands).toEqual([{ action: "RECORD", valueReceiptId: "value_a", stakeMode: "KELLY", kellyFraction: "EIGHTH", supersedesPaperTradeId: "a", reasonCode: "CHANGED_MIND" }]);
    expect(keysOf(commands[0]!)).toEqual(["action", "valueReceiptId", "stakeMode", "kellyFraction", "supersedesPaperTradeId", "reasonCode"]);
    expect(parseJournalCommand(Object.fromEntries(new URLSearchParams(buildJournalTradeSearch(commands[0]!))))).toEqual(commands[0]);
  });

  it.each<[string, JournalCorrectionDraft, string]>([
    ["a cancel without a reason", draftFor("cancel"), "Выберите причину."],
    ["a mode change without a reason", draftFor("mode", { mode: { stakeMode: "KELLY", kellyFraction: "QUARTER" } }), "Выберите причину."],
    ["a mode change without a mode", draftFor("mode", { reason: "CHANGED_MIND" }), "Выберите новый режим."],
    ["a mode change to the current mode", draftFor("mode", { reason: "CHANGED_MIND", mode: { stakeMode: "FLAT", kellyFraction: null } }), "Выберите новый режим."],
  ])("sends nothing for %s", (_label, draft, problem) => {
    expect(confirm(draft)).toEqual({ commands: [], patches: [{ problem }], prevented: 1 });
  });

  it.each<[string, Partial<JournalCorrectionPanelProps>]>([
    ["a write is in flight", { pending: true }],
    ["the data are stale", { staleAlertId: "journal-stale-alert" }],
  ])("sends nothing while %s", (_label, overrides) => {
    expect(confirm(draftFor("cancel", { reason: "INPUT_ERROR" }), overrides)).toEqual({ commands: [], patches: [], prevented: 1 });
  });
});

/** Начало, после которого прошло больше окна: 26 ноября при «сейчас» 1 декабря. */
const MISSED = new Date("2026-11-26T12:00:00.000Z");

/** Перенос за окно (слот можно освободить), отмена с прошедшим началом, незачёт по результату и перенос в пределах окна. */
const SCHEDULE_TRADES: readonly JournalTradeFact[] = [
  trade("moved", { recordedKickoffAt: MISSED, kickoffAt: new Date("2026-12-09T18:00:00.000Z") }),
  trade("off", { kickoffAt: MISSED, fixtureStatus: "CANCELLED" }),
  trade("void", { ...VOIDED, ...PAST, fixtureSettled: true }),
  trade("waiting", { ...PAST, fixtureStatus: "POSTPONED" }),
];

const withWindow = (data: JournalResponse, hours: number): JournalResponse => ({ ...data, policy: { ...data.policy, scheduleVoidWindowHours: hours } });
const buttonsIn = (markup: string): string[] => [...markup.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((match) => match[1]!);

describe("JournalTrades: matches voided by the schedule (D-19, D-21, D-24)", () => {
  it.each([48, 72])("names the window of %i hours from the response in the pending and the voided notes", (hours) => {
    const markup = page(ready(withWindow(response(SCHEDULE_TRADES), hours)));
    expect(rowOf(markup, "waiting")).toContain("Статус матча: перенесён.");
    expect(rowOf(markup, "waiting")).toContain(`>${stoppedNote(hours)}</p>`);
    for (const id of ["moved", "off"]) expect(rowOf(markup, id)).toContain(`>${scheduleVoidNote(hours)}</p>`);
    expect(markup).not.toContain("сейчас не загружается");
  });

  it("explains each voided row by its own reason", () => {
    const data = response(SCHEDULE_TRADES);
    expect(data.chains.flatMap((chain) => chain.rows.map((row) => [row.tradeId, row.status, row.voidReason, row.releasable])).sort()).toEqual([
      ["moved", "VOIDED", "SCHEDULE", true],
      ["off", "VOIDED", "SCHEDULE", false],
      ["void", "VOIDED", "RESULT", false],
      ["waiting", "PENDING", null, false],
    ]);
    const markup = page(ready(data));
    for (const id of ["moved", "off"]) {
      expect(rowOf(markup, id)).toContain("Аннулирована</span>");
      expect(rowOf(markup, id)).not.toContain(RESULT_VOID_NOTE);
    }
    expect(rowOf(markup, "void")).toContain(`>${RESULT_VOID_NOTE}</p>`);
    expect(rowOf(markup, "void")).not.toContain("по расписанию");
    expect(rowOf(markup, "moved")).toContain(`>${RELEASE_NOTE}</p>`);
    expect(occurrences(markup, RELEASE_NOTE)).toBe(1);
  });

  it("offers only a cancel on a releasable row, without the immutability note", () => {
    const markup = page(ready(response(SCHEDULE_TRADES)));
    const row = rowOf(markup, "moved");
    expect(buttonsIn(row)).toEqual(["Отменить сделку"]);
    expect(buttonOf(row, "Отменить сделку")).toContain('class="btn-secondary btn-compact"');
    expect(buttonOf(row, "Отменить сделку")).toContain('aria-expanded="false"');
    expect(isDisabled(buttonOf(row, "Отменить сделку"))).toBe(false);
    expect(row).not.toContain(IMMUTABLE_NOTE);
    expect(panelOf(markup)).toBe("");
  });

  it("does not promise a new record in the cancel panel of a releasable row", () => {
    const panel = panelOf(rowOf(openPage(draftFor("cancel", { tradeId: "moved" }), response(SCHEDULE_TRADES)), "moved"));
    expect(panel).toContain("Отмена добавит новую запись. Прежняя запись останется в истории с пометкой и не войдёт в статистику. Отменить отмену нельзя: новую запись по этому матчу приложение примет, только если новая дата была известна системе до прежнего времени начала.");
    expect(panel).not.toContain("сделку можно только записать заново");
  });

  it("keeps a voided row that cannot be released immutable and without buttons", () => {
    const markup = page(ready(response(SCHEDULE_TRADES)));
    for (const id of ["off", "void"]) {
      expect(buttonsIn(rowOf(markup, id))).toEqual([]);
      expect(rowOf(markup, id)).toContain(IMMUTABLE_NOTE);
      expect(panelOf(page(ready(response(SCHEDULE_TRADES)), {}, false, { draft: draftFor("cancel", { tradeId: id }) }))).toBe("");
    }
  });

  it("disables the cancel of a releasable row during a write and while the data are stale", () => {
    const busy = page(ready(response(SCHEDULE_TRADES)), {}, false, { pending: true });
    expect(isDisabled(buttonOf(rowOf(busy, "moved"), "Отменить сделку"))).toBe(true);
    const stale = buttonOf(rowOf(page(ready(response(SCHEDULE_TRADES), true)), "moved"), "Отменить сделку");
    expect(isDisabled(stale)).toBe(true);
    expect(stale).toContain('aria-describedby="journal-stale-alert"');
  });

  it("draws the cancel panel under a releasable row and never the mode panel", () => {
    const data = response(SCHEDULE_TRADES);
    const cancel = openPage(draftFor("cancel", { tradeId: "moved" }), data);
    expect(panelOf(rowOf(cancel, "moved"))).toContain(">Отмена сделки</h4>");
    expect(buttonOf(rowOf(cancel, "moved"), "Отменить сделку")).toContain('aria-expanded="true"');
    const mode = openPage(draftFor("mode", { tradeId: "moved" }), data);
    expect(panelOf(mode)).toBe("");
    expect(buttonOf(rowOf(mode, "moved"), "Отменить сделку")).toContain('aria-expanded="false"');
  });
});

describe("journal client and trades sources (D-01, D-21)", () => {
  it("keeps the panel only while the reread data still allow the correction", () => {
    const data = response(HISTORY);
    for (const action of ["CANCEL", "RECORD"] as const) {
      expect(isCorrectable(data, "new", action)).toBe(true);
      for (const id of ["old", "pending", "cancel", "missing"]) expect(isCorrectable(data, id, action)).toBe(false);
      expect(isCorrectable(null, "new", action)).toBe(true);
    }
  });

  it("keeps the cancel panel of a releasable row open, but not a mode change of it", () => {
    const data = response(SCHEDULE_TRADES);
    expect(isCorrectable(data, "moved", "CANCEL")).toBe(true);
    expect(isCorrectable(data, "moved", "RECORD")).toBe(false);
    for (const id of ["off", "void"]) expect(isCorrectable(data, id, "CANCEL")).toBe(false);
  });

  it("confirms inside the page and never compares the kickoff with the clock", () => {
    const source = readFileSync(fileURLToPath(new URL("./journal-trades.tsx", import.meta.url)), "utf8");
    expect(source).toContain("JournalCorrectionPanel");
    expect(source).not.toMatch(/window\.confirm|\bconfirm\(|dialog|Date\.now|new Date\b|getTime\(/i);
  });
});
