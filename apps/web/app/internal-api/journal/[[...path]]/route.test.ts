import { createHash, createHmac } from "node:crypto";

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET, POST } from "./route.js";

const secret = "journal-signing-secret-that-is-long-enough";
const subject = "ops@example.com";
const credential = "operator-credential-long-enough";

const READ = "/internal-api/journal";
const WRITE = "/internal-api/journal/trades";
const WRITE_SEARCH = "?action=RECORD&valueReceiptId=receipt-1&stakeMode=KELLY&kellyFraction=0.25";
const PRIVATE_CACHE = "private, no-store, max-age=0";
/** The host the browser used; it differs from the host under which the web app receives the request. */
const BROWSER_HOST = "gateway.test:8080";
const SAME_ORIGIN = { origin: `http://${BROWSER_HOST}`, "x-operator-gateway-host": BROWSER_HOST };

type Method = "GET" | "POST";

interface SignedRequestOptions {
  readonly method: Method;
  readonly pathname: string;
  readonly search?: string;
  /** What the signature was computed for, when it differs from what is sent. */
  readonly signedMethod?: Method;
  readonly signedSearch?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly omitHeader?: string;
  readonly body?: string;
}

function queryDigest(search: string): string {
  const pairs = [...new URLSearchParams(search).entries()].sort(([leftKey, leftValue], [rightKey, rightValue]) => leftKey.localeCompare(rightKey) || leftValue.localeCompare(rightValue));
  return createHash("sha256").update(new URLSearchParams(pairs).toString(), "utf8").digest("base64url");
}

function sign(method: string, pathname: string, search: string, timestamp: string): string {
  return createHmac("sha256", secret).update(`${subject}\n${timestamp}\n${method}\n${pathname}\n${queryDigest(search)}`, "utf8").digest("base64url");
}

function signedRequest({ method, pathname, search = "", signedMethod = method, signedSearch = search, headers = {}, omitHeader, body }: SignedRequestOptions): NextRequest {
  const timestamp = new Date().toISOString();
  const all = new Headers({ "x-operator-subject": subject, "x-operator-timestamp": timestamp, "x-operator-signature": sign(signedMethod, pathname, signedSearch, timestamp), ...headers });
  if (omitHeader) all.delete(omitHeader);
  return new NextRequest(`http://web.test:3000${pathname}${search}`, { method, headers: all, ...(body === undefined ? {} : { body }) });
}

/** A write that passes every check, so that a single changed property explains each refusal. */
function validWrite(overrides: Partial<SignedRequestOptions> = {}): NextRequest {
  return signedRequest({ method: "POST", pathname: WRITE, search: WRITE_SEARCH, headers: SAME_ORIGIN, ...overrides });
}

const context = (path?: string[]) => ({ params: Promise.resolve(path ? { path } : {}) });

function stubUpstream(implementation: () => Promise<Response> = async () => new Response(JSON.stringify({ state: "EMPTY" }), { status: 200 })) {
  const fetchMock = vi.fn(implementation);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function upstreamCall(fetchMock: ReturnType<typeof stubUpstream>) {
  expect(fetchMock).toHaveBeenCalledOnce();
  const [url, init] = fetchMock.mock.calls[0]! as unknown as [URL, RequestInit];
  return { url, init };
}

async function expectNotFound(response: Response, fetchMock: ReturnType<typeof stubUpstream>) {
  expect(response.status).toBe(404);
  expect(response.headers.get("cache-control")).toBe(PRIVATE_CACHE);
  expect(await response.json()).toEqual({ message: "Not found" });
  expect(fetchMock).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.stubEnv("OPERATOR_PROXY_SIGNING_SECRET", secret);
  vi.stubEnv("OPERATOR_AUTHORIZED_SUBJECTS", subject);
  vi.stubEnv("OPERATOR_CREDENTIAL", credential);
  vi.stubEnv("API_ORIGIN", "http://api.test:3001");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("journal proxy forwarding", () => {
  it("passes a CSV export through byte for byte, with its file name", async () => {
    const csv = new TextEncoder().encode("\uFEFFa;b\r\n");
    const fetchMock = stubUpstream(async () => new Response(csv, { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=\"journal.csv\"" } }));

    const response = await GET(signedRequest({ method: "GET", pathname: `${READ}/export/trades` }), context(["export", "trades"]));

    expect(upstreamCall(fetchMock).url.pathname).toBe("/internal/journal/export/trades");
    expect(response.headers.get("content-disposition")).toContain("journal.csv");
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([...csv]);
  });

  it("forwards a signed read with only the operator credential, without the operator subject", async () => {
    const fetchMock = stubUpstream();

    const response = await GET(signedRequest({ method: "GET", pathname: READ, search: "?receipt=receipt-1" }), context());

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(PRIVATE_CACHE);
    expect(await response.json()).toEqual({ state: "EMPTY" });
    const { url, init } = upstreamCall(fetchMock);
    expect(url.href).toBe("http://api.test:3001/internal/journal?receipt=receipt-1");
    expect(init.method).toBe("GET");
    expect(init.headers).toEqual({ "x-operator-credential": credential });
    expect(init.cache).toBe("no-store");
  });

  it.each([
    ["without Sec-Fetch-Site", {}],
    ["with Sec-Fetch-Site same-origin", { "sec-fetch-site": "same-origin" }],
  ])("forwards a same-origin write %s with the same query and never forwards a body", async (_label, extra) => {
    const fetchMock = stubUpstream(async () => new Response(JSON.stringify({ tradeId: "trade-1" }), { status: 201 }));
    const request = validWrite({ headers: { ...SAME_ORIGIN, ...extra, "content-type": "application/json" }, body: JSON.stringify({ stakeUnits: "100" }) });

    const response = await POST(request, context(["trades"]));

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe(PRIVATE_CACHE);
    const { url, init } = upstreamCall(fetchMock);
    expect(url.href).toBe(`http://api.test:3001/internal/journal/trades${WRITE_SEARCH}`);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "x-operator-credential": credential });
    expect(init.body).toBeUndefined();
    expect(request.bodyUsed).toBe(false);
  });

  it.each([
    ["an https Origin with port 443 against a stamp without a port", "https://gateway.test:443", "gateway.test"],
    ["an http Origin with port 80 against a stamp without a port", "http://gateway.test:80", "gateway.test"],
    ["an Origin without a port against a stamp with the default port", "http://gateway.test", "gateway.test:80"],
  ])("accepts %s", async (_label, origin, host) => {
    const fetchMock = stubUpstream();

    const response = await POST(validWrite({ headers: { origin, "x-operator-gateway-host": host } }), context(["trades"]));

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe("journal proxy signature matrix: every failure is the same 404", () => {
  it.each([
    ["without a signature", { omitHeader: "x-operator-signature" }],
    ["with a wrong signature", { headers: { ...SAME_ORIGIN, "x-operator-signature": "A".repeat(43) } }],
    ["signed for another method", { signedMethod: "GET" as const }],
    ["whose query changed after signing", { signedSearch: WRITE_SEARCH.replace("0.25", "0.125") }],
    ["whose query was added after signing", { signedSearch: "" }],
  ])("refuses a same-origin write %s", async (_label, overrides) => {
    const fetchMock = stubUpstream();

    await expectNotFound(await POST(validWrite(overrides), context(["trades"])), fetchMock);
  });

  it.each([
    ["without a signature", { omitHeader: "x-operator-signature" }],
    ["with a wrong signature", { headers: { "x-operator-signature": "A".repeat(43) } }],
    ["signed for another method", { signedMethod: "POST" as const }],
    ["whose query changed after signing", { search: "?receipt=receipt-2", signedSearch: "?receipt=receipt-1" }],
  ])("refuses a read %s", async (_label, overrides) => {
    const fetchMock = stubUpstream();

    await expectNotFound(await GET(signedRequest({ method: "GET", pathname: READ, ...overrides }), context()), fetchMock);
  });

  it("answers 404, not 403, to an unsigned write from a foreign origin", async () => {
    const fetchMock = stubUpstream();
    const request = validWrite({ headers: { ...SAME_ORIGIN, origin: "http://evil.example" }, omitHeader: "x-operator-signature" });

    await expectNotFound(await POST(request, context(["trades"])), fetchMock);
  });

  it("is disabled without OPERATOR_CREDENTIAL", async () => {
    vi.stubEnv("OPERATOR_CREDENTIAL", undefined);
    const fetchMock = stubUpstream();

    await expectNotFound(await GET(signedRequest({ method: "GET", pathname: READ }), context()), fetchMock);
    await expectNotFound(await POST(validWrite(), context(["trades"])), fetchMock);
  });
});

describe("journal proxy same-origin matrix: a signed write from elsewhere is refused", () => {
  const without = (name: keyof typeof SAME_ORIGIN): Record<string, string> => Object.fromEntries(Object.entries(SAME_ORIGIN).filter(([key]) => key !== name));

  it.each<[string, Record<string, string>]>([
    ["a foreign Origin", { ...SAME_ORIGIN, origin: "http://evil.example" }],
    ["another port of the same host", { ...SAME_ORIGIN, origin: "http://gateway.test:8081" }],
    ["the host of the web app instead of the browser Host", { ...SAME_ORIGIN, origin: "http://web.test:3000" }],
    ["the opaque Origin null", { ...SAME_ORIGIN, origin: "null" }],
    ["no Origin", without("origin")],
    ["no gateway Host stamp", without("x-operator-gateway-host")],
    ["Sec-Fetch-Site same-site", { ...SAME_ORIGIN, "sec-fetch-site": "same-site" }],
    ["Sec-Fetch-Site cross-site", { ...SAME_ORIGIN, "sec-fetch-site": "cross-site" }],
    ["Sec-Fetch-Site none", { ...SAME_ORIGIN, "sec-fetch-site": "none" }],
  ])("refuses %s with SAME_ORIGIN_REQUIRED", async (_label, headers) => {
    const fetchMock = stubUpstream();

    const response = await POST(validWrite({ headers }), context(["trades"]));

    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe(PRIVATE_CACHE);
    expect(await response.json()).toEqual({ code: "SAME_ORIGIN_REQUIRED" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("journal proxy closed route list and upstream failure", () => {
  it.each<[Method, string, string[] | undefined]>([
    ["GET", WRITE, ["trades"]],
    ["POST", READ, undefined],
    ["GET", `${READ}/unknown`, ["unknown"]],
    ["POST", `${READ}/unknown`, ["unknown"]],
    ["POST", `${WRITE}/trade-1`, ["trades", "trade-1"]],
  ])("answers 404 to a signed %s %s", async (method, pathname, path) => {
    const fetchMock = stubUpstream();
    const handler = method === "GET" ? GET : POST;

    await expectNotFound(await handler(signedRequest({ method, pathname, headers: SAME_ORIGIN }), context(path)), fetchMock);
  });

  it.each([
    ["read", () => GET(signedRequest({ method: "GET", pathname: READ }), context())],
    ["write", () => POST(validWrite(), context(["trades"]))],
  ])("reports a failed upstream %s as JOURNAL_UNAVAILABLE", async (_label, call) => {
    const fetchMock = stubUpstream(async () => {
      throw new TypeError("connect ECONNREFUSED");
    });

    const response = await call();

    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control")).toBe(PRIVATE_CACHE);
    expect(await response.json()).toEqual({ code: "JOURNAL_UNAVAILABLE" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
