import { describe, expect, it } from "vitest";

import * as domain from "../../packages/domain/src/index.js";
import { JOURNAL_SCHEDULE_VOID_RULE } from "../../packages/domain/src/journal/policy.js";
import { buildJournalChains, buildJournalSeries, journalStateOf, realizedBankrollUnits, type JournalTradeFact } from "../../packages/domain/src/journal/statistics.js";

const KICKOFF = new Date("2026-12-02T18:00:00.000Z");
const RECORDED = new Date("2026-12-01T10:00:00.000Z");
const BEFORE_KICKOFF = new Date("2026-12-01T12:00:00.000Z");

const hours = (base: Date, count: number) => new Date(base.getTime() + count * 3_600_000);

function trade(tradeId: string, overrides: Partial<JournalTradeFact> = {}): JournalTradeFact {
  return {
    tradeId, receiptId: `value_${tradeId}`, action: "RECORD", stakeMode: "FLAT", kellyFraction: null, supersedesPaperTradeId: null, correctionReason: null,
    stakeUnits: "1", kellyOptimalFraction: null, bankrollBasisUnits: null, policyVersion: "journal-policy-v1", kellyVersion: null, recordedAt: RECORDED,
    fixtureId: `fixture_${tradeId}`, homeTeam: "Home", awayTeam: "Away", competition: "League", kickoffAt: KICKOFF, recordedKickoffAt: null, scheduleSightings: [], fixtureStatus: "SCHEDULED", fixtureSettled: false, resultKickoffAt: null,
    market: "ONE_X_TWO", selection: "HOME", decimalOdds: "2.4", modelProbability: "0.6", scoreability: null, settlement: null,
    ...overrides,
  };
}

function settled(tradeId: string, result: string, profitUnits: string, overrides: Partial<JournalTradeFact> = {}, policyVersion = "flat-one-unit-v1"): JournalTradeFact {
  return trade(tradeId, { fixtureStatus: "FINISHED", fixtureSettled: true, scoreability: "SCOREABLE", settlement: { result, profitUnits, policyVersion }, ...overrides });
}

function cancelOf(target: JournalTradeFact, tradeId: string, overrides: Partial<JournalTradeFact> = {}): JournalTradeFact {
  return {
    ...target, tradeId, action: "CANCEL", supersedesPaperTradeId: target.tradeId, correctionReason: "INPUT_ERROR", stakeUnits: null, kellyFraction: null,
    kellyOptimalFraction: null, bankrollBasisUnits: null, kellyVersion: null, recordedAt: hours(target.recordedAt, 1), ...overrides,
  };
}

/** A run of settled flat trades whose kickoff order is the array order. */
function run(entries: readonly (readonly [stake: string, profit: string])[], overrides: Partial<JournalTradeFact> = {}): JournalTradeFact[] {
  return entries.map(([stakeUnits, profit], index) => settled(`run_${String(index).padStart(3, "0")}`, profit.startsWith("-") ? "LOSS" : "WIN", profit, { stakeUnits, kickoffAt: hours(KICKOFF, index), ...overrides }));
}

const statuses = (facts: readonly JournalTradeFact[]) => Object.fromEntries(buildJournalChains(facts, BEFORE_KICKOFF).flatMap((chain) => chain.rows).map((row) => [row.tradeId, row.status]));

describe("journal row status (D-13, D-22)", () => {
  it.each([
    ["no head settlement receipt", trade("a"), "PENDING"],
    ["a PENDING head receipt", trade("a", { scoreability: "PENDING" }), "PENDING"],
    ["a NON_SCORED head receipt without a value", trade("a", { scoreability: "NON_SCORED" }), "VOIDED"],
    ["a NON_SCORED head receipt beside a stale value", settled("a", "WIN", "1.4", { scoreability: "NON_SCORED" }), "VOIDED"],
    ["a SCOREABLE head receipt without its value", trade("a", { scoreability: "SCOREABLE" }), "PENDING"],
    ["a VOID result", settled("a", "VOID", "0"), "VOIDED"],
    ["a settled result", settled("a", "WIN", "1.4"), "SETTLED"],
  ] as const)("reads %s", (_label, fact, status) => {
    expect(statuses([fact])).toEqual({ a: status });
  });

  it("marks a cancelled record with the reason of the cancel record", () => {
    const original = trade("a");
    const [chain] = buildJournalChains([cancelOf(original, "b", { correctionReason: "WRONG_RECEIPT" }), original], BEFORE_KICKOFF);
    expect(chain!.rows.map((row) => [row.tradeId, row.status, row.correctionReason, row.cancellationReason])).toEqual([
      ["a", "CANCELLED", null, "WRONG_RECEIPT"],
      ["b", "CANCEL_RECORD", "WRONG_RECEIPT", null],
    ]);
  });

  it("marks a record superseded by a record as replaced, whatever its settlement says", () => {
    const original = settled("a", "WIN", "1.4");
    const replacement = trade("b", { supersedesPaperTradeId: "a", correctionReason: "CHANGED_MIND", stakeMode: "KELLY", kellyFraction: "QUARTER" });
    expect(statuses([original, replacement])).toEqual({ a: "REPLACED", b: "PENDING" });
  });
});

describe("journal series curves and drawdown (D-16)", () => {
  it("takes the maximum drawdown in units and in percent as two independent maxima", () => {
    // Bankroll 100, 110, 99, 200, 185.
    const series = buildJournalSeries(run([["10", "1"], ["11", "-1"], ["101", "1"], ["15", "-1"]]), "FLAT", BEFORE_KICKOFF);
    expect(series.state).toBe("AVAILABLE");
    expect(series.points.map((point) => point.bankrollUnits)).toEqual(["100.0000", "110.0000", "99.0000", "200.0000", "185.0000"]);
    expect(series.points.map((point) => point.drawdownUnits)).toEqual(["0.0000", "0.0000", "11.0000", "0.0000", "15.0000"]);
    expect(series.points.map((point) => point.unitResult)).toEqual(["0.0000", "1.0000", "0.0000", "1.0000", "0.0000"]);
    expect(series.drawdown).toEqual({ maxUnits: "15.0000", maxPercent: "10.00", currentUnits: "15.0000", currentPercent: "7.50" });
    expect(series.bankrollRange).toEqual({ min: "99.0000", max: "200.0000" });
    expect(series.unitRange).toEqual({ min: "0.0000", max: "1.0000" });
    expect(series.realizedBankrollUnits).toBe("185.0000");
  });

  it("starts at the policy bankroll with a point that belongs to no fixture", () => {
    const series = buildJournalSeries([settled("a", "WIN", "1.4", { stakeUnits: "10" })], "FLAT", BEFORE_KICKOFF);
    expect(series.startingBankrollUnits).toBe("100.0000");
    expect(series.points).toEqual([
      { index: 0, fixtureId: null, homeTeam: null, awayTeam: null, kickoffAt: null, bankrollUnits: "100.0000", unitResult: "0.0000", drawdownUnits: "0.0000" },
      { index: 1, fixtureId: "fixture_a", homeTeam: "Home", awayTeam: "Away", kickoffAt: KICKOFF.toISOString(), bankrollUnits: "114.0000", unitResult: "1.4000", drawdownUnits: "0.0000" },
    ]);
    // The ranges include the starting point, and the unit curve ignores the stake.
    expect(series.bankrollRange).toEqual({ min: "100.0000", max: "114.0000" });
    expect(series.unitRange).toEqual({ min: "0.0000", max: "1.4000" });
  });

  it("lets the bankroll fall below zero and the drawdown percent exceed one hundred", () => {
    const series = buildJournalSeries(run([["150", "-1"]]), "FLAT", BEFORE_KICKOFF);
    expect(series.realizedBankrollUnits).toBe("-50.0000");
    expect(series.drawdown).toEqual({ maxUnits: "150.0000", maxPercent: "150.00", currentUnits: "150.0000", currentPercent: "150.00" });
    expect(series.bankrollRange).toEqual({ min: "-50.0000", max: "100.0000" });
    expect(series.unitRange).toEqual({ min: "-1.0000", max: "0.0000" });
  });

  it("orders the points by kickoff, then record time, then id", () => {
    const facts = [
      settled("d", "WIN", "4", { fixtureId: "late", kickoffAt: hours(KICKOFF, 1), recordedAt: hours(RECORDED, -5) }),
      settled("c", "WIN", "3", { fixtureId: "second_record", recordedAt: hours(RECORDED, 1) }),
      settled("b", "WIN", "2", { fixtureId: "second_id" }),
      settled("a", "WIN", "1", { fixtureId: "first_id" }),
    ];
    for (const input of [facts, [...facts].reverse()]) {
      expect(buildJournalSeries(input, "FLAT", BEFORE_KICKOFF).points.map((point) => point.fixtureId)).toEqual([null, "first_id", "second_id", "second_record", "late"]);
    }
  });
});

describe("journal series denominators and sample gate (D-14, D-15, D-17)", () => {
  const wins = (count: number): [string, string][] => Array.from({ length: count }, () => ["1", "1.4"]);
  const losses = (count: number): [string, string][] => Array.from({ length: count }, () => ["1", "-1"]);

  it("shows no yield and no ROI for 29 settled trades", () => {
    const series = buildJournalSeries(run([...wins(20), ...losses(9)]), "FLAT", BEFORE_KICKOFF);
    expect(series.belowSampleGate).toBe(true);
    expect(series.policySplits[0]).toEqual({ policyVersion: "flat-one-unit-v1", settledCount: 29, pushCount: 0, halfCount: 0, stakedUnits: "29.0000", resultUnits: "19.0000", gateReached: false, yieldPercent: null, roiPercent: null });
    // Curves and drawdown are shown as facts below the gate too.
    expect(series.points).toHaveLength(30);
    expect(series.drawdown).not.toBeNull();
  });

  it("shows yield on stakes and ROI on the starting bankroll from 30 settled trades", () => {
    const series = buildJournalSeries(run([...wins(20), ...losses(10)]), "FLAT", BEFORE_KICKOFF);
    expect(series.belowSampleGate).toBe(false);
    expect(series.policySplits[0]).toMatchObject({ settledCount: 30, stakedUnits: "30.0000", resultUnits: "18.0000", gateReached: true, yieldPercent: "60.00", roiPercent: "18.00" });
  });

  it("separates yield from ROI when stakes differ from one unit and rounds both to two places", () => {
    const series = buildJournalSeries(run(Array.from({ length: 30 }, (_, index): [string, string] => ["3", index < 14 ? "1" : "-1"])), "FLAT", BEFORE_KICKOFF);
    expect(series.policySplits[0]).toMatchObject({ stakedUnits: "90.0000", resultUnits: "-6.0000", yieldPercent: "-6.67", roiPercent: "-6.00" });
  });

  it("applies the gate to each settlement policy on its own and gives no total across them", () => {
    const facts = [...run([...wins(20), ...losses(9)]), settled("v2", "WIN", "0.9", { kickoffAt: hours(KICKOFF, 99) }, "flat-one-unit-v2")];
    const series = buildJournalSeries(facts, "FLAT", BEFORE_KICKOFF);
    expect(series.counts.settled).toBe(30);
    expect(series.belowSampleGate).toBe(false);
    expect(series.policySplits.map((split) => [split.policyVersion, split.settledCount, split.gateReached, split.yieldPercent, split.roiPercent])).toEqual([
      ["flat-one-unit-v1", 29, false, null, null],
      ["flat-one-unit-v2", 1, false, null, null],
    ]);
    expect(Object.keys(series).sort()).toEqual(["belowSampleGate", "bankrollRange", "counts", "drawdown", "pendingStakeUnits", "points", "policySplits", "realizedBankrollUnits", "stakeMode", "startingBankrollUnits", "state", "unitRange"].sort());
    // The curve covers every settled trade of the series, both policies.
    expect(series.points).toHaveLength(31);
  });

  it("gives no yield for a gated split whose stakes sum to zero", () => {
    const series = buildJournalSeries(run(Array.from({ length: 30 }, (): [string, string] => ["0", "1"])), "FLAT", BEFORE_KICKOFF);
    expect(series.policySplits[0]).toMatchObject({ gateReached: true, stakedUnits: "0.0000", yieldPercent: null, roiPercent: "0.00" });
  });

  it("counts a push in the denominator with a zero result, and counts half results", () => {
    const push = buildJournalSeries([settled("a", "PUSH", "0", {}, "flat-one-unit-v2")], "FLAT", BEFORE_KICKOFF);
    expect(push.policySplits[1]).toMatchObject({ settledCount: 1, pushCount: 1, halfCount: 0, stakedUnits: "1.0000", resultUnits: "0.0000" });
    const halves = buildJournalSeries([
      settled("a", "HALF_WIN", "0.45", {}, "flat-one-unit-v2"),
      settled("b", "HALF_LOSS", "-0.5", {}, "flat-one-unit-v2"),
    ], "FLAT", BEFORE_KICKOFF);
    expect(halves.policySplits[1]).toMatchObject({ settledCount: 2, pushCount: 0, halfCount: 2, stakedUnits: "2.0000", resultUnits: "-0.0500" });
  });

  it("always returns both policy splits in order, empty ones with zeros", () => {
    const empty = { settledCount: 0, pushCount: 0, halfCount: 0, stakedUnits: "0.0000", resultUnits: "0.0000", gateReached: false, yieldPercent: null, roiPercent: null };
    for (const facts of [[], [trade("a")]]) {
      expect(buildJournalSeries(facts, "FLAT", BEFORE_KICKOFF).policySplits).toEqual([{ policyVersion: "flat-one-unit-v1", ...empty }, { policyVersion: "flat-one-unit-v2", ...empty }]);
    }
  });

  it("keeps pending, voided and cancelled trades out of curves and denominators but always counts them", () => {
    const cancelled = settled("c", "WIN", "5", { stakeUnits: "9" });
    const series = buildJournalSeries([
      settled("a", "WIN", "1.4"),
      trade("p", { stakeUnits: "2.5" }),
      trade("q", { stakeUnits: "1.25", scoreability: "PENDING" }),
      trade("v", { stakeUnits: "7", scoreability: "NON_SCORED" }),
      cancelled,
      cancelOf(cancelled, "x"),
    ], "FLAT", BEFORE_KICKOFF);
    expect(series.counts).toEqual({ settled: 1, pending: 2, voided: 1, cancelled: 1 });
    expect(series.pendingStakeUnits).toBe("3.7500");
    expect(series.points).toHaveLength(2);
    expect(series.realizedBankrollUnits).toBe("101.4000");
    expect(series.policySplits[0]).toMatchObject({ settledCount: 1, stakedUnits: "1.0000", resultUnits: "1.4000" });
  });

  it("never prints a negative zero", () => {
    const facts = [settled("a", "LOSS", "-0.1", { stakeUnits: "0.0001" })];
    const series = buildJournalSeries(facts, "FLAT", BEFORE_KICKOFF);
    expect(series.policySplits[0]!.resultUnits).toBe("0.0000");
    expect(buildJournalChains(facts, BEFORE_KICKOFF)[0]!.rows[0]!.resultUnits).toBe("0.0000");
    expect(JSON.stringify(series)).not.toMatch(/"-0(\.0+)?"/);
    const tiny = buildJournalSeries([settled("b", "LOSS", "-0.00001")], "FLAT", BEFORE_KICKOFF);
    expect(tiny.unitRange).toEqual({ min: "0.0000", max: "0.0000" });
    expect(tiny.points[1]!.unitResult).toBe("0.0000");
  });
});

describe("journal series independence and states (D-10, D-19)", () => {
  const flat = settled("flat", "LOSS", "-1");
  const kelly = settled("kelly", "WIN", "1.4", { stakeMode: "KELLY", kellyFraction: "QUARTER", stakeUnits: "7.8571" });
  const open = trade("open", { stakeMode: "KELLY", kellyFraction: "QUARTER", stakeUnits: "50" });
  const voided = settled("voided", "VOID", "0", { stakeMode: "KELLY", kellyFraction: "QUARTER", stakeUnits: "50" });

  it("keeps the flat and the Kelly series independent", () => {
    const facts = [flat, kelly, open, voided];
    expect(buildJournalSeries(facts, "FLAT", BEFORE_KICKOFF)).toMatchObject({ stakeMode: "FLAT", realizedBankrollUnits: "99.0000", pendingStakeUnits: "0.0000", counts: { settled: 1, pending: 0, voided: 0, cancelled: 0 } });
    expect(buildJournalSeries(facts, "KELLY", BEFORE_KICKOFF)).toMatchObject({ stakeMode: "KELLY", realizedBankrollUnits: "110.9999", pendingStakeUnits: "50.0000", counts: { settled: 1, pending: 1, voided: 1, cancelled: 0 } });
  });

  it("gives the exact Kelly bankroll basis from active settled trades of that series only", () => {
    const replaced = settled("replaced", "WIN", "10", { stakeMode: "KELLY", kellyFraction: "QUARTER", stakeUnits: "3" });
    const replacement = trade("replacement", { stakeMode: "KELLY", kellyFraction: "EIGHTH", supersedesPaperTradeId: "replaced", correctionReason: "CHANGED_MIND" });
    expect(realizedBankrollUnits([flat, kelly, open, voided, replaced, replacement], "KELLY", BEFORE_KICKOFF)).toBe("110.99994");
    expect(realizedBankrollUnits([flat, kelly], "FLAT", BEFORE_KICKOFF)).toBe("99");
    expect(realizedBankrollUnits([], "KELLY", BEFORE_KICKOFF)).toBe("100");
    expect(realizedBankrollUnits([settled("lost", "LOSS", "-1", { stakeUnits: "100" })], "FLAT", BEFORE_KICKOFF)).toBe("0");
  });

  it("reports NO_TRADES for an empty series and for one holding only a replaced row", () => {
    const original = trade("a");
    const replacement = trade("b", { stakeMode: "KELLY", kellyFraction: "QUARTER", supersedesPaperTradeId: "a", correctionReason: "CHANGED_MIND" });
    for (const facts of [[], [original, replacement]]) {
      expect(buildJournalSeries(facts, "FLAT", BEFORE_KICKOFF)).toEqual({
        stakeMode: "FLAT", state: "NO_TRADES", counts: { settled: 0, pending: 0, voided: 0, cancelled: 0 }, pendingStakeUnits: "0.0000",
        startingBankrollUnits: "100.0000", realizedBankrollUnits: "100.0000", belowSampleGate: true, drawdown: null, points: [], bankrollRange: null, unitRange: null,
        policySplits: expect.any(Array),
      });
    }
  });

  it("reports NOTHING_SETTLED when rows exist but none has a result", () => {
    const cancelled = trade("c");
    for (const facts of [[trade("p")], [trade("v", { scoreability: "NON_SCORED" })], [cancelled, cancelOf(cancelled, "x")]]) {
      expect(buildJournalSeries(facts, "FLAT", BEFORE_KICKOFF)).toMatchObject({ state: "NOTHING_SETTLED", drawdown: null, points: [], bankrollRange: null, unitRange: null });
    }
  });

  it("derives the journal state from the rows and the series", () => {
    const stateOf = (facts: readonly JournalTradeFact[]) => journalStateOf(facts, [buildJournalSeries(facts, "FLAT", BEFORE_KICKOFF), buildJournalSeries(facts, "KELLY", BEFORE_KICKOFF)]);
    expect(stateOf([])).toBe("EMPTY");
    expect(stateOf([trade("a")])).toBe("NOTHING_SETTLED");
    expect(stateOf([trade("a"), kelly])).toBe("AVAILABLE");
  });
});

describe("journal facts that cannot be read", () => {
  it.each([
    ["UNKNOWN_SETTLEMENT_POLICY", settled("a", "WIN", "1", {}, "flat-one-unit-v3")],
    ["UNKNOWN_SETTLEMENT_RESULT", settled("a", "DEAD_HEAT", "1")],
    ["UNKNOWN_SCOREABILITY", trade("a", { scoreability: "MAYBE" })],
    ["INVALID_JOURNAL_AMOUNT", settled("a", "WIN", "NaN")],
    ["INVALID_JOURNAL_AMOUNT", settled("a", "WIN", "1", { stakeUnits: null })],
    ["INVALID_JOURNAL_AMOUNT", trade("a", { stakeUnits: "Infinity" })],
  ])("fails with %s instead of leaving the trade out", (code, fact) => {
    const expected = expect.objectContaining({ code });
    expect(() => buildJournalSeries([fact], "FLAT", BEFORE_KICKOFF)).toThrow(expected);
    expect(() => buildJournalChains([fact], BEFORE_KICKOFF)).toThrow(expected);
    expect(() => realizedBankrollUnits([fact], "FLAT", BEFORE_KICKOFF)).toThrow(expected);
  });

  it("fails on a chain it cannot show in full", () => {
    const original = trade("a");
    const forked = [original, cancelOf(original, "b"), cancelOf(original, "c")];
    const loop = [trade("a", { supersedesPaperTradeId: "b" }), trade("b", { supersedesPaperTradeId: "a" })];
    for (const facts of [forked, loop]) expect(() => buildJournalChains(facts, BEFORE_KICKOFF)).toThrow(expect.objectContaining({ code: "JOURNAL_CHAIN_BROKEN" }));
  });
});

describe("journal chains (D-21, D-22)", () => {
  const first = trade("a", { fixtureId: "fixture_x", stakeUnits: "1" });
  const second = trade("b", { fixtureId: "fixture_x", receiptId: first.receiptId, stakeMode: "KELLY", kellyFraction: "QUARTER", stakeUnits: "7.85", kellyOptimalFraction: "0.314285714285714286", bankrollBasisUnits: "100", kellyVersion: "kelly-v1", supersedesPaperTradeId: "a", correctionReason: "CHANGED_MIND", recordedAt: hours(RECORDED, 3) });
  const third = cancelOf(second, "c");
  const other = trade("z", { recordedAt: hours(RECORDED, 2) });

  it("keeps the whole chain under its first record, oldest row first, newest chain first", () => {
    const chains = buildJournalChains([third, other, first, second], BEFORE_KICKOFF);
    expect(chains.map((chain) => chain.chainId)).toEqual(["a", "z"]);
    expect(chains[0]!.rows.map((row) => [row.tradeId, row.status])).toEqual([["a", "REPLACED"], ["b", "CANCELLED"], ["c", "CANCEL_RECORD"]]);
    expect(chains[0]).toMatchObject({ fixtureId: "fixture_x", homeTeam: "Home", awayTeam: "Away", competition: "League", kickoffAt: KICKOFF.toISOString(), fixtureStatus: "SCHEDULED", market: "ONE_X_TWO", selection: "HOME" });
  });

  it("orders chains of one instant by the id of their latest row", () => {
    expect(buildJournalChains([trade("a"), trade("c"), trade("b")], BEFORE_KICKOFF).map((chain) => chain.chainId)).toEqual(["c", "b", "a"]);
  });

  it("shows stored facts, with the stake to four places and nothing but the reason on a cancel record", () => {
    const [chain] = buildJournalChains([first, second, third], BEFORE_KICKOFF);
    expect(chain!.rows[1]).toEqual({
      tradeId: "b", receiptId: "value_a", action: "RECORD", status: "CANCELLED", voidReason: null, releasable: false, stakeMode: "KELLY", kellyFraction: "QUARTER", correctionReason: "CHANGED_MIND", cancellationReason: "INPUT_ERROR",
      stakeUnits: "7.8500", decimalOdds: "2.4", modelProbability: "0.6", outcome: null, resultUnits: null, settlementPolicyVersion: null,
      kellyOptimalFraction: "0.314285714285714286", bankrollBasisUnits: "100", policyVersion: "journal-policy-v1", kellyVersion: "kelly-v1",
      recordedAt: hours(RECORDED, 3).toISOString(), correctable: false, correctionPreviews: null,
    });
    expect(chain!.rows[2]).toMatchObject({ action: "CANCEL", status: "CANCEL_RECORD", stakeMode: "KELLY", stakeUnits: null, decimalOdds: "", modelProbability: "", outcome: null, resultUnits: null, correctionReason: "INPUT_ERROR", correctable: false });
  });

  it("carries the outcome, the result and the settlement policy on settled rows only", () => {
    const win = settled("w", "HALF_WIN", "0.7", { stakeUnits: "2.5" }, "flat-one-unit-v2");
    const nonScored = settled("n", "WIN", "1.4", { scoreability: "NON_SCORED" });
    const rows = Object.fromEntries(buildJournalChains([win, nonScored], BEFORE_KICKOFF).map((chain) => [chain.chainId, chain.rows[0]!]));
    expect(rows.w).toMatchObject({ outcome: "HALF_WIN", resultUnits: "1.7500", settlementPolicyVersion: "flat-one-unit-v2" });
    expect(rows.n).toMatchObject({ outcome: null, resultUnits: null, settlementPolicyVersion: null });
  });

  it("allows a correction only for an active record before kickoff and without a result", () => {
    const correctable = (facts: readonly JournalTradeFact[], now: Date) => buildJournalChains(facts, now).flatMap((chain) => chain.rows).filter((row) => row.correctable).map((row) => row.tradeId);
    expect(correctable([first, second], BEFORE_KICKOFF)).toEqual(["b"]);
    expect(correctable([first, second, third], BEFORE_KICKOFF)).toEqual([]);
    expect(correctable([first], new Date(KICKOFF.getTime() - 1))).toEqual(["a"]);
    expect(correctable([first], KICKOFF)).toEqual([]);
    expect(correctable([trade("a", { fixtureSettled: true })], BEFORE_KICKOFF)).toEqual([]);
    expect(correctable([trade("a", { fixtureStatus: "POSTPONED" })], BEFORE_KICKOFF)).toEqual(["a"]);
  });

  it("offers no correction once the stored or the current kickoff is reached, or the stored one is unreadable", () => {
    const correctable = (overrides: Partial<JournalTradeFact>) => buildJournalChains([trade("a", overrides)], BEFORE_KICKOFF)[0]!.rows[0]!.correctable;
    const passed = hours(BEFORE_KICKOFF, -1);
    const moved = hours(KICKOFF, 168);
    expect(correctable({ kickoffAt: moved, recordedKickoffAt: passed })).toBe(false);
    expect(correctable({ kickoffAt: passed, recordedKickoffAt: moved })).toBe(false);
    expect(correctable({ kickoffAt: moved, recordedKickoffAt: BEFORE_KICKOFF })).toBe(false);
    expect(correctable({ kickoffAt: moved, recordedKickoffAt: new Date("nonsense") })).toBe(false);
    expect(correctable({ kickoffAt: moved, recordedKickoffAt: new Date(BEFORE_KICKOFF.getTime() + 1) })).toBe(true);
    expect(correctable({ kickoffAt: moved, recordedKickoffAt: KICKOFF })).toBe(true);
    expect(correctable({ recordedKickoffAt: null })).toBe(true);
  });

  it("offers no correction after a passed kickoff of the schedule history, unless the move was seen before it", () => {
    const correctable = (overrides: Partial<JournalTradeFact>) => buildJournalChains([trade("a", overrides)], BEFORE_KICKOFF)[0]!.rows[0]!.correctable;
    const passed = hours(BEFORE_KICKOFF, -1);
    const previous = { kickoffAt: passed, seenAt: hours(BEFORE_KICKOFF, -48) };
    expect(correctable({ scheduleSightings: [previous] })).toBe(false);
    expect(correctable({ scheduleSightings: [previous, { kickoffAt: KICKOFF, seenAt: hours(BEFORE_KICKOFF, -24) }] })).toBe(true);
  });

  it("returns nothing for an empty journal and is exported from the domain barrel", () => {
    expect(buildJournalChains([], BEFORE_KICKOFF)).toEqual([]);
    expect([domain.buildJournalSeries, domain.buildJournalChains, domain.realizedBankrollUnits, domain.journalStateOf]).toEqual([buildJournalSeries, buildJournalChains, realizedBankrollUnits, journalStateOf]);
  });
});

describe("journal schedule void in the read model (D-13 as amended)", () => {
  /** The last instant of the window of a trade decided by KICKOFF. */
  const DEADLINE = hours(KICKOFF, JOURNAL_SCHEDULE_VOID_RULE.windowHours);
  const LATE = new Date(DEADLINE.getTime() + 1);
  const NOW = hours(DEADLINE, 720);
  const KELLY: Partial<JournalTradeFact> = { stakeMode: "KELLY", kellyFraction: "QUARTER", stakeUnits: "5" };

  /** A match without a result, postponed past the window and still ahead at NOW. */
  const moved = (tradeId: string, overrides: Partial<JournalTradeFact> = {}) => trade(tradeId, { recordedKickoffAt: KICKOFF, kickoffAt: hours(NOW, 168), ...overrides });
  /** A won match whose result says it kicked off at `resultKickoffAt`. */
  const won = (tradeId: string, resultKickoffAt: Date, overrides: Partial<JournalTradeFact> = {}) =>
    settled(tradeId, "WIN", "1.4", { recordedKickoffAt: KICKOFF, kickoffAt: resultKickoffAt, resultKickoffAt, ...overrides });
  const rowsAt = (facts: readonly JournalTradeFact[], now: Date) => Object.fromEntries(buildJournalChains(facts, now).flatMap((chain) => chain.rows).map((row) => [row.tradeId, row]));

  it("voids a trade on a match moved past the window and keeps it out of pending, curves and denominators", () => {
    expect(buildJournalSeries([moved("m")], "FLAT", NOW)).toMatchObject({ state: "NOTHING_SETTLED", pendingStakeUnits: "0.0000", points: [], counts: { settled: 0, pending: 0, voided: 1, cancelled: 0 } });
    expect(rowsAt([moved("m")], NOW).m).toMatchObject({ status: "VOIDED", voidReason: "SCHEDULE", releasable: true, correctable: false, outcome: null, resultUnits: null });
  });

  it("keeps the trade pending with its stake until the deadline has passed", () => {
    expect(buildJournalSeries([moved("m", { stakeUnits: "2" })], "FLAT", DEADLINE)).toMatchObject({ pendingStakeUnits: "2.0000", counts: { pending: 1, voided: 0 } });
    expect(rowsAt([moved("m")], DEADLINE).m).toMatchObject({ status: "PENDING", voidReason: null, releasable: false });
    expect(buildJournalSeries([moved("m", { stakeUnits: "2" })], "FLAT", LATE)).toMatchObject({ pendingStakeUnits: "0.0000", counts: { pending: 0, voided: 1 } });
  });

  it("leaves a late result out of every figure and settles a result on the deadline, in both series", () => {
    const facts = [won("flat_in", DEADLINE), won("flat_late", LATE), won("kelly_in", DEADLINE, KELLY), won("kelly_late", LATE, KELLY), moved("kelly_open", KELLY)];
    for (const [stakeMode, bankroll, staked] of [["FLAT", "101.4000", "1.0000"], ["KELLY", "107.0000", "5.0000"]] as const) {
      const series = buildJournalSeries(facts, stakeMode, NOW);
      expect(series.counts.settled).toBe(1);
      expect(series.pendingStakeUnits).toBe("0.0000");
      expect(series.realizedBankrollUnits).toBe(bankroll);
      expect(series.points).toHaveLength(2);
      expect(series.policySplits[0]).toMatchObject({ settledCount: 1, stakedUnits: staked });
    }
    // The Kelly basis of the next trade ignores the late win.
    expect(realizedBankrollUnits(facts, "KELLY", NOW)).toBe("107");
    const rows = rowsAt(facts, NOW);
    expect(rows.flat_late).toMatchObject({ status: "VOIDED", voidReason: "SCHEDULE", releasable: false, outcome: null, resultUnits: null, settlementPolicyVersion: null });
    expect(rows.flat_in).toMatchObject({ status: "SETTLED", voidReason: null, releasable: false });
  });

  it("settles a result inside the window although the fixture is cancelled and shows a later time", () => {
    const facts = [won("a", DEADLINE, { fixtureStatus: "CANCELLED", kickoffAt: hours(DEADLINE, 24) })];
    expect(rowsAt(facts, NOW).a).toMatchObject({ status: "SETTLED", voidReason: null });
  });

  it("names the result as the reason of a non-scored or void outcome", () => {
    const nonScored = moved("n", { fixtureStatus: "CANCELLED", fixtureSettled: true, scoreability: "NON_SCORED" });
    const voidResult = settled("v", "VOID", "0", { recordedKickoffAt: KICKOFF });
    const rows = rowsAt([nonScored, voidResult], NOW);
    for (const row of [rows.n, rows.v]) expect(row).toMatchObject({ status: "VOIDED", voidReason: "RESULT", releasable: false });
  });

  it("still fails on an unknown scoreability when the schedule rule would void the trade", () => {
    const facts = [moved("a", { fixtureStatus: "CANCELLED", scoreability: "MAYBE" })];
    const expected = expect.objectContaining({ code: "UNKNOWN_SCOREABILITY" });
    expect(() => buildJournalSeries(facts, "FLAT", NOW)).toThrow(expected);
    expect(() => buildJournalChains(facts, NOW)).toThrow(expected);
    expect(() => realizedBankrollUnits(facts, "FLAT", NOW)).toThrow(expected);
  });

  it("counts a released record as cancelled and offers no further release", () => {
    const original = moved("a");
    const facts = [original, cancelOf(original, "b")];
    expect(buildJournalSeries(facts, "FLAT", NOW).counts).toEqual({ settled: 0, pending: 0, voided: 0, cancelled: 1 });
    const rows = rowsAt(facts, NOW);
    expect(rows.a).toMatchObject({ status: "CANCELLED", voidReason: null, releasable: false });
    expect(rows.b).toMatchObject({ status: "CANCEL_RECORD", voidReason: null, releasable: false });
  });
});
