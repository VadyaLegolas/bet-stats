import { createHmac } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

/** The host name the browser used, from its Host header. `request.url` carries the listen address of the server. */
function browserHostname(host: string | null): string | null {
  if (!host) return null;
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  // A closed choice, never a path taken from the request: the redirect carries the operator token.
  const to = request.nextUrl.searchParams.get("to");
  const pathname = to === "journal" ? "/internal/journal" : to === "bets" ? "/internal/bets" : to === "ai" ? "/internal/ai-review" : to === "settings" ? "/internal/settings" : "/internal/operations";
  const secret = process.env.OPERATOR_PROXY_SIGNING_SECRET;
  const username = process.env.OPERATOR_BASIC_USERNAME;
  const password = process.env.OPERATOR_BASIC_PASSWORD;
  const gatewayPort = process.env.GATEWAY_PORT || "8080";
  const hostname = browserHostname(request.headers.get("host"));

  // A browser that came through the gateway is already there and signed in: a relative location keeps its address.
  // The same answer, without a token, serves a deployment without gateway credentials and an unusable Host.
  if (request.headers.has("x-operator-gateway-host") || !secret || !username || !password || !hostname) {
    return new NextResponse(null, { status: 307, headers: { location: pathname } });
  }

  const token = createHmac("sha256", secret).update(`${username}:${password}`).digest("base64url");
  const search = new URLSearchParams(request.nextUrl.searchParams);
  search.delete("to");
  search.set("operator_token", token);

  return NextResponse.redirect(`${request.nextUrl.protocol}//${hostname}:${gatewayPort}${pathname}?${search.toString()}`);
}

export const dynamic = "force-dynamic";
