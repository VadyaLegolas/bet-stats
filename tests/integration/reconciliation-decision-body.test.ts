import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import { Module } from "../../apps/api/node_modules/@nestjs/common/index.js";
import { NestFactory } from "../../apps/api/node_modules/@nestjs/core/index.js";
import { OperatorGuard } from "../../apps/api/src/modules/reconciliation/operator.guard.js";
import { ReconciliationController } from "../../apps/api/src/modules/reconciliation/reconciliation.controller.js";
import { ReconciliationService } from "../../apps/api/src/modules/reconciliation/reconciliation.service.js";

// Real Nest controller and service -> disposable PostgreSQL. No suggestion route is called, so nothing leaves this machine.
const databaseRoot = resolve(import.meta.dirname, "../..", "packages/database");
const prismaCli = resolve(databaseRoot, "node_modules/prisma/build/index.js");
const postgresName = `bet-stats-reconciliation-body-pg-${process.pid}`;
const CREDENTIAL = "test-only-operator-credential";

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
function waitForPostgres(): void {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try { docker("exec", postgresName, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "bet_stats"); return; }
    catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250); }
  }
  throw new Error("PostgreSQL did not become ready");
}

let database: PrismaClient;
let closeApi: () => Promise<void> = async () => undefined;
let apiOrigin = "";
let caseCounter = 0;

/** One real row per reconciliation entity type. */
const ENTITIES = { LEAGUE: "league-1", SEASON: "season-1", TEAM: "team-arsenal", PLAYER: "player-1", FIXTURE: "fixture-1" } as const;
type EntityType = keyof typeof ENTITIES;

async function seedEntities() {
  await database.league.create({ data: { id: ENTITIES.LEAGUE, name: "Premier League", countryCode: "GB" } });
  await database.season.create({ data: { id: ENTITIES.SEASON, leagueId: ENTITIES.LEAGUE, label: "2026/27", startsOn: new Date("2026-08-01"), endsOn: new Date("2027-05-31") } });
  await database.team.create({ data: { id: ENTITIES.TEAM, name: "Arsenal", normalizedName: "arsenal", countryCode: "GB" } });
  await database.team.create({ data: { id: "team-other", name: "Chelsea", normalizedName: "chelsea", countryCode: "GB" } });
  await database.player.create({ data: { id: ENTITIES.PLAYER, name: "Example Player", normalizedName: "example player" } });
  await database.fixture.create({ data: { id: ENTITIES.FIXTURE, leagueId: ENTITIES.LEAGUE, seasonId: ENTITIES.SEASON, homeTeamId: ENTITIES.TEAM, awayTeamId: "team-other", kickoffUtc: new Date("2026-09-01T15:00:00.000Z"), status: "SCHEDULED" } });
}

beforeAll(async () => {
  docker("run", "--detach", "--name", postgresName, "--env", "POSTGRES_PASSWORD=postgres", "--env", "POSTGRES_DB=bet_stats", "--publish", "127.0.0.1::5432", "postgres:18-alpine");
  waitForPostgres();
  const port = docker("port", postgresName, "5432/tcp").split(":").at(-1)!;
  const databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/bet_stats`;
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], { cwd: databaseRoot, env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: "pipe" });
  database = createPrismaClient(databaseUrl);
  await seedEntities();

  class TestReconciliationApp {}
  Module({
    controllers: [ReconciliationController],
    providers: [
      { provide: ReconciliationService, useFactory: () => new ReconciliationService(database) },
      { provide: "OPERATOR_CREDENTIAL", useValue: CREDENTIAL },
      OperatorGuard,
    ],
  })(TestReconciliationApp);
  const app = await NestFactory.create(TestReconciliationApp, { logger: false });
  await app.listen(0, "127.0.0.1");
  apiOrigin = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;
  closeApi = async () => { await app.close(); };
}, 240_000);

afterAll(async () => {
  await closeApi();
  await database?.$disconnect();
  try { docker("rm", "--force", "--volumes", postgresName); } catch { /* exact owned cleanup */ }
}, 60_000);

/** An open case with one candidate and one earlier decision, so that every kind has what it needs to write. */
async function seedCase(entityType: EntityType = "TEAM") {
  const id = `body-case-${++caseCounter}`;
  const canonicalEntityId = ENTITIES[entityType];
  await database.reconciliationCase.create({
    data: {
      id, entityType, provider: "football-data", externalId: id, incomingSnapshot: { name: "Arsenal FC" },
      candidates: { create: { id: `${id}-candidate`, canonicalEntityId, method: "MANUAL_REVIEW", confidence: 0.8, evidence: {} } },
      decisions: { create: { id: `${id}-prior`, action: "LINK", method: "OPERATOR_CONFIRMED", canonicalEntityId, evidence: {}, confidence: 1, actor: "operator" } },
    },
  });
  return id;
}

const state = async (caseId: string) => ({
  case: await database.reconciliationCase.findUniqueOrThrow({ where: { id: caseId }, select: { status: true, version: true, resolvedAt: true, decisions: { select: { id: true } } } }),
  decisions: await database.reconciliationDecision.count(),
  teams: await database.team.count(),
});

/** The body each kind receives from the review page, including the redundant `kind` field. */
function validBody(caseId: string, kind: string, canonicalEntityId: string = ENTITIES.TEAM): Record<string, unknown> {
  const target: Record<string, Record<string, unknown>> = {
    approve: { candidateId: `${caseId}-candidate` },
    "manual-link": { canonicalEntityId },
    "reject-create": { canonicalName: "New FC", countryCode: "GB" },
    correction: { canonicalEntityId, supersedesDecisionId: `${caseId}-prior` },
  };
  return { kind, expectedVersion: 1, idempotencyKey: `${caseId}-key`, note: "Compared against the official source", ...target[kind] };
}

const post = (caseId: string, kind: string, body: unknown) =>
  fetch(`${apiOrigin}/internal/reconciliation/${caseId}/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-operator-credential": CREDENTIAL },
    body: JSON.stringify(body),
  });

async function expectRejected(caseId: string, kind: string, body: unknown) {
  const before = await state(caseId);

  const response = await post(caseId, kind, body);

  expect(await state(caseId)).toEqual(before);
  expect(response.status).toBe(404);
}

describe("reconciliation decision body", () => {
  // `undefined` removes the field from the JSON body.
  it.each<[string, string, unknown]>([
    ["approve", "note", undefined],
    ["approve", "note", 12345678901],
    ["approve", "note", ["Compared against the official source"]],
    ["approve", "note", { length: 20 }],
    ["approve", "note", "too short"],
    ["approve", "note", "Compared against\u0000the official source"],
    ["approve", "idempotencyKey", undefined],
    ["approve", "idempotencyKey", ""],
    ["approve", "idempotencyKey", "k".repeat(101)],
    ["approve", "idempotencyKey", 12345],
    ["approve", "idempotencyKey", true],
    ["approve", "idempotencyKey", { key: "value" }],
    ["approve", "expectedVersion", undefined],
    ["approve", "expectedVersion", "1"],
    ["approve", "expectedVersion", 1.5],
    ["approve", "candidateId", 5],
    ["approve", "canonicalEntityId", 42],
    ["approve", "supersedesDecisionId", 7],
    ["approve", "supersedesDecisionId", "missing-decision"],
    ["reject-create", "canonicalName", undefined],
    ["reject-create", "canonicalName", "   "],
    ["reject-create", "canonicalName", 123],
    ["reject-create", "canonicalName", ["New FC"]],
    ["reject-create", "canonicalName", "New\u0000FC"],
    ["reject-create", "countryCode", 123],
    ["reject-create", "countryCode", ["GB"]],
    ["manual-link", "canonicalEntityId", undefined],
    ["manual-link", "canonicalEntityId", ""],
    ["manual-link", "canonicalEntityId", 42],
    ["manual-link", "canonicalEntityId", [ENTITIES.TEAM]],
    ["manual-link", "canonicalEntityId", "team\u0000arsenal"],
    ["manual-link", "canonicalEntityId", "team-missing"],
    ["manual-link", "canonicalEntityId", ENTITIES.LEAGUE],
    ["correction", "canonicalEntityId", null],
    ["correction", "canonicalEntityId", "team-missing"],
    ["correction", "canonicalEntityId", ENTITIES.FIXTURE],
  ])("rejects %s with %s = %j without writing", async (kind, field, value) => {
    const caseId = await seedCase();

    await expectRejected(caseId, kind, { ...validBody(caseId, kind), [field]: value });
  });

  it.each(["approve", "manual-link", "reject-create"])("rejects %s superseding a decision of another case", async (kind) => {
    const otherCaseId = await seedCase();
    const caseId = await seedCase();

    await expectRejected(caseId, kind, { ...validBody(caseId, kind), supersedesDecisionId: `${otherCaseId}-prior` });
  });

  it.each(Object.keys(ENTITIES) as EntityType[])("rejects a manual link of a %s case to an entity that does not exist", async (entityType) => {
    const caseId = await seedCase(entityType);

    await expectRejected(caseId, "manual-link", validBody(caseId, "manual-link", "missing-entity"));
  });

  it.each(Object.keys(ENTITIES) as EntityType[])("links a %s case to an existing entity", async (entityType) => {
    const caseId = await seedCase(entityType);

    const response = await post(caseId, "manual-link", validBody(caseId, "manual-link", ENTITIES[entityType]));

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ version: 2, decision: { action: "LINK", canonicalEntityId: ENTITIES[entityType] } });
  });

  it.each([
    ["approve", "LINK"],
    ["manual-link", "LINK"],
    ["reject-create", "CREATE"],
    ["correction", "LINK"],
  ])("records a %s decision and returns it again on retry", async (kind, action) => {
    const caseId = await seedCase();

    const first = await post(caseId, kind, validBody(caseId, kind));
    const retry = await post(caseId, kind, validBody(caseId, kind));

    expect([first.status, retry.status]).toEqual([201, 201]);
    const recorded = (await first.json()) as { decision: { id: string } };
    expect(recorded).toMatchObject({ version: 2, decision: { action, evidence: { kind } } });
    expect(await retry.json()).toMatchObject({ version: 2, decision: { id: recorded.decision.id } });
    expect((await state(caseId)).case).toMatchObject({ status: "RESOLVED", version: 2 });
  });
});
