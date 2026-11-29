import { NextRequest, NextResponse } from "next/server";

import { isCrossOriginBrowserRequest } from "../../../../src/security/operator-proxy-authorization";

/** Server-side proxy for the operator-guarded review queue. The gateway asks for the operator password; the direct web
 * port has none and is reachable from the network by operator decision. Here only other sites' browser writes are refused. */
async function proxy(request: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  if (request.method === "POST" && isCrossOriginBrowserRequest(request.headers)) return NextResponse.json({ code: "SAME_ORIGIN_REQUIRED" }, { status: 403 });
  const credential = process.env.OPERATOR_CREDENTIAL;
  if (!credential) return NextResponse.json({ message: "Not found" }, { status: 404 });
  const { path = [] } = await context.params; const upstream = new URL(`/internal/reconciliation/${path.map(encodeURIComponent).join("/")}`, process.env.API_ORIGIN ?? "http://127.0.0.1:3001"); upstream.search = request.nextUrl.search;
  const response = await fetch(upstream, { method: request.method, headers: { "content-type": "application/json", "x-operator-credential": credential }, ...(request.method === "POST" ? { body: await request.text() } : {}), cache: "no-store" });
  return new NextResponse(response.body, { status: response.status, headers: { "content-type": response.headers.get("content-type") ?? "application/json", "cache-control": "private, no-store, max-age=0" } });
}
export const GET = proxy; export const POST = proxy;
