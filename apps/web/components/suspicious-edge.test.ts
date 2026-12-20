import { describe, expect, it } from "vitest";

import { isSuspiciousEdge } from "./suspicious-edge";

describe("isSuspiciousEdge", () => {
  it("flags a model ten or more points above the no-vig probability", () => {
    expect(isSuspiciousEdge("0.10", "ONE_X_TWO")).toBe(true);
    expect(isSuspiciousEdge("0.25", "BTTS")).toBe(true);
  });

  it("stays silent below the threshold, for a negative edge and without a number", () => {
    expect(isSuspiciousEdge("0.0999999999", "ONE_X_TWO")).toBe(false);
    expect(isSuspiciousEdge("-0.3", "ONE_X_TWO")).toBe(false);
    expect(isSuspiciousEdge(null, "ONE_X_TWO")).toBe(false);
    expect(isSuspiciousEdge("abc", "ONE_X_TWO")).toBe(false);
  });

  it("skips Asian handicaps, whose edge has another definition", () => {
    expect(isSuspiciousEdge("0.2", "ASIAN_HANDICAP:-0.5")).toBe(false);
  });
});
