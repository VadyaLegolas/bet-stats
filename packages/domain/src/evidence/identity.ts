import { createHash } from "node:crypto";

/**
 * Config identity of a team evidence build. The opponent is part of it because head-to-head evidence differs per
 * opponent, while the same team and cutoff can serve two fixtures. Without an opponent the value is the historical
 * `evidence-v1` hash.
 */
export function evidenceConfigHash(opponentTeamId?: string): string {
  const identity = opponentTeamId === undefined ? "evidence-v1" : `evidence-v1|opponent:${opponentTeamId}`;
  return createHash("sha256").update(identity, "utf8").digest("hex");
}
