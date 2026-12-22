import { describe, expect, it } from "vitest";

import { parseSeason } from "../../scripts/market-check/data.ts";
import { closingFor, renderClv } from "../../scripts/market-check/clv-model.ts";

const HEAD = "Date,HomeTeam,AwayTeam,FTHG,FTAG,AvgCH,AvgCD,AvgCA,AvgC>2.5,AvgC<2.5";
const rows = parseSeason(`${HEAD}\n07/11/2026,Nott'm Forest,Man City,1,1,4.0,4.0,2.0,2.0,2.0\n`, "en.1", "2026-27");
const candidate = { competition: "Premier League", home: "Nottingham Forest FC", away: "Manchester City FC", kickoff: new Date("2026-11-07T17:30:00.000Z"), market: "ONE_X_TWO", selection: "HOME", odds: 5 };

describe("closingFor", () => {
  it("finds the match by league, day and both teams, and removes the margin", () => {
    expect(closingFor(candidate, rows)).toEqual({ fairProbability: 0.25, clv: 0.25 });
  });

  it("reads the total market", () => {
    expect(closingFor({ ...candidate, market: "OVER_UNDER_2_5", selection: "UNDER_2_5", odds: 1.8 }, rows)).toEqual({ fairProbability: 0.5, clv: -0.1 });
  });

  it("says why there is no closing price", () => {
    expect(closingFor({ ...candidate, market: "BTTS", selection: "YES" }, rows)).toBe("NO_MARKET");
    expect(closingFor({ ...candidate, competition: "UEFA Champions League" }, rows)).toBe("NO_LEAGUE");
    expect(closingFor({ ...candidate, home: "Arsenal FC" }, rows)).toBe("NOT_FOUND");
  });
});

describe("renderClv", () => {
  it("averages only the rows with a closing price", () => {
    const report = renderClv([candidate, { ...candidate, market: "BTTS", selection: "YES" }], rows);
    expect(report).toContain("С ценой закрытия: 1 из 2. Средний CLV: +25.0%.");
  });
});
