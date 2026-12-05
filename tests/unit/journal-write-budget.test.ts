import { describe, expect, it } from "vitest";

import { JOURNAL_TRANSACTION_BUDGET_MS } from "../../apps/api/src/modules/journal/journal.repository.js";

/** UPSTREAM_TIMEOUT_MS of the web proxy route for the journal. */
const PROXY_TIMEOUT_MS = 9_000;

describe("journal write budget", () => {
  it("ends the write before the proxy gives up, so a stored trade is not reported as unavailable", () => {
    expect(JOURNAL_TRANSACTION_BUDGET_MS).toBeLessThan(PROXY_TIMEOUT_MS);
  });
});
