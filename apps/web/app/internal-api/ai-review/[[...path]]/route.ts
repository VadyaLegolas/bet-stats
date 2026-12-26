import { NextRequest, NextResponse } from "next/server";

import { isSameOriginMutation, verifyIngressRequest } from "../../../../src/security/operator-proxy-authorization";

const PATH_PREFIX = "/internal-api/ai-review";
/** Below the 10 s upstream timeout of the gateway, so the client receives a typed code. */
const UPSTREAM_TIMEOUT_MS = 9_500;
const REVIEW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PICK_KEY = /^c\d{1,3}$/;
const privateHeaders = { "cache-control": "private, no-store, max-age=0" };

const notFound = () => NextResponse.json({ message: "Not found" }, { status: 404, headers: privateHeaders });

/** Closed list of routes. */
function upstreamPath(method: string, segments: readonly string[]): string | null {
  if (segments.length === 0 && (method === "GET" || method === "POST")) return "/internal/ai-review";
  if (method === "GET" && segments.length === 1 && segments[0] === "models") return "/internal/ai-review/models";
  if (method === "GET" && segments.length === 1 && segments[0] === "score") return "/internal/ai-review/score";
  const [id, action, key] = segments;
  if (!id || !REVIEW_ID.test(id)) return null;
  if (method === "GET" && segments.length === 2 && action === "check") return `/internal/ai-review/${id}/check`;
  if ((method === "GET" || method === "POST") && segments.length === 2 && action === "results") return `/internal/ai-review/${id}/results`;
  if (method === "DELETE" && segments.length === 1) return `/internal/ai-review/${id}`;
  if (method === "DELETE" && segments.length === 3 && action === "picks" && PICK_KEY.test(key!)) return `/internal/ai-review/${id}/picks/${key}`;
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
  if (method !== "GET" && !isSameOriginMutation(request.headers)) {
    return NextResponse.json({ code: "SAME_ORIGIN_REQUIRED" }, { status: 403, headers: privateHeaders });
  }
  const upstream = new URL(target, process.env.API_ORIGIN ?? "http://127.0.0.1:3001");
  upstream.search = request.nextUrl.search;
  try {
    const response = await fetch(upstream, { method, headers: { "x-operator-credential": credential }, cache: "no-store", signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    const body = await response.text();
    return new NextResponse(body, { status: response.status, headers: { "content-type": "application/json; charset=utf-8", ...privateHeaders } });
  } catch {
    return NextResponse.json({ code: "AI_REVIEW_UNAVAILABLE" }, { status: 502, headers: privateHeaders });
  }
}

export const GET = proxy;
export const POST = proxy;
export const DELETE = proxy;
