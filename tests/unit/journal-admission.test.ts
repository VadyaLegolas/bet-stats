import { describe, expect, it } from "vitest";

import * as domain from "../../packages/domain/src/index.js";
import {
  JOURNAL_VOIDING_FIXTURE_STATUSES, evaluateJournalAdmission, evaluateJournalCorrection, isJournalSlotReleasable, isJournalTradeFrozen,
  isJournalTradeVoidedBySchedule, journalKickoffReached, type JournalCorrectionTarget, type JournalReceiptFacts, type JournalScheduleSighting,
} from "../../packages/domain/src/journal/admission.js";
import { JOURNAL_REFUSAL_CODES, type JournalCommand } from "../../packages/domain/src/journal/contract.js";
import { JOURNAL_SCHEDULE_VOID_RULE } from "../../packages/domain/src/journal/policy.js";

const NOW = new Date("2026-12-01T12:00:00.000Z");
const KICKOFF = new Date("2026-12-02T18:00:00.000Z");

function facts(overrides: Partial<JournalReceiptFacts> = {}): JournalReceiptFacts {
  return {
    receiptId: "value_1", fixtureId: "fixture_1", homeTeam: "Home", awayTeam: "Away", competition: "League",
    outcome: "VALUE_CANDIDATE", forecastState: "ISSUED", forecastOrigin: "PRODUCTION", forecastKind: "PRE_MATCH", superseded: false,
    fixtureStatus: "SCHEDULED", kickoffAt: KICKOFF, forecastCutoff: new Date("2026-12-01T09:00:00.000Z"),
    oddsSubmittedAt: new Date("2026-12-01T10:00:00.000Z"), fixtureSettled: false,
    market: "ONE_X_TWO", selection: "HOME", decimalOdds: "2.4", modelProbability: "0.6", ahBreakdown: null, scheduleSightings: [],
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
  return { tradeId: "paper_1", valueReceiptId: "value_1", action: "RECORD", stakeMode: "FLAT", kellyFraction: null, superseded: false, kickoffAt: KICKOFF, recordedKickoffAt: null, scheduleSightings: [], fixtureSettled: false, fixtureStatus: "SCHEDULED", scoreability: null, resultKickoffAt: null, ...overrides };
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

  it("does not refuse by the fixture status: a postponed fixture that has not started can still be corrected", () => {
    for (const fixtureStatus of ["SCHEDULED", "POSTPONED", "CANCELLED", "FINISHED", "UNKNOWN"]) {
      const moved = target({ kickoffAt: new Date("2027-03-01T18:00:00.000Z"), fixtureStatus });
      for (const command of [cancel(), replace()]) expect(evaluateJournalCorrection(moved, command, NOW), fixtureStatus).toEqual({ ok: true });
    }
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

describe("journal schedule history (D-05, D-21)", () => {
  /** Reached at NOW; the current kickoff of every case is MOVED, a week after KICKOFF. */
  const PREVIOUS = new Date("2026-12-01T11:00:00.000Z");
  const MOVED = new Date("2026-12-09T18:00:00.000Z");
  const OTHER = new Date("2026-12-05T18:00:00.000Z");
  const UNREADABLE = new Date("nonsense");
  const LONG_AGO = new Date("2026-11-20T09:00:00.000Z");
  const EARLIER = new Date("2026-11-25T09:00:00.000Z");
  const AFTER_PREVIOUS = new Date("2026-12-01T11:30:00.000Z");

  const seen = (kickoffAt: Date, seenAt: Date): JournalScheduleSighting => ({ kickoffAt, seenAt });
  const reached = (scheduleSightings: readonly JournalScheduleSighting[], now: Date = NOW, kickoffAt: Date = MOVED) => journalKickoffReached({ kickoffAt, scheduleSightings }, now);

  it("without sightings counts the match as started only from the current kickoff", () => {
    expect(reached([], new Date(MOVED.getTime() - 1))).toBe(false);
    expect(reached([], MOVED)).toBe(true);
    expect(reached([], new Date("nonsense"))).toBe(true);
    expect(reached([], NOW, UNREADABLE)).toBe(true);
  });

  const closed: readonly (readonly [string, readonly JournalScheduleSighting[]])[] = [
    ["the previous time passed and the current schedule was seen only after it", [seen(PREVIOUS, LONG_AGO), seen(MOVED, AFTER_PREVIOUS)]],
    ["the previous time passed and the current schedule was never seen", [seen(PREVIOUS, LONG_AGO)]],
    ["the current schedule was seen long ago, then another time was announced, passed and was withdrawn", [seen(MOVED, LONG_AGO), seen(PREVIOUS, EARLIER)]],
    ["the current schedule of two postponements was announced after the first previous time", [seen(PREVIOUS, LONG_AGO), seen(OTHER, EARLIER), seen(MOVED, AFTER_PREVIOUS)]],
    ["the current schedule was seen exactly at the previous time", [seen(PREVIOUS, LONG_AGO), seen(MOVED, PREVIOUS)]],
    ["a sighted kickoff is unreadable", [seen(UNREADABLE, LONG_AGO), seen(MOVED, EARLIER)]],
    ["the instant of the current sighting is unreadable", [seen(PREVIOUS, LONG_AGO), seen(MOVED, UNREADABLE)]],
    ["two times share the latest instant before the previous one", [seen(PREVIOUS, LONG_AGO), seen(MOVED, EARLIER), seen(OTHER, EARLIER)]],
  ];

  it.each(closed)("closes the match when %s", (_label, sightings) => {
    expect(reached(sightings)).toBe(true);
    // The order of the sightings carries no meaning.
    expect(reached([...sightings].reverse())).toBe(true);
  });

  const open: readonly (readonly [string, readonly JournalScheduleSighting[]])[] = [
    ["the current schedule was the last one seen before the previous time", [seen(PREVIOUS, LONG_AGO), seen(MOVED, EARLIER)]],
    ["a later sighting after the previous time repeats the earlier knowledge", [seen(PREVIOUS, LONG_AGO), seen(MOVED, EARLIER), seen(MOVED, AFTER_PREVIOUS)]],
    ["every sighting sharing the latest instant carries the current time", [seen(PREVIOUS, LONG_AGO), seen(MOVED, EARLIER), seen(new Date(MOVED), new Date(EARLIER))]],
    ["an unreadable sighting instant stands beside a readable proof", [seen(PREVIOUS, LONG_AGO), seen(MOVED, EARLIER), seen(OTHER, UNREADABLE)]],
    ["the other time is still ahead", [seen(OTHER, LONG_AGO)]],
  ];

  it.each(open)("keeps the match open when %s", (_label, sightings) => {
    expect(reached(sightings)).toBe(false);
    expect(reached([...sightings].reverse())).toBe(false);
  });

  it("treats the previous instant itself as reached and one millisecond before it as open", () => {
    expect(reached([seen(PREVIOUS, LONG_AGO)], PREVIOUS)).toBe(true);
    expect(reached([seen(PREVIOUS, LONG_AGO)], new Date(PREVIOUS.getTime() - 1))).toBe(false);
  });

  it("refuses a new record as FIXTURE_STARTED in the place of the kickoff check", () => {
    const rescheduled = facts({ kickoffAt: MOVED, scheduleSightings: [seen(PREVIOUS, LONG_AGO)] });
    expect(evaluateJournalAdmission(rescheduled, NOW)).toEqual({ ok: false, code: "FIXTURE_STARTED" });
    expect(evaluateJournalAdmission({ ...rescheduled, fixtureStatus: "POSTPONED" }, NOW)).toEqual({ ok: false, code: "FIXTURE_NOT_SCHEDULED" });
    expect(evaluateJournalAdmission({ ...rescheduled, fixtureSettled: true }, NOW)).toEqual({ ok: false, code: "FIXTURE_STARTED" });
    expect(evaluateJournalAdmission(facts({ kickoffAt: MOVED, scheduleSightings: [seen(PREVIOUS, LONG_AGO), seen(MOVED, EARLIER)] }), NOW)).toMatchObject({ ok: true });
  });

  it("freezes a trade without a stored kickoff, or with one still ahead, by an unforgiven passed time", () => {
    for (const recordedKickoffAt of [null, MOVED]) {
      const rescheduled = target({ kickoffAt: MOVED, recordedKickoffAt, scheduleSightings: [seen(PREVIOUS, LONG_AGO)] });
      expect(isJournalTradeFrozen(rescheduled, NOW)).toBe(true);
      expect(evaluateJournalCorrection(rescheduled, cancel(), NOW)).toEqual({ ok: false, code: "FIXTURE_STARTED" });
    }
  });

  it("forgives nothing for the kickoff stored with the trade itself", () => {
    const announced = target({ kickoffAt: MOVED, recordedKickoffAt: PREVIOUS, scheduleSightings: [seen(PREVIOUS, LONG_AGO), seen(MOVED, EARLIER)] });
    expect(journalKickoffReached(announced, NOW)).toBe(false);
    expect(evaluateJournalCorrection(announced, cancel(), NOW)).toEqual({ ok: false, code: "FIXTURE_STARTED" });
  });

  it("is exported from the domain barrel", () => {
    expect(typeof domain.journalKickoffReached).toBe("function");
    expect(domain.journalKickoffReached).toBe(journalKickoffReached);
  });
});

/** The window of the schedule void rule, measured from the kickoff a trade was decided by. */
const WINDOW_MS = JOURNAL_SCHEDULE_VOID_RULE.windowHours * 3_600_000;
const DAY_MS = 86_400_000;
const after = (base: Date, milliseconds: number): Date => new Date(base.getTime() + milliseconds);
const DEADLINE = after(KICKOFF, WINDOW_MS);
const PAST_DEADLINE = after(DEADLINE, 1);
const LONG_PAST = after(DEADLINE, 30 * DAY_MS);

/** A trade decided by KICKOFF whose fixture still shows that time. */
const decided = (overrides: Partial<JournalCorrectionTarget> = {}) => target({ recordedKickoffAt: KICKOFF, ...overrides });
/** The match has a scoreable result that kicked off at `resultKickoffAt`. */
const played = (resultKickoffAt: Date): Partial<JournalCorrectionTarget> => ({ resultKickoffAt, fixtureSettled: true, scoreability: "SCOREABLE", fixtureStatus: "FINISHED" });
const voided = (trade: JournalCorrectionTarget, now: Date): boolean => isJournalTradeVoidedBySchedule(trade, now);

describe("journal schedule void (D-13 as amended)", () => {
  it("names its version, its window and the statuses that void a match without a result", () => {
    expect(JOURNAL_SCHEDULE_VOID_RULE).toEqual({ version: "schedule-void-v1", windowHours: 48 });
    expect(Object.isFrozen(JOURNAL_SCHEDULE_VOID_RULE)).toBe(true);
    expect(JOURNAL_VOIDING_FIXTURE_STATUSES).toEqual(["POSTPONED", "CANCELLED"]);
  });

  it.each(["POSTPONED", "CANCELLED"])("keeps a %s match without a result pending at the deadline and voids it a millisecond later", (fixtureStatus) => {
    const off = decided({ fixtureStatus });
    expect(voided(off, KICKOFF)).toBe(false);
    expect(voided(off, DEADLINE)).toBe(false);
    expect(voided(off, PAST_DEADLINE)).toBe(true);
  });

  it.each<[string, (kickoff: Date) => Partial<JournalCorrectionTarget>]>([
    ["the schedule", (kickoffAt) => ({ kickoffAt })],
    ["the result", played],
  ])("counts a kickoff on the deadline as played in time and one a millisecond later as not, as %s says", (_label, shows) => {
    for (const now of [PAST_DEADLINE, LONG_PAST]) expect(voided(decided(shows(DEADLINE)), now)).toBe(false);
    // Nothing is voided before the deadline, even a match already moved past it.
    for (const now of [KICKOFF, DEADLINE]) expect(voided(decided(shows(PAST_DEADLINE)), now)).toBe(false);
    expect(voided(decided(shows(PAST_DEADLINE)), PAST_DEADLINE)).toBe(true);
  });

  it.each(["SCHEDULED", "IN_PLAY", "PAUSED", "FINISHED"])("never voids a %s match without a result whose kickoff is inside the window", (fixtureStatus) => {
    for (const facts of [{}, { fixtureSettled: true }, { fixtureSettled: true, scoreability: "PENDING" }]) {
      expect(voided(decided({ fixtureStatus, kickoffAt: DEADLINE, ...facts }), LONG_PAST)).toBe(false);
    }
  });

  it("lets the time of the result decide over the status and the schedule", () => {
    const cancelledAndMoved = decided({ ...played(DEADLINE), fixtureStatus: "CANCELLED", kickoffAt: after(DEADLINE, DAY_MS) });
    expect(voided(cancelledAndMoved, LONG_PAST)).toBe(false);
    const playedLate = decided({ ...played(PAST_DEADLINE), kickoffAt: KICKOFF });
    expect(voided(playedLate, LONG_PAST)).toBe(true);
  });

  it("voids a postponed match with only a pending receipt and waits for a result that has no receipt yet", () => {
    expect(voided(decided({ fixtureStatus: "POSTPONED", fixtureSettled: true, scoreability: "PENDING" }), PAST_DEADLINE)).toBe(true);
    expect(voided(decided({ fixtureStatus: "POSTPONED", fixtureSettled: true, scoreability: null }), LONG_PAST)).toBe(false);
  });

  it("measures a trade stored without a kickoff from the current one", () => {
    const unkeyed = (overrides: Partial<JournalCorrectionTarget> = {}) => target({ recordedKickoffAt: null, ...overrides });
    // A move of the schedule moves the anchor with it, so by itself it voids nothing.
    const moved = unkeyed({ kickoffAt: after(KICKOFF, 30 * DAY_MS) });
    for (const now of [PAST_DEADLINE, after(moved.kickoffAt, WINDOW_MS + DAY_MS)]) expect(voided(moved, now)).toBe(false);
    for (const fixtureStatus of ["POSTPONED", "CANCELLED"]) {
      const off = unkeyed({ fixtureStatus, kickoffAt: moved.kickoffAt });
      expect(voided(off, after(moved.kickoffAt, WINDOW_MS)), fixtureStatus).toBe(false);
      expect(voided(off, after(moved.kickoffAt, WINDOW_MS + 1)), fixtureStatus).toBe(true);
    }
    expect(voided(unkeyed(played(DEADLINE)), LONG_PAST)).toBe(false);
    expect(voided(unkeyed(played(PAST_DEADLINE)), LONG_PAST)).toBe(true);
  });

  it("voids nothing it cannot read: the stored kickoff, the result kickoff or the clock", () => {
    const unreadable = new Date("nonsense");
    for (const fixtureStatus of ["SCHEDULED", "CANCELLED"]) {
      expect(voided(decided({ fixtureStatus, recordedKickoffAt: unreadable, kickoffAt: PAST_DEADLINE }), LONG_PAST)).toBe(false);
      expect(voided(decided({ fixtureStatus, recordedKickoffAt: unreadable, ...played(PAST_DEADLINE) }), LONG_PAST)).toBe(false);
    }
    expect(voided(decided(played(unreadable)), LONG_PAST)).toBe(false);
    expect(voided(decided({ fixtureStatus: "CANCELLED" }), unreadable)).toBe(false);
  });

  it("is exported from the domain barrel", () => {
    expect(domain.isJournalTradeVoidedBySchedule).toBe(isJournalTradeVoidedBySchedule);
    expect(domain.isJournalSlotReleasable).toBe(isJournalSlotReleasable);
    expect(domain.JOURNAL_VOIDING_FIXTURE_STATUSES).toBe(JOURNAL_VOIDING_FIXTURE_STATUSES);
    expect(domain.JOURNAL_SCHEDULE_VOID_RULE).toBe(JOURNAL_SCHEDULE_VOID_RULE);
  });
});

describe("journal slot release of a schedule-voided record (D-21 exception)", () => {
  const MOVED = after(DEADLINE, 7 * DAY_MS);
  /** The previous time passed and the move was never announced, so the schedule history freezes the record as well. */
  const released = decided({ kickoffAt: MOVED, scheduleSightings: [{ kickoffAt: KICKOFF, seenAt: after(KICKOFF, -DAY_MS) }] });
  const started = { ok: false, code: "FIXTURE_STARTED" };

  it("allows the cancel of a releasable record and still refuses its replacement", () => {
    for (const now of [PAST_DEADLINE, after(MOVED, -1)]) {
      expect(isJournalSlotReleasable(released, now)).toBe(true);
      expect(isJournalTradeFrozen(released, now)).toBe(true);
      expect(evaluateJournalCorrection(released, cancel(), now)).toEqual({ ok: true });
      expect(evaluateJournalCorrection(released, replace(), now)).toEqual(started);
    }
  });

  it.each<[string, JournalCorrectionTarget, Date]>([
    ["the stored kickoff has passed but the window has not", released, DEADLINE],
    ["the current kickoff is reached", released, MOVED],
    ["the current kickoff has passed", released, after(MOVED, DAY_MS)],
    ["a postponed fixture keeps its passed kickoff", decided({ fixtureStatus: "POSTPONED" }), PAST_DEADLINE],
    ["the fixture has a result", decided({ kickoffAt: MOVED, fixtureSettled: true, scoreability: "PENDING", fixtureStatus: "POSTPONED" }), PAST_DEADLINE],
    ["the match was played late and a later time is shown", decided({ ...played(PAST_DEADLINE), kickoffAt: MOVED }), after(PAST_DEADLINE, 1)],
    ["the stored kickoff is unreadable", decided({ recordedKickoffAt: new Date("nonsense"), kickoffAt: MOVED }), PAST_DEADLINE],
    ["the clock is unreadable", released, new Date("nonsense")],
  ])("refuses both actions when %s", (_label, record, now) => {
    expect(isJournalSlotReleasable(record, now)).toBe(false);
    for (const command of [cancel(), replace()]) expect(evaluateJournalCorrection(record, command, now)).toEqual(started);
  });

  it("changes no other refusal and no refusal order", () => {
    expect(evaluateJournalCorrection({ ...released, action: "CANCEL" }, cancel(), PAST_DEADLINE)).toEqual({ ok: false, code: "TRADE_NOT_CORRECTABLE" });
    expect(evaluateJournalCorrection({ ...released, superseded: true }, cancel(), PAST_DEADLINE)).toEqual({ ok: false, code: "TRADE_ALREADY_SUPERSEDED" });
    for (const command of [cancel({ stakeMode: "KELLY" }), cancel({ valueReceiptId: "value_2" })]) {
      expect(evaluateJournalCorrection(released, command, PAST_DEADLINE)).toEqual({ ok: false, code: "TRADE_NOT_CORRECTABLE" });
    }
  });
});
