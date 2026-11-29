import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { resolve } from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import { Module } from "../../apps/api/node_modules/@nestjs/common/index.js";
import { NestFactory } from "../../apps/api/node_modules/@nestjs/core/index.js";
import { NextRequest } from "../../apps/web/node_modules/next/server.js";
import { ProviderLogoController } from "../../apps/api/src/modules/media/provider-logo.controller.js";
import { ProviderLogoService } from "../../apps/api/src/modules/media/provider-logo.service.js";
import { OperatorGuard } from "../../apps/api/src/modules/reconciliation/operator.guard.js";
import { ReconciliationController } from "../../apps/api/src/modules/reconciliation/reconciliation.controller.js";
import { ReconciliationService } from "../../apps/api/src/modules/reconciliation/reconciliation.service.js";
import { GET as getLogo } from "../../apps/web/app/internal-api/provider-logo/[reference]/route.js";
import { GET, POST } from "../../apps/web/app/internal-api/reconciliation/[[...path]]/route.js";

// Real gateway process -> real web proxy handlers -> real Nest controllers -> disposable PostgreSQL. The logo fetcher is
// a local fake and no suggestion route is called, so nothing leaves this machine.
const root = resolve(import.meta.dirname, "../..");
const databaseRoot = resolve(root, "packages/database");
const prismaCli = resolve(databaseRoot, "node_modules/prisma/build/index.js");
const gatewayPath = resolve(root, "infra/operator-gateway/server.mjs");
const postgresName = `bet-stats-reconciliation-ingress-pg-${process.pid}`;

const CREDENTIAL = "test-only-operator-credential";
const authorization = `Basic ${Buffer.from("operator:test-password").toString("base64")}`;
const QUEUE = "/internal-api/reconciliation";
const NOTE = "Compared against the official source";
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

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

async function listen(server: Server): Promise<string> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP address");
  return `http://127.0.0.1:${address.port}`;
}
const close = (server: Server) => new Promise<void>((done) => server.close(() => done()));

/** Calls the exported proxy handlers the way the App Router would. */
async function serveWeb(incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> {
  const url = new URL(incoming.url ?? "/", `http://${incoming.headers.host}`);
  const chunks: Buffer[] = [];
  for await (const chunk of incoming) chunks.push(chunk as Buffer);
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) if (typeof value === "string") headers.set(name, value);
  const method = incoming.method ?? "GET";
  const request = new NextRequest(url, { method, headers, ...(method === "POST" ? { body: Buffer.concat(chunks).toString("utf8") } : {}) });
  const segments = url.pathname.split("/").filter(Boolean).slice(2).map(decodeURIComponent);
  let answer: Response | null = null;
  if (url.pathname === QUEUE || url.pathname.startsWith(`${QUEUE}/`)) {
    answer = await (method === "POST" ? POST : GET)(request, { params: Promise.resolve(segments.length > 0 ? { path: segments } : {}) });
  } else if (url.pathname.startsWith("/internal-api/provider-logo/")) {
    answer = await getLogo(request, { params: Promise.resolve({ reference: segments[0]! }) });
  }
  if (!answer) return void outgoing.writeHead(404).end();
  outgoing.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
}

let database: PrismaClient;
let closeApi: () => Promise<void> = async () => undefined;
let web: Server;
let webOrigin = "";
let gateway: ChildProcess | null = null;
let gatewayOrigin = "";
let apiRequests = 0;
let logoPath = "";
let caseCounter = 0;

beforeAll(async () => {
  docker("run", "--detach", "--name", postgresName, "--env", "POSTGRES_PASSWORD=postgres", "--env", "POSTGRES_DB=bet_stats", "--publish", "127.0.0.1::5432", "postgres:18-alpine");
  waitForPostgres();
  const port = docker("port", postgresName, "5432/tcp").split(":").at(-1)!;
  const databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/bet_stats`;
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], { cwd: databaseRoot, env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: "pipe" });
  database = createPrismaClient(databaseUrl);

  const logos = new ProviderLogoService({ resolve: async () => ["104.21.1.10"], fetcher: async () => new Response(png, { headers: { "content-type": "image/png", "content-length": "8" } }) });
  logoPath = `/internal-api/provider-logo/${encodeURIComponent(logos.issueReference("https://r2.thesportsdb.com/logo.png"))}`;
  class TestOperatorApp {}
  Module({
    controllers: [ReconciliationController, ProviderLogoController],
    providers: [
      { provide: ReconciliationService, useFactory: () => new ReconciliationService(database, undefined, logos) },
      { provide: ProviderLogoService, useValue: logos },
      { provide: "OPERATOR_CREDENTIAL", useValue: CREDENTIAL },
      OperatorGuard,
    ],
  })(TestOperatorApp);
  const app = await NestFactory.create(TestOperatorApp, { logger: false });
  await app.listen(0, "127.0.0.1");
  app.getHttpServer().on("request", () => { apiRequests += 1; });
  closeApi = async () => { await app.close(); };
  vi.stubEnv("API_ORIGIN", `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`);
  vi.stubEnv("OPERATOR_CREDENTIAL", CREDENTIAL);

  web = createServer((incoming, outgoing) => void serveWeb(incoming, outgoing).catch(() => outgoing.writeHead(500).end()));
  webOrigin = await listen(web);
  const reserved = createServer();
  gatewayOrigin = await listen(reserved);
  await close(reserved);
  gateway = spawn(process.execPath, [gatewayPath], {
    env: { ...process.env, GATEWAY_PORT: new URL(gatewayOrigin).port, WEB_ORIGIN: webOrigin, OPERATOR_BASIC_USERNAME: "operator", OPERATOR_BASIC_PASSWORD: "test-password", OPERATOR_SUBJECT: "local-test-operator", OPERATOR_PROXY_SIGNING_SECRET: "test-only-proxy-signing-secret-32bytes" },
    stdio: "ignore",
  });
  await vi.waitFor(() => fetch(`${gatewayOrigin}/health`, { signal: AbortSignal.timeout(200) }), { timeout: 10_000, interval: 50 });
}, 240_000);

beforeEach(() => void (apiRequests = 0));

afterAll(async () => {
  if (gateway && gateway.exitCode === null) {
    gateway.kill();
    await once(gateway, "exit");
  }
  web?.closeAllConnections();
  if (web) await close(web);
  await closeApi();
  await database?.$disconnect();
  vi.unstubAllEnvs();
  try { docker("rm", "--force", "--volumes", postgresName); } catch { /* exact owned cleanup */ }
}, 60_000);

async function seedCase() {
  const id = `ingress-case-${++caseCounter}`;
  await database.reconciliationCase.create({
    data: { id, entityType: "TEAM", provider: "football-data", externalId: id, incomingSnapshot: { name: "Arsenal FC" }, candidates: { create: { id: `${id}-candidate`, canonicalEntityId: "team-arsenal", method: "MANUAL_REVIEW", confidence: 0.8, evidence: {} } } },
  });
  return id;
}

const state = async (caseId: string) => database.reconciliationCase.findUniqueOrThrow({ where: { id: caseId }, select: { status: true, version: true, decisions: { select: { id: true } } } });
const untouched = { status: "OPEN", version: 1, decisions: [] };

const decide = (origin: string, caseId: string, kind: string, headers: Record<string, string> = {}, extra: Record<string, string> = {}) =>
  fetch(`${origin}${QUEUE}/${caseId}/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ expectedVersion: 1, idempotencyKey: `${caseId}-${kind}`, note: NOTE, candidateId: `${caseId}-candidate`, canonicalEntityId: "team-attacker", canonicalName: "Attacker FC", countryCode: "GB", ...extra }),
  });

describe("reconciliation ingress through the operator gateway", () => {
  it.each([["the queue", () => QUEUE], ["one case", (id: string) => `${QUEUE}/${id}`], ["a logo", () => logoPath]])("refuses an anonymous read of %s", async (_label, path) => {
    const response = await fetch(`${gatewayOrigin}${path(await seedCase())}`);

    expect(response.status).toBe(401);
    expect(apiRequests).toBe(0);
  });

  it.each(["approve", "manual-link", "reject-create", "correction"])("refuses an anonymous %s decision", async (kind) => {
    const caseId = await seedCase();
    // A correction supersedes an earlier decision, so it needs one to be able to write at all.
    if (kind === "correction") await database.reconciliationDecision.create({ data: { id: `${caseId}-prior`, caseId, action: "LINK", method: "OPERATOR_CONFIRMED", canonicalEntityId: "team-arsenal", evidence: {}, confidence: 1, actor: "operator" } });
    const before = await state(caseId);
    const teams = await database.team.count();

    const response = await decide(gatewayOrigin, caseId, kind, {}, { supersedesDecisionId: `${caseId}-prior` });

    expect(response.status).toBe(401);
    expect(await state(caseId)).toEqual(before);
    expect(await database.team.count()).toBe(teams);
    expect(apiRequests).toBe(0);
  });

  // The browser attaches cached Basic credentials on its own, and a local web port carries none at all.
  it.each([
    ["gateway", () => gatewayOrigin, { authorization, origin: "http://attacker.example" }],
    ["direct web", () => webOrigin, { origin: "http://attacker.example", "sec-fetch-site": "cross-site", "content-type": "text/plain" }],
    ["direct web without fetch metadata", () => webOrigin, { origin: "null" }],
  ])("refuses a cross-site browser decision (%s)", async (_label, origin, headers) => {
    const caseId = await seedCase();

    const response = await decide(origin(), caseId, "approve", headers as Record<string, string>);

    expect(response.status).toBe(403);
    expect(await state(caseId)).toEqual(untouched);
  });

  it("serves the authenticated operator the queue, a logo and a decision", async () => {
    const caseId = await seedCase();

    expect((await fetch(`${gatewayOrigin}${QUEUE}`, { headers: { authorization } })).status).toBe(200);
    expect((await fetch(`${gatewayOrigin}${logoPath}`, { headers: { authorization } })).status).toBe(200);
    const response = await decide(gatewayOrigin, caseId, "approve", { authorization, origin: gatewayOrigin, "sec-fetch-site": "same-origin" });

    expect(response.status).toBe(201);
    expect(await state(caseId)).toMatchObject({ status: "RESOLVED", version: 2 });
  });

  it("keeps the direct local web path working for the review page", async () => {
    const caseId = await seedCase();

    const response = await decide(webOrigin, caseId, "approve", { origin: webOrigin, "sec-fetch-site": "same-origin" });

    expect(response.status).toBe(201);
    expect(await state(caseId)).toMatchObject({ status: "RESOLVED", version: 2 });
  });
});
