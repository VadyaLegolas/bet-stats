import { NextRequest, NextResponse } from "next/server";

import { isCrossOriginBrowserRequest } from "../../../../src/security/operator-proxy-authorization";

/** Server-side proxy for the operator-guarded manual results publication. The browser never
 * holds the operator credential; without it the route answers the same fail-closed 404 as the API.
 * The gateway asks for the operator password; the direct web port has none and is reachable from the
 * network by operator decision. Here only other sites' browser requests are refused. */
async function proxy(request: NextRequest) {
  if (isCrossOriginBrowserRequest(request.headers)) return NextResponse.json({ code: "SAME_ORIGIN_REQUIRED" }, { status: 403 });
  const credential = process.env.OPERATOR_CREDENTIAL;
  if (!credential) return NextResponse.json({ message: "Not found" }, { status: 404 });
  const upstream = new URL("/internal/fixtures/results-sync", process.env.API_ORIGIN ?? "http://127.0.0.1:3001");
  const response = await fetch(upstream, { method: "POST", headers: { "content-type": "application/json", "x-operator-credential": credential }, body: await request.text(), cache: "no-store" });
  return new NextResponse(response.body, { status: response.status, headers: { "content-type": response.headers.get("content-type") ?? "application/json", "cache-control": "private, no-store, max-age=0" } });
}

export const POST = proxy;
