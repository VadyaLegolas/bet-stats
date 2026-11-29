import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const protectedPrefixes = [
  "/internal/pipeline/replay",
  "/internal-api/pipeline/replay",
  "/internal/operations",
  "/internal-api/operations",
  "/internal/journal",
  "/internal-api/journal",
  "/internal/reconciliation",
  "/internal-api/reconciliation",
  "/internal-api/provider-logo",
  // These spend the provider allowance, and the web proxy attaches the operator credential to whatever reaches it.
  "/internal-api/fixtures/sync",
  "/internal-api/fixtures/results-sync",
];
const operatorHeaders = new Set(["x-operator-subject", "x-operator-timestamp", "x-operator-signature", "x-operator-gateway-host"]);

export function isProtectedPath(pathname) {
  return protectedPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function equalText(left, right) {
  const leftDigest = createHash("sha256").update(left, "utf8").digest();
  const rightDigest = createHash("sha256").update(right, "utf8").digest();
  return timingSafeEqual(leftDigest, rightDigest);
}

export function authenticateBasic(header, expectedUsername, expectedPassword) {
  const scheme = typeof header === "string" ? /^Basic +/i.exec(header) : null;
  if (!scheme || !expectedUsername || !expectedPassword) return false;
  const token = header.slice(scheme[0].length);
  if (!token || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(token)) return false;
  let decoded;
  try {
    decoded = Buffer.from(token, "base64").toString("utf8");
  } catch {
    return false;
  }
  if (Buffer.from(decoded, "utf8").toString("base64") !== token) return false;
  return equalText(decoded, `${expectedUsername}:${expectedPassword}`);
}

export function stripOperatorHeaders(input) {
  const output = new Headers(input);
  for (const name of operatorHeaders) output.delete(name);
  return output;
}

export function signedOperatorHeaders({ subject, secret, method, pathname, search, timestamp }) {
  const pairs = [...new URLSearchParams(search).entries()].sort(([ak, av], [bk, bv]) => ak.localeCompare(bk) || av.localeCompare(bv));
  const queryDigest = createHash("sha256").update(new URLSearchParams(pairs).toString(), "utf8").digest("base64url");
  const payload = `${subject}\n${timestamp}\n${method.toUpperCase()}\n${pathname}\n${queryDigest}`;
  return {
    "x-operator-subject": subject,
    "x-operator-timestamp": timestamp,
    "x-operator-signature": createHmac("sha256", secret).update(payload, "utf8").digest("base64url"),
  };
}
