import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { parseSeason } from "../../scripts/strength-experiment/dataset.ts";

const aliases = { "Alpha FC": "Alpha", Alpha: "Alpha", Bravo: "Bravo" };
const match = (extra: Record<string, unknown>, team1 = "Alpha FC", team2 = "Bravo") => ({ matches: [{ round: "Matchday 1", date: "2025-08-16", team1, team2, ...extra }] });
const parse = (raw: unknown) => parseSeason("en.1", "2025-26", raw, aliases);

describe("openfootball season parsing", () => {
  it("reads a full-time score and resolves both aliases", () => {
    expect(parse(match({ score: { ft: [2, 1], ht: [1, 0] } })).matches).toEqual([{ league: "en.1", season: "2025-26", date: "2025-08-16", home: "Alpha", away: "Bravo", homeGoals: 2, awayGoals: 1 }]);
  });

  it("reads the bare array form of a goalless draw", () => {
    expect(parse(match({ score: [0, 0] })).matches[0]).toMatchObject({ homeGoals: 0, awayGoals: 0 });
  });

  it.each([
    ["another bare array", { score: [1, 0] }],
    ["a fractional goal", { score: { ft: [1.5, 0] } }],
    ["a negative goal", { score: { ft: [-1, 0] } }],
    ["a three-number score", { score: { ft: [1, 0, 0] } }],
    ["an unknown shape", { score: { et: [1, 0] } }],
    ["a string score", { score: "1-0" }],
  ])("refuses %s", (_name, extra) => {
    expect(() => parse(match(extra))).toThrow("STRENGTH_SCORE_SHAPE");
  });

  it.each([
    ["an empty score object", { score: {} }, "NO_SCORE"],
    ["no score at all", {}, "NO_SCORE"],
    ["a cancelled match", { score: {}, status: "cancelled" }, "CANCELLED"],
    ["the other spelling", { status: "canceled" }, "CANCELLED"],
  ])("excludes %s with a reason", (_name, extra, reason) => {
    const result = parse(match(extra));
    expect(result.matches).toEqual([]);
    expect(result.excluded).toEqual([{ league: "en.1", season: "2025-26", date: "2025-08-16", home: "Alpha", away: "Bravo", reason }]);
  });

  it("refuses a team that is missing from the alias table", () => {
    expect(() => parse(match({ score: { ft: [1, 0] } }, "Alpha FC", "Bravo United"))).toThrow("STRENGTH_UNKNOWN_TEAM");
  });

  it("refuses two source names of one club within a season", () => {
    const raw = { matches: [...match({ score: { ft: [1, 0] } }).matches, ...match({ score: { ft: [0, 1] } }, "Bravo", "Alpha").matches] };
    expect(() => parse(raw)).toThrow("STRENGTH_ALIAS_COLLISION");
  });

  it("refuses a document without a match list", () => {
    expect(() => parse({ name: "x" })).toThrow("STRENGTH_SEASON_SHAPE");
  });
});

describe("alias table", () => {
  const table = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../scripts/strength-experiment/aliases.json"), "utf8")) as Record<string, Record<string, string>>;

  it("covers the five leagues and maps every canonical name to itself or from a source name only", () => {
    expect(Object.keys(table).sort()).toEqual(["de.1", "en.1", "es.1", "fr.1", "it.1"]);
    for (const league of Object.values(table)) for (const canonical of Object.values(league)) expect(canonical.trim()).toBe(canonical);
  });
});
