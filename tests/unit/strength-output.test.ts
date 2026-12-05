import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { readOutOption, writeJsonAtomically } from "../../scripts/strength-experiment/output.ts";

const directories: string[] = [];
const temporary = () => { const path = mkdtempSync(join(tmpdir(), "forecast-out-")); directories.push(path); return path; };
afterEach(() => { for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true }); });

describe("the --out option of the upcoming forecasts", () => {
  it("reads the file name, or nothing without the option", () => {
    expect(readOutOption(["upcoming"])).toBeNull();
    expect(readOutOption(["upcoming", "--out", "a.json"])).toBe("a.json");
  });

  it("refuses an option without a file name", () => {
    expect(() => readOutOption(["upcoming", "--out"])).toThrow("STRENGTH_OUT_REQUIRED");
    expect(() => readOutOption(["upcoming", "--out", "--days"])).toThrow("STRENGTH_OUT_REQUIRED");
  });

  it("creates the directory, replaces the file and leaves no temporary file", () => {
    const directory = join(temporary(), "nested");
    writeJsonAtomically(join(directory, "latest.json"), { n: 1 });
    writeJsonAtomically(join(directory, "latest.json"), { n: 2 });
    expect(JSON.parse(readFileSync(join(directory, "latest.json"), "utf8"))).toEqual({ n: 2 });
    expect(readdirSync(directory)).toEqual(["latest.json"]);
  });
});
