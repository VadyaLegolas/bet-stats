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
const postgresName = `bet-stats-reconciliation-kind-pg-${process.pid}`;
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

beforeAll(async () => {
  docker("run", "--detach", "--name", postgresName, "--env", "POSTGRES_PASSWORD=postgres", "--env", "POSTGRES_DB=bet_stats", "--publish", "127.0.0.1::5432", "postgres:18-alpine");
  waitForPostgres();
  const port = docker("port", postgresName, "5432/tcp").split(":").at(-1)!;
  const databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/bet_stats`;
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], { cwd: databaseRoot, env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: "pipe" });
  database = createPrismaClient(databaseUrl);
  // manual-link and correction accept only an entity that exists.
  await database.team.create({ data: { id: "team-other", name: "Other FC", normalizedName: "other fc", countryCode: "GB" } });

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
async function seedCase() {
  const id = `kind-case-${++caseCounter}`;
  await database.reconciliationCase.create({
    data: {
      id, entityType: "TEAM", provider: "football-data", externalId: id, incomingSnapshot: { name: "Arsenal FC" },
      candidates: { create: { id: `${id}-candidate`, canonicalEntityId: "team-arsenal", method: "MANUAL_REVIEW", confidence: 0.8, evidence: {} } },
      decisions: { create: { id: `${id}-prior`, action: "LINK", method: "OPERATOR_CONFIRMED", canonicalEntityId: "team-arsenal", evidence: {}, confidence: 1, actor: "operator" } },
    },
  });
  return id;
}

const state = async (caseId: string) => ({
  case: await database.reconciliationCase.findUniqueOrThrow({ where: { id: caseId }, select: { status: true, version: true, resolvedAt: true, decisions: { select: { id: true } } } }),
  teams: await database.team.count(),
});

const decide = (caseId: string, kind: string, extra: Record<string, unknown> = {}) =>
  fetch(`${apiOrigin}/internal/reconciliation/${caseId}/${encodeURIComponent(kind)}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-operator-credential": CREDENTIAL },
    body: JSON.stringify({ expectedVersion: 1, idempotencyKey: `${caseId}-key`, note: "Compared against the official source", candidateId: `${caseId}-candidate`, canonicalEntityId: "team-other", canonicalName: "Other FC", countryCode: "GB", supersedesDecisionId: `${caseId}-prior`, ...extra }),
  });

describe("reconciliation decision kind", () => {
  it.each(["delete", "link", "APPROVE", "approve ", "reject_create"])("rejects the unknown kind %j without writing", async (kind) => {
    const caseId = await seedCase();
    const before = await state(caseId);

    const response = await decide(caseId, kind);

    expect(await state(caseId)).toEqual(before);
    expect(response.status).toBe(404);
  });

  it.each([
    ["approve", "LINK"],
    ["manual-link", "LINK"],
    ["reject-create", "CREATE"],
    ["correction", "LINK"],
  ])("records a %s decision", async (kind, action) => {
    const caseId = await seedCase();

    const response = await decide(caseId, kind);

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ version: 2, decision: { action, evidence: { kind } } });
    expect((await state(caseId)).case).toMatchObject({ status: "RESOLVED", version: 2 });
  });
});

describe("reconciliation decisions on a settled history", () => {
  it.each(["approve", "manual-link", "reject-create"])("refuses a new %s decision on a resolved case without writing", async (kind) => {
    const caseId = await seedCase();
    await database.reconciliationCase.update({ where: { id: caseId }, data: { status: "RESOLVED", resolvedAt: new Date() } });
    const before = await state(caseId);

    // The shared body names a predecessor; a new decision on a resolved case is one that does not.
    const response = await decide(caseId, kind, { supersedesDecisionId: undefined });

    expect(response.status).toBe(409);
    expect(await state(caseId)).toEqual(before);
  });

  it("refuses to replace a decision that is already replaced", async () => {
    const caseId = await seedCase();
    await database.reconciliationDecision.create({ data: { id: `${caseId}-next`, caseId, action: "LINK", method: "OPERATOR_CONFIRMED", canonicalEntityId: "team-other", evidence: {}, confidence: 1, actor: "operator", supersedesDecisionId: `${caseId}-prior` } });
    const before = await state(caseId);

    const response = await decide(caseId, "correction", { supersedesDecisionId: `${caseId}-prior` });

    expect(response.status).toBe(409);
    expect(await state(caseId)).toEqual(before);
  });
});
