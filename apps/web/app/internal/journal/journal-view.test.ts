import {
  JOURNAL_KELLY_VERSION, JOURNAL_POLICY_V1, JOURNAL_REFUSAL_CODES, JOURNAL_REQUEST_ERROR_CODES, JOURNAL_STAKE_MODES,
  buildJournalChains, buildJournalSeries, evaluateJournalAdmission, journalStateOf, previewJournalStakes, realizedBankrollUnits,
  type JournalCommand, type JournalReceiptFacts, type JournalReceiptOption, type JournalResponse, type JournalTradeFact,
} from "@bet-stats/domain";
import { describe, expect, it } from "vitest";

import { JOURNAL_COPY, JOURNAL_REFUSAL_TEXT, journalFixtureStatusLabel, journalMutationMessage, journalRefusalText, signedUnits } from "./journal-labels";
import { buildJournalTradeSearch, parseJournalMutationResult, parseJournalResponse, readJournalAddress, submitJournalTrade, type JournalSubmitOutcome } from "./journal-types";

/* Фикстуры строятся теми же функциями домена, что и ответ API: строгий разбор обязан принимать настоящую форму. */

const NOW = new Date("2026-12-01T12:00:00.000Z");
const KICKOFF = new Date("2026-12-02T18:00:00.000Z");
const RECORDED = new Date("2026-12-01T10:00:00.000Z");

function receiptFacts(receiptId: string, overrides: Partial<JournalReceiptFacts> = {}): JournalReceiptFacts {
  return {
    receiptId, fixtureId: "fixture_a", homeTeam: "Arsenal", awayTeam: "Chelsea", competition: "Premier League", outcome: "VALUE_CANDIDATE",
    forecastState: "ISSUED", forecastOrigin: "PRODUCTION", forecastKind: "PRE_MATCH", superseded: false, fixtureStatus: "SCHEDULED",
    kickoffAt: KICKOFF, forecastCutoff: RECORDED, oddsSubmittedAt: RECORDED, fixtureSettled: false, market: "ONE_X_TWO", selection: "HOME",
    decimalOdds: "2.4", modelProbability: "0.6", ahBreakdown: null,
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
    fixtureId: `fixture_${tradeId}`, homeTeam: "Home", awayTeam: "Away", competition: "League", kickoffAt: KICKOFF, fixtureStatus: "SCHEDULED", fixtureSettled: false,
    market: "ONE_X_TWO", selection: "HOME", decimalOdds: "2.4", modelProbability: "0.6", scoreability: null, settlement: null,
    ...overrides,
  };
}

const SETTLED: Partial<JournalTradeFact> = {
  fixtureStatus: "FINISHED", fixtureSettled: true, scoreability: "SCOREABLE", settlement: { result: "WIN", profitUnits: "1.4", policyVersion: "flat-one-unit-v1" },
};

function response(trades: readonly JournalTradeFact[] = [], receipts: readonly JournalReceiptOption[] = [option(receiptFacts("value_one"))]): JournalResponse {
  const bankrollUnits = realizedBankrollUnits(trades, "KELLY");
  const series = JOURNAL_STAKE_MODES.map((stakeMode) => buildJournalSeries(trades, stakeMode));
  const chains = buildJournalChains(trades, NOW).map((chain) => ({
    ...chain,
    rows: chain.rows.map((row) => row.correctable
      ? { ...row, correctionPreviews: previewJournalStakes({ admission: evaluateJournalAdmission(receiptFacts(row.receiptId), NOW), bankrollUnits, occupiedModes: [], current: { stakeMode: row.stakeMode, kellyFraction: row.kellyFraction } }) }
      : row),
  }));
  return {
    state: journalStateOf(trades, series),
    generatedAt: NOW.toISOString(),
    policy: { version: JOURNAL_POLICY_V1.version, kellyVersion: JOURNAL_KELLY_VERSION, startingBankrollUnits: "100", flatStakeUnits: "1", sampleGate: 30 },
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

  it.each<[string, (body: Json) => void]>([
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
    ["RECEIPT_NOT_SETTLEABLE", "Время квитанции не позволяет рассчитать её для этого матча. Введите коэффициенты заново на странице матча до начала матча."],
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
    ["a rule refusal", record, answered(422, "FIXTURE_STARTED"), "failure", "Матч уже начался: записать или изменить сделку нельзя."],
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
