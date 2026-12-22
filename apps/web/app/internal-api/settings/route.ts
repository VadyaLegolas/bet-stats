import { NextRequest, NextResponse } from "next/server";

import { isSameOriginMutation, verifyIngressRequest } from "../../../src/security/operator-proxy-authorization";

const PATH_PREFIX = "/internal-api/settings";
/** Below the 10 s upstream timeout of the gateway, so the client receives a typed code. */
const UPSTREAM_TIMEOUT_MS = 9_000;
const privateHeaders = { "cache-control": "private, no-store, max-age=0" };

async function proxy(request: NextRequest) {
  const authorization = verifyIngressRequest(request, PATH_PREFIX);
  const credential = process.env.OPERATOR_CREDENTIAL;
  if (!authorization || !credential) return NextResponse.json({ message: "Not found" }, { status: 404, headers: privateHeaders });
  const method = request.method.toUpperCase();
  if (method === "POST" && !isSameOriginMutation(request.headers)) {
    return NextResponse.json({ code: "SAME_ORIGIN_REQUIRED" }, { status: 403, headers: privateHeaders });
  }
  const upstream = new URL("/internal/settings", process.env.API_ORIGIN ?? "http://127.0.0.1:3001");
  upstream.search = request.nextUrl.search;
  // The write travels in the signed query; a request body is neither read nor forwarded.
  try {
    const response = await fetch(upstream, { method, headers: { "x-operator-credential": credential }, cache: "no-store", signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    const body = await response.text();
    return new NextResponse(body, { status: response.status, headers: { "content-type": "application/json; charset=utf-8", ...privateHeaders } });
  } catch {
    return NextResponse.json({ code: "SETTINGS_UNAVAILABLE" }, { status: 502, headers: privateHeaders });
  }
}

export const GET = proxy;
export const POST = proxy;
