import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import type { ReviewCandidate, ReviewResultsLoad } from "@bet-stats/domain";

import { ResultsSyncService } from "../fixtures/results-sync.service.js";

const REPEAT_INTERVAL_MS = 60_000;
const RETENTION_MS = 60 * 60_000;

/** Синхронизация может занимать дольше запроса шлюза. Состояние доступно до завершения и некоторое время после него. */
@Injectable()
export class ReviewResultsLoader {
  private readonly jobs = new Map<string, { startedAt: number; status: ReviewResultsLoad }>();

  constructor(private readonly sync: ResultsSyncService) {}

  status(id: string, now = new Date()): ReviewResultsLoad {
    const job = this.jobs.get(id);
    if (!job) return { state: "IDLE" };
    if (job.status.state !== "PENDING" && now.getTime() - job.startedAt > RETENTION_MS) {
      this.jobs.delete(id);
      return { state: "IDLE" };
    }
    return job.status;
  }

  start(id: string, candidates: readonly ReviewCandidate[], now = new Date()): ReviewResultsLoad {
    const previous = this.jobs.get(id);
    if (previous && (previous.status.state === "PENDING" || now.getTime() - previous.startedAt < REPEAT_INTERVAL_MS)) return previous.status;
    for (const key of this.jobs.keys()) this.status(key, now);
    const started = candidates.filter((candidate) => new Date(candidate.kickoffAt).getTime() <= now.getTime());
    if (!started.length) {
      const status: ReviewResultsLoad = { state: "DONE", results: [], reason: "NO_STARTED_MATCHES" };
      this.jobs.set(id, { startedAt: now.getTime(), status });
      return status;
    }
    const dates = started.map((candidate) => candidate.kickoffAt.slice(0, 10)).sort();
    const competitions = [...new Set(started.map((candidate) => candidate.competition))];
    const job = { startedAt: now.getTime(), status: { state: "PENDING" } as ReviewResultsLoad };
    this.jobs.set(id, job);
    void this.sync.sync({ competitions, dateFrom: dates[0]!, dateTo: dates.at(-1)!, force: true }).then(
      ({ results }) => { job.status = { state: "DONE", results }; },
      (error: unknown) => {
        const response = error instanceof ServiceUnavailableException ? error.getResponse() : null;
        const reason = typeof response === "object" && response !== null && "reason" in response && typeof response.reason === "string"
          ? response.reason : "RESULTS_SYNC_FAILED";
        job.status = { state: "FAILED", reason };
      },
    );
    return job.status;
  }
}
