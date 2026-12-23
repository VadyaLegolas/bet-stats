import { describe, expect, it } from "vitest";
import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  authenticateBasic,
  isProtectedPath,
  signedOperatorHeaders,
  stripOperatorHeaders,
  withFrameProtection,
} from "../../infra/operator-gateway/security.mjs";

describe("operator gateway security", () => {
  it.each([
    "/internal/pipeline/replay",
    "/internal/pipeline/replay/abc",
    "/internal-api/pipeline/replay/preview",
    "/internal/operations",
    "/internal/operations/backups/run",
    "/internal-api/operations/overview",
    "/internal/ai-review",
    "/internal-api/ai-review",
    "/internal/bets",
    "/internal/settings",
    "/internal-api/settings",
    "/internal-api/bets",
    "/internal/journal",
    "/internal-api/journal",
    "/internal-api/journal/trades",
    "/internal-api/fixtures/sync",
    "/internal-api/fixtures/sync/",
    "/internal-api/fixtures/results-sync",
    "/internal-api/fixtures/sts-odds",
    "/internal/reconciliation",
    "/internal-api/reconciliation",
    "/internal-api/reconciliation/case-1/approve",
    "/internal-api/provider-logo/reference",
  ])("protects %s", (path) => expect(isProtectedPath(path)).toBe(true));

  it.each([
    "/",
    "/fixtures",
    "/teams/t/evidence",
    "/internal/reconciliations",
    "/internal-api/provider-logos",
    "/internal/pipeline/replayer",
    "/internal-api/pipeline/replay-preview",
    "/internal/operation",
    "/internal-api/operations-backup",
    "/internal/journals",
    "/internal-api/journal-export",
    "/internal-api/fixtures/quota",
    "/internal-api/fixtures/synchronize",
    "/internal-api/fixtures/fixture-1/odds",
  ])(
    "leaves %s public",
    (path) => expect(isProtectedPath(path)).toBe(false),
  );

  it("accepts only the exact Basic credentials", () => {
    const valid = `Basic ${Buffer.from("operator:correct horse battery staple").toString("base64")}`;
    const wrong = `Basic ${Buffer.from("operator:wrong").toString("base64")}`;
    expect(authenticateBasic(valid, "operator", "correct horse battery staple")).toBe(true);
    expect(authenticateBasic(valid.replace("Basic", "basic"), "operator", "correct horse battery staple")).toBe(true);
    expect(authenticateBasic(valid.replace("Basic", "bAsIc"), "operator", "correct horse battery staple")).toBe(true);
    expect(authenticateBasic(wrong, "operator", "correct horse battery staple")).toBe(false);
    expect(authenticateBasic(valid.replace("Basic ", "Basic"), "operator", "correct horse battery staple")).toBe(false);
    expect(authenticateBasic(`${valid}!!!`, "operator", "correct horse battery staple")).toBe(false);
    expect(authenticateBasic(valid.replace("Basic ", "Basic\t"), "operator", "correct horse battery staple")).toBe(false);
    expect(authenticateBasic(undefined, "operator", "correct horse battery staple")).toBe(false);
  });

  it("strips spoofed identity and emits the exact Next verifier signature", () => {
    const stripped = stripOperatorHeaders(new Headers({
      "x-operator-subject": "attacker",
      "x-operator-timestamp": "attacker-timestamp",
      "x-operator-signature": "attacker-signature",
      accept: "application/json",
    }));
    expect(stripped.get("x-operator-subject")).toBeNull();
    expect(stripped.get("x-operator-timestamp")).toBeNull();
    expect(stripped.get("x-operator-signature")).toBeNull();
    expect(stripped.get("accept")).toBe("application/json");
    const timestamp = "2026-08-31T12:00:00.000Z";
    const query = new URLSearchParams([["a", "1"], ["z", "2"]]).toString();
    const digest = createHash("sha256").update(query).digest("base64url");
    const payload = `local-test-operator\n${timestamp}\nPOST\n/internal-api/pipeline/replay/preview\n${digest}`;
    expect(signedOperatorHeaders({ subject: "local-test-operator", secret: "x".repeat(32), method: "POST", pathname: "/internal-api/pipeline/replay/preview", search: "?z=2&a=1", timestamp })).toEqual({
      "x-operator-subject": "local-test-operator",
      "x-operator-timestamp": timestamp,
      "x-operator-signature": createHmac("sha256", "x".repeat(32)).update(payload).digest("base64url"),
    });
  });

  it("strips a client-supplied gateway Host stamp, which the journal proxy compares with Origin", () => {
    const stripped = stripOperatorHeaders(new Headers({
      "X-Operator-Gateway-Host": "evil.example",
      origin: "http://evil.example",
    }));
    expect(stripped.get("x-operator-gateway-host")).toBeNull();
    expect(stripped.get("origin")).toBe("http://evil.example");
  });

  it("compares the complete Basic credential pair with one constant-time operation", () => {
    const source = readFileSync(resolve("infra/operator-gateway/security.mjs"), "utf8");
    expect(source).toContain("return equalText(decoded, `${expectedUsername}:${expectedPassword}`);");
    expect(source).not.toContain("equalText(decoded.slice(0, separator)");
  });
});

describe("operator gateway frame protection headers", () => {
  const denyPolicy = "frame-ancestors 'none'";

  it("adds exactly the two framing headers to an empty set", () => {
    expect(withFrameProtection({})).toEqual({ "x-frame-options": "DENY", "content-security-policy": denyPolicy });
  });

  it("replaces an upstream X-Frame-Options", () => {
    expect(withFrameProtection({ "x-frame-options": "SAMEORIGIN" })["x-frame-options"]).toBe("DENY");
  });

  it("keeps an upstream policy string and appends its own policy as a second value", () => {
    expect(withFrameProtection({ "content-security-policy": "default-src 'self'" })["content-security-policy"])
      .toEqual(["default-src 'self'", denyPolicy]);
  });

  it("keeps every upstream policy of a list and appends its own policy last", () => {
    expect(withFrameProtection({ "content-security-policy": ["default-src 'self'", "script-src 'none'"] })["content-security-policy"])
      .toEqual(["default-src 'self'", "script-src 'none'", denyPolicy]);
  });

  it("still appends its policy when the upstream one carries its own frame-ancestors", () => {
    expect(withFrameProtection({ "content-security-policy": "frame-ancestors *" })["content-security-policy"])
      .toEqual(["frame-ancestors *", denyPolicy]);
  });

  it("returns a new object, leaves the input untouched and preserves the other headers", () => {
    const cookies = ["first=value; Path=/", "second=value; Path=/"];
    const policies = ["default-src 'self'"];
    const input = {
      "content-type": "text/html",
      "set-cookie": cookies,
      "x-frame-options": "SAMEORIGIN",
      "content-security-policy": policies,
    };
    const output = withFrameProtection(input);
    expect(output).not.toBe(input);
    expect(input).toEqual({
      "content-type": "text/html",
      "set-cookie": ["first=value; Path=/", "second=value; Path=/"],
      "x-frame-options": "SAMEORIGIN",
      "content-security-policy": ["default-src 'self'"],
    });
    expect(output["content-type"]).toBe("text/html");
    expect(output["set-cookie"]).toEqual(cookies);
  });
});
