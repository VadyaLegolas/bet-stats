import { createElement } from "../../apps/web/node_modules/react/index.js";
import { renderToStaticMarkup } from "../../apps/web/node_modules/react-dom/server.js";
import { describe, expect, it } from "vitest";

import { marketEstimate } from "../../packages/domain/src/odds/market-estimate.js";
import { parseKickoffWindow } from "../../apps/api/src/modules/odds/odds.service.js";
import { loadMarketOutcomes, MarketLine } from "../../apps/web/app/fixtures/market-line.js";
import { FixtureRow, type Fixture } from "../../apps/web/app/fixtures/page.js";
import { EstimatesSection } from "../../apps/web/app/fixtures/[fixtureId]/estimates-section.js";

const book = (submittedAt: string, home: string) => ({ market: "ONE_X_TWO", sourceLabel: "bet365", submittedAt, selections: [{ selection: "HOME", decimalOdds: home }, { selection: "DRAW", decimalOdds: "4" }, { selection: "AWAY", decimalOdds: "4" }] });

describe("market estimate", () => {
  it("takes the newest book and removes the margin", () => {
    const estimate = marketEstimate([book("2027-01-01T10:00:00.000Z", "4"), book("2027-01-02T10:00:00.000Z", "2")]);
    expect(estimate.oneXTwo?.home).toBeCloseTo(0.5, 10);
    expect(estimate.oneXTwo!.home + estimate.oneXTwo!.draw + estimate.oneXTwo!.away).toBeCloseTo(1, 10);
    expect(estimate.over25).toBeNull();
  });

  it("says nothing without odds and keeps an older book when the newest is broken", () => {
    expect(marketEstimate([]).oneXTwo).toBeNull();
    expect(marketEstimate([book("2027-01-01T10:00:00.000Z", "2"), book("2027-01-02T10:00:00.000Z", "1")]).oneXTwo?.home).toBeCloseTo(0.5, 10);
  });

  it("shows the market as the third row on the match page", () => {
    const markup = renderToStaticMarkup(createElement(EstimatesSection, { fixtureId: "f", forecast: undefined, experimental: { state: "UNAVAILABLE" }, books: [book("2027-01-01T10:00:00.000Z", "2")], timeZone: "UTC" }));
    expect(markup.indexOf("Основная модель")).toBeLessThan(markup.indexOf("Экспериментальная"));
    expect(markup.indexOf("Экспериментальная")).toBeLessThan(markup.indexOf("Букмекер без маржи"));
    expect(markup).toContain("<td>50%</td>");
    expect(markup).toContain(`role="region" aria-label="Три оценки рядом — таблица" tabindex="0"`);
  });
});

describe("market line of the match list", () => {
  const range = { from: "2027-01-02T00:00:00.000Z", to: "2027-01-03T00:00:00.000Z" };
  const answering = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("reads the books of the window, including matches already under way", async () => {
    let asked = "";
    const fetchImpl = (async (url: string) => { asked = url; return new Response(JSON.stringify({ items: [{ ...book("2027-01-01T10:00:00.000Z", "2"), fixtureId: "f1" }] })); }) as unknown as typeof fetch;
    const outcomes = await loadMarketOutcomes({ apiOrigin: "http://api", range, headers: {}, fetchImpl });
    expect(outcomes?.get("f1")?.home).toBeCloseTo(0.5, 10);
    expect(new URL(asked).searchParams.get("from")).toBe("2027-01-01T20:00:00.000Z");
  });

  it("is unknown, not empty, when the odds cannot be read", async () => {
    expect(await loadMarketOutcomes({ apiOrigin: "http://api", range, headers: {}, fetchImpl: answering({}, 503) })).toBeUndefined();
    expect(await loadMarketOutcomes({ apiOrigin: "http://api", range, headers: {}, fetchImpl: answering({ wrong: true }) })).toBeUndefined();
  });

  it("puts the bookmaker third and says when no odds were entered", () => {
    const fixture = { id: "f1", competition: { id: "l", name: "Premier League", season: "2026" }, teams: { home: { id: "h", name: "Home" }, away: { id: "a", name: "Away" } }, kickoff: "2027-01-02T15:00:00.000Z", status: "SCHEDULED", dataState: { state: "AVAILABLE" }, providerState: { state: "PRIMARY" }, forecast: { probabilities: { home: 0.5, draw: 0.3, away: 0.2 } } } as unknown as Fixture;
    const experimental = { fixtureId: "f1", oneXTwo: { home: 0.4, draw: 0.3, away: 0.3 }, leagueMissingResults: 0 } as never;
    const row = (market: Parameters<typeof FixtureRow>[0]["market"]) => renderToStaticMarkup(createElement(FixtureRow, { fixture, returnTo: "/fixtures", timeZone: "UTC", experimental, market }));
    const priced = row({ home: 0.55, draw: 0.25, away: 0.2, sourceLabel: "STS", enteredAt: "2027-01-01T10:00:00.000Z" });
    expect(priced.indexOf("Приложение")).toBeLessThan(priced.indexOf("Эксперимент"));
    expect(priced.indexOf("Эксперимент")).toBeLessThan(priced.indexOf("Букмекер без маржи · STS"));
    expect(priced).toContain("55%");
    expect(row(null)).toContain("Букмекер: коэффициенты не введены");
    expect(row(undefined)).not.toContain("Букмекер");
    expect(renderToStaticMarkup(createElement(MarketLine, { values: null }))).not.toContain("%");
  });

  it("accepts only a sane kickoff window", () => {
    expect(parseKickoffWindow(range.from, range.to).lt.toISOString()).toBe(range.to);
    for (const [from, to] of [[undefined, range.to], [range.to, range.from], ["x", range.to], [range.from, "2028-01-01T00:00:00.000Z"]]) expect(() => parseKickoffWindow(from, to)).toThrow();
  });
});
