// Downloads the pinned openfootball files into .cache/openfootball/<commit>/ and verifies them against manifest.json.
// Usage: node scripts/strength-experiment/fetch.ts [--write-manifest]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { DATA_COMMIT, DEFAULT_CACHE_DIR, fileKey, LEAGUES, loadDataset, MANIFEST_PATH, readJson, SEASONS, sha256, type Manifest } from "./dataset.ts";

const MAX_TOTAL_BYTES = 5 * 1024 * 1024;
const writeManifest = process.argv.includes("--write-manifest");
const manifest: Manifest = writeManifest ? { commit: DATA_COMMIT, files: {} } : readJson<Manifest>(MANIFEST_PATH);

let total = 0;
for (const season of SEASONS) {
  for (const league of LEAGUES) {
    const key = fileKey(season, league);
    const target = join(DEFAULT_CACHE_DIR, key);
    let content: Buffer;
    if (existsSync(target)) content = readFileSync(target);
    else {
      const response = await fetch(`https://raw.githubusercontent.com/openfootball/football.json/${DATA_COMMIT}/${key}`, { headers: { "user-agent": "strength-experiment" }, signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`STRENGTH_DOWNLOAD_FAILED: ${key} ${response.status}`);
      content = Buffer.from(await response.arrayBuffer());
    }
    total += content.length;
    if (total > MAX_TOTAL_BYTES) throw new Error("STRENGTH_DOWNLOAD_TOO_LARGE");
    if (writeManifest) manifest.files[key] = { sha256: sha256(content), bytes: content.length };
    else if (manifest.files[key]?.sha256 !== sha256(content)) throw new Error(`STRENGTH_HASH_MISMATCH: ${key}`);
    mkdirSync(dirname(target), { recursive: true });
    if (!existsSync(target)) writeFileSync(target, content);
  }
}
if (writeManifest) writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);

const { matches, excluded } = loadDataset();
const groups = new Map<string, { teams: Set<string>; matches: number; goalless: number; excluded: number }>();
const group = (season: string, league: string) => {
  const key = `${season} ${league}`;
  let value = groups.get(key);
  if (!value) groups.set(key, value = { teams: new Set(), matches: 0, goalless: 0, excluded: 0 });
  return value;
};
for (const match of matches) {
  const value = group(match.season, match.league);
  value.teams.add(match.home).add(match.away);
  value.matches += 1;
  if (match.homeGoals === 0 && match.awayGoals === 0) value.goalless += 1;
}
for (const entry of excluded) group(entry.season, entry.league).excluded += 1;
for (const [key, value] of [...groups].sort()) console.log(`${key}: teams ${value.teams.size}, matches ${value.matches}, 0:0 ${(100 * value.goalless / value.matches).toFixed(1)}%, excluded ${value.excluded}`);
console.log(`files ${Object.keys(manifest.files).length}, bytes ${total}, matches ${matches.length}, excluded ${excluded.length}`);
