import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import * as domain from "../../packages/domain/src/index.js";
import { MODEL_VERSIONS } from "../../packages/domain/src/index.js";

const root = resolve(import.meta.dirname, "../..");
const IMPORTS_STRENGTH = /["'](?:@bet-stats\/domain\/strength|(?:\.\.?\/)+(?:[\w-]+\/)*strength(?:\/[\w./-]*)?)["']/;
const SKIPPED = new Set(["node_modules", "dist", "generated", "strength"]);

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return SKIPPED.has(entry.name) || entry.name.startsWith(".") ? [] : sources(path);
    return /\.(ts|tsx|mjs)$/.test(entry.name) ? [path] : [];
  });
}

describe("the strength experiment stays out of the product", () => {
  it("is imported by no product source", () => {
    const files = ["apps", "workers", "packages"].flatMap((directory) => sources(join(root, directory)));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((file) => IMPORTS_STRENGTH.test(readFileSync(file, "utf8"))).map((file) => relative(root, file))).toEqual([]);
  });

  it("recognises the forms of import it has to catch", () => {
    for (const line of ['from "@bet-stats/domain/strength"', 'from "./strength/index.js"', "from '../strength'"]) expect(IMPORTS_STRENGTH.test(line)).toBe(true);
    expect(IMPORTS_STRENGTH.test('from "./evidence/identity.js"')).toBe(false);
  });

  it("is not exported by the domain index and adds no forecast model version", () => {
    expect(Object.keys(domain)).not.toContain("fitStrength");
    expect([...MODEL_VERSIONS]).toEqual(["poisson-ensemble-v1", "dixon-coles-ensemble-v1", "dixon-coles-ensemble-v2"]);
  });
});
