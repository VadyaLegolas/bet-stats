import { describe, expect, it } from "vitest";

import { forecastsCsv, toCsv, tradesCsv } from "../../apps/api/src/modules/journal/journal-export.js";

describe("toCsv", () => {
  it("starts with a BOM, separates with semicolons and quotes what needs quoting", () => {
    expect(toCsv(["a", "b"], [["x;y", 'say "hi"'], [null, "-0.5"]])).toBe('\uFEFFa;b\r\n"x;y";"say ""hi"""\r\n;-0.5\r\n');
  });

  it("escapes text a spreadsheet would run as a formula, but keeps negative numbers", () => {
    expect(toCsv(["a"], [["=1+1"], ["@cmd"], ["-2+3"], ["-1.25"]])).toBe("\uFEFFa\r\n'=1+1\r\n'@cmd\r\n'-2+3\r\n-1.25\r\n");
  });
});

describe("tradesCsv", () => {
  it("writes one line per journal row with the match of its chain", () => {
    const csv = tradesCsv([{
      kickoffAt: "2026-12-19T15:00:00.000Z", competition: "Premier League", homeTeam: "A", awayTeam: "B", market: "ONE_X_TWO", selection: "HOME",
      rows: [{ recordedAt: "2026-12-18T10:00:00.000Z", status: "SETTLED", stakeMode: "FLAT", kellyFraction: null, stakeUnits: "1", decimalOdds: "2.10", modelProbability: "0.55", outcome: "WIN", resultUnits: "1.10" }],
    }]);
    expect(csv.split("\r\n")[1]).toBe("2026-12-19T15:00:00.000Z;Premier League;A;B;ONE_X_TWO;HOME;2026-12-18T10:00:00.000Z;SETTLED;FLAT;;1;2.10;0.55;WIN;1.10");
  });
});

describe("forecastsCsv", () => {
  it("leaves out a snapshot that stored no 1X2 probabilities", () => {
    const csv = forecastsCsv([{
      kickoffAt: new Date("2026-10-18T15:00:00.000Z"), competition: "League", homeTeam: "Home", awayTeam: "Away", kind: "INITIAL", modelVersion: "poisson-v1", cutoff: new Date("2026-10-18T00:00:00.000Z"),
      probabilities: {}, homeGoals: null, awayGoals: null,
    }]);
    expect(csv.split("\r\n")).toHaveLength(2);
  });

  it("writes probabilities in fixed columns and leaves unknown results empty", () => {
    const csv = forecastsCsv([{
      kickoffAt: new Date("2026-12-19T15:00:00.000Z"), competition: "La Liga", homeTeam: "A", awayTeam: "B", kind: "INITIAL", modelVersion: "poisson-ensemble-v1", cutoff: new Date("2026-12-18T00:00:00.000Z"),
      probabilities: { ONE_X_TWO: [{ selection: "AWAY", probability: 0.2 }, { selection: "HOME", probability: 0.5 }, { selection: "DRAW", probability: 0.3 }], BTTS: [{ selection: "YES", probability: 0.6 }] },
      homeGoals: null, awayGoals: null,
    }]);
    expect(csv.split("\r\n")[1]).toBe("2026-12-19T15:00:00.000Z;La Liga;A;B;INITIAL;poisson-ensemble-v1;2026-12-18T00:00:00.000Z;0.5;0.3;0.2;;;0.6;;;");
  });
});
