import { describe, expect, it } from "vitest";

import { normalizeCompetitionMatches } from "../../packages/football-data/src/index.js";
import { normalizeApiFootballFixtures } from "../../packages/football-data/src/providers/api-football/normalize.js";

/** Matches that stopped without a regular result read as cancelled, and one of them never fails the whole window. */

const match = (id: number, status: string) => ({
  id,
  utcDate: "2026-08-29T14:00:00Z",
  status,
  lastUpdated: null,
  season: { id: 2287, startDate: "2026-08-08", endDate: "2027-05-23" },
  homeTeam: { id: 57, name: "Arsenal FC" },
  awayTeam: { id: 61, name: "Chelsea FC" },
});

const apiFootball = (short: string) => normalizeApiFootballFixtures({
  response: [{
    fixture: { id: 1, date: "2026-08-29T14:00:00+00:00", status: { short } },
    league: { id: 39, season: 2026 },
    teams: { home: { id: 42, name: "Arsenal FC" }, away: { id: 49, name: "Chelsea FC" } },
  }],
} as unknown as Parameters<typeof normalizeApiFootballFixtures>[0], new Date("2026-08-29T20:00:00Z"))[0]!.status;

describe("football-data.org stopped match statuses", () => {
  it("reads an awarded match as cancelled and keeps the other matches of the window", () => {
    const payload = { competition: { code: "PL", name: "Premier League" }, matches: [match(1, "AWARDED"), match(2, "TIMED")] };

    expect(normalizeCompetitionMatches(payload).map((fixture) => fixture.status)).toEqual(["CANCELLED", "SCHEDULED"]);
  });
});

describe("football-data.org extra time statuses", () => {
  // A knockout match caught in extra time must not fail the whole synchronisation window.
  it.each(["EXTRA_TIME", "PENALTY_SHOOTOUT"])("reads %s as in play", (status) => {
    const payload = { competition: { code: "CL", name: "Champions League" }, matches: [match(1, status)] };

    expect(normalizeCompetitionMatches(payload)[0]!.status).toBe("IN_PLAY");
  });
});

describe("API-Football stopped match statuses", () => {
  it.each(["SUSP", "INT", "ABD", "AWD", "WO", "CANC"])("reads %s as cancelled", (short) => {
    expect(apiFootball(short)).toBe("CANCELLED");
  });

  it.each([["HT", "PAUSED"], ["1H", "IN_PLAY"], ["PST", "POSTPONED"], ["FT", "FINISHED"], ["NS", "SCHEDULED"]])("keeps %s as %s", (short, status) => {
    expect(apiFootball(short)).toBe(status);
  });

  it("still fails closed on an unknown code", () => {
    expect(() => apiFootball("MYSTERY")).toThrow(/unknown api-football fixture status/i);
  });
});
