// What the import of past seasons will write. Pure: reads nothing and writes nothing.
import type { AliasTable, LeagueCode, Match } from "../strength-experiment/dataset.ts";

export interface KnownTeam { readonly id: string; readonly name: string; readonly countryCode: string }
export interface LeagueTeams { readonly league: LeagueCode; readonly leagueId: string; readonly countryCode: string; readonly current: readonly KnownTeam[] }

export interface PlannedTeam { readonly id: string; readonly name: string; readonly normalizedName: string; readonly countryCode: string }
export interface PlannedFixture {
  readonly id: string; readonly league: LeagueCode; readonly leagueId: string; readonly season: string;
  readonly homeTeamId: string; readonly awayTeamId: string; readonly kickoffUtc: string; readonly homeGoals: number; readonly awayGoals: number;
}
export interface ImportPlan { readonly teams: readonly PlannedTeam[]; readonly fixtures: readonly PlannedFixture[]; readonly problems: readonly string[] }

/** The kickoff the offline check used; the files carry local times without a zone. */
const KICKOFF = "T15:00:00.000Z";
const slug = (value: string) => value.normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();

export function planImport(input: {
  readonly matches: readonly Match[]; readonly seasons: readonly string[]; readonly leagues: readonly LeagueTeams[];
  /** Spelling in the files and in the database to the one canonical club name. */
  readonly aliases: AliasTable;
  /** Full name of a club as the files spell it, by league and canonical name. */
  readonly fullName: (league: LeagueCode, club: string) => string;
}): ImportPlan {
  const teams = new Map<string, PlannedTeam>();
  const fixtures: PlannedFixture[] = [];
  const problems: string[] = [];
  for (const { league, leagueId, countryCode, current } of input.leagues) {
    const ids = new Map<string, string>();
    for (const team of current) {
      const club = Object.hasOwn(input.aliases[league], team.name) ? input.aliases[league][team.name]! : null;
      if (club === null) problems.push(`${league}: unknown team in the database: ${team.name}`);
      else if (ids.has(club) && ids.get(club) !== team.id) problems.push(`${league}: two database teams are ${club}`);
      else ids.set(club, team.id);
    }
    const teamId = (club: string) => {
      let id = ids.get(club);
      if (!id) {
        const name = input.fullName(league, club);
        id = `history-${slug(league)}-${slug(club)}`;
        ids.set(club, id);
        teams.set(id, { id, name, normalizedName: name.trim().toLowerCase(), countryCode });
      }
      return id;
    };
    for (const match of input.matches) {
      if (match.league !== league || !input.seasons.includes(match.season)) continue;
      fixtures.push({
        id: `history:${league}:${match.season}:${slug(match.home)}:${slug(match.away)}`, league, leagueId, season: match.season,
        homeTeamId: teamId(match.home), awayTeamId: teamId(match.away), kickoffUtc: `${match.date}${KICKOFF}`,
        homeGoals: match.homeGoals, awayGoals: match.awayGoals,
      });
    }
  }
  const unique = new Set(fixtures.map((fixture) => fixture.id));
  if (unique.size !== fixtures.length) problems.push(`${fixtures.length - unique.size} pairings repeat within a season`);
  return { teams: [...teams.values()], fixtures, problems };
}
