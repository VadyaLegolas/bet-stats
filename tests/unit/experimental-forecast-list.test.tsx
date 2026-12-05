import type { ExperimentalListView } from "@bet-stats/domain";
import { createElement } from "../../apps/web/node_modules/react/index.js";
import { renderToStaticMarkup } from "../../apps/web/node_modules/react-dom/server.js";
import { describe, expect, it } from "vitest";

import { ExperimentalListNotice } from "../../apps/web/app/fixtures/experimental-list.js";
import { loadExperimentalList } from "../../apps/web/app/fixtures/experimental-list-loader.js";
import { FixtureRow, type Fixture } from "../../apps/web/app/fixtures/page.js";

const item = { fixtureId: "fixture-1", leagueMissingResults: 0, oneXTwo: { home: 0.3387, draw: 0.2421, away: 0.4192 } };
const available: ExperimentalListView = { state: "AVAILABLE", generatedAt: "2026-12-05T03:00:00.000Z", stale: false, items: [item] };

const load = (fetchImpl: typeof fetch) => loadExperimentalList({ apiOrigin: "http://api", headers: { "x-eligibility-region": "DE" }, fetchImpl });
const answering = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;

describe("experimental list loader", () => {
  it("passes a served view through and sends the eligibility headers", async () => {
    let seen: { url: string; init: RequestInit | undefined } | undefined;
    await expect(load((async (url: string, init?: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify(available)); }) as unknown as typeof fetch)).resolves.toEqual(available);
    expect(seen?.url).toBe("http://api/experimental-forecasts");
    expect(seen?.init).toMatchObject({ cache: "no-store", headers: { "x-eligibility-region": "DE" } });
  });

  it("keeps the outdated state", async () => {
    await expect(load(answering(JSON.stringify({ state: "OUTDATED" })))).resolves.toEqual({ state: "OUTDATED" });
  });

  it.each([
    ["a network failure", (async () => { throw new Error("down"); }) as unknown as typeof fetch],
    ["a refused request", answering(JSON.stringify(available), 403)],
    ["a body that is not JSON", answering("<html>")],
    ["an unknown state", answering(JSON.stringify({ state: "MAYBE" }))],
    ["no items", answering(JSON.stringify({ ...available, items: undefined }))],
    ["a probability outside its range", answering(JSON.stringify({ ...available, items: [{ ...item, oneXTwo: { home: 2, draw: 0, away: 0 } }] }))],
  ])("is unavailable after %s", async (_name, fetchImpl) => {
    await expect(load(fetchImpl)).resolves.toEqual({ state: "UNAVAILABLE" });
  });
});

const fixture: Fixture = { id: "fixture-1", competition: { id: "league-pl", name: "Premier League", season: "2026/27" }, teams: { home: { id: "h", name: "Chelsea FC" }, away: { id: "a", name: "Liverpool FC" } }, kickoff: "2026-12-12T15:00:00.000Z", status: "SCHEDULED", dataState: { state: "AVAILABLE", reason: "", provider: "football-data", capturedAt: "2026-12-05T00:00:00.000Z", sourceUpdatedAt: null, freshnessThresholdMs: 1, value: null }, providerState: { state: "PRIMARY", provider: "football-data", reason: "", capturedAt: null, lastValidAt: null, retryAllowed: false, receipt: null }, forecast: { probabilities: { home: 0.37, draw: 0.24, away: 0.39 } } };
const row = (experimental?: typeof item) => renderToStaticMarkup(createElement(FixtureRow, { fixture, returnTo: "/fixtures", timeZone: "UTC", experimental }));

describe("fixture row", () => {
  it("adds a second captioned bar with whole percentages", () => {
    const html = row(item);
    for (const text of ["Приложение", "Эксперимент", "37%", "39%", "34%", "24%", "42%", "fixture-forecast--experimental"]) expect(html).toContain(text);
    expect(html).not.toContain("без результата");
  });

  it("says how many results the league misses", () => {
    expect(row({ ...item, leagueMissingResults: 3 })).toContain("Без результата в лиге: 3");
  });

  it("looks as before without an experimental forecast", () => {
    const html = row();
    for (const text of ["Приложение", "Эксперимент", "fixture-forecast--experimental"]) expect(html).not.toContain(text);
  });
});

describe("experimental list notice", () => {
  const notice = (view: ExperimentalListView, shown: number) => renderToStaticMarkup(createElement(ExperimentalListNotice, { view, shown, timeZone: "UTC" }));
  const WARNING = "не прошла отложенную проверку: 11 условий из 12. Это не рекомендация к ставке";

  it("warns above a list that shows experimental numbers", () => {
    const html = notice(available, 1);
    expect(html).toContain(WARNING);
    expect(html).toContain("5 декабря 2026");
    expect(html).not.toContain("мог устареть");
    expect(notice({ ...available, stale: true } as ExperimentalListView, 1)).toContain("мог устареть");
  });

  it("explains hidden numbers of an outdated calculation", () => {
    expect(notice({ state: "OUTDATED" }, 0)).toContain("старше трёх суток, цифры скрыты");
  });

  it("stays silent when nothing is shown or the block is unavailable", () => {
    expect(notice(available, 0)).toBe("");
    expect(notice({ state: "UNAVAILABLE" }, 0)).toBe("");
  });
});
