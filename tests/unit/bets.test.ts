import { describe, expect, it } from "vitest";

import { buildBetStats, parseBetCommand, type BetRecord } from "@bet-stats/domain";

const id = "3f0c9a52-8a1e-4a8e-9a3b-1f2d3c4b5a69";
const create = { action: "create", id, placedOn: "2026-12-13", odds: "2,5", stake: "100", selection: "  Победа хозяев  " };

const bet = (patch: Partial<BetRecord>): BetRecord => ({
  id, placedOn: "2026-12-01", selection: "", odds: "2.000", stake: "100.00", currency: "PLN", status: "PENDING", payout: null, closingOdds: null, ...patch,
});

describe("parseBetCommand", () => {
  it("normalizes a new bet", () => {
    expect(parseBetCommand(create)).toEqual({
      action: "create",
      bet: { id, placedOn: "2026-12-13", selection: "Победа хозяев", odds: "2.500", stake: "100.00", currency: "PLN" },
    });
  });

  it.each([
    ["zero stake", { stake: "0" }],
    ["three decimals of money", { stake: "1.234" }],
    ["negative stake", { stake: "-5" }],
    ["exponent", { stake: "1e3" }],
    ["odds of 1", { odds: "1" }],
    ["impossible date", { placedOn: "2026-02-30" }],
    ["unknown currency", { currency: "XXX" }],
    ["too long selection", { selection: "а".repeat(201) }],
    ["unknown key", { profit: "10" }],
    ["repeated key", { stake: ["1", "2"] }],
    ["bad id", { id: "1" }],
  ])("refuses %s", (_name, patch) => {
    expect(parseBetCommand({ ...create, ...patch })).toBeNull();
  });

  it("requires a payout only for a won bet", () => {
    expect(parseBetCommand({ action: "settle", id, status: "WON", payout: "250" })).toEqual({ action: "settle", id, status: "WON", payout: "250.00" });
    expect(parseBetCommand({ action: "settle", id, status: "WON" })).toBeNull();
    expect(parseBetCommand({ action: "settle", id, status: "LOST", payout: "1" })).toBeNull();
    expect(parseBetCommand({ action: "settle", id, status: "PENDING" })).toEqual({ action: "settle", id, status: "PENDING", payout: null });
  });

  it("requires the returned amount for a cash out", () => {
    expect(parseBetCommand({ action: "settle", id, status: "CASHOUT", payout: "62,5" })).toEqual({ action: "settle", id, status: "CASHOUT", payout: "62.50" });
    expect(parseBetCommand({ action: "settle", id, status: "CASHOUT", payout: "0" })).toMatchObject({ payout: "0.00" });
    expect(parseBetCommand({ action: "settle", id, status: "CASHOUT" })).toBeNull();
    expect(parseBetCommand({ action: "settle", id, status: "CASHOUT", payout: "-1" })).toBeNull();
  });

  it("sets and clears the last odds", () => {
    expect(parseBetCommand({ action: "closing", id, closingOdds: "2,3" })).toEqual({ action: "closing", id, closingOdds: "2.300" });
    expect(parseBetCommand({ action: "closing", id, closingOdds: "" })).toEqual({ action: "closing", id, closingOdds: null });
    expect(parseBetCommand({ action: "closing", id, closingOdds: "1" })).toBeNull();
    expect(parseBetCommand({ action: "closing", id })).toBeNull();
    expect(parseBetCommand({ ...create, closingOdds: "2" })).toBeNull();
  });

  it("accepts update and delete", () => {
    expect(parseBetCommand({ ...create, action: "update" })?.action).toBe("update");
    expect(parseBetCommand({ action: "delete", id })).toEqual({ action: "delete", id });
  });
});

describe("buildBetStats", () => {
  it("returns zeros and no rates without bets", () => {
    const stats = buildBetStats([]);
    expect(stats).toMatchObject({ profit: "0.00", loss: "0.00", net: "0.00", roiPercent: null, winRatePercent: null, pendingStake: "0.00" });
    expect(stats.curve).toEqual([]);
    expect(stats.months).toEqual([]);
  });

  it("compares the taken odds with the last ones, whatever the result", () => {
    expect(buildBetStats([bet({})]).closing).toEqual({ count: 0, better: 0, averagePercent: null });
    expect(buildBetStats([
      bet({ odds: "2.200", closingOdds: "2.000" }), bet({ odds: "1.900", closingOdds: "2.000", status: "LOST" }), bet({ odds: "2.000", closingOdds: "2.000" }), bet({}),
    ]).closing).toEqual({ count: 3, better: 1, averagePercent: "1.7" });
  });

  it("adds winnings to profit and lost stakes to loss", () => {
    const stats = buildBetStats([
      bet({ id: "a", status: "WON", payout: "250.00", placedOn: "2026-11-30" }),
      bet({ id: "b", status: "LOST", placedOn: "2026-12-02" }),
      bet({ id: "c", status: "VOID", placedOn: "2026-12-02" }),
      bet({ id: "d", status: "PENDING", stake: "40.00", placedOn: "2026-12-03" }),
    ]);
    expect(stats).toMatchObject({
      profit: "150.00", loss: "100.00", net: "50.00", roiPercent: "25.0", winRatePercent: "50.0",
      pendingStake: "40.00", counts: { won: 1, lost: 1, void: 1, pending: 1 },
    });
    expect(stats.curve).toEqual([{ date: "2026-11-30", net: "150.00" }, { date: "2026-12-02", net: "50.00" }]);
    expect(stats.months).toEqual([{ month: "2026-11", net: "150.00" }, { month: "2026-12", net: "-100.00" }]);
  });

  it("counts a cash out as the returned amount minus the stake", () => {
    const stats = buildBetStats([
      bet({ id: "a", status: "CASHOUT", payout: "60.00", placedOn: "2026-11-30" }),
      bet({ id: "b", status: "CASHOUT", payout: "130.00", placedOn: "2026-12-02" }),
    ]);
    expect(stats).toMatchObject({
      profit: "30.00", loss: "40.00", net: "-10.00", roiPercent: "-5.0", winRatePercent: null,
      pendingStake: "0.00", counts: { won: 0, lost: 0, void: 0, pending: 0, cashout: 2 },
    });
    expect(stats.curve).toEqual([{ date: "2026-11-30", net: "-40.00" }, { date: "2026-12-02", net: "-10.00" }]);
    expect(stats.months).toEqual([{ month: "2026-11", net: "-40.00" }, { month: "2026-12", net: "30.00" }]);
  });

  it("counts a payout below the stake as a loss and keeps grosze exact", () => {
    const stats = buildBetStats([
      bet({ id: "a", status: "WON", stake: "0.30", payout: "0.10" }),
      bet({ id: "b", status: "WON", stake: "0.10", payout: "0.30" }),
    ]);
    expect(stats).toMatchObject({ profit: "0.20", loss: "0.20", net: "0.00", roiPercent: "0.0" });
  });
});
