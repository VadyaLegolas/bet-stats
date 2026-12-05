import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** The file named by `--out`, or null when the option is absent. */
export function readOutOption(argv: readonly string[]): string | null {
  const flag = argv.indexOf("--out");
  if (flag < 0) return null;
  const value = argv[flag + 1];
  if (!value || value.startsWith("--")) throw new Error("STRENGTH_OUT_REQUIRED");
  return value;
}

/** Replaces the file in one step, so a reader never sees half of it. */
export function writeJsonAtomically(path: string, data: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`);
  renameSync(temporary, path);
}
