import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { NextRequest } from "../../apps/web/node_modules/next/server.js";
import { POST as postResultsSync } from "../../apps/web/app/internal-api/fixtures/results-sync/route.js";
import { POST as postStsOdds } from "../../apps/web/app/internal-api/fixtures/sts-odds/route.js";
import { POST as postFixturesSync } from "../../apps/web/app/internal-api/fixtures/sync/route.js";

// Real gateway process -> real web proxy handlers -> stub API. Every request the stub API receives with the operator
// credential is one provider-consuming sync run.
const serverPath = resolve(import.meta.dirname, "../../infra/operator-gateway/server.mjs");
const routes = new Map([
  ["/internal-api/fixtures/sync", postFixturesSync],
  ["/internal-api/fixtures/results-sync", postResultsSync],
  ["/internal-api/fixtures/sts-odds", postStsOdds],
]);
const authorization = `Basic ${Buffer.from("operator:test-password").toString("base64")}`;
const syncRuns: string[] = [];
const servers: Server[] = [];
let gateway: ChildProcess;
let gatewayOrigin = "";
let webOrigin = "";

async function listen(handler: (request: IncomingMessage, response: ServerResponse) => void) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP address");
  return { server, port: address.port, origin: `http://127.0.0.1:${address.port}` };
}

async function serveWeb(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? "/", `http://${request.headers.host}`);
  const route = routes.get(url.pathname);
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  if (!route || request.method !== "POST") return void response.writeHead(404).end();
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) if (typeof value === "string") headers.set(name, value);
  const answer = await route(new NextRequest(url, { method: "POST", headers, body: Buffer.concat(chunks).toString("utf8") }));
  response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text());
}

beforeAll(async () => {
  const api = await listen((request, response) => {
    if (request.headers["x-operator-credential"] === "test-operator-credential") syncRuns.push(request.url ?? "");
    request.resume();
    response.writeHead(201, { "content-type": "application/json" }).end(JSON.stringify({ results: [] }));
  });
  const web = await listen((request, response) => void serveWeb(request, response));
  const reserved = await listen(() => undefined);
  await new Promise<void>((done) => reserved.server.close(() => done()));
  servers.push(api.server, web.server);
  webOrigin = web.origin;
  gatewayOrigin = reserved.origin;

  vi.stubEnv("API_ORIGIN", api.origin);
  vi.stubEnv("OPERATOR_CREDENTIAL", "test-operator-credential");
  vi.stubEnv("OPERATOR_PROXY_SIGNING_SECRET", "test-only-proxy-signing-secret-32bytes");
  vi.stubEnv("OPERATOR_AUTHORIZED_SUBJECTS", "local-test-operator");
  gateway = spawn(process.execPath, [serverPath], {
    env: { ...process.env, GATEWAY_PORT: String(reserved.port), WEB_ORIGIN: web.origin, OPERATOR_BASIC_USERNAME: "operator", OPERATOR_BASIC_PASSWORD: "test-password", OPERATOR_SUBJECT: "local-test-operator" },
    stdio: "ignore",
  });
  await vi.waitFor(() => fetch(`${gatewayOrigin}/health`, { signal: AbortSignal.timeout(200) }), { timeout: 10_000, interval: 50 });
}, 20_000);

beforeEach(() => void (syncRuns.length = 0));

afterAll(async () => {
  if (gateway && gateway.exitCode === null) {
    gateway.kill();
    await once(gateway, "exit");
  }
  for (const server of servers) await new Promise<void>((done) => server.close(() => done()));
  vi.unstubAllEnvs();
});

describe.each([...routes.keys()])("provider-consuming ingress %s", (path) => {
  const post = (origin: string, headers: Record<string, string> = {}) =>
    fetch(`${origin}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ force: true }) });

  it("refuses an anonymous request through the gateway", async () => {
    const response = await post(gatewayOrigin);

    expect(response.status).toBe(401);
    expect(syncRuns).toEqual([]);
  });

  it.each([["gateway", () => gatewayOrigin], ["direct web", () => webOrigin]])("refuses a cross-site browser request (%s)", async (_label, origin) => {
    const response = await post(origin(), { origin: "http://attacker.example", "sec-fetch-site": "cross-site", "content-type": "text/plain" });

    expect(response.ok).toBe(false);
    expect(syncRuns).toEqual([]);
  });

  // Plain HTTP outside loopback sends no Sec-Fetch-Site, so Origin alone has to be enough.
  it.each([["http://attacker.example"], ["null"]])("refuses a foreign Origin %s without fetch metadata", async (foreign) => {
    const response = await post(webOrigin, { origin: foreign });

    expect(response.status).toBe(403);
    expect(syncRuns).toEqual([]);
  });

  it("refuses an authenticated cross-site request through the gateway", async () => {
    const response = await post(gatewayOrigin, { authorization, origin: "http://attacker.example" });

    expect(response.status).toBe(403);
    expect(syncRuns).toEqual([]);
  });

  it("runs for the authenticated operator's button through the gateway", async () => {
    const response = await post(gatewayOrigin, { authorization, origin: gatewayOrigin, "sec-fetch-site": "same-origin" });

    expect(response.status).toBe(201);
    expect(syncRuns).toHaveLength(1);
  });

  it.each([
    ["the page button", () => ({ origin: webOrigin, "sec-fetch-site": "same-origin" })],
    ["a local script without Origin", () => ({})],
  ])("keeps the direct web path working for %s", async (_label, headers) => {
    const response = await post(webOrigin, headers());

    expect(response.status).toBe(201);
    expect(syncRuns).toHaveLength(1);
  });
});

// Operator decision (quick 261129-mvj): the web port stays reachable from the network although the direct path carries
// no password. A change of the binding must be deliberate.
it("keeps the local development web server on all interfaces", async () => {
  const manifest = JSON.parse(await readFile(resolve(import.meta.dirname, "../../apps/web/package.json"), "utf8")) as { scripts: { dev: string } };

  expect(manifest.scripts.dev).toBe("next dev");
});
