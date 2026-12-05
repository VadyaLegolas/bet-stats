import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import type { Match } from "../../scripts/strength-experiment/dataset.ts";
import { classifyFixture, clubResolver, predictUpcoming, renderUpcoming, type UpcomingFixture } from "../../scripts/strength-experiment/upcoming.ts";

const read = (name: string) => JSON.parse(readFileSync(resolve(import.meta.dirname, "../../scripts/strength-experiment", name), "utf8"));

describe("which matches count as played", () => {
  const now = Date.parse("2026-12-05T12:00:00.000Z");
  const hours = (value: number) => now + value * 3_600_000;
  const finished = { status: "FINISHED", homeGoals: 1, awayGoals: 0 };
  const classify = (status: string, offset: number, result?: { status: string; homeGoals: number | null; awayGoals: number | null }) => classifyFixture({ status, kickoffMs: hours(offset), result, nowMs: now, horizonMs: hours(24 * 14) });

  // Results sync stores a result but leaves the fixture status as it was.
  it.each(["SCHEDULED", "IN_PLAY", "FINISHED"])("counts a finished result as played even when the fixture says %s", (status) => {
    expect(classify(status, -48, finished)).toBe("played");
  });

  it("does not trust a fixture status or an unfinished result without a final score", () => {
    expect(classify("FINISHED", -48)).toBe("missing");
    expect(classify("IN_PLAY", -48, { status: "IN_PLAY", homeGoals: 1, awayGoals: 0 })).toBe("missing");
    expect(classify("SCHEDULED", -48, { status: "FINISHED", homeGoals: null, awayGoals: null })).toBe("missing");
  });

  it("sorts the rest into upcoming and ignored", () => {
    expect(classify("SCHEDULED", 24)).toBe("upcoming");
    expect(classify("SCHEDULED", -1)).toBe("ignored");
    expect(classify("SCHEDULED", 24 * 20)).toBe("ignored");
    expect(classify("POSTPONED", -48)).toBe("ignored");
    expect(classify("CANCELLED", 24)).toBe("ignored");
    expect(classify("SCHEDULED", 24, finished)).toBe("upcoming");
  });
});

describe("database club names", () => {
  const resolveClub = clubResolver(read("aliases.json"), read("db-aliases.json"));

  it("maps names the history knows and the clubs new this season", () => {
    expect(resolveClub("en.1", "Arsenal FC")).toBe("Arsenal");
    expect(resolveClub("en.1", "Coventry City FC")).toBe("Coventry City");
    expect(resolveClub("fr.1", "ES Troyes AC")).toBe("Troyes");
  });

  it("refuses an unknown name and a name from another league", () => {
    expect(() => resolveClub("en.1", "Arsenal United")).toThrow("STRENGTH_UNKNOWN_TEAM");
    expect(() => resolveClub("es.1", "Arsenal FC")).toThrow("STRENGTH_UNKNOWN_TEAM");
  });
});

const day = (offset: number) => new Date(Date.UTC(2025, 7, 1) + offset * 86_400_000).toISOString().slice(0, 10);
function season(label: string, start: number, goals: number): Match[] {
  const clubs = ["a", "b", "c", "d"];
  return clubs.flatMap((home, index) => clubs.filter((away) => away !== home).map((away, other) => ({ league: "en.1" as const, season: label, date: day(start + index * 3 + other), home, away, homeGoals: (goals + index) % 4, awayGoals: other % 3 })));
}
const history = season("2025-26", 0, 1);
const played = season("2026-27", 100, 2);
const fixture = (id: string, offset: number, home = "a", away = "b"): UpcomingFixture => ({ fixtureId: id, league: "en.1", kickoffUtc: `${day(offset)}T15:00:00.000Z`, home, away, homeName: "Home <FC>", awayName: "Away & Co", current: null });
const settings = { halfLifeDays: 180, ridge: 2 };

describe("upcoming predictions", () => {
  it("forecasts each fixture with probabilities that sum to one", () => {
    const [row] = predictUpcoming({ history, played, fixtures: [fixture("f1", 200)], settings });
    for (const vector of [row!.strength.oneXTwo, row!.strength.over25, row!.strength.btts]) expect(vector.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 9);
  });

  it("never lets one upcoming fixture's placeholder score reach another forecast", () => {
    const alone = predictUpcoming({ history, played, fixtures: [fixture("f2", 207, "c", "d")], settings });
    const together = predictUpcoming({ history, played, fixtures: [fixture("f1", 200), fixture("f2", 207, "c", "d")], settings });
    expect(together[1]).toEqual(alone[0]);
  });

  it("ignores results dated on or after the fixture", () => {
    const later: Match = { league: "en.1", season: "2026-27", date: day(200), home: "a", away: "b", homeGoals: 9, awayGoals: 0 };
    expect(predictUpcoming({ history, played: [...played, later], fixtures: [fixture("f1", 200)], settings })).toEqual(predictUpcoming({ history, played, fixtures: [fixture("f1", 200)], settings }));
  });
});

describe("upcoming report", () => {
  const rows = predictUpcoming({ history, played, fixtures: [fixture("f1", 200)], settings });
  const html = renderUpcoming({ rows, generatedAt: "2026-12-05T10:00:00.000Z", settings, codeCommit: "abc1234", timeZone: "UTC", completeness: [{ league: "en.1", played: 99, missing: 35 }] });

  it("labels the model experimental and states what is not proven", () => {
    for (const text of ["Экспериментальная модель", "не прошла объявленную проверку", "С коэффициентами букмекеров она не сравнивалась", "35 прошедших матчей без результата", "нет прогноза приложения"]) expect(html).toContain(text);
  });

  it("escapes names and loads nothing from outside", () => {
    expect(html).toContain("Home &lt;FC&gt;");
    expect(html).toContain("Away &amp; Co");
    expect(html).not.toMatch(/<script|src=|https?:\/\//);
  });
});
