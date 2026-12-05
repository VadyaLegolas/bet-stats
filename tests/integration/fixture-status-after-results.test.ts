import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient, type PrismaClient } from "../../packages/database/src/client.js";
import { persistResults, persistResultsInTransaction } from "../../packages/database/src/results-persistence.js";
import type { FixtureProvider, NormalizedFixture, NormalizedResult } from "../../packages/football-data/src/provider.interface.js";
import { runFixtureSyncJob } from "../../workers/data-sync/src/jobs/fixtures.js";
import { listComparisonFixtures, resolveComparisonParams } from "../../workers/data-sync/src/jobs/model-comparison.js";

const workspaceRoot = resolve(import.meta.dirname, "../..");
const databaseRoot = resolve(workspaceRoot, "packages/database");
const prismaCli = resolve(databaseRoot, "node_modules/prisma/build/index.js");
const containerName = `bet-stats-fixture-status-${process.pid}`;
const KICKOFF = "2026-09-12T14:00:00.000Z";
let database: PrismaClient;

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function waitForPostgres(): void {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      docker("exec", containerName, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "bet_stats");
      return;
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
  }
  throw new Error("PostgreSQL 18 did not become ready");
}

beforeAll(async () => {
  docker("run", "--detach", "--name", containerName, "--env", "POSTGRES_PASSWORD=postgres", "--env", "POSTGRES_DB=bet_stats", "--publish", "127.0.0.1::5432", "postgres:18-alpine");
  waitForPostgres();
  const port = docker("port", containerName, "5432/tcp").split(":").at(-1);
  if (!port) throw new Error("Docker did not publish PostgreSQL");
  const connectionString = `postgresql://postgres:postgres@127.0.0.1:${port}/bet_stats`;
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], { cwd: databaseRoot, env: { ...process.env, DATABASE_URL: connectionString }, stdio: "pipe" });
  database = createPrismaClient(connectionString);
  await database.$executeRawUnsafe(`INSERT INTO "League" (id, name, "countryCode", "updatedAt") VALUES ('league-pl', 'Premier League', 'GB', now())`);
  await database.$executeRawUnsafe(`INSERT INTO "Season" (id, "leagueId", label, "startsOn", "endsOn", "updatedAt") VALUES ('season-2026', 'league-pl', '2026/27', '2026-08-01', '2027-05-31', now())`);
  await database.$executeRawUnsafe(`INSERT INTO "Team" (id, name, "normalizedName", "countryCode", "updatedAt") VALUES ('team-home', 'Home', 'home', 'GB', now()), ('team-away', 'Away', 'away', 'GB', now())`);
  await database.$executeRawUnsafe(`INSERT INTO "TeamExternalRef" (id, "teamId", provider, "externalId") VALUES ('ref-home', 'team-home', 'football-data.org', '57'), ('ref-away', 'team-away', 'football-data.org', '61')`);
  await database.providerCapability.create({ data: { provider: "football-data.org", leagueId: "league-pl", seasonId: "season-2026", endpoint: "FIXTURES", supported: true, verifiedAt: new Date("2026-08-28T00:00:00Z"), expiresAt: new Date("2027-01-01T00:00:00Z") } });
}, 120_000);

afterAll(async () => {
  await database?.$disconnect();
  try { docker("rm", "--force", "--volumes", containerName); } catch { /* best effort */ }
});

async function seedFixture(status: string): Promise<{ fixtureId: string; externalId: string }> {
  const fixtureId = randomUUID();
  const externalId = String(Math.floor(Math.random() * 1_000_000_000) + 1);
  await database.fixture.create({ data: { id: fixtureId, leagueId: "league-pl", seasonId: "season-2026", homeTeamId: "team-home", awayTeamId: "team-away", kickoffUtc: new Date(KICKOFF), status } });
  await database.fixtureExternalRef.create({ data: { fixtureId, provider: "football-data.org", externalId } });
  return { fixtureId, externalId };
}

function result(externalId: string, homeScore = 2): NormalizedResult {
  return {
    provider: "football-data.org", externalId, competitionExternalId: "PL", seasonExternalId: "2287",
    homeTeamExternalId: "57", awayTeamExternalId: "61", kickoffUtc: KICKOFF, homeScore, awayScore: 1,
    capturedAt: "2026-09-12T17:00:00.000Z", sourceUpdatedAt: null,
    requestedWindow: { competitionCode: "PL", dateFrom: "2026-09-12", dateTo: "2026-09-12" },
    returnedCoverage: { earliestKickoffUtc: KICKOFF, latestKickoffUtc: KICKOFF },
    raw: { id: externalId, homeScore },
  } as NormalizedResult;
}

async function syncSchedule(externalId: string, status: NormalizedFixture["status"], kickoffUtc = KICKOFF): Promise<void> {
  const fixture = {
    provider: "football-data.org", externalId, competitionExternalId: "PL", seasonExternalId: "2287",
    homeTeamExternalId: "57", homeTeamName: "Home", awayTeamExternalId: "61", awayTeamName: "Away",
    kickoffUtc, status, capturedAt: "2026-09-13T08:00:00.000Z", sourceUpdatedAt: null, raw: { id: externalId, status, kickoffUtc },
  } as NormalizedFixture;
  const providerFactory = (): FixtureProvider => ({ fetchCompetitionFixtures: async () => [fixture] });
  await runFixtureSyncJob({
    database, leagueId: "league-pl", seasonId: "season-2026", jobKey: `schedule-${randomUUID()}`, allowance: 1_000,
    now: new Date("2026-09-13T08:00:00.000Z"), providerFactory,
    scope: { competitionExternalId: "PL", seasonExternalId: "2287", from: "2026-09-01T00:00:00.000Z", to: "2026-09-30T00:00:00.000Z" },
  });
}

const read = (fixtureId: string) => database.fixture.findUniqueOrThrow({ where: { id: fixtureId } });

describe("fixture status after results", () => {
  it("marks the fixture FINISHED when its result is stored", async () => {
    const { fixtureId, externalId } = await seedFixture("IN_PLAY");
    await persistResults(database, [result(externalId)]);
    expect((await read(fixtureId)).status).toBe("FINISHED");
  });

  it("repairs a stale status on a repeated result and leaves a correct row untouched", async () => {
    const { fixtureId, externalId } = await seedFixture("SCHEDULED");
    await persistResults(database, [result(externalId)]);
    await database.fixture.update({ where: { id: fixtureId }, data: { status: "SCHEDULED" } });
    await persistResults(database, [result(externalId)]);
    const repaired = await read(fixtureId);
    expect(repaired.status).toBe("FINISHED");
    await persistResults(database, [result(externalId)]);
    expect((await read(fixtureId)).updatedAt).toEqual(repaired.updatedAt);
    expect(await database.resultVersion.count({ where: { fixtureId } })).toBe(1);
  });

  it("keeps the fixture FINISHED when the result is replaced", async () => {
    const { fixtureId, externalId } = await seedFixture("SCHEDULED");
    await persistResults(database, [result(externalId, 2)]);
    await persistResults(database, [result(externalId, 3)]);
    expect((await read(fixtureId)).status).toBe("FINISHED");
    expect(await database.resultVersion.count({ where: { fixtureId } })).toBe(2);
  });

  it("does not let a later schedule sync revert a played fixture, but still updates the kickoff", async () => {
    const { fixtureId, externalId } = await seedFixture("SCHEDULED");
    await persistResults(database, [result(externalId)]);
    await syncSchedule(externalId, "IN_PLAY", "2026-09-12T15:00:00.000Z");
    const row = await read(fixtureId);
    expect(row.status).toBe("FINISHED");
    expect(row.kickoffUtc.toISOString()).toBe("2026-09-12T15:00:00.000Z");
  });

  it("follows the provider status while no result is stored", async () => {
    const { fixtureId, externalId } = await seedFixture("SCHEDULED");
    await syncSchedule(externalId, "POSTPONED");
    expect((await read(fixtureId)).status).toBe("POSTPONED");
  });

  it("does not revert the status when a schedule sync overlaps the result transaction", async () => {
    const { fixtureId, externalId } = await seedFixture("FINISHED");
    let schedule: Promise<void> | undefined;
    await database.$transaction(async (transaction) => {
      await persistResultsInTransaction(transaction as unknown as PrismaClient, [result(externalId)]);
      schedule = syncSchedule(externalId, "SCHEDULED");
      await new Promise((done) => setTimeout(done, 1_500));
    }, { timeout: 15_000 });
    await schedule;
    expect((await read(fixtureId)).status).toBe("FINISHED");
  });

  it("offers a played fixture to the model comparison even if its status is stale", async () => {
    const played = await seedFixture("SCHEDULED");
    const unplayed = await seedFixture("SCHEDULED");
    await persistResults(database, [result(played.externalId)]);
    await database.fixture.update({ where: { id: played.fixtureId }, data: { status: "SCHEDULED" } });
    const listed = await listComparisonFixtures(database, resolveComparisonParams({ from: "2026-09-01T00:00:00.000Z", to: "2026-09-30T00:00:00.000Z" }));
    const ids = listed.map((fixture) => fixture.id);
    expect(ids).toContain(played.fixtureId);
    expect(ids).not.toContain(unplayed.fixtureId);
  });
});
