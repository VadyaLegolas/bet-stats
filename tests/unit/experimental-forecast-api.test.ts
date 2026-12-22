import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { NotFoundException } from "../../apps/api/node_modules/@nestjs/common/index.js";
import { afterEach, describe, expect, it } from "vitest";

import { ExperimentalForecastService, resolveExperimentalForecast, resolveExperimentalList } from "../../apps/api/src/modules/experimental-forecast/experimental-forecast.service.js";

const now = new Date("2026-12-05T12:00:00.000Z");
const kickoff = new Date("2026-12-12T15:00:00.000Z");
const fixture = { id: "fixture-1", kickoffUtc: kickoff, status: "SCHEDULED" };
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();

const row = (strength: unknown = { oneXTwo: [0.5, 0.3, 0.2], over25: [0.6, 0.4], btts: [0.55, 0.45] }) => ({ fixtureId: "fixture-1", league: "en.1", kickoffUtc: "2026-12-12T15:00:00.000Z", strength });
const file = (overrides: Record<string, unknown> = {}) => JSON.stringify({ generatedAt: hoursAgo(1), codeCommit: "abc1234", completeness: [{ league: "en.1", played: 100, missing: 0 }], rows: [row()], ...overrides });
const resolve = (fileText: string | null, overrides: Partial<typeof fixture> = {}) => resolveExperimentalForecast({ fixture: { ...fixture, ...overrides }, fileText, now });

describe("experimental forecast state", () => {
  it("serves the three markets of a fresh file", () => {
    expect(resolve(file({ completeness: [{ league: "en.1", played: 90, missing: 3 }] }))).toEqual({
      state: "AVAILABLE", generatedAt: hoursAgo(1), codeCommit: "abc1234", stale: false, leagueMissingResults: 3,
      oneXTwo: { home: 0.5, draw: 0.3, away: 0.2 }, over25: 0.6, bothTeamsScore: 0.55,
    });
  });

  it("warns from 24 hours and hides the numbers from 72", () => {
    expect(resolve(file({ generatedAt: hoursAgo(23.99) }))).toMatchObject({ state: "AVAILABLE", stale: false });
    expect(resolve(file({ generatedAt: hoursAgo(24) }))).toMatchObject({ state: "AVAILABLE", stale: true });
    expect(resolve(file({ generatedAt: hoursAgo(71.99) }))).toMatchObject({ state: "AVAILABLE", stale: true });
    expect(resolve(file({ generatedAt: hoursAgo(72) }))).toEqual({ state: "OUTDATED" });
  });

  it("shows nothing once the match has started", () => {
    expect(resolve(file(), { kickoffUtc: now })).toEqual({ state: "STARTED" });
    expect(resolve(null, { kickoffUtc: new Date(now.getTime() - 1) })).toEqual({ state: "STARTED" });
  });

  it.each(["POSTPONED", "CANCELLED"])("does not cover a %s fixture", (status) => {
    expect(resolve(file(), { status })).toEqual({ state: "NOT_COVERED" });
  });

  it("does not cover an absent fixture or one whose kickoff moved", () => {
    expect(resolve(file({ rows: [] }))).toEqual({ state: "NOT_COVERED" });
    expect(resolve(file(), { id: "fixture-2" })).toEqual({ state: "NOT_COVERED" });
    expect(resolve(file(), { kickoffUtc: new Date(kickoff.getTime() + 3_600_000) })).toEqual({ state: "NOT_COVERED" });
  });

  const valid = { oneXTwo: [0.5, 0.3, 0.2], over25: [0.6, 0.4], btts: [0.55, 0.45] };
  it.each([
    ["no file", null],
    ["text that is not JSON", "not json"],
    ["JSON that is not a report", "[]"],
    ["an unreadable time", file({ generatedAt: "yesterday" })],
    ["a time in the future", file({ generatedAt: hoursAgo(-0.1) })],
    ["no commit", file({ codeCommit: 7 })],
    ["a league without completeness", file({ completeness: [] })],
    ["a negative missing count", file({ completeness: [{ league: "en.1", missing: -1 }] })],
    ["a probability above one", file({ rows: [row({ ...valid, over25: [1.2, -0.2] })] })],
    ["a probability that is not a number", file({ rows: [row({ ...valid, btts: ["0.55", 0.45] })] })],
    ["a missing probability", file({ rows: [row({ ...valid, oneXTwo: [0.5, 0.5] })] })],
    ["a sum away from one", file({ rows: [row({ ...valid, oneXTwo: [0.5, 0.3, 0.3] })] })],
    ["a row without markets", file({ rows: [row(null)] })],
  ])("is unavailable with %s", (_name, text) => {
    expect(resolve(text)).toEqual({ state: "UNAVAILABLE" });
  });

  it("tolerates a clock a few minutes ahead", () => {
    expect(resolve(file({ generatedAt: hoursAgo(-4 / 60) }))).toMatchObject({ state: "AVAILABLE" });
  });
});

describe("experimental forecast service", () => {
  const directories: string[] = [];
  afterEach(() => { for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true }); });
  const pathTo = (content: string | null) => {
    const directory = mkdtempSync(join(tmpdir(), "forecast-api-"));
    directories.push(directory);
    const path = join(directory, "latest.json");
    if (content !== null) writeFileSync(path, content);
    return path;
  };
  /** Anything but reading one fixture throws, so a write cannot go unnoticed. */
  const readOnlyDatabase = (found: unknown, stored: { value: string } | null = null) => {
    const only = <T extends object>(target: T) => new Proxy(target, { get(object, key) { if (!(key in object)) throw new Error(`UNEXPECTED_DATABASE_ACCESS ${String(key)}`); return object[key as keyof T]; } });
    return only({ fixture: only({ findUnique: async () => found }), operatorSetting: only({ findUnique: async () => stored }) });
  };
  const service = (found: unknown, content: string | null) => new ExperimentalForecastService({ database: readOnlyDatabase(found) as never, filePath: pathTo(content), now: () => now });

  it("shows no numbers after the operator switched the model off, even with a fresh file", async () => {
    const off = (value: string) => new ExperimentalForecastService({ database: readOnlyDatabase(fixture, { value }) as never, filePath: pathTo(file()), now: () => now });
    await expect(off("false").get("fixture-1")).resolves.toEqual({ state: "UNAVAILABLE" });
    await expect(off("false").list()).resolves.toEqual({ state: "UNAVAILABLE" });
    await expect(off("true").get("fixture-1")).resolves.toMatchObject({ state: "AVAILABLE" });
  });

  it("reads one fixture and the file", async () => {
    await expect(service(fixture, file()).get("fixture-1")).resolves.toMatchObject({ state: "AVAILABLE" });
  });

  it("is unavailable without the file", async () => {
    await expect(service(fixture, null).get("fixture-1")).resolves.toEqual({ state: "UNAVAILABLE" });
  });

  it("answers 404 for an unknown fixture and without a database", async () => {
    await expect(service(null, file()).get("nope")).rejects.toBeInstanceOf(NotFoundException);
    await expect(new ExperimentalForecastService({ database: null }).get("fixture-1")).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("experimental forecast list", () => {
  const second = { id: "fixture-2", kickoffUtc: kickoff, status: "SCHEDULED" };
  const two = (overrides: Record<string, unknown> = {}) => file({ rows: [row(), { ...row(), fixtureId: "fixture-2" }], ...overrides });
  const list = (fileText: string | null, fixtures = [fixture, second]) => resolveExperimentalList({ fixtures, fileText, now });

  it("serves 1X2 for every covered fixture", () => {
    expect(list(two({ completeness: [{ league: "en.1", missing: 2 }] }))).toEqual({
      state: "AVAILABLE", generatedAt: hoursAgo(1), stale: false,
      items: [
        { fixtureId: "fixture-1", leagueMissingResults: 2, oneXTwo: { home: 0.5, draw: 0.3, away: 0.2 } },
        { fixtureId: "fixture-2", leagueMissingResults: 2, oneXTwo: { home: 0.5, draw: 0.3, away: 0.2 } },
      ],
    });
  });

  it("leaves out started, called off and moved fixtures", () => {
    const view = list(two(), [{ ...fixture, kickoffUtc: now }, { ...second, status: "POSTPONED" }]);
    expect(view).toMatchObject({ state: "AVAILABLE", items: [] });
    expect(list(two(), [{ ...fixture, kickoffUtc: new Date(kickoff.getTime() + 60_000) }])).toMatchObject({ items: [] });
  });

  it("marks an old file and hides an outdated or unreadable one", () => {
    expect(list(two({ generatedAt: hoursAgo(24) }))).toMatchObject({ state: "AVAILABLE", stale: true });
    expect(list(two({ generatedAt: hoursAgo(72) }))).toEqual({ state: "OUTDATED" });
    expect(list(null)).toEqual({ state: "UNAVAILABLE" });
    expect(list("[]")).toEqual({ state: "UNAVAILABLE" });
  });

  it("reads only the fixtures named in the file", async () => {
    const directory = mkdtempSync(join(tmpdir(), "forecast-list-"));
    const filePath = join(directory, "latest.json");
    writeFileSync(filePath, two());
    const queries: unknown[] = [];
    const database = { fixture: { findMany: async (query: unknown) => { queries.push(query); return [fixture, second]; } } };
    try {
      await expect(new ExperimentalForecastService({ database: database as never, filePath, now: () => now }).list()).resolves.toMatchObject({ state: "AVAILABLE", items: [{ fixtureId: "fixture-1" }, { fixtureId: "fixture-2" }] });
      expect(queries).toEqual([{ where: { id: { in: ["fixture-1", "fixture-2"] } }, select: { id: true, kickoffUtc: true, status: true } }]);
      await expect(new ExperimentalForecastService({ database: null, filePath, now: () => now }).list()).resolves.toEqual({ state: "UNAVAILABLE" });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
