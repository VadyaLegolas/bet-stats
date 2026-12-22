import { describe, expect, it } from "vitest";

import { planImport } from "../../scripts/history-import/plan.js";

const aliases = { "en.1": { "Arsenal FC": "Arsenal", "Burnley FC": "Burnley" }, "es.1": {}, "de.1": {}, "it.1": {}, "fr.1": {} };
const match = { league: "en.1" as const, season: "2024-25", date: "2024-09-01", home: "Arsenal", away: "Burnley", homeGoals: 2, awayGoals: 1 };
const plan = (current: { id: string; name: string; countryCode: string }[], matches = [match]) => planImport({
  matches, seasons: ["2024-25"], aliases, fullName: (_league, club) => `${club} FC`,
  leagues: [{ league: "en.1", leagueId: "league-pl", countryCode: "ENG", current }],
});

describe("import of past seasons", () => {
  it("uses the team in the database and adds a club that has left the league", () => {
    const result = plan([{ id: "a1", name: "Arsenal FC", countryCode: "ENG" }]);
    expect(result.problems).toEqual([]);
    expect(result.teams).toEqual([{ id: "history-en-1-burnley", name: "Burnley FC", normalizedName: "burnley fc", countryCode: "ENG" }]);
    expect(result.fixtures).toEqual([expect.objectContaining({ id: "history:en.1:2024-25:arsenal:burnley", homeTeamId: "a1", awayTeamId: "history-en-1-burnley", kickoffUtc: "2024-09-01T15:00:00.000Z" })]);
  });

  it("takes only the chosen seasons", () => {
    expect(plan([], [{ ...match, season: "2019-20" }]).fixtures).toEqual([]);
  });

  it("stops on a database team it cannot recognise", () => {
    expect(plan([{ id: "x", name: "Unheard Of", countryCode: "ENG" }]).problems).toEqual(["en.1: unknown team in the database: Unheard Of"]);
  });
});
