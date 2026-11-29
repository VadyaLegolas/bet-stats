/**
 * Versioned policy of the operator paper-trading journal (Phase 16, D-09). The journal is a simulation: units are
 * abstract, there is no currency. Every recorded trade stores these identities and the table constraints pin them, so
 * new values require `journal-policy-v2` and a new migration. Pure module: no runtime imports.
 */

// Pure annotations on the frozen constants: client files import the barrel, and an unannotated call stays in their chunk.
export const JOURNAL_POLICY_V1 = /*#__PURE__*/ Object.freeze({
  version: "journal-policy-v1",
  startingBankrollUnits: "100",
  flatStakeUnits: "1",
  kellyFractions: /*#__PURE__*/ Object.freeze({ QUARTER: "0.25", EIGHTH: "0.125" } as const),
  defaultKellyFraction: "QUARTER",
  /** Settled trades a split needs before yield and ROI are shown (D-17). */
  sampleGate: 30,
  /** Decimal places of a stake; the Kelly stake is rounded down to them (D-11). */
  stakeDecimalPlaces: 4,
} as const);

export const JOURNAL_KELLY_VERSION = "kelly-v1";

/**
 * A trade is voided when its match was not played within `windowHours` of the kickoff it was decided by (D-13 as amended).
 * The rule is applied on every read and is stored in no row, so it needs neither a new `journal-policy` version nor a
 * migration; changing it changes what every stored trade reads as, so a change needs a new rule version.
 */
export const JOURNAL_SCHEDULE_VOID_RULE = /*#__PURE__*/ Object.freeze({ version: "schedule-void-v1", windowHours: 48 } as const);
