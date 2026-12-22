import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { Inject, Injectable, NotFoundException, Optional, type OnModuleDestroy } from "@nestjs/common";
import { createPrismaClient, isExperimentalModelSwitchedOff, type PrismaClient } from "@bet-stats/database";
import type { ExperimentalForecastView, ExperimentalListItem, ExperimentalListView } from "@bet-stats/domain";

/**
 * Serves the file the worker writes. The numbers come from a model that failed its holdout: they are never stored,
 * scored or compared with odds, and this service only reads one fixture and one file.
 */

const FILE_PATH = resolve(import.meta.dirname, "../../../../..", ".cache/strength-forecasts/latest.json");
const HOUR_MS = 3_600_000;
const STALE_MS = 24 * HOUR_MS;
const OUTDATED_MS = 72 * HOUR_MS;
const CLOCK_SKEW_MS = 5 * 60_000;
const SUM_TOLERANCE = 1e-6;
const CALLED_OFF: readonly string[] = ["POSTPONED", "CANCELLED"];

interface Report {
  generatedAt: number;
  codeCommit: string;
  missing: ReadonlyMap<string, number>;
  rows: readonly Record<string, unknown>[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function probabilities(value: unknown, length: number): number[] | null {
  if (!Array.isArray(value) || value.length !== length) return null;
  if (!value.every((entry) => typeof entry === "number" && entry >= 0 && entry <= 1)) return null;
  const entries = value as number[];
  return Math.abs(entries.reduce((sum, entry) => sum + entry, 0) - 1) <= SUM_TOLERANCE ? entries : null;
}

function parseReport(text: string, now: number): Report | null {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(document)) return null;
  const { generatedAt, codeCommit, completeness, rows } = document;
  if (typeof generatedAt !== "string" || typeof codeCommit !== "string" || !Array.isArray(completeness) || !Array.isArray(rows)) return null;
  const generated = Date.parse(generatedAt);
  if (!Number.isFinite(generated) || generated - now > CLOCK_SKEW_MS) return null;
  const missing = new Map<string, number>();
  for (const entry of completeness) {
    if (!isRecord(entry) || typeof entry.league !== "string" || !Number.isInteger(entry.missing) || (entry.missing as number) < 0) return null;
    missing.set(entry.league, entry.missing as number);
  }
  return rows.every(isRecord) ? { generatedAt: generated, codeCommit, missing, rows } : null;
}

export function resolveExperimentalForecast(input: { fixture: { id: string; kickoffUtc: Date; status: string }; fileText: string | null; now: Date }): ExperimentalForecastView {
  const { fixture } = input;
  const now = input.now.getTime();
  if (fixture.kickoffUtc.getTime() <= now) return { state: "STARTED" };
  if (CALLED_OFF.includes(fixture.status)) return { state: "NOT_COVERED" };
  const report = input.fileText === null ? null : parseReport(input.fileText, now);
  if (!report) return { state: "UNAVAILABLE" };
  const age = now - report.generatedAt;
  if (age >= OUTDATED_MS) return { state: "OUTDATED" };
  const row = report.rows.find((entry) => entry.fixtureId === fixture.id);
  // A different kickoff means the match moved after the calculation: those numbers belong to another date.
  if (!row || typeof row.kickoffUtc !== "string" || Date.parse(row.kickoffUtc) !== fixture.kickoffUtc.getTime()) return { state: "NOT_COVERED" };
  const strength = isRecord(row.strength) ? row.strength : {};
  const oneXTwo = probabilities(strength.oneXTwo, 3);
  const over25 = probabilities(strength.over25, 2);
  const btts = probabilities(strength.btts, 2);
  const leagueMissingResults = typeof row.league === "string" ? report.missing.get(row.league) : undefined;
  if (!oneXTwo || !over25 || !btts || leagueMissingResults === undefined) return { state: "UNAVAILABLE" };
  return {
    state: "AVAILABLE",
    generatedAt: new Date(report.generatedAt).toISOString(),
    codeCommit: report.codeCommit,
    stale: age >= STALE_MS,
    leagueMissingResults,
    oneXTwo: { home: oneXTwo[0]!, draw: oneXTwo[1]!, away: oneXTwo[2]! },
    over25: over25[0]!,
    bothTeamsScore: btts[0]!,
  };
}

/** The list applies the per-match rules to each fixture the file names; a fixture without numbers is left out. */
export function resolveExperimentalList(input: { fixtures: readonly { id: string; kickoffUtc: Date; status: string }[]; fileText: string | null; now: Date }): ExperimentalListView {
  const report = input.fileText === null ? null : parseReport(input.fileText, input.now.getTime());
  if (!report) return { state: "UNAVAILABLE" };
  const age = input.now.getTime() - report.generatedAt;
  if (age >= OUTDATED_MS) return { state: "OUTDATED" };
  const items: ExperimentalListItem[] = [];
  for (const fixture of input.fixtures) {
    const view = resolveExperimentalForecast({ fixture, fileText: input.fileText, now: input.now });
    if (view.state === "AVAILABLE") items.push({ fixtureId: fixture.id, leagueMissingResults: view.leagueMissingResults, oneXTwo: view.oneXTwo });
  }
  return { state: "AVAILABLE", generatedAt: new Date(report.generatedAt).toISOString(), stale: age >= STALE_MS, items };
}

function fileFixtureIds(fileText: string, now: number): string[] {
  return parseReport(fileText, now)?.rows.flatMap((row) => typeof row.fixtureId === "string" ? [row.fixtureId] : []) ?? [];
}

type ExperimentalDatabase = Pick<PrismaClient, "fixture"> & Partial<Pick<PrismaClient, "operatorSetting">>;

export interface ExperimentalForecastOptions {
  database?: ExperimentalDatabase | null;
  filePath?: string;
  now?: () => Date;
}

@Injectable()
export class ExperimentalForecastService implements OnModuleDestroy {
  private readonly database: ExperimentalDatabase | null;
  private readonly owned: PrismaClient | null;
  private readonly filePath: string;
  private readonly now: () => Date;

  constructor(@Optional() @Inject("EXPERIMENTAL_FORECAST_OPTIONS") options: ExperimentalForecastOptions = {}) {
    this.owned = options.database === undefined && process.env.DATABASE_URL ? createPrismaClient(process.env.DATABASE_URL) : null;
    this.database = options.database === undefined ? this.owned : options.database;
    this.filePath = options.filePath ?? FILE_PATH;
    this.now = options.now ?? (() => new Date());
  }

  /** Switched off on the settings page: an older file on disk must not keep showing numbers. */
  private async switchedOff(): Promise<boolean> {
    const operatorSetting = this.database?.operatorSetting;
    return operatorSetting ? isExperimentalModelSwitchedOff({ operatorSetting }) : false;
  }

  async get(fixtureId: string): Promise<ExperimentalForecastView> {
    const fixture = await this.database?.fixture.findUnique({ where: { id: fixtureId }, select: { id: true, kickoffUtc: true, status: true } });
    if (!fixture) throw new NotFoundException({ code: "FIXTURE_NOT_FOUND" });
    if (await this.switchedOff()) return { state: "UNAVAILABLE" };
    // Missing or unreadable is the same to the reader: there is no forecast to show.
    const fileText = await readFile(this.filePath, "utf8").catch(() => null);
    return resolveExperimentalForecast({ fixture, fileText, now: this.now() });
  }

  async list(): Promise<ExperimentalListView> {
    if (!this.database || await this.switchedOff()) return { state: "UNAVAILABLE" };
    const fileText = await readFile(this.filePath, "utf8").catch(() => null);
    const now = this.now();
    const ids = fileText === null ? [] : fileFixtureIds(fileText, now.getTime());
    const fixtures = ids.length === 0 ? [] : await this.database.fixture.findMany({ where: { id: { in: ids } }, select: { id: true, kickoffUtc: true, status: true } });
    return resolveExperimentalList({ fixtures, fileText, now });
  }

  async onModuleDestroy(): Promise<void> { await this.owned?.$disconnect(); }
}
