import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient, createPrismaForecastRepository, type PrismaClient } from "@bet-stats/database";
import { ForecastOrchestrator, forecastConfigHashFor } from "@bet-stats/domain";
import { EvidenceService } from "../../apps/api/src/modules/evidence/evidence.service.js";
import { ensureTeamEvidence } from "../../workers/data-sync/src/jobs/forecast-sweep.js";

/**
 * Head-to-head evidence on real PostgreSQL. A team has one upcoming opponent per fixture, yet two fixtures can share a
 * cutoff (late discovery issues both at the sweep moment), so a build must never serve another opponent's meetings.
 */
const databaseRoot = resolve(import.meta.dirname, "../../packages/database");
const prismaCli = resolve(databaseRoot, "node_modules/prisma/build/index.js");
const containerName = `bet-stats-h2h-pg-${process.pid}`;
const CUTOFF = "2026-10-01T12:00:00.000Z";
const MODEL = "poisson-ensemble-v1" as const;
let databaseUrl = "";
let database: PrismaClient;

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

interface Played { readonly id: string; readonly home: string; readonly away: string; readonly day: number; readonly goals: readonly [number, number] }

/** `alpha` beat `bravo` once and lost to `charlie` once, so the two head-to-head values differ. */
const PLAYED: readonly Played[] = [
  { id: "h2h-p1", home: "alpha", away: "bravo", day: 5, goals: [2, 0] },
  { id: "h2h-p2", home: "charlie", away: "alpha", day: 12, goals: [3, 0] },
];
const UPCOMING = { id: "h2h-next", home: "alpha", away: "bravo" } as const;

describe("head-to-head evidence", () => {
  beforeAll(async () => {
    docker("run", "--detach", "--name", containerName, "--env", "POSTGRES_PASSWORD=postgres", "--env", "POSTGRES_DB=bet_stats", "--publish", "127.0.0.1::5432", "postgres:18-alpine");
    for (let attempt = 0; attempt < 60; attempt += 1) {
      try { docker("exec", containerName, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "bet_stats"); break; }
      catch (error) { if (attempt === 59) throw error; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); }
    }
    const port = docker("port", containerName, "5432/tcp").split(":").at(-1);
    databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/bet_stats`;
    execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], { cwd: databaseRoot, env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: "pipe" });
    database = createPrismaClient(databaseUrl);

    await database.league.create({ data: { id: "h2h-league", name: "H2H League", countryCode: "GB" } });
    await database.season.create({ data: { id: "h2h-season", leagueId: "h2h-league", label: "2026", startsOn: new Date("2026-01-01"), endsOn: new Date("2026-12-31") } });
    await database.team.createMany({ data: ["alpha", "bravo", "charlie"].map((id) => ({ id, name: id, normalizedName: id, countryCode: "GB" })) });
    const fixture = { leagueId: "h2h-league", seasonId: "h2h-season" };
    for (const match of PLAYED) {
      const kickoff = new Date(Date.UTC(2026, 8, match.day, 10));
      const observedAt = new Date(Date.UTC(2026, 8, match.day, 13));
      await database.fixture.create({ data: { ...fixture, id: match.id, homeTeamId: match.home, awayTeamId: match.away, kickoffUtc: kickoff, status: "FINISHED" } });
      await database.sourceObservation.create({ data: { id: `obs-${match.id}`, provider: "football-data.org", endpointFamily: "RESULTS", externalIdentity: match.id, observedAt, payloadHash: `hash-${match.id}`, rawPayload: {}, payloadBytes: 2 } });
      await database.resultVersion.create({ data: { id: `result-${match.id}`, fixtureId: match.id, observationId: `obs-${match.id}`, effectiveAt: observedAt, observedAt, homeGoals: match.goals[0], awayGoals: match.goals[1], status: "FINISHED", revision: 1 } });
    }
    await database.fixture.create({ data: { ...fixture, id: UPCOMING.id, homeTeamId: UPCOMING.home, awayTeamId: UPCOMING.away, kickoffUtc: new Date("2026-10-04T10:00:00.000Z"), status: "SCHEDULED" } });
    const manifest = { expectedUnits: ["results"], completedUnits: ["results"], expectedCaptures: ["capture"], completedCaptures: ["capture"] };
    await database.$executeRawUnsafe(
      `INSERT INTO "SyncRun" (id,"logicalKey",revision,provider,"endpointFamily",lane,"windowFrom","windowTo",state,"correlationId","expectedUnits","completedUnits","expectedCaptures","completedCaptures","completionManifest") VALUES ('h2h-sync','h2h-sync',1,'football-data.org','RESULTS','critical','2026-08-01T00:00:00Z','2026-10-01T00:00:00Z','SUCCEEDED','h2h-correlation',1,1,1,1,$1::jsonb)`,
      JSON.stringify(manifest),
    );
    await database.syncAttempt.create({ data: { syncRunId: "h2h-sync", attemptNumber: 1, observationId: "obs-h2h-p1", state: "SUCCEEDED", finishedAt: new Date(CUTOFF) } });
  }, 120_000);

  afterAll(async () => {
    await database?.$disconnect();
    try { docker("rm", "--force", "--volumes", containerName); } catch { /* best effort */ }
  });

  const h2hOf = async (buildId: string) => database.evidenceComponent.findUniqueOrThrow({ where: { buildId_component: { buildId, component: "h2h" } } });

  it("builds one evidence set per opponent at the same cutoff", async () => {
    const againstBravo = await ensureTeamEvidence({ database, teamId: "alpha", opponentTeamId: "bravo", cutoff: CUTOFF });
    const againstCharlie = await ensureTeamEvidence({ database, teamId: "alpha", opponentTeamId: "charlie", cutoff: CUTOFF });
    expect(againstBravo).not.toBeNull();
    expect(againstCharlie).not.toBe(againstBravo);
    await expect(h2hOf(againstBravo!)).resolves.toMatchObject({ sampleSize: 1, value: { pointsPerMatch: 3 } });
    await expect(h2hOf(againstCharlie!)).resolves.toMatchObject({ sampleSize: 1, value: { pointsPerMatch: 0 } });
    // A repeated tick reuses the build instead of appending another one.
    await expect(ensureTeamEvidence({ database, teamId: "alpha", opponentTeamId: "bravo", cutoff: CUTOFF })).resolves.toBe(againstBravo);
  });

  it("reads each team's evidence for the requested opponent only", async () => {
    const repository = createPrismaForecastRepository(database);
    const bravo = await repository.findEvidence("alpha", CUTOFF, "bravo");
    const charlie = await repository.findEvidence("alpha", CUTOFF, "charlie");
    expect(bravo?.components.h2h?.value).toMatchObject({ pointsPerMatch: 3 });
    expect(charlie?.components.h2h?.value).toMatchObject({ pointsPerMatch: 0 });
    // No build exists for this opponent: nobody else's meetings may stand in for it.
    const unknown = await repository.findEvidence("alpha", CUTOFF, "delta");
    expect(unknown?.components.h2h?.value ?? null).toBeNull();
  });

  it("applies the head-to-head adjustment to an issued forecast", async () => {
    await ensureTeamEvidence({ database, teamId: "bravo", opponentTeamId: "alpha", cutoff: CUTOFF });
    const forecast = await new ForecastOrchestrator().run(
      { fixtureId: UPCOMING.id, asOf: CUTOFF, kind: "INITIAL", modelVersion: MODEL, configHash: forecastConfigHashFor(MODEL), initiator: { type: "production", correlationId: "h2h" } },
      createPrismaForecastRepository(database),
    );
    expect(forecast.receipt.adjustments.home.components.h2h.applied).toBeGreaterThan(0);
    expect(forecast.receipt.adjustments.away.components.h2h.applied).toBeLessThan(0);
  });

  it("shows the meetings with the opponent of the requested fixture on the evidence read", async () => {
    process.env.DATABASE_URL = databaseUrl;
    const service = new EvidenceService();
    try {
      const forFixture = await service.get("alpha", CUTOFF, UPCOMING.id);
      expect(forFixture.components.h2h?.value).toMatchObject({ pointsPerMatch: 3 });
      // Without a fixture there is no opponent, so no opponent's meetings are attributed to the team.
      const withoutFixture = await service.get("alpha", CUTOFF);
      expect(withoutFixture.components.h2h?.value ?? null).toBeNull();
    } finally {
      await service.onModuleDestroy();
    }
  });
});
