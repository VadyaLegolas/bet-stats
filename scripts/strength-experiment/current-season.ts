// Reads the current season from the application database inside a read-only transaction.
import { createPrismaClient } from "@bet-stats/database";

import type { LeagueCode, Match } from "./dataset.ts";
import { CURRENT_SEASON, type Completeness, type CurrentForecast, type UpcomingFixture } from "./upcoming.ts";

const LEAGUE_IDS: Readonly<Record<string, LeagueCode>> = { "league-pl": "en.1", "league-pd": "es.1", "league-bl1": "de.1", "league-sa": "it.1", "league-fl1": "fr.1" };
const DEMO_TEAM = /^team-/;
const RESULT_DUE_MS = 3 * 3_600_000;

type Events = Readonly<Record<string, readonly { selection: string; probability: number }[]>>;

function markets(value: unknown): Pick<CurrentForecast, "oneXTwo" | "over25" | "btts"> | null {
  const events = value as Events | null;
  const read = (market: string, selection: string) => events?.[market]?.find((event) => event.selection === selection)?.probability;
  const values = [read("ONE_X_TWO", "HOME"), read("ONE_X_TWO", "DRAW"), read("ONE_X_TWO", "AWAY"), read("OVER_UNDER_2_5", "OVER_2_5"), read("OVER_UNDER_2_5", "UNDER_2_5"), read("BTTS", "YES"), read("BTTS", "NO")];
  if (values.some((entry) => typeof entry !== "number")) return null;
  const [home, draw, away, over, under, yes, no] = values as number[];
  return { oneXTwo: [home!, draw!, away!], over25: [over!, under!], btts: [yes!, no!] };
}

export async function readCurrentSeason(input: { databaseUrl: string; now: Date; days: number; resolveClub: (league: LeagueCode, name: string) => string }): Promise<{ played: Match[]; fixtures: UpcomingFixture[]; completeness: Completeness[] }> {
  const client = createPrismaClient(input.databaseUrl);
  try {
    return await client.$transaction(async (database) => {
      await database.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      const rows = await database.fixture.findMany({
        where: { leagueId: { in: Object.keys(LEAGUE_IDS) }, season: { label: "2026/27" } },
        select: { id: true, leagueId: true, kickoffUtc: true, status: true, homeTeamId: true, awayTeamId: true, homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } }, resultVersions: { select: { homeGoals: true, awayGoals: true }, orderBy: [{ observedAt: "desc" }, { revision: "desc" }], take: 1 } },
        orderBy: [{ kickoffUtc: "asc" }, { id: "asc" }],
      });
      const completeness = new Map<LeagueCode, Completeness>(Object.values(LEAGUE_IDS).map((league) => [league, { league, played: 0, missing: 0 }]));
      const played: Match[] = [];
      const upcoming: Omit<UpcomingFixture, "current">[] = [];
      const horizon = input.now.getTime() + input.days * 86_400_000;
      for (const row of rows) {
        if (DEMO_TEAM.test(row.homeTeamId) || DEMO_TEAM.test(row.awayTeamId)) continue;
        const league = LEAGUE_IDS[row.leagueId]!;
        const kickoff = row.kickoffUtc.getTime();
        const result = row.resultVersions[0];
        const pairing = () => ({ league, home: input.resolveClub(league, row.homeTeam.name), away: input.resolveClub(league, row.awayTeam.name) });
        if (row.status === "FINISHED" && result && result.homeGoals !== null && result.awayGoals !== null) {
          played.push({ ...pairing(), season: CURRENT_SEASON, date: row.kickoffUtc.toISOString().slice(0, 10), homeGoals: result.homeGoals, awayGoals: result.awayGoals });
          completeness.get(league)!.played += 1;
        } else if (kickoff <= input.now.getTime()) {
          if (kickoff < input.now.getTime() - RESULT_DUE_MS && !["CANCELLED", "POSTPONED"].includes(row.status)) completeness.get(league)!.missing += 1;
        } else if (kickoff < horizon && !["CANCELLED", "POSTPONED"].includes(row.status)) {
          upcoming.push({ ...pairing(), fixtureId: row.id, kickoffUtc: row.kickoffUtc.toISOString(), homeName: row.homeTeam.name, awayName: row.awayTeam.name });
        }
      }
      const snapshots = await database.forecastSnapshot.findMany({
        where: { fixtureId: { in: upcoming.map((fixture) => fixture.fixtureId) }, state: "ISSUED", origin: "PRODUCTION" },
        select: { fixtureId: true, modelVersion: true, kind: true, cutoff: true, probabilities: true },
        orderBy: [{ issuedAt: "desc" }, { cutoff: "desc" }, { revision: "desc" }],
      });
      const fixtures = upcoming.map((fixture): UpcomingFixture => {
        const latest = snapshots.find((snapshot) => snapshot.fixtureId === fixture.fixtureId);
        const values = latest ? markets(latest.probabilities) : null;
        return { ...fixture, current: latest && values ? { ...values, modelVersion: latest.modelVersion, kind: String(latest.kind), cutoff: latest.cutoff.toISOString() } : null };
      });
      return { played, fixtures, completeness: [...completeness.values()] };
    }, { timeout: 60_000 });
  } finally {
    await client.$disconnect();
  }
}
