import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { EvidenceStateNotice } from "./evidence-state-notice";

describe("EvidenceStateNotice", () => {
  it("names the status block through a role that allows a label", () => {
    const html = renderToStaticMarkup(createElement(EvidenceStateNotice, { state: "LIMITED", freshness: "STALE" }));
    expect(html).toMatch(/^<div role="group" aria-label="Статус доказательств"><p>Исторические доказательства неактуальны/u);
  });
});
