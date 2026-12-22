// Imports the results of past seasons of the five top leagues from the cached openfootball files, so that the model sees
// more than the current season. Without --apply it only reports. Results are append-only in the database: the only way
// back is restoring a backup.
//
//   DATABASE_URL=... pnpm history:import [--apply]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { createPrismaClient } from "@bet-stats/database";

import { ALIASES_PATH, DATA_COMMIT, DEFAULT_CACHE_DIR, fileKey, LEAGUES, loadDataset, readJson, sha256, type AliasTable, type LeagueCode } from "../strength-experiment/dataset.ts";
import { planImport, type ImportPlan, type LeagueTeams } from "./plan.ts";

/** Three seasons: the best of 1, 2, 3 and 6 in the check on 2024-25 and 2025-26. */
const SEASONS = ["2023-24", "2024-25", "2025-26"];
const LEAGUE_IDS: Readonly<Record<LeagueCode, string>> = { "en.1": "league-pl", "es.1": "league-pd", "de.1": "league-bl1", "it.1": "league-sa", "fr.1": "league-fl1" };
const DEMO_TEAM = /^team-/;
const label = (season: string) => season.replace("-", "/");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("Set DATABASE_URL to the database to import into.");
const apply = process.argv.includes("--apply");

const here = fileURLToPath(new URL(".", import.meta.url));
const history = readJson<AliasTable>(ALIASES_PATH);
const spelled = readJson<AliasTable>(join(here, "../strength-experiment/db-aliases.json"));
const aliases = Object.fromEntries(LEAGUES.map((league) => [league, { ...history[league], ...spelled[league] }])) as AliasTable;
const { matches } = loadDataset();

const files = SEASONS.flatMap((season) => LEAGUES.map((league) => {
  const content = readFileSync(join(DEFAULT_CACHE_DIR, fileKey(season, league)));
  return { season, league, content, payload: JSON.parse(content.toString("utf8")) as { matches: { team1: string; team2: string }[] } };
}));
const names = new Map<string, string>();
for (const file of files) for (const match of file.payload.matches) for (const raw of [match.team1, match.team2]) names.set(`${file.league}|${aliases[file.league][raw]}`, raw);

const client = createPrismaClient(databaseUrl);
try {
  const leagues: LeagueTeams[] = [];
  for (const league of LEAGUES) {
    const leagueId = LEAGUE_IDS[league];
    const row = await client.league.findUnique({ where: { id: leagueId } });
    if (!row) throw new Error(`League ${leagueId} is not in the database.`);
    const fixtures = await client.fixture.findMany({ where: { leagueId, NOT: { id: { startsWith: "history:" } } }, select: { homeTeam: true, awayTeam: true } });
    const current = new Map(fixtures.flatMap((fixture) => [fixture.homeTeam, fixture.awayTeam]).filter((team) => !DEMO_TEAM.test(team.id)).map((team) => [team.id, team]));
    leagues.push({ league, leagueId, countryCode: row.countryCode, current: [...current.values()] });
  }
  const plan: ImportPlan = planImport({ matches, seasons: SEASONS, leagues, aliases, fullName: (league, club) => names.get(`${league}|${club}`) ?? club });
  const present = new Set((await client.fixture.findMany({ where: { id: { startsWith: "history:" } }, select: { id: true } })).map((row) => row.id));
  const missing = plan.fixtures.filter((fixture) => !present.has(fixture.id));

  console.log(`matches planned: ${plan.fixtures.length}, already imported: ${plan.fixtures.length - missing.length}, to write: ${missing.length}`);
  console.log(`clubs no longer in these leagues (added as new teams): ${plan.teams.length}`);
  for (const team of plan.teams) console.log(`  ${team.countryCode} ${team.name}`);
  if (plan.problems.length > 0) {
    for (const problem of plan.problems) console.log(`PROBLEM ${problem}`);
    process.exitCode = 1;
  } else if (!apply) {
    console.log("nothing written; run again with --apply");
  } else if (missing.length > 0) {
    await client.$transaction(async (database) => {
      for (const team of plan.teams) await database.team.upsert({ where: { id: team.id }, create: team, update: {} });
      const seasonIds = new Map<string, string>();
      for (const league of LEAGUES) for (const season of SEASONS) {
        const leagueId = LEAGUE_IDS[league];
        const row = await database.season.upsert({
          where: { leagueId_label: { leagueId, label: label(season) } }, update: {},
          create: { id: `history-season-${leagueId}-${season}`, leagueId, label: label(season), startsOn: new Date(`${season.slice(0, 4)}-08-01`), endsOn: new Date(`${Number(season.slice(0, 4)) + 1}-05-31`) },
        });
        seasonIds.set(`${league}|${season}`, row.id);
      }
      const observedAt = new Date();
      for (const file of files) {
        const fixtures = missing.filter((fixture) => fixture.league === file.league && fixture.season === file.season);
        if (fixtures.length === 0) continue;
        const payloadHash = sha256(file.content);
        const identity = { provider: "openfootball", endpointFamily: "RESULTS", payloadHash };
        const observation = await database.sourceObservation.upsert({
          where: { provider_endpointFamily_payloadHash: identity }, update: {},
          create: { ...identity, externalIdentity: `openfootball:${DATA_COMMIT}:${fileKey(file.season, file.league)}`, observedAt, rawPayload: file.payload, payloadBytes: file.content.byteLength },
        });
        await database.fixture.createMany({ data: fixtures.map((fixture) => ({ id: fixture.id, leagueId: fixture.leagueId, seasonId: seasonIds.get(`${file.league}|${file.season}`)!, homeTeamId: fixture.homeTeamId, awayTeamId: fixture.awayTeamId, kickoffUtc: new Date(fixture.kickoffUtc), status: "FINISHED" })) });
        await database.resultVersion.createMany({ data: fixtures.map((fixture) => ({ id: `${fixture.id}:1`, fixtureId: fixture.id, observationId: observation.id, effectiveAt: new Date(fixture.kickoffUtc), observedAt: observation.observedAt, homeGoals: fixture.homeGoals, awayGoals: fixture.awayGoals, status: "FINISHED", revision: 1 })) });
      }
    }, { timeout: 600_000 });
    console.log(`written: ${missing.length} matches`);
  }
} finally {
  await client.$disconnect();
}
