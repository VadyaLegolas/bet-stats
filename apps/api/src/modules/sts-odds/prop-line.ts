/** The only place that talks to PropLine, plus the pure reading of its answer. The key is never logged or returned. */

const BASE_URL = "https://api.prop-line.com/v1";
/** Below the 9.5 s of the web proxy, so the client receives a typed code. */
const TIMEOUT_MS = 8_000;
const BOOKMAKER = "sts";
const KICKOFF_TOLERANCE_MS = 2 * 60 * 60 * 1000;
/** PropLine re-reads the book every few minutes; an older price may no longer be on offer. */
const MAX_PRICE_AGE_MS = 60 * 60 * 1000;

/** football-data.org competition code -> PropLine sport key. */
export const SPORT_BY_COMPETITION: Readonly<Record<string, string>> = {
  PL: "soccer_epl", PD: "soccer_la_liga", BL1: "soccer_bundesliga", SA: "soccer_serie_a", FL1: "soccer_ligue_1", CL: "soccer_uefa_champions_league",
};

export type PropLineErrorCode = "KEY_REJECTED" | "RATE_LIMITED" | "PROVIDER_FAILED";

export class PropLineError extends Error {
  constructor(readonly code: PropLineErrorCode) {
    super(code);
  }
}

export type StsEvent = Readonly<{ home: string; away: string; kickoff: string; odds: Readonly<Record<string, string>> }>;
export type OurFixture = Readonly<{ id: string; home: string; away: string; kickoff: Date }>;

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? value as Record<string, unknown> : {});
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(record) : []);

/** PropLine quotes American odds; STS itself uses two decimals, and rounding restores them exactly. */
export function americanToDecimal(price: unknown): string | null {
  if (typeof price !== "number" || !Number.isFinite(price) || Math.abs(price) < 100) return null;
  const decimal = (price > 0 ? 1 + price / 100 : 1 + 100 / -price).toFixed(2);
  return Number(decimal) > 1 ? decimal : null;
}

const NOISE = new Set(["fc", "afc", "acf", "cfc", "cf", "ac", "as", "sc", "ssc", "ss", "us", "ca", "rc", "rcd", "cd", "ud", "sv", "sk", "fk", "kv", "vfb", "vfl", "tsg", "fsv", "bv", "bc", "ogc", "osc", "losc", "pae", "club", "calcio", "de", "la", "a", "the"]);
const SAME_WORD: Readonly<Record<string, string>> = {
  psg: "paris saint germain", cologne: "koln", munich: "munchen", inter: "internazionale", milan: "milano", lyon: "lyonnais",
  rennes: "rennais", brest: "brestois", prague: "praha", lisbon: "portugal",
};

export function nameTokens(name: string): readonly string[] {
  const words = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ø/g, "o").replace(/ß/g, "ss").replace(/ł/g, "l").match(/[a-z0-9]+/g) ?? [];
  return [...new Set(words.filter((word) => !NOISE.has(word) && !/^\d+$/.test(word)).flatMap((word) => (SAME_WORD[word] ?? word).split(" ")))];
}

/** Zero unless every word of the shorter name is in the longer one; then the share of common words, so «Paris FC» prefers itself to «PSG». */
export function nameFit(left: string, right: string): number {
  const [a, b] = [nameTokens(left), nameTokens(right)];
  const common = a.filter((word) => b.includes(word)).length;
  return common === 0 || common < Math.min(a.length, b.length) ? 0 : common / (a.length + b.length - common);
}

function readOdds(market: Record<string, unknown> | undefined, now: Date): Record<string, unknown>[] | null {
  if (!market || market.suspended_at) return null;
  const age = now.getTime() - Date.parse(String(market.last_update));
  return age <= MAX_PRICE_AGE_MS ? list(market.outcomes) : null;
}

/** Null for a match that has started or whose home side is unclear. A market is taken only whole. */
function readEvent(event: Record<string, unknown>, now: Date): StsEvent | null {
  const kickoff = String(event.commence_time);
  if (event.live === true || !(Date.parse(kickoff) > now.getTime())) return null;
  const book = list(event.bookmakers).find((entry) => entry.key === BOOKMAKER);
  // Team totals and halves share the market key with the match line.
  const markets = list(book?.markets).filter((market) => !market.team && !market.period);
  const result = markets.find((market) => market.key === "h2h");
  const [first, second] = list(result?.outcomes).filter((outcome) => outcome.name !== "Draw").map((outcome) => String(outcome.name));
  if (first === undefined || second === undefined) return null;
  const [eventHome, eventAway] = [String(event.home_team), String(event.away_team)];
  const straight = nameFit(eventHome, first) + nameFit(eventAway, second);
  const crossed = nameFit(eventHome, second) + nameFit(eventAway, first);
  if (straight === crossed) return null;
  const [home, away] = straight > crossed ? [first, second] : [second, first];

  const odds: Record<string, string> = {};
  const take = (market: Record<string, unknown> | undefined, selections: readonly (readonly [string, string])[]) => {
    const outcomes = readOdds(market, now);
    if (!outcomes) return;
    const prices = selections.map(([selection, name]) => [selection, americanToDecimal(outcomes.find((outcome) => outcome.name === name)?.price)] as const);
    if (prices.every(([, price]) => price !== null)) Object.assign(odds, Object.fromEntries(prices));
  };
  take(result, [["HOME", home], ["DRAW", "Draw"], ["AWAY", away]]);
  take(markets.find((market) => market.key === "totals" && list(market.outcomes).length > 0 && list(market.outcomes).every((outcome) => outcome.point === 2.5)), [["OVER_2_5", "Over"], ["UNDER_2_5", "Under"]]);
  take(markets.find((market) => market.key === "both_teams_to_score"), [["YES", "Yes"], ["NO", "No"]]);
  return { home, away, kickoff, odds };
}

export function readEvents(payload: unknown, now: Date): readonly StsEvent[] {
  return list(payload).map((event) => readEvent(event, now)).filter((event) => event !== null);
}

/** Both names and the kickoff must fit; two equally good matches count as not found. */
export function findEvent(fixture: OurFixture, events: readonly StsEvent[]): StsEvent | null {
  const ranked = events
    .filter((event) => Math.abs(Date.parse(event.kickoff) - fixture.kickoff.getTime()) <= KICKOFF_TOLERANCE_MS)
    .map((event) => ({ event, home: nameFit(fixture.home, event.home), away: nameFit(fixture.away, event.away) }))
    .filter(({ home, away }) => home > 0 && away > 0)
    .sort((left, right) => right.home + right.away - left.home - left.away);
  const [best, next] = ranked;
  if (!best || (next && next.home + next.away === best.home + best.away)) return null;
  return best.event;
}

export async function fetchStsOdds(input: { fetchImpl: typeof fetch; apiKey: string; sport: string }): Promise<unknown> {
  const query = new URLSearchParams({ markets: "h2h,totals,both_teams_to_score", bookmakers: BOOKMAKER });
  let status: number;
  try {
    const response = await input.fetchImpl(`${BASE_URL}/sports/${input.sport}/odds?${query}`, { headers: { "x-api-key": input.apiKey }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    status = response.status;
    if (response.ok) {
      const payload: unknown = await response.json();
      if (Array.isArray(payload)) return payload;
    }
  } catch {
    throw new PropLineError("PROVIDER_FAILED");
  }
  throw new PropLineError(status === 401 || status === 403 ? "KEY_REJECTED" : status === 429 ? "RATE_LIMITED" : "PROVIDER_FAILED");
}
