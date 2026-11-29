import { spawn, type ChildProcess } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { createServer, get as getHttp, type IncomingHttpHeaders, type Server } from "node:http";
import { once } from "node:events";
import { connect, type Socket } from "node:net";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const serverPath = resolve(import.meta.dirname, "../../infra/operator-gateway/server.mjs");
const testSecret = "test-only-proxy-signing-secret-32bytes";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP address");
  return `http://127.0.0.1:${address.port}`;
}

async function unusedOrigin() {
  const server = createServer();
  const origin = await listen(server);
  await new Promise<void>((resolveClose, rejectClose) => server.close((error) => error ? rejectClose(error) : resolveClose()));
  return origin;
}

function startGateway(webOrigin: string, overrides: Record<string, string | undefined> = {}) {
  return new Promise<{ process: ChildProcess; origin: string }>((resolveStart, rejectStart) => {
    const gateway = createServer();
    gateway.listen(0, "127.0.0.1", () => {
      const address = gateway.address();
      if (!address || typeof address === "string") return rejectStart(new Error("Expected a TCP address"));
      const port = address.port;
      gateway.close(() => {
        const child = spawn(process.execPath, [serverPath], {
          env: {
            ...process.env,
            GATEWAY_PORT: String(port),
            WEB_ORIGIN: webOrigin,
            OPERATOR_BASIC_USERNAME: "operator",
            OPERATOR_BASIC_PASSWORD: "test-password",
            OPERATOR_SUBJECT: "local-test-operator",
            OPERATOR_PROXY_SIGNING_SECRET: testSecret,
            ...overrides,
          },
          stdio: ["ignore", "pipe", "pipe"],
        });
        const origin = `http://127.0.0.1:${port}`;
        const deadline = Date.now() + 5_000;
        const waitForGateway = async (): Promise<void> => {
          try {
            await fetch(`${origin}/health`, { signal: AbortSignal.timeout(200) });
            resolveStart({ process: child, origin });
          } catch (error) {
            if (Date.now() > deadline || child.exitCode !== null) {
              rejectStart(error);
              return;
            }
            setTimeout(() => void waitForGateway(), 25);
          }
        };
        void waitForGateway();
      });
    });
  });
}

async function stop(process: ChildProcess) {
  if (process.exitCode !== null) return;
  process.kill();
  await once(process, "exit");
}

function launchGateway(overrides: Record<string, string | undefined>) {
  return spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      GATEWAY_PORT: "1",
      WEB_ORIGIN: "http://127.0.0.1:3000",
      OPERATOR_BASIC_USERNAME: "operator",
      OPERATOR_BASIC_PASSWORD: "test-password",
      OPERATOR_SUBJECT: "local-test-operator",
      OPERATOR_PROXY_SIGNING_SECRET: testSecret,
      ...overrides,
    },
    stdio: "ignore",
  });
}

async function exitsBeforeListening(overrides: Record<string, string | undefined>) {
  const reserved = createServer();
  const origin = await listen(reserved);
  const port = new URL(origin).port;
  await new Promise<void>((resolveClose, rejectClose) => reserved.close((error) => error ? rejectClose(error) : resolveClose()));
  const child = launchGateway({ GATEWAY_PORT: port, ...overrides });
  // A fail-closed process must exit before listening; the wider window tolerates
  // slow cold starts under full-suite load without weakening that guarantee.
  const exited = await Promise.race([
    once(child, "exit").then(() => true),
    new Promise<false>((resolveTimeout) => setTimeout(() => resolveTimeout(false), 5_000)),
  ]);
  if (!exited) await stop(child);
  return exited;
}

describe("operator gateway HTTP boundary", () => {
  it("streams public and authenticated protected requests while replacing spoofed operator identity", async () => {
    const requests: Array<{ path: string; headers: IncomingHttpHeaders }> = [];
    const upstream = createServer((request, response) => {
      requests.push({ path: request.url ?? "", headers: request.headers });
      request.resume();
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
    });
    const upstreamOrigin = await listen(upstream);
    const gateway = await startGateway(upstreamOrigin);

    try {
      expect((await fetch(`${gateway.origin}/fixtures`, { headers: { "x-operator-subject": "attacker" } })).status).toBe(200);
      expect((await fetch(`${gateway.origin}/internal-api/pipeline/replay/preview`)).status).toBe(401);
      const response = await fetch(`${gateway.origin}/internal-api/pipeline/replay/preview`, {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from("operator:test-password").toString("base64")}`,
          "x-operator-subject": "attacker",
          "content-type": "application/json",
        },
        body: "{}",
      });

      expect(response.status).toBe(200);
      const forwarded = requests.filter((request) => request.path !== "/health");
      expect(forwarded).toHaveLength(2);
      expect(forwarded[0]?.headers["x-operator-subject"]).toBeUndefined();
      expect(forwarded[1]?.headers["x-operator-subject"]).toBe("local-test-operator");
      expect(forwarded[1]?.headers["x-operator-signature"]).toMatch(/^[A-Za-z0-9_-]{43}$/);
    } finally {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  });

  it("refuses unsigned operations requests at the ingress and signs authenticated ones verifiably", async () => {
    const requests: Array<{ path: string; headers: IncomingHttpHeaders }> = [];
    const upstream = createServer((request, response) => {
      requests.push({ path: request.url ?? "", headers: request.headers });
      request.resume();
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
    });
    const upstreamOrigin = await listen(upstream);
    const gateway = await startGateway(upstreamOrigin);

    try {
      // Unsigned: refused at the ingress with 401 — it never reaches the
      // upstream at all, so no unsigned operations request can traverse the
      // chain (the web proxy's fail-closed 404 for direct unsigned requests
      // is proven separately by the release e2e negative assertions).
      const before = requests.filter((request) => request.path !== "/health").length;
      const unsigned = await fetch(`${gateway.origin}/internal-api/operations/overview`);
      expect(unsigned.status).toBe(401);
      expect(requests.filter((request) => request.path !== "/health")).toHaveLength(before);
      // Valid Basic auth: arrives with a signature the Next proxy canonical
      // string accepts.
      const authenticated = await fetch(`${gateway.origin}/internal-api/operations/overview`, {
        headers: { authorization: `Basic ${Buffer.from("operator:test-password").toString("base64")}` },
      });
      expect(authenticated.status).toBe(200);

      const forwarded = requests.filter((request) => request.path !== "/health");
      expect(forwarded).toHaveLength(1);
      const subject = forwarded[0]?.headers["x-operator-subject"];
      const timestamp = forwarded[0]?.headers["x-operator-timestamp"];
      const signature = forwarded[0]?.headers["x-operator-signature"];
      expect(subject).toBe("local-test-operator");
      expect(timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(signature).toMatch(/^[A-Za-z0-9_-]{43}$/);
      // Recompute the exact canonical string the Next proxy builds:
      // subject\ntimestamp\nMETHOD\npathname\nqueryDigest (empty query here).
      const queryDigest = createHash("sha256").update("", "utf8").digest("base64url");
      const payload = `local-test-operator\n${timestamp}\nGET\n/internal-api/operations/overview\n${queryDigest}`;
      const expected = createHmac("sha256", testSecret).update(payload, "utf8").digest("base64url");
      expect(signature).toBe(expected);
    } finally {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  });

  it("fails closed for malformed Basic credentials before it opens an upstream request", async () => {
    let upstreamRequests = 0;
    const upstream = createServer((request, response) => {
      if (request.url !== "/health") upstreamRequests += 1;
      request.resume();
      response.end();
    });
    const gateway = await startGateway(await listen(upstream));

    try {
      const response = await fetch(`${gateway.origin}/internal-api/pipeline/replay/preview`, {
        headers: { authorization: "Basic not base64!!!" },
      });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ message: "Authentication required" });
      expect(upstreamRequests).toBe(0);
    } finally {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  });

  it("returns a classified 502 when the configured upstream is unavailable", async () => {
    const gateway = await startGateway(await unusedOrigin());
    try {
      const response = await fetch(`${gateway.origin}/fixtures`);
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ message: "Upstream unavailable" });
    } finally {
      await stop(gateway.process);
    }
  });

  it("bounds a stalled upstream request with a classified 504", async () => {
    const upstream = createServer((request, response) => {
      if (request.url === "/health") return response.end("ok");
      request.resume();
    });
    const gateway = await startGateway(await listen(upstream));

    try {
      const startedAt = Date.now();
      const response = await fetch(`${gateway.origin}/stalled`);
      expect(response.status).toBe(504);
      expect(await response.json()).toEqual({ message: "Upstream timed out" });
      expect(Date.now() - startedAt).toBeLessThan(12_000);
    } finally {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  }, 15_000);

  it("fails startup when a required configuration value is absent", async () => {
    const child = launchGateway({ OPERATOR_PROXY_SIGNING_SECRET: undefined });
    const [code] = await once(child, "exit") as [number | null];
    expect(code).not.toBe(0);
  });

  it.each([
    ["a short signing secret", { OPERATOR_PROXY_SIGNING_SECRET: "too-short" }],
    ["a newline in the operator subject", { OPERATOR_SUBJECT: "local\noperator" }],
    ["a noncanonical operator subject", { OPERATOR_SUBJECT: "ｌocal-test-operator" }],
  ])("fails startup for %s", async (_, overrides) => {
    expect(await exitsBeforeListening(overrides)).toBe(true);
  });

  it("preserves multiple Set-Cookie values and removes Connection-nominated upstream headers", async () => {
    const upstream = createServer((request, response) => {
      if (request.url === "/health") return response.end("ok");
      response.writeHead(200, {
        connection: "x-upstream-private",
        "set-cookie": ["first=value; Path=/", "second=value; Path=/"],
        "x-upstream-private": "remove-me",
        "x-upstream-public": "preserve-me",
      });
      response.end("ok");
    });
    const gateway = await startGateway(await listen(upstream));

    try {
      const response = await fetch(`${gateway.origin}/cookies`);
      expect(response.status).toBe(200);
      expect(response.headers.getSetCookie()).toEqual(["first=value; Path=/", "second=value; Path=/"]);
      expect(response.headers.get("x-upstream-private")).toBeNull();
      expect(response.headers.get("x-upstream-public")).toBe("preserve-me");
    } finally {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  });

  it("survives an upstream response reset after it has forwarded headers", async () => {
    const upstream = createServer((request, response) => {
      if (request.url === "/health") return response.end("ok");
      response.writeHead(200, { "content-type": "text/plain" });
      response.flushHeaders();
      response.write("partial");
      setTimeout(() => response.socket?.destroy(), 20);
    });
    const gateway = await startGateway(await listen(upstream));

    try {
      const response = await fetch(`${gateway.origin}/reset`);
      await expect(response.text()).rejects.toThrow();
      expect(gateway.process.exitCode).toBeNull();
      expect((await fetch(`${gateway.origin}/health`)).status).toBe(200);
    } finally {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  });

  it("destroys a pending upstream request when the client disconnects", async () => {
    let upstreamSocketClosed: Promise<void> | undefined;
    let signalUpstreamOpened: () => void;
    const upstreamOpened = new Promise<void>((resolveOpened) => { signalUpstreamOpened = resolveOpened; });
    const upstream = createServer((request, response) => {
      if (request.url === "/health") {
        response.end("ok");
        return;
      }
      upstreamSocketClosed = once(request.socket, "close").then(() => undefined);
      signalUpstreamOpened();
    });
    const gateway = await startGateway(await listen(upstream));

    try {
      const client = getHttp(`${gateway.origin}/fixtures`);
      client.on("error", () => undefined);
      await once(client, "socket");
      await upstreamOpened;
      client.destroy();
      if (!upstreamSocketClosed) throw new Error("upstream request did not open");
      await Promise.race([upstreamSocketClosed, new Promise((_, reject) => setTimeout(() => reject(new Error("upstream stayed open")), 2_000))]);
    } finally {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  });

  it("stamps the loopback WEB_ORIGIN origin while replacing a client-supplied gateway-origin spoof", async () => {
    const requests: Array<{ path: string; headers: IncomingHttpHeaders }> = [];
    const upstream = createServer((request, response) => {
      requests.push({ path: request.url ?? "", headers: request.headers });
      request.resume();
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
    });
    const upstreamOrigin = await listen(upstream);
    const gateway = await startGateway(upstreamOrigin);

    try {
      expect((await fetch(`${gateway.origin}/fixtures`, { headers: { "x-operator-gateway-origin": "http://evil.example" } })).status).toBe(200);
      const forwarded = requests.filter((request) => request.path !== "/health");
      expect(forwarded).toHaveLength(1);
      expect(forwarded[0]?.headers["x-operator-gateway-origin"]).toBe(upstreamOrigin);
    } finally {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  });

  it.each([
    ["another device on the network", "192.168.1.4:8080", "192.168.1.4"],
    ["the localhost name", "localhost:8080", "localhost"],
    ["an IPv6 address", "[fd00::4]:8080", "[fd00::4]"],
    ["an unusable Host", "bad host", "127.0.0.1"],
  ])("stamps the home origin on the address used by %s", async (_label, host, homeHost) => {
    const requests: Array<{ path: string; headers: IncomingHttpHeaders }> = [];
    const upstream = createServer((request, response) => {
      requests.push({ path: request.url ?? "", headers: request.headers });
      request.resume();
      response.end("ok");
    });
    const upstreamOrigin = await listen(upstream);
    const gateway = await startGateway(upstreamOrigin);

    try {
      await new Promise<void>((resolveResponse, rejectResponse) => {
        getHttp(`${gateway.origin}/fixtures`, { headers: { host } }, (response) => {
          response.resume();
          response.once("end", () => resolveResponse());
        }).once("error", rejectResponse);
      });
      const forwarded = requests.filter((request) => request.path !== "/health");
      expect(forwarded[0]?.headers["x-operator-gateway-origin"]).toBe(`http://${homeHost}:${new URL(upstreamOrigin).port}`);
    } finally {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  });

  it("omits the gateway-origin stamp when WEB_ORIGIN is outside the loopback allowlist", async () => {
    // The locked example origin http://web:3000 cannot be used here: the
    // hostname "web" does not resolve in the test environment, so no request
    // could reach a live upstream and the stamp's absence would be
    // unobservable. http://127.0.0.2:<port> is an absolute origin outside the
    // allowlist {127.0.0.1, localhost, ::1, [::1]} that still routes back to
    // this machine — the same non-loopback gate branch under test.
    const requests: Array<{ path: string; headers: IncomingHttpHeaders }> = [];
    const upstream = createServer((request, response) => {
      requests.push({ path: request.url ?? "", headers: request.headers });
      request.resume();
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
    });
    // The shared listen() helper binds 127.0.0.1 only, so this test binds the
    // upstream itself to 0.0.0.0 (reachable via 127.0.0.2) and mirrors its
    // address() narrowing to read the port.
    await new Promise<void>((resolveListen, rejectListen) => {
      upstream.listen(0, "0.0.0.0", () => resolveListen());
      upstream.once("error", rejectListen);
    });
    const address = upstream.address();
    if (!address || typeof address === "string") throw new Error("Expected a TCP address");
    const gateway = await startGateway(`http://127.0.0.2:${address.port}`);

    try {
      expect((await fetch(`${gateway.origin}/fixtures`, { headers: { "x-operator-gateway-origin": "http://evil.example" } })).status).toBe(200);
      const forwarded = requests.filter((request) => request.path !== "/health");
      expect(forwarded).toHaveLength(1);
      expect(forwarded[0]?.headers["x-operator-gateway-origin"]).toBeUndefined();
    } finally {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  });
});

function upgradeHandshake(path: string, extraHeaders: Record<string, string> = {}) {
  const lines = [
    `GET ${path} HTTP/1.1`,
    "Host: 127.0.0.1",
    "Connection: Upgrade",
    "Upgrade: websocket",
    "Sec-WebSocket-Key: dGVzdC1rZXk=",
    "Sec-WebSocket-Version: 13",
  ];
  for (const [name, value] of Object.entries(extraHeaders)) lines.push(`${name}: ${value}`);
  return `${lines.join("\r\n")}\r\n\r\n`;
}

// Accumulates every raw byte a socket receives so assertions can inspect the
// literal status line + headers the gateway writes, and polls for a condition
// (a satisfied predicate always wins over a later socket close).
function capture(socket: Socket) {
  const chunks: Buffer[] = [];
  let closed = false;
  socket.on("data", (chunk) => chunks.push(chunk));
  socket.on("error", () => undefined);
  socket.on("close", () => { closed = true; });
  const text = () => Buffer.concat(chunks).toString("latin1");
  const waitUntil = (predicate: (value: string) => boolean, timeoutMs = 5_000) =>
    new Promise<void>((waitResolve, waitReject) => {
      const deadline = Date.now() + timeoutMs;
      const poll = () => {
        const value = text();
        if (predicate(value)) return waitResolve();
        if (closed || Date.now() > deadline) {
          return waitReject(new Error(`Condition not met; received: ${JSON.stringify(value.slice(0, 300))}`));
        }
        setTimeout(poll, 20);
      };
      poll();
    });
  return { text, waitUntil, isClosed: () => closed };
}

// The connect promise is created eagerly: awaiting `once(socket, "connect")`
// after a previous socket's exchange can attach after the event already fired,
// which hangs forever. capture() also attaches before any byte can arrive.
function connectRaw(gatewayOrigin: string) {
  const socket = connect({ port: Number(new URL(gatewayOrigin).port), host: "127.0.0.1" });
  return { socket, received: capture(socket), connected: once(socket, "connect") };
}

// http.Server sockets are allowHalfOpen: once the peer sends FIN the test
// server must end its own side or server.close() waits forever, and a reset
// from a destroyed peer must not crash the run.
function upgradePeer(socket: Socket) {
  socket.on("error", () => undefined);
  socket.on("end", () => socket.end());
  return socket;
}

const operatorAuthorization = `Basic ${Buffer.from("operator:test-password").toString("base64")}`;
const journalWritePath = "/internal-api/journal/trades";
const journalWriteSearch = "?action=RECORD&valueReceiptId=receipt-1&stakeMode=FLAT";

async function startRecordedGateway() {
  const requests: Array<{ method: string; path: string; headers: IncomingHttpHeaders }> = [];
  const upstream = createServer((request, response) => {
    if (request.url !== "/health") requests.push({ method: request.method ?? "", path: request.url ?? "", headers: request.headers });
    request.resume();
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ ok: true }));
  });
  const gateway = await startGateway(await listen(upstream));
  return {
    origin: gateway.origin,
    /** What a browser sends as Host when it opens the gateway origin. */
    host: new URL(gateway.origin).host,
    requests,
    close: async () => {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    },
  };
}

/** The canonical string the Next proxy verifies, recomputed from the forwarded headers. */
function expectedSignature(headers: IncomingHttpHeaders, method: string, pathname: string, search: string) {
  const pairs = [...new URLSearchParams(search).entries()].sort(([leftKey, leftValue], [rightKey, rightValue]) => leftKey.localeCompare(rightKey) || leftValue.localeCompare(rightValue));
  const queryDigest = createHash("sha256").update(new URLSearchParams(pairs).toString(), "utf8").digest("base64url");
  const payload = `local-test-operator\n${String(headers["x-operator-timestamp"])}\n${method}\n${pathname}\n${queryDigest}`;
  return createHmac("sha256", testSecret).update(payload, "utf8").digest("base64url");
}

describe("operator gateway journal boundary", () => {
  it("refuses journal requests without credentials before they reach the upstream", async () => {
    const gateway = await startRecordedGateway();
    try {
      for (const path of ["/internal/journal", "/internal-api/journal", `${journalWritePath}${journalWriteSearch}`]) {
        for (const method of ["GET", "POST"]) {
          const response = await fetch(`${gateway.origin}${path}`, { method, headers: { origin: gateway.origin, "x-operator-gateway-host": gateway.host } });
          expect(response.status, `${method} ${path}`).toBe(401);
        }
      }
      expect(gateway.requests).toHaveLength(0);
    } finally {
      await gateway.close();
    }
  });

  it("stamps the browser Host on authenticated journal requests and replaces a client-supplied stamp", async () => {
    const gateway = await startRecordedGateway();
    try {
      const cases = [
        { method: "GET", pathname: "/internal/journal", search: "" },
        { method: "GET", pathname: "/internal-api/journal", search: "?receipt=receipt-1" },
        { method: "POST", pathname: journalWritePath, search: journalWriteSearch },
      ];
      for (const { method, pathname, search } of cases) {
        const response = await fetch(`${gateway.origin}${pathname}${search}`, {
          method,
          headers: { authorization: operatorAuthorization, origin: "http://evil.example", "x-operator-gateway-host": "evil.example" },
        });
        expect(response.status, `${method} ${pathname}`).toBe(200);
      }

      expect(gateway.requests).toHaveLength(cases.length);
      cases.forEach(({ method, pathname, search }, index) => {
        const forwarded = gateway.requests[index]!;
        expect(forwarded.method).toBe(method);
        expect(forwarded.path).toBe(`${pathname}${search}`);
        // One value: the stamp of the gateway, never the client's and never both joined.
        expect(forwarded.headers["x-operator-gateway-host"]).toBe(gateway.host);
        // Origin passes through untouched, so the web proxy can see that it is foreign.
        expect(forwarded.headers.origin).toBe("http://evil.example");
        expect(forwarded.headers.authorization).toBeUndefined();
        expect(forwarded.headers["x-operator-subject"]).toBe("local-test-operator");
        expect(forwarded.headers["x-operator-signature"]).toBe(expectedSignature(forwarded.headers, method, pathname, search));
      });
    } finally {
      await gateway.close();
    }
  });

  it("sends no gateway Host stamp on a public path, even when the client supplies one", async () => {
    const gateway = await startRecordedGateway();
    try {
      for (const path of ["/fixtures", "/internal/journals", "/internal-api/journal-export"]) {
        const response = await fetch(`${gateway.origin}${path}`, { headers: { authorization: operatorAuthorization, "x-operator-gateway-host": "evil.example" } });
        expect(response.status, path).toBe(200);
      }
      expect(gateway.requests).toHaveLength(3);
      for (const forwarded of gateway.requests) {
        expect(forwarded.headers["x-operator-gateway-host"], forwarded.path).toBeUndefined();
        expect(forwarded.headers["x-operator-signature"], forwarded.path).toBeUndefined();
      }
    } finally {
      await gateway.close();
    }
  });

  it("stamps a journal write that enters through the operator_session cookie", async () => {
    const gateway = await startRecordedGateway();
    try {
      const token = createHmac("sha256", testSecret).update("operator:test-password").digest("base64url");
      const login = await fetch(`${gateway.origin}/internal/journal?operator_token=${token}`, { redirect: "manual" });
      expect(login.status).toBe(302);
      expect(login.headers.get("location")).toBe("/internal/journal");
      const [setCookie] = login.headers.getSetCookie();
      expect(setCookie).toBe(`operator_session=${token}; Path=/; HttpOnly; SameSite=Lax`);
      expect(gateway.requests).toHaveLength(0);

      const url = `${gateway.origin}${journalWritePath}${journalWriteSearch}`;
      const forged = await fetch(url, { method: "POST", headers: { cookie: `operator_session=${"A".repeat(token.length)}` } });
      expect(forged.status).toBe(401);
      expect(gateway.requests).toHaveLength(0);

      const response = await fetch(url, { method: "POST", headers: { cookie: setCookie!.split(";")[0]!, "x-operator-gateway-host": "evil.example" } });
      expect(response.status).toBe(200);
      expect(gateway.requests).toHaveLength(1);
      const forwarded = gateway.requests[0]!;
      expect(forwarded.headers["x-operator-gateway-host"]).toBe(gateway.host);
      expect(forwarded.headers["x-operator-signature"]).toBe(expectedSignature(forwarded.headers, "POST", journalWritePath, journalWriteSearch));
    } finally {
      await gateway.close();
    }
  });
});

const denyFramingPolicy = "frame-ancestors 'none'";

// fetch joins repeated Content-Security-Policy headers with a comma, which is also how a browser reads them: as separate policies.
function expectFrameDenied(headers: Headers, label: string) {
  expect(headers.get("x-frame-options"), `${label}: X-Frame-Options`).toBe("DENY");
  expect(headers.get("content-security-policy")?.split(", "), `${label}: Content-Security-Policy`).toContain(denyFramingPolicy);
}

describe("operator gateway frame boundary", () => {
  it("frame: serves the journal page through the gateway with framing denied", async () => {
    const gateway = await startRecordedGateway();
    try {
      const response = await fetch(`${gateway.origin}/internal/journal`, { headers: { authorization: operatorAuthorization } });
      expect(response.status).toBe(200);
      expectFrameDenied(response.headers, "journal page");
      expect(gateway.requests.map((request) => request.path)).toEqual(["/internal/journal"]);
    } finally {
      await gateway.close();
    }
  });

  it("frame: overrides weaker upstream headers on every protected path and keeps the upstream policy", async () => {
    const upstreamPolicy = "default-src 'self'; frame-ancestors *";
    const upstream = createServer((request, response) => {
      request.resume();
      response.writeHead(200, { "x-frame-options": "SAMEORIGIN", "content-security-policy": upstreamPolicy });
      response.end("ok");
    });
    const gateway = await startGateway(await listen(upstream));

    try {
      for (const [method, path] of [
        ["GET", "/internal/journal"],
        ["GET", "/internal-api/journal"],
        ["POST", `${journalWritePath}${journalWriteSearch}`],
        ["GET", "/internal/operations"],
        ["GET", "/internal-api/operations/overview"],
        ["GET", "/internal/pipeline/replay"],
        ["GET", "/internal-api/pipeline/replay/preview"],
      ] as const) {
        const response = await fetch(`${gateway.origin}${path}`, { method, headers: { authorization: operatorAuthorization } });
        expect(response.status, `${method} ${path}`).toBe(200);
        expect(response.headers.get("x-frame-options"), `${method} ${path}`).toBe("DENY");
        expect(response.headers.get("content-security-policy"), `${method} ${path}`).toBe(`${upstreamPolicy}, ${denyFramingPolicy}`);
        await response.text();
      }
    } finally {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  });

  it("frame: denies framing on the 401 challenge and on the operator_token redirect", async () => {
    const gateway = await startRecordedGateway();
    try {
      const refused = await fetch(`${gateway.origin}/internal/journal`);
      expect(refused.status).toBe(401);
      expect(refused.headers.get("www-authenticate")).toBe('Basic realm="Bet Stats Operator", charset="UTF-8"');
      expectFrameDenied(refused.headers, "401");

      const login = await fetch(`${gateway.origin}/internal/journal?operator_token=${operatorToken}`, { redirect: "manual" });
      expect(login.status).toBe(302);
      expect(login.headers.get("location")).toBe("/internal/journal");
      expect(login.headers.getSetCookie()).toEqual([`operator_session=${operatorToken}; Path=/; HttpOnly; SameSite=Lax`]);
      expectFrameDenied(login.headers, "302");
      expect(gateway.requests).toHaveLength(0);
    } finally {
      await gateway.close();
    }
  });

  it("frame: denies framing on the 502 answer for an unavailable upstream", async () => {
    const gateway = await startGateway(await unusedOrigin());
    try {
      const response = await fetch(`${gateway.origin}/internal/journal`, { headers: { authorization: operatorAuthorization } });
      expect(response.status).toBe(502);
      expectFrameDenied(response.headers, "502");
    } finally {
      await stop(gateway.process);
    }
  });

  it("frame: denies framing on the 504 answer for a stalled upstream", async () => {
    const upstream = createServer((request, response) => {
      if (request.url === "/health") return response.end("ok");
      request.resume();
    });
    const gateway = await startGateway(await listen(upstream));
    try {
      const response = await fetch(`${gateway.origin}/internal/journal`, { headers: { authorization: operatorAuthorization } });
      expect(response.status).toBe(504);
      expectFrameDenied(response.headers, "504");
    } finally {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  }, 20_000);

  it("frame: denies framing on the 400 answer for a protocol-relative target", async () => {
    const gateway = await startRecordedGateway();
    const client = connectRaw(gateway.origin);
    try {
      await client.connected;
      client.socket.write("GET //evil.example/x HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
      await client.received.waitUntil((value) => value.includes("Invalid request target"));
      const text = client.received.text();
      expect(text).toMatch(/^HTTP\/1\.1 400 /);
      expect(text).toMatch(/\r\nx-frame-options: DENY\r\n/i);
      expect(text).toMatch(/\r\ncontent-security-policy: frame-ancestors 'none'\r\n/i);
      expect(gateway.requests).toHaveLength(0);
    } finally {
      client.socket.destroy();
      await gateway.close();
    }
  });

  it("frame: denies framing on a public path and keeps both upstream cookies", async () => {
    const cookies = ["first=value; Path=/", "second=value; Path=/"];
    const upstream = createServer((request, response) => {
      request.resume();
      response.writeHead(200, { "set-cookie": cookies });
      response.end("ok");
    });
    const gateway = await startGateway(await listen(upstream));
    try {
      const response = await fetch(`${gateway.origin}/fixtures`);
      expect(response.status).toBe(200);
      expectFrameDenied(response.headers, "public path");
      expect(response.headers.getSetCookie()).toEqual(cookies);
    } finally {
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  });

  // Headers only: how the gateway classifies these paths is not part of this contract, so no status is pinned (P-05).
  it.each(["/internal/%6Aournal", "/internal%2Fjournal"])("frame: denies framing on the percent-encoded variant %s", async (path) => {
    const gateway = await startRecordedGateway();
    try {
      const response = await fetch(`${gateway.origin}${path}`, { headers: { authorization: operatorAuthorization } });
      expectFrameDenied(response.headers, path);
    } finally {
      await gateway.close();
    }
  });
});

// Each value is an invalid percent-encoding that makes decodeURIComponent throw.
const malformedCookies = ["other=%", "other=%zz", "other=%E0%A4%A", "operator_session=%"];
const operatorToken = createHmac("sha256", testSecret).update("operator:test-password").digest("base64url");

describe("operator gateway malformed cookie boundary", () => {
  it.each(malformedCookies)("answers HTTP requests carrying %s as usual and stays up", async (cookie) => {
    const gateway = await startRecordedGateway();
    try {
      const refused = await fetch(`${gateway.origin}/internal-api/journal`, { headers: { cookie } });
      expect(refused.status).toBe(401);
      expect(await refused.json()).toEqual({ message: "Authentication required" });
      expect(gateway.requests).toHaveLength(0);

      expect((await fetch(`${gateway.origin}/fixtures`, { headers: { cookie } })).status).toBe(200);
      expect((await fetch(`${gateway.origin}/internal-api/journal`, { headers: { cookie, authorization: operatorAuthorization } })).status).toBe(200);
      expect(gateway.requests).toHaveLength(2);
    } finally {
      await gateway.close();
    }
  });

  it("ignores only the malformed cookie and still honours a valid operator session beside it", async () => {
    const gateway = await startRecordedGateway();
    try {
      for (const cookie of [`other=%; operator_session=${operatorToken}`, `operator_session=${operatorToken}; other=%`]) {
        const response = await fetch(`${gateway.origin}/internal/journal`, { headers: { cookie } });
        expect(response.status, cookie).toBe(200);
      }
      expect(gateway.requests).toHaveLength(2);

      const corrupted = await fetch(`${gateway.origin}/internal/journal`, { headers: { cookie: `operator_session=${operatorToken}%` } });
      expect(corrupted.status).toBe(401);
      expect(gateway.requests).toHaveLength(2);
    } finally {
      await gateway.close();
    }
  });
});

describe("operator gateway WebSocket upgrade boundary", () => {
  it.each(malformedCookies)("answers upgrades carrying %s as usual and stays up", async (cookie) => {
    const upgradePaths: string[] = [];
    const upstream = createServer((_request, response) => response.end("ok"));
    upstream.on("upgrade", (request, socket) => {
      upgradePaths.push(request.url ?? "");
      upgradePeer(socket);
      socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: echo\r\n\r\n");
    });
    const gateway = await startGateway(await listen(upstream));
    const refused = connectRaw(gateway.origin);
    const relayed = connectRaw(gateway.origin);

    try {
      await refused.connected;
      refused.socket.write(upgradeHandshake("/internal/operations", { cookie }));
      await refused.received.waitUntil((value) => value.includes("401 Unauthorized"));
      expect(refused.received.text()).not.toContain("Switching Protocols");
      expect(upgradePaths).toEqual([]);

      await relayed.connected;
      relayed.socket.write(upgradeHandshake("/_next/hmr", { cookie }));
      await relayed.received.waitUntil((value) => value.includes("101 Switching Protocols"));
      expect(upgradePaths).toEqual(["/_next/hmr"]);

      expect((await fetch(`${gateway.origin}/health`)).status).toBe(200);
      expect(gateway.process.exitCode).toBeNull();
    } finally {
      refused.socket.destroy();
      relayed.socket.destroy();
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  }, 15_000);

  it("proxies a completed upgrade and keeps echoing bytes across a multi-second hold", async () => {
    const upstream = createServer((request, response) => {
      if (request.url === "/health") return response.end("ok");
      request.resume();
      response.writeHead(404);
      response.end();
    });
    upstream.on("upgrade", (_request, socket) => {
      upgradePeer(socket);
      socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: echo\r\n\r\n");
      socket.on("data", (chunk) => socket.write(chunk));
    });
    const gateway = await startGateway(await listen(upstream));
    const client = connectRaw(gateway.origin);
    const received = client.received;

    try {
      await client.connected;
      client.socket.write(upgradeHandshake("/_next/hmr?id=self-next-react-debug-channel"));
      await received.waitUntil((value) => value.includes("101 Switching Protocols"));
      expect(received.text()).not.toContain("404");

      client.socket.write("ping-immediate");
      await received.waitUntil((value) => value.includes("ping-immediate"));

      // Hold the upgraded connection open for multiple seconds: the pipe must
      // outlive any gateway request/header timeout (Node detaches upgraded
      // sockets from them), which is exactly what Next's debug-channel readable
      // needs before /internal/operations hydration can complete.
      await new Promise((holdResolve) => setTimeout(holdResolve, 3_000));
      client.socket.write("ping-after-hold");
      await received.waitUntil((value) => value.includes("ping-after-hold"));

      expect(gateway.process.exitCode).toBeNull();
      // The peer may already have closed the socket (clean relay teardown);
      // awaiting 'close' on an already-closed socket would hang forever.
      const closing = received.isClosed() ? Promise.resolve() : once(client.socket, "close").catch(() => undefined);
      client.socket.destroy();
      await closing;
      expect(received.isClosed()).toBe(true);
    } finally {
      client.socket.destroy();
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  }, 15_000);

  it("relays an upstream refusal as a raw non-101 answer and stays healthy", async () => {
    const upstream = createServer((request, response) => {
      if (request.url === "/health") return response.end("ok");
      request.resume();
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("no upgrade here");
    });
    const gateway = await startGateway(await listen(upstream));
    const client = connectRaw(gateway.origin);
    const received = client.received;

    try {
      await client.connected;
      client.socket.write(upgradeHandshake("/_next/hmr?id=no-listener"));
      await received.waitUntil((value) => value.includes("404"));
      expect(received.text()).not.toContain("Switching Protocols");
      expect(gateway.process.exitCode).toBeNull();
      expect((await fetch(`${gateway.origin}/health`)).status).toBe(200);
    } finally {
      client.socket.destroy();
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  }, 15_000);

  it("refuses a protected-path upgrade without credentials before contacting the upstream", async () => {
    let upgradeAttempts = 0;
    const upstream = createServer((request, response) => {
      if (request.url === "/health") return response.end("ok");
      request.resume();
      response.writeHead(404);
      response.end();
    });
    upstream.on("upgrade", (_request, socket) => {
      upgradeAttempts += 1;
      upgradePeer(socket);
      socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: echo\r\n\r\n");
    });
    const gateway = await startGateway(await listen(upstream));
    const client = connectRaw(gateway.origin);
    const received = client.received;

    try {
      await client.connected;
      client.socket.write(upgradeHandshake("/internal/operations"));
      await received.waitUntil((value) => value.includes("401"));
      expect(received.text()).not.toContain("Switching Protocols");
      expect(received.text()).toMatch(/www-authenticate: Basic realm="Bet Stats Operator", charset="UTF-8"/i);
      expect(upgradeAttempts).toBe(0);
    } finally {
      client.socket.destroy();
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  }, 15_000);

  it("forwards an authenticated protected-path upgrade upstream and relays the 101", async () => {
    let upgradeAttempts = 0;
    let upgradePath: string | undefined;
    let upstreamAuthorization: string | undefined;
    const upstream = createServer((request, response) => {
      if (request.url === "/health") return response.end("ok");
      request.resume();
      response.writeHead(404);
      response.end();
    });
    upstream.on("upgrade", (request, socket) => {
      upgradeAttempts += 1;
      upgradePath = request.url;
      upstreamAuthorization = request.headers.authorization;
      upgradePeer(socket);
      socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: echo\r\n\r\n");
    });
    const gateway = await startGateway(await listen(upstream));
    const client = connectRaw(gateway.origin);
    const received = client.received;

    try {
      await client.connected;
      client.socket.write(upgradeHandshake("/internal/operations", {
        authorization: `Basic ${Buffer.from("operator:test-password").toString("base64")}`,
      }));
      await received.waitUntil((value) => value.includes("101 Switching Protocols"));
      expect(upgradeAttempts).toBe(1);
      expect(upgradePath).toBe("/internal/operations");
      // The gateway consumed the credentials itself; they are stripped before
      // the upstream hop exactly like on the HTTP path (T-mv2-03).
      expect(upstreamAuthorization).toBeUndefined();
      expect(received.text()).not.toMatch(/www-authenticate/i);
    } finally {
      client.socket.destroy();
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  }, 15_000);

  it("rejects an off-origin or protocol-relative upgrade target with a raw 400 and zero upstream requests", async () => {
    const upstreamRequests: string[] = [];
    const upstream = createServer((request, response) => {
      upstreamRequests.push(request.url ?? "");
      if (request.url === "/health") return response.end("ok");
      request.resume();
      response.writeHead(404);
      response.end();
    });
    upstream.on("upgrade", (request) => {
      upstreamRequests.push(request.url ?? "");
      request.socket.on("error", () => undefined);
      request.socket.destroy();
    });
    const gateway = await startGateway(await listen(upstream));
    const protocolRelative = connectRaw(gateway.origin);
    const absoluteForm = connectRaw(gateway.origin);
    const relativeReceived = protocolRelative.received;
    const absoluteReceived = absoluteForm.received;

    try {
      await protocolRelative.connected;
      protocolRelative.socket.write("GET //evil.example/x HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: dGVzdC1rZXk=\r\nSec-WebSocket-Version: 13\r\n\r\n");
      await relativeReceived.waitUntil((value) => value.includes("400"));
      expect(relativeReceived.text()).not.toContain("Switching Protocols");

      await absoluteForm.connected;
      absoluteForm.socket.write("GET http://evil.example/x HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: dGVzdC1rZXk=\r\nSec-WebSocket-Version: 13\r\n\r\n");
      await absoluteReceived.waitUntil((value) => value.includes("400"));
      expect(absoluteReceived.text()).not.toContain("Switching Protocols");

      expect(upstreamRequests.filter((path) => path !== "/health")).toHaveLength(0);
      expect(gateway.process.exitCode).toBeNull();
    } finally {
      protocolRelative.socket.destroy();
      absoluteForm.socket.destroy();
      await stop(gateway.process);
      await new Promise<void>((resolveClose, rejectClose) => upstream.close((error) => error ? rejectClose(error) : resolveClose()));
    }
  }, 15_000);
});
