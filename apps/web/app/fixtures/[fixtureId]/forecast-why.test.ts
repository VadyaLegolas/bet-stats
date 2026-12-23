import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ForecastWhy } from "./forecast-why";

const side = (applied: number) => ({
  multiplier: 1 + applied,
  components: Object.fromEntries(["goalRates", "elo", "form", "venue", "rest", "h2h"].map((kind) => [kind, { signal: 0, weight: 0.1, applied: kind === "form" ? applied : 0, bounds: [-0.2, 0.2] }])),
});

describe("ForecastWhy", () => {
  it("shows the signed contribution of every factor and the expected goals of both teams", () => {
    const html = renderToStaticMarkup(createElement(ForecastWhy, { receipt: { expectedGoals: { home: 1.431, away: 1.009 }, adjustments: { home: side(0.042), away: side(-0.083) } } }));
    for (const text of ["Почему такой прогноз", "Форма", "+4.2%", "-8.3%", "1.43", "1.01", "Личные встречи"]) expect(html).toContain(text);
    expect(html).toContain(`role="region" aria-label="Почему такой прогноз — таблица факторов" tabindex="0"`);
  });

  it("renders nothing for a receipt without adjustments", () => {
    expect(renderToStaticMarkup(createElement(ForecastWhy, { receipt: {} }))).toBe("");
  });
});
