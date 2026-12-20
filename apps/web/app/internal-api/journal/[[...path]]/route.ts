import { NextRequest, NextResponse } from "next/server";

import { isSameOriginMutation, verifyIngressRequest } from "../../../../src/security/operator-proxy-authorization";

const PATH_PREFIX = "/internal-api/journal";
/** Below the 10 s upstream timeout of the gateway, so the client receives a typed code. */
const UPSTREAM_TIMEOUT_MS = 9_000;
const privateHeaders = { "cache-control": "private, no-store, max-age=0" };

const notFound = () => NextResponse.json({ message: "Not found" }, { status: 404, headers: privateHeaders });

/** Closed list of routes: the read with no segments, the two CSV exports and the single write. */
function upstreamPath(method: string, segments: readonly string[]): string | null {
  if (method === "GET" && segments.length === 0) return "/internal/journal";
  if (method === "GET" && segments.join("/") === "export/trades") return "/internal/journal/export/trades";
  if (method === "GET" && segments.join("/") === "export/forecasts") return "/internal/journal/export/forecasts";
  if (method === "POST" && segments.length === 1 && segments[0] === "trades") return "/internal/journal/trades";
  return null;
}

async function proxy(request: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  const authorization = verifyIngressRequest(request, PATH_PREFIX);
  const credential = process.env.OPERATOR_CREDENTIAL;
  if (!authorization || !credential) return notFound();
  const { path = [] } = await context.params;
  const method = request.method.toUpperCase();
  const target = upstreamPath(method, path);
  if (target === null) return notFound();
  if (method === "POST" && !isSameOriginMutation(request.headers)) {
    return NextResponse.json({ code: "SAME_ORIGIN_REQUIRED" }, { status: 403, headers: privateHeaders });
  }
  const upstream = new URL(target, process.env.API_ORIGIN ?? "http://127.0.0.1:3001");
  upstream.search = request.nextUrl.search;
  // Only the operator credential travels upstream: the request body is neither read nor forwarded (D-01), and the
  // operator subject stays here because the journal stores no identity.
  try {
    const response = await fetch(upstream, { method, headers: { "x-operator-credential": credential }, cache: "no-store", signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    const body = await response.arrayBuffer();
    const disposition = response.headers.get("content-disposition");
    const headers = { "content-type": response.headers.get("content-type") ?? "application/json; charset=utf-8", ...(disposition ? { "content-disposition": disposition } : {}), ...privateHeaders };
    return new NextResponse(body, { status: response.status, headers });
  } catch {
    return NextResponse.json({ code: "JOURNAL_UNAVAILABLE" }, { status: 502, headers: privateHeaders });
  }
}

export const GET = proxy;
export const POST = proxy;
