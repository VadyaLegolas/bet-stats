import { NextRequest, NextResponse } from "next/server";

import { isCrossOriginBrowserRequest } from "../../../../src/security/operator-proxy-authorization";

/** Below the 10 s upstream timeout of the gateway, so the client receives a typed code. */
const UPSTREAM_TIMEOUT_MS = 9_500;
const privateHeaders = { "cache-control": "private, no-store, max-age=0" };

/** Server-side proxy of the «Загрузить коэффициенты STS» button, protected like the other loading buttons
 * (see results-sync). Nothing from the browser is forwarded. */
export async function POST(request: NextRequest) {
  if (isCrossOriginBrowserRequest(request.headers)) return NextResponse.json({ code: "SAME_ORIGIN_REQUIRED" }, { status: 403, headers: privateHeaders });
  const credential = process.env.OPERATOR_CREDENTIAL;
  if (!credential) return NextResponse.json({ message: "Not found" }, { status: 404, headers: privateHeaders });
  const headers = {
    "x-operator-credential": credential,
    "x-eligibility-region": process.env.ELIGIBILITY_REGION ?? "", "x-age-acknowledged": process.env.ELIGIBILITY_AGE_ACKNOWLEDGED ?? "",
    "x-eligibility-checked-at": process.env.ELIGIBILITY_CHECKED_AT || new Date().toISOString(),
  };
  try {
    const response = await fetch(new URL("/internal/sts-odds", process.env.API_ORIGIN ?? "http://127.0.0.1:3001"), { method: "POST", headers, cache: "no-store", signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    return new NextResponse(await response.text(), { status: response.status, headers: { "content-type": "application/json; charset=utf-8", ...privateHeaders } });
  } catch {
    return NextResponse.json({ code: "STS_ODDS_UNAVAILABLE" }, { status: 502, headers: privateHeaders });
  }
}
