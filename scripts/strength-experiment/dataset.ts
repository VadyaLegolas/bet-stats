import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export type LeagueCode = "en.1" | "es.1" | "de.1" | "it.1" | "fr.1";

export const LEAGUES: readonly LeagueCode[] = ["en.1", "es.1", "de.1", "it.1", "fr.1"];
export const SEASONS = ["2018-19", "2019-20", "2020-21", "2021-22", "2022-23", "2023-24", "2024-25", "2025-26"] as const;
/** Pinned openfootball/football.json commit (design, "Данные"). */
export const DATA_COMMIT = "e6744429ee395bc86f247348c6184bb08d4eb361";

export interface Match { league: LeagueCode; season: string; date: string; home: string; away: string; homeGoals: number; awayGoals: number }
export interface Excluded { league: LeagueCode; season: string; date: string; home: string; away: string; reason: "NO_SCORE" | "CANCELLED" }
export interface Manifest { commit: string; files: Record<string, { sha256: string; bytes: number }> }
export type AliasTable = Readonly<Record<LeagueCode, Readonly<Record<string, string>>>>;

const here = import.meta.dirname;
export const MANIFEST_PATH = join(here, "manifest.json");
export const ALIASES_PATH = join(here, "aliases.json");
export const DEFAULT_CACHE_DIR = join(here, "../../.cache/openfootball", DATA_COMMIT);

export const fileKey = (season: string, league: LeagueCode) => `${season}/${league}.json`;
export const sha256 = (content: Buffer) => createHash("sha256").update(content).digest("hex");

function fail(code: string, detail: string): never {
  throw new Error(`${code}: ${detail}`);
}

function goals(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** The two score forms present in the pinned data. The bare array occurs only for goalless draws. */
function readScore(score: unknown, where: string): [number, number] | null {
  if (score === undefined) return null;
  if (Array.isArray(score)) {
    if (score.length === 2 && score[0] === 0 && score[1] === 0) return [0, 0];
    return fail("STRENGTH_SCORE_SHAPE", where);
  }
  if (score === null || typeof score !== "object") return fail("STRENGTH_SCORE_SHAPE", where);
  const keys = Object.keys(score);
  if (keys.length === 0) return null;
  const full = (score as { ft?: unknown }).ft;
  if (Array.isArray(full) && full.length === 2 && goals(full[0]) && goals(full[1])) return [full[0], full[1]];
  return fail("STRENGTH_SCORE_SHAPE", where);
}

export function parseSeason(league: LeagueCode, season: string, raw: unknown, aliases: Readonly<Record<string, string>>): { matches: Match[]; excluded: Excluded[] } {
  const list = (raw as { matches?: unknown } | null)?.matches;
  if (!Array.isArray(list)) return fail("STRENGTH_SEASON_SHAPE", `${season}/${league}`);
  const sourceNames = new Map<string, string>();
  const canonical = (name: unknown): string => {
    const resolved = typeof name === "string" && Object.hasOwn(aliases, name) ? aliases[name] : undefined;
    if (resolved === undefined) return fail("STRENGTH_UNKNOWN_TEAM", `${season}/${league} ${String(name)}`);
    const seen = sourceNames.get(resolved);
    if (seen !== undefined && seen !== name) return fail("STRENGTH_ALIAS_COLLISION", `${season}/${league} ${seen} / ${String(name)}`);
    sourceNames.set(resolved, name as string);
    return resolved;
  };
  const matches: Match[] = [];
  const excluded: Excluded[] = [];
  for (const entry of list as Array<Record<string, unknown>>) {
    const date = entry.date;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("STRENGTH_SEASON_SHAPE", `${season}/${league} date`);
    const identity = { league, season, date, home: canonical(entry.team1), away: canonical(entry.team2) };
    const where = `${season}/${league} ${date} ${identity.home} - ${identity.away}`;
    if (entry.status === "cancelled" || entry.status === "canceled") {
      excluded.push({ ...identity, reason: "CANCELLED" });
      continue;
    }
    const score = readScore(entry.score, where);
    if (score === null) excluded.push({ ...identity, reason: "NO_SCORE" });
    else matches.push({ ...identity, homeGoals: score[0], awayGoals: score[1] });
  }
  return { matches, excluded };
}

export const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;

const order = (left: { date: string; league: string; home: string }, right: { date: string; league: string; home: string }) =>
  left.date.localeCompare(right.date) || left.league.localeCompare(right.league) || left.home.localeCompare(right.home);

/** Reads the pinned files from the cache, refusing any whose hash differs from the manifest. */
export function loadDataset(cacheDir: string = DEFAULT_CACHE_DIR): { matches: Match[]; excluded: Excluded[] } {
  const manifest = readJson<Manifest>(MANIFEST_PATH);
  if (manifest.commit !== DATA_COMMIT) return fail("STRENGTH_MANIFEST_COMMIT", manifest.commit);
  const aliases = readJson<AliasTable>(ALIASES_PATH);
  const matches: Match[] = [];
  const excluded: Excluded[] = [];
  for (const season of SEASONS) {
    for (const league of LEAGUES) {
      const key = fileKey(season, league);
      const content = readFileSync(join(cacheDir, key));
      if (manifest.files[key]?.sha256 !== sha256(content)) return fail("STRENGTH_HASH_MISMATCH", key);
      const parsed = parseSeason(league, season, JSON.parse(content.toString("utf8")), aliases[league]);
      matches.push(...parsed.matches);
      excluded.push(...parsed.excluded);
    }
  }
  return { matches: matches.sort(order), excluded: excluded.sort(order) };
}
