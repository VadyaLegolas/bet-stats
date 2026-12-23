import { describe, expect, it, vi } from "vitest";

import { PropLineError, americanToDecimal, fetchStsOdds, findEvent, nameFit, readEvents } from "../../apps/api/src/modules/sts-odds/prop-line.js";

const now = new Date("2026-12-23T10:30:00.000Z");
const fresh = "2026-12-23T10:27:08.779348Z";
const market = (key: string, prices: Record<string, number>, patch = {}) => ({
  key, last_update: fresh, period: null, team: null, suspended_at: null,
  outcomes: Object.entries(prices).map(([name, price]) => ({ name, price, point: null })), ...patch,
});
const total = (point: number, over: number, under: number, patch = {}) => ({
  ...market("totals", {}, patch), outcomes: [{ name: "Over", price: over, point }, { name: "Under", price: under, point }],
});
const event = (patch: Record<string, unknown> = {}, markets: unknown[] = [market("h2h", { "Aston Villa": 125, Leeds: 220, Draw: 225 })]) => ({
  home_team: "Aston Villa", away_team: "Leeds United", commence_time: "2026-12-26T12:30:00Z", live: false, bookmakers: [{ key: "sts", markets }], ...patch,
});
const fixture = (home: string, away: string, kickoff = "2026-12-26T12:30:00Z") => ({ id: "f", home, away, kickoff: new Date(kickoff) });

describe("americanToDecimal", () => {
  // Pairs seen on 2026-12-23 in PropLine and on sts.pl.
  it.each([[125, "2.25"], [-111, "1.90"], [-139, "1.72"], [-175, "1.57"], [425, "5.25"], [-118, "1.85"], [900, "10.00"], [-5000, "1.02"]])("%s is %s", (american, decimal) => {
    expect(americanToDecimal(american)).toBe(decimal);
  });
  it("restores every two-decimal price", () => {
    for (let cents = 101; cents <= 2000; cents += 1) {
      const decimal = cents / 100;
      const american = decimal >= 2 ? Math.round((decimal - 1) * 100) : -Math.round(100 / (decimal - 1));
      expect(americanToDecimal(american)).toBe(decimal.toFixed(2));
    }
  });
  it.each([[0], [50], [Number.NaN], ["125"], [null]])("refuses %s", (value) => expect(americanToDecimal(value)).toBeNull());
});

describe("nameFit", () => {
  it.each([
    ["Paris Saint-Germain FC", "PSG"], ["1. FC Köln", "FC Koln"], ["FC Bayern München", "Bayern Munich"], ["FC Internazionale Milano", "Inter Milan"], ["AC Milan", "AC Milan"],
    ["Olympique Lyonnais", "Olympique Lyon"], ["Stade Rennais FC 1901", "Stade Rennes"], ["Stade Brestois 29", "Stade Brest"], ["Lille OSC", "LOSC Lille"], ["Racing Club de Lens", "RC Lens"],
    ["RC Deportivo La Coruña", "Deportivo A Coruna"], ["Athletic Club", "Athletic Bilbao"], ["Real Racing Club de Santander", "Racing Santander"], ["Real Betis Balompié", "Real Betis"],
    ["SK Slavia Praha", "Slavia Prague"], ["Sporting Clube de Portugal", "Sporting Lisbon"], ["PAE AEK", "AEK Athens"], ["FK Bodø/Glimt", "Bodo-Glimt"], ["Sabah FK", "Sabah Baku"], ["PSV", "PSV Eindhoven"],
    ["Brighton & Hove Albion FC", "Brighton"], ["Nottingham Forest FC", "Nottingham"], ["1. FSV Mainz 05", "FSV Mainz"], ["Borussia Mönchengladbach", "Borussia Monchengladbach"],
  ])("%s fits %s", (ours, theirs) => expect(nameFit(ours, theirs)).toBeGreaterThan(0));
  it.each([["Manchester United FC", "Manchester City"], ["Real Madrid CF", "Real Sociedad"], ["Borussia Dortmund", "Borussia Monchengladbach"], ["Athletic Club", "Atletico Madrid"], ["1. FC Union Berlin", "FC Koln"]])("%s does not fit %s", (ours, theirs) => expect(nameFit(ours, theirs)).toBe(0));
  it("tells city rivals with a shared word apart", () => {
    expect(nameFit("Paris FC", "Paris FC")).toBeGreaterThan(nameFit("Paris FC", "PSG"));
    expect(nameFit("AC Milan", "AC Milan")).toBeGreaterThan(nameFit("AC Milan", "Inter Milan"));
  });
});

describe("readEvents", () => {
  it("reads the three markets and ignores team totals, halves and other lines", () => {
    expect(readEvents([event({}, [
      market("h2h", { "Aston Villa": 500, Leeds: 500, Draw: 120 }, { period: "1h" }),
      market("h2h", { "Aston Villa": 125, Leeds: 220, Draw: 225 }),
      total(2.5, 350, -500, { team: "Aston Villa" }), total(3.5, 225, -286), total(2.5, -111, -111),
      market("both_teams_to_score", { Yes: -139, No: 110 }),
    ])], now)).toEqual([{ home: "Aston Villa", away: "Leeds", kickoff: "2026-12-26T12:30:00Z", odds: { HOME: "2.25", DRAW: "3.25", AWAY: "3.20", OVER_2_5: "1.90", UNDER_2_5: "1.90", YES: "1.72", NO: "2.10" } }]);
  });
  it("puts prices on the right side when the outcomes come in another order", () => {
    expect(readEvents([event({}, [market("h2h", { Leeds: 220, Draw: 225, "Aston Villa": 125 })])], now)[0]?.odds).toEqual({ HOME: "2.25", DRAW: "3.25", AWAY: "3.20" });
    expect(readEvents([event({ home_team: "Paris Saint-Germain", away_team: "Paris FC" }, [market("h2h", { "Paris FC": 900, PSG: -500, Draw: 500 })])], now)[0]?.odds.HOME).toBe("1.20");
  });
  it.each([
    ["suspended", { suspended_at: fresh }], ["older than an hour", { last_update: "2026-12-23T09:29:00Z" }], ["without a time", { last_update: null }],
    ["incomplete", { outcomes: [{ name: "Aston Villa", price: 125 }, { name: "Leeds", price: 220 }] }],
  ])("leaves out a market that is %s", (_label, patch) => {
    expect(readEvents([event({}, [market("h2h", { "Aston Villa": 125, Leeds: 220, Draw: 225 }, patch)])], now)[0]?.odds).toEqual({});
  });
  it("skips started matches, unclear sides and malformed answers", () => {
    expect(readEvents([event({ live: true }), event({ commence_time: "2026-12-23T10:00:00Z" }), event({ home_team: "Alpha", away_team: "Beta" }), event({ bookmakers: [] }), null, "x"], now)).toEqual([]);
    expect(readEvents({ detail: "x" }, now)).toEqual([]);
  });
});

describe("findEvent", () => {
  const events = readEvents([event(), event({ home_team: "Leeds United", away_team: "Aston Villa" }, [market("h2h", { Leeds: 100, "Aston Villa": 200, Draw: 225 })])], now);
  it("matches both sides and the kickoff", () => {
    expect(findEvent(fixture("Aston Villa FC", "Leeds United FC"), events)?.odds.HOME).toBe("2.25");
    expect(findEvent(fixture("Leeds United FC", "Aston Villa FC"), events)?.odds.HOME).toBe("2.00");
    expect(findEvent(fixture("Aston Villa FC", "Leeds United FC", "2026-12-27T12:30:00Z"), events)).toBeNull();
    expect(findEvent(fixture("Aston Villa FC", "Chelsea FC"), events)).toBeNull();
  });
  it("does not choose between two equal matches", () => {
    expect(findEvent(fixture("Aston Villa FC", "Leeds United FC"), readEvents([event(), event()], now))).toBeNull();
  });
});

describe("fetchStsOdds", () => {
  const call = (fetchImpl: typeof fetch) => fetchStsOdds({ fetchImpl, apiKey: "secret-key", sport: "soccer_epl" });
  it("sends the key in a header only", async () => {
    const fetchImpl = vi.fn(async () => new Response("[]"));
    await expect(call(fetchImpl as never)).resolves.toEqual([]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain("secret-key");
    expect(url).toContain("bookmakers=sts");
    expect(init.headers).toEqual({ "x-api-key": "secret-key" });
  });
  it.each([[401, "KEY_REJECTED"], [403, "KEY_REJECTED"], [429, "RATE_LIMITED"], [500, "PROVIDER_FAILED"], [200, "PROVIDER_FAILED"]])("HTTP %s is %s", async (status, code) => {
    await expect(call((async () => new Response("{}", { status })) as never)).rejects.toEqual(new PropLineError(code as never));
  });
  it("hides a network error", async () => {
    await expect(call((async () => { throw new Error("secret-key"); }) as never)).rejects.toThrow("PROVIDER_FAILED");
  });
});
