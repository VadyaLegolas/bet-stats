import { describe, expect, it } from "vitest";

import * as domain from "../../packages/domain/src/index.js";
import { evaluateJournalAdmission, evaluateJournalCorrection, isJournalTradeFrozen, type JournalCorrectionTarget, type JournalReceiptFacts } from "../../packages/domain/src/journal/admission.js";
import { JOURNAL_REFUSAL_CODES, type JournalCommand } from "../../packages/domain/src/journal/contract.js";

const NOW = new Date("2026-12-01T12:00:00.000Z");
const KICKOFF = new Date("2026-12-02T18:00:00.000Z");

function facts(overrides: Partial<JournalReceiptFacts> = {}): JournalReceiptFacts {
  return {
    receiptId: "value_1", fixtureId: "fixture_1", homeTeam: "Home", awayTeam: "Away", competition: "League",
    outcome: "VALUE_CANDIDATE", forecastState: "ISSUED", forecastOrigin: "PRODUCTION", forecastKind: "PRE_MATCH", superseded: false,
    fixtureStatus: "SCHEDULED", kickoffAt: KICKOFF, forecastCutoff: new Date("2026-12-01T09:00:00.000Z"),
    oddsSubmittedAt: new Date("2026-12-01T10:00:00.000Z"), fixtureSettled: false,
    market: "ONE_X_TWO", selection: "HOME", decimalOdds: "2.4", modelProbability: "0.6", ahBreakdown: null,
    ...overrides,
  };
}

const AH_BREAKDOWN = { WIN: "0.4", HALF_WIN: "0.2", PUSH: "0", HALF_LOSS: "0.1", LOSS: "0.3" };

function ahFacts(overrides: Partial<JournalReceiptFacts> = {}): JournalReceiptFacts {
  return facts({ market: "ASIAN_HANDICAP:-0.25", selection: "HOME", decimalOdds: "2.1", modelProbability: "0.5", ahBreakdown: AH_BREAKDOWN, ...overrides });
}

/** One violation per admission rule, in the order the rules are checked. */
const VIOLATIONS: readonly (readonly [string, Partial<JournalReceiptFacts>])[] = [
  ["NOT_VALUE_CANDIDATE", { outcome: "NO_VALUE" }],
  ["FORECAST_NOT_ISSUED", { forecastState: "BUILDING" }],
  ["FORECAST_NOT_PRODUCTION", { forecastOrigin: "BACKTEST" }],
  ["FORECAST_KIND_NOT_SETTLEABLE", { forecastKind: "INITIAL" }],
  ["RECEIPT_SUPERSEDED", { superseded: true }],
  ["FIXTURE_NOT_SCHEDULED", { fixtureStatus: "POSTPONED" }],
  ["FIXTURE_STARTED", { kickoffAt: new Date("2026-12-01T11:00:00.000Z") }],
  ["FIXTURE_SETTLED", { fixtureSettled: true }],
  ["RECEIPT_NOT_SETTLEABLE", { oddsSubmittedAt: new Date("2026-12-03T00:00:00.000Z") }],
  ["RECEIPT_DATA_UNAVAILABLE", { decimalOdds: null }],
];

describe("journal admission (D-05)", () => {
  it("admits a complete receipt and prices it from the stored probability and odds", () => {
    expect(evaluateJournalAdmission(facts(), NOW)).toEqual({ ok: true, pricing: { kind: "BINARY", probability: "0.6", decimalOdds: "2.4" } });
  });

  it("admits a LINEUP_CONFIRMED forecast and every non-handicap family as binary", () => {
    for (const [market, selection] of [["OVER_UNDER_2_5", "OVER_2_5"], ["BTTS", "YES"], ["EXACT_SCORE", "1-0"]] as const) {
      expect(evaluateJournalAdmission(facts({ forecastKind: "LINEUP_CONFIRMED", market, selection }), NOW)).toMatchObject({ ok: true, pricing: { kind: "BINARY" } });
    }
  });

  it("refuses a missing receipt as RECEIPT_NOT_FOUND", () => {
    expect(evaluateJournalAdmission(null, NOW)).toEqual({ ok: false, code: "RECEIPT_NOT_FOUND" });
  });

  it.each(VIOLATIONS)("refuses with %s", (code, overrides) => {
    expect(evaluateJournalAdmission(facts(overrides), NOW)).toEqual({ ok: false, code });
  });

  it("reports the first violation in the order of the refusal codes", () => {
    for (let index = 0; index < VIOLATIONS.length; index += 1) {
      const combined = Object.assign({}, ...VIOLATIONS.slice(index).reverse().map(([, overrides]) => overrides)) as Partial<JournalReceiptFacts>;
      expect(evaluateJournalAdmission(facts(combined), NOW)).toEqual({ ok: false, code: VIOLATIONS[index]![0] });
    }
    const checked = ["RECEIPT_NOT_FOUND", ...VIOLATIONS.map(([code]) => code)];
    expect(checked).toEqual(JOURNAL_REFUSAL_CODES.slice(0, checked.length));
  });

  it("treats the kickoff instant as started and one millisecond before it as open", () => {
    expect(evaluateJournalAdmission(facts(), KICKOFF)).toEqual({ ok: false, code: "FIXTURE_STARTED" });
    expect(evaluateJournalAdmission(facts(), new Date(KICKOFF.getTime() - 1))).toMatchObject({ ok: true });
  });

  it("fails closed on an unreadable clock or kickoff", () => {
    expect(evaluateJournalAdmission(facts(), new Date("nonsense"))).toEqual({ ok: false, code: "FIXTURE_STARTED" });
    expect(evaluateJournalAdmission(facts({ kickoffAt: new Date("nonsense") }), NOW)).toEqual({ ok: false, code: "FIXTURE_STARTED" });
  });

  it.each([
    ["cutoff at kickoff", { forecastCutoff: KICKOFF }],
    ["cutoff after kickoff", { forecastCutoff: new Date(KICKOFF.getTime() + 1) }],
    ["odds submitted at kickoff", { oddsSubmittedAt: KICKOFF }],
    ["unreadable cutoff", { forecastCutoff: new Date("nonsense") }],
  ])("refuses a receipt that can never settle: %s", (_label, overrides) => {
    expect(evaluateJournalAdmission(facts(overrides), NOW)).toEqual({ ok: false, code: "RECEIPT_NOT_SETTLEABLE" });
  });

  it("prices an Asian handicap from the five-way breakdown only", () => {
    expect(evaluateJournalAdmission(ahFacts(), NOW)).toEqual({ ok: true, pricing: { kind: "ASIAN_HANDICAP", breakdown: AH_BREAKDOWN, decimalOdds: "2.1" } });
  });

  it("accepts a breakdown whose sum is within 1e-9 of one, including exponent notation", () => {
    for (const breakdown of [{ ...AH_BREAKDOWN, LOSS: "0.3000000005" }, { ...AH_BREAKDOWN, PUSH: "5e-10" }]) {
      expect(evaluateJournalAdmission(ahFacts({ ahBreakdown: breakdown }), NOW)).toMatchObject({ ok: true, pricing: { kind: "ASIAN_HANDICAP" } });
    }
  });

  it.each([
    ["a sum of 0.9999", { ...AH_BREAKDOWN, LOSS: "0.2999" }],
    ["a sum above the tolerance", { ...AH_BREAKDOWN, LOSS: "0.300000002" }],
    ["a missing key", { WIN: "0.4", HALF_WIN: "0.2", HALF_LOSS: "0.1", LOSS: "0.3" }],
    ["an extra key", { ...AH_BREAKDOWN, VOID: "0" }],
    ["a negative value", { ...AH_BREAKDOWN, PUSH: "-0.1", LOSS: "0.4" }],
    ["a value above one", { WIN: "1.5", HALF_WIN: "0", PUSH: "0", HALF_LOSS: "0", LOSS: "0" }],
    ["a number instead of a string", { ...AH_BREAKDOWN, PUSH: 0 }],
    ["a non-finite value", { ...AH_BREAKDOWN, PUSH: "NaN" }],
    ["an array", ["0.4", "0.2", "0", "0.1", "0.3"]],
    ["nothing", null],
  ])("refuses an Asian handicap breakdown with %s", (_label, ahBreakdown) => {
    expect(evaluateJournalAdmission(ahFacts({ ahBreakdown }), NOW)).toEqual({ ok: false, code: "RECEIPT_DATA_UNAVAILABLE" });
  });

  it.each([
    ["odds of one", { decimalOdds: "1" }],
    ["odds below one", { decimalOdds: "0.9" }],
    ["missing odds", { decimalOdds: null }],
    ["unreadable odds", { decimalOdds: "Infinity" }],
    ["hexadecimal odds", { decimalOdds: "0x10" }],
  ])("refuses %s for both pricing kinds", (_label, overrides) => {
    for (const build of [facts, ahFacts]) expect(evaluateJournalAdmission(build(overrides), NOW)).toEqual({ ok: false, code: "RECEIPT_DATA_UNAVAILABLE" });
  });

  it.each([
    ["a missing probability", { modelProbability: null }],
    ["a probability above one", { modelProbability: "1.2" }],
    ["a negative probability", { modelProbability: "-0.1" }],
    ["an unreadable probability", { modelProbability: "abc" }],
    ["an unknown market", { market: "CORNERS" }],
  ])("refuses %s", (_label, overrides) => {
    expect(evaluateJournalAdmission(facts(overrides), NOW)).toEqual({ ok: false, code: "RECEIPT_DATA_UNAVAILABLE" });
  });

  it("is exported from the domain barrel", () => {
    expect(domain.evaluateJournalAdmission).toBe(evaluateJournalAdmission);
    expect(domain.evaluateJournalCorrection).toBe(evaluateJournalCorrection);
  });
});

function target(overrides: Partial<JournalCorrectionTarget> = {}): JournalCorrectionTarget {
  return { tradeId: "paper_1", valueReceiptId: "value_1", action: "RECORD", stakeMode: "FLAT", kellyFraction: null, superseded: false, kickoffAt: KICKOFF, recordedKickoffAt: null, fixtureSettled: false, ...overrides };
}

function cancel(overrides: Partial<JournalCommand> = {}): JournalCommand {
  return { action: "CANCEL", valueReceiptId: "value_1", stakeMode: "FLAT", kellyFraction: null, supersedesPaperTradeId: "paper_1", reasonCode: "INPUT_ERROR", ...overrides };
}

function replace(overrides: Partial<JournalCommand> = {}): JournalCommand {
  return cancel({ action: "RECORD", stakeMode: "KELLY", kellyFraction: "QUARTER", reasonCode: "CHANGED_MIND", ...overrides });
}

describe("journal correction rules (D-21)", () => {
  it("allows a cancel and a change of stake mode or Kelly fraction before kickoff", () => {
    expect(evaluateJournalCorrection(target(), cancel(), NOW)).toEqual({ ok: true });
    expect(evaluateJournalCorrection(target(), replace(), NOW)).toEqual({ ok: true });
    const kelly = target({ stakeMode: "KELLY", kellyFraction: "QUARTER" });
    expect(evaluateJournalCorrection(kelly, replace({ kellyFraction: "EIGHTH" }), NOW)).toEqual({ ok: true });
    expect(evaluateJournalCorrection(kelly, replace({ stakeMode: "FLAT", kellyFraction: null }), NOW)).toEqual({ ok: true });
    expect(evaluateJournalCorrection(kelly, cancel({ stakeMode: "KELLY" }), NOW)).toEqual({ ok: true });
  });

  it("refuses a missing target as TRADE_NOT_FOUND", () => {
    expect(evaluateJournalCorrection(null, cancel(), NOW)).toEqual({ ok: false, code: "TRADE_NOT_FOUND" });
  });

  it("refuses to correct a cancel record, even a superseded one", () => {
    expect(evaluateJournalCorrection(target({ action: "CANCEL", superseded: true }), cancel(), NOW)).toEqual({ ok: false, code: "TRADE_NOT_CORRECTABLE" });
  });

  it("refuses an already superseded target before any other check of the command", () => {
    expect(evaluateJournalCorrection(target({ superseded: true, kickoffAt: NOW, fixtureSettled: true }), replace({ valueReceiptId: "value_2" }), NOW)).toEqual({ ok: false, code: "TRADE_ALREADY_SUPERSEDED" });
  });

  it.each([
    ["another receipt", target(), cancel({ valueReceiptId: "value_2" })],
    ["a cancel with another stake mode", target(), cancel({ stakeMode: "KELLY" })],
    ["a flat replacement of a flat trade", target(), replace({ stakeMode: "FLAT", kellyFraction: null })],
    ["a replacement with the same Kelly fraction", target({ stakeMode: "KELLY", kellyFraction: "QUARTER" }), replace()],
  ])("refuses %s as TRADE_NOT_CORRECTABLE", (_label, correctionTarget, command) => {
    expect(evaluateJournalCorrection({ ...correctionTarget, kickoffAt: NOW }, command, NOW)).toEqual({ ok: false, code: "TRADE_NOT_CORRECTABLE" });
  });

  it("refuses both actions from the kickoff instant and after a result", () => {
    for (const command of [cancel(), replace()]) {
      expect(evaluateJournalCorrection(target({ fixtureSettled: true }), command, KICKOFF)).toEqual({ ok: false, code: "FIXTURE_STARTED" });
      expect(evaluateJournalCorrection(target({ fixtureSettled: true }), command, NOW)).toEqual({ ok: false, code: "FIXTURE_SETTLED" });
      expect(evaluateJournalCorrection(target(), command, new Date(KICKOFF.getTime() - 1))).toEqual({ ok: true });
      expect(evaluateJournalCorrection(target(), command, new Date("nonsense"))).toEqual({ ok: false, code: "FIXTURE_STARTED" });
    }
  });

  it("does not ask for a fixture status: a postponed fixture that has not started can still be cancelled", () => {
    expect(Object.keys(target())).not.toContain("fixtureStatus");
    expect(evaluateJournalCorrection(target({ kickoffAt: new Date("2027-03-01T18:00:00.000Z") }), cancel(), NOW)).toEqual({ ok: true });
  });
});

describe("journal frozen trade after a reschedule (D-21)", () => {
  const PASSED = new Date("2026-12-01T11:00:00.000Z");
  const MOVED = new Date("2026-12-09T18:00:00.000Z");

  it.each([
    ["the stored kickoff has passed although the current one is in the future", { kickoffAt: MOVED, recordedKickoffAt: PASSED }],
    ["the current kickoff has passed although the stored one is in the future", { kickoffAt: PASSED, recordedKickoffAt: MOVED }],
    ["now is exactly the stored instant", { kickoffAt: MOVED, recordedKickoffAt: NOW }],
    ["the stored instant is unreadable", { kickoffAt: MOVED, recordedKickoffAt: new Date("nonsense") }],
  ])("refuses both actions when %s", (_label, overrides) => {
    for (const command of [cancel(), replace()]) expect(evaluateJournalCorrection(target(overrides), command, NOW)).toEqual({ ok: false, code: "FIXTURE_STARTED" });
    expect(isJournalTradeFrozen(target(overrides), NOW)).toBe(true);
  });

  it.each([
    ["a row stored without a kickoff is judged by the current one", { recordedKickoffAt: null }],
    ["both instants are in the future", { kickoffAt: MOVED, recordedKickoffAt: KICKOFF }],
    ["now is one millisecond before the stored instant", { kickoffAt: MOVED, recordedKickoffAt: new Date(NOW.getTime() + 1) }],
  ])("stays open when %s", (_label, overrides) => {
    for (const command of [cancel(), replace()]) expect(evaluateJournalCorrection(target(overrides), command, NOW)).toEqual({ ok: true });
    expect(isJournalTradeFrozen(target(overrides), NOW)).toBe(false);
  });

  it("reports a frozen trade as started before it reports a result", () => {
    expect(evaluateJournalCorrection(target({ kickoffAt: MOVED, recordedKickoffAt: PASSED, fixtureSettled: true }), cancel(), NOW)).toEqual({ ok: false, code: "FIXTURE_STARTED" });
  });

  it("is exported from the domain barrel", () => {
    expect(typeof domain.isJournalTradeFrozen).toBe("function");
    expect(domain.isJournalTradeFrozen).toBe(isJournalTradeFrozen);
  });
});
