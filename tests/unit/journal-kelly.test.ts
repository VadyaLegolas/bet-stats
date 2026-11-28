import { describe, expect, it } from "vitest";

// The same decimal.js instance the domain resolves (it is a dependency of the domain package only).
import { Decimal } from "../../packages/domain/node_modules/decimal.js/decimal.mjs";
import * as domain from "../../packages/domain/src/index.js";
import type { JournalAdmission, JournalPricing } from "../../packages/domain/src/journal/admission.js";
import { decideJournalStake, journalOptimalFraction, kellyFromOutcomes, previewJournalStakes } from "../../packages/domain/src/journal/kelly.js";

function binary(probability: string, decimalOdds: string): JournalPricing {
  return { kind: "BINARY", probability, decimalOdds };
}

function handicap(breakdown: Partial<Record<"WIN" | "HALF_WIN" | "PUSH" | "HALF_LOSS" | "LOSS", string>>, decimalOdds: string): JournalPricing {
  return { kind: "ASIAN_HANDICAP", breakdown: { WIN: "0", HALF_WIN: "0", PUSH: "0", HALF_LOSS: "0", LOSS: "0", ...breakdown }, decimalOdds };
}

const EXAMPLE = binary("0.6", "2.4");

function stake(pricing: JournalPricing, bankrollUnits: string, kellyFraction: "QUARTER" | "EIGHTH" = "QUARTER") {
  return decideJournalStake({ stakeMode: "KELLY", kellyFraction, pricing, bankrollUnits });
}

describe("kelly-v1 optimal fraction (D-12)", () => {
  it("uses the closed form (p*o - 1)/(o - 1) to 18 places for a binary market", () => {
    expect(journalOptimalFraction(EXAMPLE)).toBe("0.314285714285714286");
  });

  it("matches the closed form on a handicap half line", () => {
    expect(journalOptimalFraction(handicap({ WIN: "0.55", LOSS: "0.45" }, "2"))).toBe("0.1");
    for (const [win, loss, odds] of [["0.6", "0.4", "2.4"], ["0.55", "0.45", "1.95"], ["0.34", "0.66", "3.5"], ["0.9", "0.1", "1.2"], ["0.07", "0.93", "21"]] as const) {
      expect(journalOptimalFraction(handicap({ WIN: win, LOSS: loss }, odds))).toBe(journalOptimalFraction(binary(win, odds)));
    }
  });

  it("matches (W*b - L)/(b*(W + L)) on a handicap whole line with a push", () => {
    expect(journalOptimalFraction(handicap({ WIN: "0.5", PUSH: "0.2", LOSS: "0.3" }, "2"))).toBe("0.25");
    // (0.45*1.2 - 0.35) / (1.2*0.8) = 0.19/0.96
    expect(journalOptimalFraction(handicap({ WIN: "0.45", PUSH: "0.2", LOSS: "0.35" }, "2.2"))).toBe("0.197916666666666667");
  });

  it("finds the root of the derivative on a quarter line", () => {
    const optimal = Number(journalOptimalFraction(handicap({ WIN: "0.4", HALF_WIN: "0.2", HALF_LOSS: "0.1", LOSS: "0.3" }, "2.1")));
    const outcomes = [[0.4, 1.1], [0.2, 0.55], [0.1, -0.5], [0.3, -1]] as const;
    const slope = (fraction: number) => outcomes.reduce((sum, [p, r]) => sum + (p * r) / (1 + fraction * r), 0);
    expect(optimal).toBeGreaterThan(0);
    expect(optimal).toBeLessThan(1);
    expect(slope(optimal - 1e-9)).toBeGreaterThan(0);
    expect(slope(optimal + 1e-9)).toBeLessThan(0);
  });

  it("is zero when the expected value is not positive", () => {
    for (const pricing of [binary("0.4", "2.4"), binary("0.5", "2"), binary("0", "2"), handicap({ WIN: "0.4", PUSH: "0.2", LOSS: "0.4" }, "2"), handicap({ PUSH: "1" }, "2")]) {
      expect(journalOptimalFraction(pricing)).toBe("0");
    }
  });

  it("is one when the stake cannot be lost in full and the derivative stays positive", () => {
    expect(journalOptimalFraction(handicap({ WIN: "0.5", PUSH: "0.5" }, "2"))).toBe("1");
    expect(journalOptimalFraction(handicap({ WIN: "0.9", HALF_LOSS: "0.1" }, "2"))).toBe("1");
    expect(journalOptimalFraction(binary("1", "2.4"))).toBe("1");
  });

  it("still bisects when a full loss is impossible but the derivative turns negative before one", () => {
    expect(journalOptimalFraction(handicap({ WIN: "0.2", HALF_LOSS: "0.8" }, "5"))).toBe("0.2");
    expect(kellyFromOutcomes([{ probability: "0.2", returnPerUnit: "4" }, { probability: "0.8", returnPerUnit: "-0.5" }])).toBe("0.2");
  });

  it("ignores outcomes of probability zero", () => {
    expect(kellyFromOutcomes([{ probability: "0.6", returnPerUnit: "1.4" }, { probability: "0.4", returnPerUnit: "-1" }, { probability: "0", returnPerUnit: "-1" }])).toBe("0.314285714285714286");
  });

  it("refuses odds that leave nothing to win", () => {
    for (const pricing of [binary("0.6", "1"), binary("0.6", "0.5"), handicap({ WIN: "1" }, "1")]) {
      expect(() => journalOptimalFraction(pricing)).toThrow("INVALID_JOURNAL_PRICING");
    }
  });

  it("is not changed by the global Decimal settings", () => {
    const before = { precision: Decimal.precision, rounding: Decimal.rounding };
    // forecast/config.ts sets the global precision on import: this proves the test holds the domain's instance.
    expect(before.precision).toBe(40);
    const handicapPricing = handicap({ WIN: "0.4", HALF_WIN: "0.2", HALF_LOSS: "0.1", LOSS: "0.3" }, "2.1");
    const expected = [stake(EXAMPLE, "100.123456789"), stake(handicapPricing, "100.123456789", "EIGHTH")];
    try {
      Decimal.set({ precision: 2, rounding: Decimal.ROUND_UP });
      expect([stake(EXAMPLE, "100.123456789"), stake(handicapPricing, "100.123456789", "EIGHTH")]).toEqual(expected);
    } finally {
      Decimal.set(before);
    }
  });
});

describe("kelly-v1 stake (D-09, D-11)", () => {
  it("stakes the policy fraction of f* on the bankroll basis, rounded down to four places", () => {
    expect(stake(EXAMPLE, "100")).toEqual({ ok: true, stakeUnits: "7.8571", kellyOptimalFraction: "0.314285714285714286", bankrollBasisUnits: "100" });
    expect(stake(EXAMPLE, "100", "EIGHTH")).toMatchObject({ ok: true, stakeUnits: "3.9285" });
    expect(stake(handicap({ WIN: "0.55", LOSS: "0.45" }, "2"), "100")).toMatchObject({ ok: true, stakeUnits: "2.5", kellyOptimalFraction: "0.1" });
    expect(stake(handicap({ WIN: "0.5", PUSH: "0.2", LOSS: "0.3" }, "2"), "100")).toMatchObject({ ok: true, stakeUnits: "6.25", kellyOptimalFraction: "0.25" });
  });

  it("keeps the bankroll basis exactly as given", () => {
    expect(stake(EXAMPLE, "99.123456789012345678901234")).toMatchObject({ ok: true, bankrollBasisUnits: "99.123456789012345678901234" });
  });

  it("gives the flat stake whatever the bankroll is", () => {
    for (const bankrollUnits of ["100", "0", "-5"]) {
      expect(decideJournalStake({ stakeMode: "FLAT", kellyFraction: null, pricing: EXAMPLE, bankrollUnits })).toEqual({ ok: true, stakeUnits: "1", kellyOptimalFraction: null, bankrollBasisUnits: null });
    }
    expect(decideJournalStake({ stakeMode: "FLAT", kellyFraction: null, pricing: binary("0.1", "2"), bankrollUnits: "-5" })).toMatchObject({ ok: true, stakeUnits: "1" });
  });

  it("refuses KELLY_NOT_POSITIVE first, even with an exhausted bankroll", () => {
    expect(stake(binary("0.4", "2.4"), "100")).toEqual({ ok: false, code: "KELLY_NOT_POSITIVE", kellyOptimalFraction: "0", bankrollBasisUnits: "100" });
    expect(stake(binary("0.4", "2.4"), "0")).toMatchObject({ ok: false, code: "KELLY_NOT_POSITIVE" });
  });

  it("refuses BANKROLL_EXHAUSTED when the bankroll basis is zero or below", () => {
    for (const bankrollUnits of ["0", "-5", "-0.00001"]) {
      expect(stake(EXAMPLE, bankrollUnits)).toEqual({ ok: false, code: "BANKROLL_EXHAUSTED", kellyOptimalFraction: "0.314285714285714286", bankrollBasisUnits: bankrollUnits });
    }
  });

  it("refuses STAKE_ROUNDS_TO_ZERO", () => {
    expect(stake(binary("0.50000001", "2"), "100")).toEqual({ ok: false, code: "STAKE_ROUNDS_TO_ZERO", kellyOptimalFraction: "0.00000002", bankrollBasisUnits: "100" });
  });

  it("never rounds a stake up, even beyond the working precision", () => {
    const zeros = "0".repeat(55);
    // A quarter of this basis is 1e55 + 0.000099999999: four places down must stay 1e55.
    expect(stake(binary("1", "2"), `4${zeros}.000399999996`)).toMatchObject({ ok: true, stakeUnits: `1${zeros}` });
  });

  it("writes huge stakes as plain strings that fit the column", () => {
    const decision = stake(binary("0.5", `1${"0".repeat(99)}`), `1${"0".repeat(100)}`);
    expect(decision).toMatchObject({ ok: true, stakeUnits: `125${"0".repeat(97)}`, kellyOptimalFraction: "0.5" });
    expect(stake(binary("0.5", "1e+99"), "1e+100")).toEqual(decision);
  });

  it("rejects a fraction outside QUARTER and EIGHTH with a typed error", () => {
    for (const kellyFraction of ["HALF", "FULL", "toString", null]) {
      expect(() => decideJournalStake({ stakeMode: "KELLY", kellyFraction: kellyFraction as never, pricing: EXAMPLE, bankrollUnits: "100" })).toThrow(expect.objectContaining({ code: "INVALID_KELLY_FRACTION" }));
    }
  });

  it("rejects a bankroll that is not a finite number", () => {
    for (const bankrollUnits of ["NaN", "Infinity"]) expect(() => stake(EXAMPLE, bankrollUnits)).toThrow("INVALID_BANKROLL");
  });
});

describe("kelly-v1 preview (U-07)", () => {
  const admitted: JournalAdmission = { ok: true, pricing: EXAMPLE };

  it("returns exactly flat, quarter Kelly and eighth Kelly as display strings", () => {
    expect(previewJournalStakes({ admission: admitted, bankrollUnits: "100", occupiedModes: [], current: null })).toEqual([
      { stakeMode: "FLAT", kellyFraction: null, stakeUnits: "1.0000", kellyOptimalFraction: null, bankrollBasisUnits: null, refusal: null, occupied: false, current: false },
      { stakeMode: "KELLY", kellyFraction: "QUARTER", stakeUnits: "7.8571", kellyOptimalFraction: "0.314286", bankrollBasisUnits: "100.0000", refusal: null, occupied: false, current: false },
      { stakeMode: "KELLY", kellyFraction: "EIGHTH", stakeUnits: "3.9285", kellyOptimalFraction: "0.314286", bankrollBasisUnits: "100.0000", refusal: null, occupied: false, current: false },
    ]);
  });

  it("marks occupied modes and the current configuration", () => {
    const flatTaken = previewJournalStakes({ admission: admitted, bankrollUnits: "100", occupiedModes: ["FLAT"], current: { stakeMode: "KELLY", kellyFraction: "EIGHTH" } });
    expect(flatTaken.map((preview) => [preview.occupied, preview.current])).toEqual([[true, false], [false, false], [false, true]]);
    const kellyTaken = previewJournalStakes({ admission: admitted, bankrollUnits: "100", occupiedModes: ["KELLY"], current: { stakeMode: "FLAT", kellyFraction: null } });
    expect(kellyTaken.map((preview) => [preview.occupied, preview.current])).toEqual([[false, true], [true, false], [true, false]]);
  });

  it("repeats an admission refusal in every configuration", () => {
    const previews = previewJournalStakes({ admission: { ok: false, code: "FIXTURE_STARTED" }, bankrollUnits: "100", occupiedModes: [], current: null });
    expect(previews).toHaveLength(3);
    for (const preview of previews) expect(preview).toMatchObject({ stakeUnits: null, kellyOptimalFraction: null, bankrollBasisUnits: null, refusal: "FIXTURE_STARTED" });
  });

  it("shows the Kelly refusal beside an available flat stake, without a negative zero", () => {
    const [flat, quarter] = previewJournalStakes({ admission: admitted, bankrollUnits: "-0.00001", occupiedModes: [], current: null });
    expect(flat).toMatchObject({ stakeUnits: "1.0000", refusal: null });
    expect(quarter).toMatchObject({ stakeUnits: null, refusal: "BANKROLL_EXHAUSTED", kellyOptimalFraction: "0.314286", bankrollBasisUnits: "0.0000" });
  });

  it("is exported from the domain barrel", () => {
    expect([domain.kellyFromOutcomes, domain.journalOptimalFraction, domain.decideJournalStake, domain.previewJournalStakes]).toEqual([kellyFromOutcomes, journalOptimalFraction, decideJournalStake, previewJournalStakes]);
  });
});
