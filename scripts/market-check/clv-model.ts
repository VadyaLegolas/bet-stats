// CLV of stored value candidates against the public closing prices. Pure: nothing here reads the database or the network.
import type { LeagueCode } from "../strength-experiment/dataset.ts";
import type { PricedMatch } from "./data.ts";
import { closingLineValue, noVig } from "./strategy.ts";

export interface StoredCandidate {
  readonly competition: string; readonly home: string; readonly away: string; readonly kickoff: Date;
  readonly market: string; readonly selection: string; readonly odds: number;
}

const LEAGUE_BY_NAME: Readonly<Record<string, LeagueCode>> = { "Premier League": "en.1", "La Liga": "es.1", "Bundesliga": "de.1", "Serie A": "it.1", "Ligue 1": "fr.1" };

/** football-data.co.uk short name to the name stored by the application. */
export const TEAM_NAMES: Readonly<Record<string, string>> = {
  "Arsenal": "Arsenal FC", "Aston Villa": "Aston Villa FC", "Bournemouth": "AFC Bournemouth", "Brentford": "Brentford FC", "Brighton": "Brighton & Hove Albion FC", "Chelsea": "Chelsea FC",
  "Coventry": "Coventry City FC", "Crystal Palace": "Crystal Palace FC", "Everton": "Everton FC", "Fulham": "Fulham FC", "Hull": "Hull City AFC", "Ipswich": "Ipswich Town FC", "Leeds": "Leeds United FC",
  "Liverpool": "Liverpool FC", "Man City": "Manchester City FC", "Man United": "Manchester United FC", "Newcastle": "Newcastle United FC", "Nott'm Forest": "Nottingham Forest FC", "Sunderland": "Sunderland AFC", "Tottenham": "Tottenham Hotspur FC",
  "Alaves": "Deportivo Alavés", "Ath Bilbao": "Athletic Club", "Ath Madrid": "Club Atlético de Madrid", "Barcelona": "FC Barcelona", "Betis": "Real Betis Balompié", "Celta": "RC Celta de Vigo", "Elche": "Elche CF",
  "Espanol": "RCD Espanyol de Barcelona", "Getafe": "Getafe CF", "La Coruna": "RC Deportivo La Coruña", "Levante": "Levante UD", "Malaga": "Málaga CF", "Osasuna": "CA Osasuna", "Real Madrid": "Real Madrid CF",
  "Santander": "Real Racing Club de Santander", "Sevilla": "Sevilla FC", "Sociedad": "Real Sociedad de Fútbol", "Valencia": "Valencia CF", "Vallecano": "Rayo Vallecano de Madrid", "Villarreal": "Villarreal CF",
  "Augsburg": "FC Augsburg", "Bayern Munich": "FC Bayern München", "Dortmund": "Borussia Dortmund", "Ein Frankfurt": "Eintracht Frankfurt", "Elversberg": "SV 07 Elversberg", "FC Koln": "1. FC Köln", "Freiburg": "SC Freiburg",
  "Hamburg": "Hamburger SV", "Hoffenheim": "TSG 1899 Hoffenheim", "Leverkusen": "Bayer 04 Leverkusen", "M'gladbach": "Borussia Mönchengladbach", "Mainz": "1. FSV Mainz 05", "Paderborn": "SC Paderborn 07", "RB Leipzig": "RB Leipzig",
  "Schalke 04": "FC Schalke 04", "Stuttgart": "VfB Stuttgart", "Union Berlin": "1. FC Union Berlin", "Werder Bremen": "SV Werder Bremen",
  "Atalanta": "Atalanta BC", "Bologna": "Bologna FC 1909", "Cagliari": "Cagliari Calcio", "Como": "Como 1907", "Fiorentina": "ACF Fiorentina", "Frosinone": "Frosinone Calcio", "Genoa": "Genoa CFC", "Inter": "FC Internazionale Milano",
  "Juventus": "Juventus FC", "Lazio": "SS Lazio", "Lecce": "US Lecce", "Milan": "AC Milan", "Monza": "AC Monza", "Napoli": "SSC Napoli", "Parma": "Parma Calcio 1913", "Roma": "AS Roma", "Sassuolo": "US Sassuolo Calcio", "Torino": "Torino FC",
  "Udinese": "Udinese Calcio", "Venezia": "Venezia FC",
  "Angers": "Angers SCO", "Auxerre": "AJ Auxerre", "Brest": "Stade Brestois 29", "Le Havre": "Le Havre AC", "Le Mans": "Le Mans FC", "Lens": "Racing Club de Lens", "Lille": "Lille OSC", "Lorient": "FC Lorient", "Lyon": "Olympique Lyonnais",
  "Marseille": "Olympique de Marseille", "Monaco": "AS Monaco FC", "Nice": "OGC Nice", "Paris FC": "Paris FC", "Paris SG": "Paris Saint-Germain FC", "Rennes": "Stade Rennais FC 1901", "Strasbourg": "RC Strasbourg Alsace", "Toulouse": "Toulouse FC", "Troyes": "ES Troyes AC",
};

/** The database holds some clubs twice, with and without the legal suffix ("Arsenal" and "Arsenal FC"). */
const plain = (name: string) => name.replace(/^AFC /, "").replace(/ (FC|AFC)$/, "");
const sameTeam = (short: string, stored: string) => plain(TEAM_NAMES[short] ?? short) === plain(stored);
const DAY_MS = 86_400_000;
const round = (value: number) => Math.round(value * 1e6) / 1e6;

export type Closing = Readonly<{ fairProbability: number; clv: number }> | "NO_MARKET" | "NO_LEAGUE" | "NOT_FOUND" | "NO_PRICE";

export function closingFor(candidate: StoredCandidate, matches: readonly PricedMatch[]): Closing {
  // MATCH_RESULT is the name early receipts used for 1X2.
  const oneXTwo = candidate.market === "ONE_X_TWO" || candidate.market === "MATCH_RESULT";
  const index = (oneXTwo ? ["HOME", "DRAW", "AWAY"] : candidate.market === "OVER_UNDER_2_5" ? ["OVER_2_5", "UNDER_2_5"] : []).indexOf(candidate.selection);
  if (index < 0) return "NO_MARKET";
  const league = LEAGUE_BY_NAME[candidate.competition];
  if (!league) return "NO_LEAGUE";
  const match = matches.find((entry) => entry.league === league && sameTeam(entry.home, candidate.home) && sameTeam(entry.away, candidate.away)
    && Math.abs(Date.parse(`${entry.date}T12:00:00.000Z`) - candidate.kickoff.getTime()) <= 2 * DAY_MS);
  if (!match) return "NOT_FOUND";
  const prices = oneXTwo ? match.close : match.closeTotal;
  if (!prices) return "NO_PRICE";
  const fairProbability = noVig(prices)[index]!;
  return { fairProbability: round(fairProbability), clv: round(closingLineValue(candidate.odds, fairProbability)) };
}

const REASONS = { NO_MARKET: "такого рынка нет в источнике", NO_LEAGUE: "этого турнира нет в источнике", NOT_FOUND: "матч не найден (ещё не сыгран или не выложен)", NO_PRICE: "цена закрытия не указана" } as const;
const percent = (value: number) => `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;

export function renderClv(candidates: readonly StoredCandidate[], matches: readonly PricedMatch[]): string {
  const rows = candidates.map((candidate) => ({ candidate, closing: closingFor(candidate, matches) }));
  const priced = rows.flatMap((row) => typeof row.closing === "string" ? [] : [row.closing.clv]);
  const average = priced.length === 0 ? "—" : percent(priced.reduce((sum, value) => sum + value, 0) / priced.length);
  return [
    "# CLV кандидатов value по ценам закрытия",
    "",
    "Цены: football-data.co.uk, среднее по букмекерам при закрытии, без маржи. Это не та цена закрытия, что записывается в приложение вручную; в базу отчёт ничего не пишет.",
    "",
    `С ценой закрытия: ${priced.length} из ${rows.length}. Средний CLV: ${average}.`,
    "",
    "| Начало (UTC) | Матч | Рынок | Выбор | Ваш коэффициент | CLV |",
    "|---|---|---|---|---|---|",
    ...rows.map(({ candidate, closing }) => `| ${candidate.kickoff.toISOString().slice(0, 16).replace("T", " ")} | ${candidate.home} — ${candidate.away} | ${candidate.market} | ${candidate.selection} | ${candidate.odds.toFixed(2)} | ${typeof closing === "string" ? REASONS[closing] : percent(closing.clv)} |`),
    "",
  ].join("\n");
}
