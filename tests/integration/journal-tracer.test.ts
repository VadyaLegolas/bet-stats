import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import { NestFactory } from "../../apps/api/node_modules/@nestjs/core/index.js";
import { NextRequest } from "../../apps/web/node_modules/next/server.js";
import { JournalModule } from "../../apps/api/src/modules/journal/journal.module.js";
import { GET, POST } from "../../apps/web/app/internal-api/journal/[[...path]]/route.js";
import { seedJournalCandidate } from "../helpers/journal-seed.js";

/**
 * Phase 16 tracer: one flat simulated trade travels gateway -> web proxy -> API -> PostgreSQL and back, with the real
 * gateway process, the real proxy handlers, the real Nest module and the real migration. The container is disposable and
 * owned by this file; the development database is never touched.
 */

const root = resolve(import.meta.dirname, "../..");
const databaseRoot = resolve(root, "packages/database");
const prismaCli = resolve(databaseRoot, "node_modules/prisma/build/index.js");
const gatewayPath = resolve(root, "infra/operator-gateway/server.mjs");
const postgresName = `bet-stats-p16-journal-pg-${process.pid}`;

const SIGNING_SECRET = "test-only-proxy-signing-secret-32bytes";
const SUBJECT = "local-test-operator";
const CREDENTIAL = "test-only-operator-credential";
const BASIC = `Basic ${Buffer.from("operator:test-password").toString("base64")}`;
const PRIVATE_NO_STORE = "private, no-store, max-age=0";
const PROXY_PREFIX = "/internal-api/journal";

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
function waitFor(container: string, command: string[]): void {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try { docker("exec", container, ...command); return; }
    catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250); }
  }
  throw new Error(`${container} did not become ready`);
}

async function listen(server: Server): Promise<string> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP address");
  return `http://127.0.0.1:${address.port}`;
}
const close = (server: Server): Promise<void> => new Promise((resolveClose, rejectClose) => server.close((error) => error ? rejectClose(error) : resolveClose()));

/** Turns a Node request into a NextRequest and calls the exported handlers of the journal proxy route. */
async function serveJournalProxy(incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> {
  const url = new URL(incoming.url ?? "/", `http://${incoming.headers.host}`);
  const handler = incoming.method === "GET" ? GET : incoming.method === "POST" ? POST : null;
  incoming.resume();
  if (!handler || (url.pathname !== PROXY_PREFIX && !url.pathname.startsWith(`${PROXY_PREFIX}/`))) {
    outgoing.writeHead(404);
    outgoing.end();
    return;
  }
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }
  const segments = url.pathname.slice(PROXY_PREFIX.length).split("/").filter(Boolean);
  const response = await handler(new NextRequest(url, { method: incoming.method!, headers }), { params: Promise.resolve(segments.length > 0 ? { path: segments } : {}) });
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  outgoing.end(Buffer.from(await response.arrayBuffer()));
}

async function startGateway(webOrigin: string): Promise<{ child: ChildProcess; origin: string }> {
  const reserved = createServer();
  const origin = await listen(reserved);
  await close(reserved);
  const child = spawn(process.execPath, [gatewayPath], {
    env: {
      ...process.env,
      GATEWAY_PORT: new URL(origin).port,
      WEB_ORIGIN: webOrigin,
      OPERATOR_BASIC_USERNAME: "operator",
      OPERATOR_BASIC_PASSWORD: "test-password",
      OPERATOR_SUBJECT: SUBJECT,
      OPERATOR_PROXY_SIGNING_SECRET: SIGNING_SECRET,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      await fetch(`${origin}/health`, { signal: AbortSignal.timeout(200) });
      return { child, origin };
    } catch (error) {
      if (Date.now() > deadline || child.exitCode !== null) throw error;
      await new Promise((retry) => setTimeout(retry, 25));
    }
  }
}

const ENVIRONMENT = ["DATABASE_URL", "OPERATOR_CREDENTIAL", "OPERATOR_PROXY_SIGNING_SECRET", "OPERATOR_AUTHORIZED_SUBJECTS", "API_ORIGIN"] as const;
const previousEnvironment = new Map(ENVIRONMENT.map((name) => [name, process.env[name]]));

let database: PrismaClient;
let apiOrigin = "";
let apiRequests = 0;
let closeApi: () => Promise<void> = async () => undefined;
let adapter: Server | null = null;
let adapterOrigin = "";
let gateway: { child: ChildProcess; origin: string } | null = null;

interface Reply { status: number; cacheControl: string | null; body: Record<string, any> }

async function call(url: string, init: { method?: string; headers?: Record<string, string> } = {}): Promise<Reply> {
  const response = await fetch(url, init);
  const text = await response.text();
  return { status: response.status, cacheControl: response.headers.get("cache-control"), body: text.startsWith("{") ? JSON.parse(text) as Record<string, any> : {} };
}

const tradeCount = (): Promise<number> => database.paperTrade.count();
const recordPath = (receiptId: string): string => `${PROXY_PREFIX}/trades?${new URLSearchParams({ action: "RECORD", valueReceiptId: receiptId, stakeMode: "FLAT" }).toString()}`;

describe("paper-trading journal on real PostgreSQL behind the operator gateway", () => {
  beforeAll(async () => {
    docker("run", "--detach", "--name", postgresName, "--env", "POSTGRES_PASSWORD=postgres", "--env", "POSTGRES_DB=bet_stats", "--publish", "127.0.0.1::5432", "postgres:18-alpine");
    waitFor(postgresName, ["pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "bet_stats"]);
    const port = docker("port", postgresName, "5432/tcp").split(":").at(-1)!;
    const databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/bet_stats`;
    execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], { cwd: databaseRoot, env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: "pipe" });
    database = createPrismaClient(databaseUrl);

    process.env.DATABASE_URL = databaseUrl;
    process.env.OPERATOR_CREDENTIAL = CREDENTIAL;
    process.env.OPERATOR_PROXY_SIGNING_SECRET = SIGNING_SECRET;
    process.env.OPERATOR_AUTHORIZED_SUBJECTS = SUBJECT;
    const app = await NestFactory.create(JournalModule, { logger: false });
    await app.listen(0, "127.0.0.1");
    app.getHttpServer().on("request", () => { apiRequests += 1; });
    apiOrigin = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;
    closeApi = async () => { await app.close(); };
    process.env.API_ORIGIN = apiOrigin;

    adapter = createServer((incoming, outgoing) => {
      serveJournalProxy(incoming, outgoing).catch(() => {
        outgoing.writeHead(500);
        outgoing.end();
      });
    });
    adapterOrigin = await listen(adapter);
    gateway = await startGateway(adapterOrigin);
  }, 240_000);

  afterAll(async () => {
    if (gateway && gateway.child.exitCode === null) {
      gateway.child.kill();
      await once(gateway.child, "exit");
    }
    adapter?.closeAllConnections();
    if (adapter) await close(adapter);
    await closeApi();
    await database?.$disconnect();
    for (const [name, value] of previousEnvironment) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    try { docker("rm", "--force", "--volumes", postgresName); } catch { /* exact owned cleanup */ }
  }, 60_000);

  it("tracer: a flat trade is recorded and read back through gateway, web proxy, API and PostgreSQL, and foreign or unsigned requests are refused", async () => {
    const operator = gateway!.origin;
    const { receiptId, seed } = await seedJournalCandidate(database, { prefix: "tracer", homeName: "Tracer Home", awayName: "Tracer Away" });
    const sameOrigin = { authorization: BASIC, origin: operator };

    const created = await call(`${operator}${recordPath(receiptId)}`, { method: "POST", headers: sameOrigin });
    expect(created.status).toBe(201);
    expect(created.cacheControl).toBe(PRIVATE_NO_STORE);
    expect(created.body).toMatchObject({ created: true, action: "RECORD", stakeMode: "FLAT", stakeUnits: "1" });
    const rows = await database.paperTrade.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: created.body.tradeId, fixtureId: seed.fixtureId, valueReceiptId: receiptId, market: "ONE_X_TWO", selection: "HOME",
      stakeMode: "FLAT", action: "RECORD", stakeUnits: "1", slotRevision: 1, policyVersion: "journal-policy-v1",
      supersedesPaperTradeId: null, correctionReason: null, kellyVersion: null,
    });
    // D-06: odds and probability of the trade receipt come from the stored value receipt and its odds book.
    expect(rows[0]!.receipt).toMatchObject({ valueReceiptId: receiptId, decimalOdds: "2.4", stakeUnits: "1" });

    const replayed = await call(`${operator}${recordPath(receiptId)}`, { method: "POST", headers: sameOrigin });
    expect(replayed.status).toBe(200);
    expect(replayed.body).toEqual({ ...created.body, created: false });
    expect(await tradeCount()).toBe(1);

    // A client cannot supply a price or a stake.
    const extra = await call(`${operator}${recordPath(receiptId)}&decimalOdds=9`, { method: "POST", headers: sameOrigin });
    expect(extra).toMatchObject({ status: 400, body: { code: "INVALID_JOURNAL_COMMAND" } });

    const read = await call(`${operator}${PROXY_PREFIX}`, { headers: { authorization: BASIC } });
    expect(read.status).toBe(200);
    expect(read.cacheControl).toBe(PRIVATE_NO_STORE);
    expect(read.body.state).toBe("NOTHING_SETTLED");
    expect(read.body.chains).toHaveLength(1);
    expect(read.body.chains[0]).toMatchObject({ fixtureId: seed.fixtureId, homeTeam: "Tracer Home", awayTeam: "Tracer Away", market: "ONE_X_TWO", selection: "HOME" });
    expect(read.body.chains[0].rows).toHaveLength(1);
    expect(read.body.chains[0].rows[0]).toMatchObject({ tradeId: created.body.tradeId, receiptId, status: "PENDING", stakeUnits: "1.0000", decimalOdds: "2.4", correctable: false, recordedAt: rows[0]!.recordedAt.toISOString() });

    // A free slot of another fixture: any request that slipped through would add a row.
    const other = await seedJournalCandidate(database, { prefix: "foreign" });
    const refusedOrigins: ReadonlyArray<Record<string, string>> = [
      { origin: "http://evil.example" },
      {},
      { origin: "null" },
      { origin: operator, "sec-fetch-site": "same-site" },
      { origin: operator, "sec-fetch-site": "cross-site" },
      // A client-supplied host stamp is stripped and replaced by the gateway.
      { origin: "http://evil.example", "x-operator-gateway-host": "evil.example" },
    ];
    const apiRequestsBefore = apiRequests;
    for (const headers of refusedOrigins) {
      const refused = await call(`${operator}${recordPath(other.receiptId)}`, { method: "POST", headers: { authorization: BASIC, ...headers } });
      expect(refused, JSON.stringify(headers)).toMatchObject({ status: 403, body: { code: "SAME_ORIGIN_REQUIRED" } });
    }
    expect(apiRequests).toBe(apiRequestsBefore);
    expect(await tradeCount()).toBe(1);

    // Around the gateway: no signature at the web proxy, no credential at the API.
    expect((await call(`${adapterOrigin}${PROXY_PREFIX}`)).status).toBe(404);
    expect((await call(`${adapterOrigin}${recordPath(other.receiptId)}`, { method: "POST", headers: { origin: adapterOrigin, "x-operator-gateway-host": new URL(adapterOrigin).host } })).status).toBe(404);
    expect(apiRequests).toBe(apiRequestsBefore);
    expect((await call(`${apiOrigin}/internal/journal`)).status).toBe(404);
    expect((await call(`${apiOrigin}/internal/journal/trades?${recordPath(other.receiptId).split("?")[1]}`, { method: "POST" })).status).toBe(404);
    expect(await tradeCount()).toBe(1);
  }, 60_000);
});
