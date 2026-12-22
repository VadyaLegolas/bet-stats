// Downloads the finished seasons into .cache/football-data/ and verifies them against manifest.json.
// Usage: node scripts/market-check/fetch.ts [--write-manifest]
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { CACHE_DIR, DIVISIONS, MANIFEST_PATH, parseSeason, SEASONS, seasonLabel, SOURCE } from "./data.ts";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const write = process.argv.includes("--write-manifest");
const manifest: Record<string, string> = write ? {} : JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));

for (const season of SEASONS) {
  mkdirSync(join(CACHE_DIR, season), { recursive: true });
  for (const [division, league] of Object.entries(DIVISIONS)) {
    const key = `${season}/${division}.csv`;
    const target = join(CACHE_DIR, key);
    let content: Buffer;
    if (existsSync(target)) content = readFileSync(target);
    else {
      const response = await fetch(`${SOURCE}/${key}`, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`MARKET_DOWNLOAD_FAILED: ${key} ${response.status}`);
      content = Buffer.from(await response.arrayBuffer());
    }
    if (content.length === 0 || content.length > MAX_FILE_BYTES) throw new Error(`MARKET_DOWNLOAD_SIZE: ${key} ${content.length}`);
    const hash = createHash("sha256").update(content).digest("hex");
    if (write) manifest[key] = hash;
    else if (manifest[key] !== hash) throw new Error(`MARKET_HASH_MISMATCH: ${key}`);
    const matches = parseSeason(content.toString("utf8"), league, seasonLabel(season));
    if (!existsSync(target)) writeFileSync(target, content);
    console.log(`${key}: bytes ${content.length}, matches ${matches.length}, priced ${matches.filter((match) => match.pre && match.close).length}`);
  }
}
if (write) writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
