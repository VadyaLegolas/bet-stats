// football-data.co.uk results with bookmaker prices: one CSV per league and season.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { LeagueCode, Match } from "../strength-experiment/dataset.ts";

export const SOURCE = "https://www.football-data.co.uk/mmz4281";
export const CACHE_DIR = join(import.meta.dirname, "..", "..", ".cache", "football-data");
export const MANIFEST_PATH = join(import.meta.dirname, "manifest.json");
export const SEASONS = ["2324", "2425", "2526"] as const;
export const DIVISIONS: Readonly<Record<string, LeagueCode>> = { E0: "en.1", SP1: "es.1", D1: "de.1", I1: "it.1", F1: "fr.1" };

/** Decimal prices of one bookmaker column set; null when any of them is missing. */
export type Prices = readonly number[] | null;
export interface PricedMatch extends Match {
  /** Market average before the match, then at kickoff: home, draw, away. */
  readonly pre: Prices; readonly close: Prices;
  /** The best price of any tracked bookmaker before the match. */
  readonly best: Prices; readonly bestTotal: Prices;
  /** Over 2.5, under 2.5. */
  readonly preTotal: Prices; readonly closeTotal: Prices;
}

export const seasonLabel = (code: string) => `20${code.slice(0, 2)}-${code.slice(2)}`;

/** The files hold no quoted commas, so a plain split is enough; a row without a final score is skipped. */
export function parseSeason(text: string, league: LeagueCode, season: string): PricedMatch[] {
  const [head, ...lines] = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim() !== "");
  const columns = head!.split(",");
  for (const name of ["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG"]) if (!columns.includes(name)) throw new Error(`MARKET_COLUMN_MISSING: ${name}`);
  return lines.flatMap((line) => {
    const cells = line.split(",");
    const value = (name: string) => cells[columns.indexOf(name)]?.trim() ?? "";
    const prices = (...names: string[]): Prices => {
      const numbers = names.map((name) => Number(value(name)));
      return numbers.every((number) => Number.isFinite(number) && number > 1) ? numbers : null;
    };
    const date = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/.exec(value("Date"));
    if (!date || value("FTHG") === "" || value("FTAG") === "") return [];
    return [{
      league, season,
      date: `${date[3]!.length === 2 ? `20${date[3]}` : date[3]}-${date[2]}-${date[1]}`,
      home: value("HomeTeam"), away: value("AwayTeam"), homeGoals: Number(value("FTHG")), awayGoals: Number(value("FTAG")),
      pre: prices("AvgH", "AvgD", "AvgA"), best: prices("MaxH", "MaxD", "MaxA"), bestTotal: prices("Max>2.5", "Max<2.5"), close: prices("AvgCH", "AvgCD", "AvgCA"),
      preTotal: prices("Avg>2.5", "Avg<2.5"), closeTotal: prices("AvgC>2.5", "AvgC<2.5"),
    }];
  });
}

export function loadMatches(): PricedMatch[] {
  return SEASONS.flatMap((season) => Object.entries(DIVISIONS).flatMap(([division, league]) => {
    const path = join(CACHE_DIR, season, `${division}.csv`);
    if (!existsSync(path)) throw new Error(`MARKET_DATA_MISSING: run node scripts/market-check/fetch.ts first (${season}/${division}.csv)`);
    return parseSeason(readFileSync(path, "utf8"), league, seasonLabel(season));
  }));
}
