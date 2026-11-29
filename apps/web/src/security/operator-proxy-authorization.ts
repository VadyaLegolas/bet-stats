import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import type { NextRequest } from "next/server";

const REPLAY_PATH_PREFIX = "/internal-api/pipeline/replay";
const MAX_INGRESS_AGE_MS = 5 * 60_000;
const MAX_FUTURE_SKEW_MS = 30_000;
const SUBJECT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;
const SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function normalizeSubject(value: string): string | null {
  const normalized = value.normalize("NFKC").trim();
  return normalized === value && SUBJECT_PATTERN.test(normalized) ? normalized : null;
}

function authorizedSubjects(value: string | undefined): ReadonlySet<string> {
  if (!value) return new Set();
  return new Set(value.split(",").map((subject) => normalizeSubject(subject)).filter((subject): subject is string => subject !== null));
}

function canonicalQueryDigest(search: string): string {
  const pairs = [...new URLSearchParams(search).entries()].sort(([leftKey, leftValue], [rightKey, rightValue]) => leftKey.localeCompare(rightKey) || leftValue.localeCompare(rightValue));
  return createHash("sha256").update(new URLSearchParams(pairs).toString(), "utf8").digest("base64url");
}

function privateDisabledResponse(): null {
  return null;
}

export type VerifiedIngressOperator = Readonly<{ subject: string }>;

/** Verifies the gateway signature of a request under `pathPrefix`; every failure looks the same (null). */
export function verifyIngressRequest(request: NextRequest, pathPrefix: string, now = Date.now()): VerifiedIngressOperator | null {
  const signingSecret = process.env.OPERATOR_PROXY_SIGNING_SECRET;
  const rawSubject = request.headers.get("x-operator-subject");
  const timestamp = request.headers.get("x-operator-timestamp");
  const signature = request.headers.get("x-operator-signature");
  if (!signingSecret || signingSecret.length < 32 || !rawSubject || !timestamp || !signature || !SIGNATURE_PATTERN.test(signature)) return privateDisabledResponse();

  const subject = normalizeSubject(rawSubject);
  const parsedTimestamp = Date.parse(timestamp);
  if (!subject || !Number.isFinite(parsedTimestamp) || now - parsedTimestamp > MAX_INGRESS_AGE_MS || parsedTimestamp - now > MAX_FUTURE_SKEW_MS || !authorizedSubjects(process.env.OPERATOR_AUTHORIZED_SUBJECTS).has(subject)) return privateDisabledResponse();

  const pathname = request.nextUrl.pathname;
  if (!pathname.startsWith(`${pathPrefix}/`) && pathname !== pathPrefix) return privateDisabledResponse();
  const payload = `${subject}\n${timestamp}\n${request.method.toUpperCase()}\n${pathname}\n${canonicalQueryDigest(request.nextUrl.search)}`;
  const expected = Buffer.from(createHmac("sha256", signingSecret).update(payload, "utf8").digest("base64url"), "utf8");
  const presented = Buffer.from(signature, "utf8");
  if (expected.length !== presented.length || !timingSafeEqual(expected, presented)) return privateDisabledResponse();
  return { subject };
}

export function verifyIngressReplayRequest(request: NextRequest, now = Date.now()): VerifiedIngressOperator | null {
  return verifyIngressRequest(request, REPLAY_PATH_PREFIX, now);
}

/**
 * Same-origin check of a mutating request (D-03). The browser sends cached Basic credentials and the operator cookie on
 * its own, and the gateway signs whatever it forwards, so the signature alone does not prove who initiated a write.
 * Fails closed: Sec-Fetch-Site, when present, must be "same-origin" (browsers omit it over plain HTTP outside
 * loopback), and the Origin host must equal the browser Host stamped by the gateway.
 */
export function isSameOriginMutation(headers: Headers): boolean {
  const site = headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return false;
  const origin = headers.get("origin");
  const host = headers.get("x-operator-gateway-host");
  if (!origin || !host) return false;
  return originMatchesHost(origin, host);
}

function originMatchesHost(origin: string, host: string): boolean {
  try {
    const parsed = new URL(origin); // the opaque origin "null" throws
    return parsed.host === new URL(`${parsed.protocol}//${host}`).host;
  } catch {
    return false;
  }
}

/**
 * Cross-origin check for a mutation that is also reachable without the gateway (the manual sync buttons on :3000).
 * It stops other sites from using the visitor's browser; it does not authenticate. A client that sends neither
 * Sec-Fetch-Site nor Origin is a local script, not a browser page, and passes. The browser Host is the gateway stamp
 * when present, otherwise the request's own Host.
 */
export function isCrossOriginBrowserRequest(headers: Headers): boolean {
  const site = headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return true;
  const origin = headers.get("origin");
  if (origin === null) return false;
  const host = headers.get("x-operator-gateway-host") ?? headers.get("host");
  return !host || !originMatchesHost(origin, host);
}
