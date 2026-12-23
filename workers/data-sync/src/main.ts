import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

import { readAlertsConfig, readBackupConfig, readServerConfig, readTelegramConfig, resolveForecastModelSelection, DEFAULT_BACKUP_DRILL_INTERVAL_HOURS, type AlertConfig, type BackupConfig, type TelegramConfig } from "@bet-stats/config";
import { createPrismaBacktestReceiptRepository, createPrismaClient, createPrismaForecastRepository, createProviderRoutingRepository, createReplayProviderPolicyRepository, createSettlementPipelineService, DEFAULT_REPLAY_PROVIDER_POLICIES, fitLeagueDixonColesParameters, readSettingsEnv, type PrismaClient } from "@bet-stats/database";
import { ForecastOrchestrator, displayTimeZone } from "@bet-stats/domain";
import { ApiFootballClient, ApiFootballProviderError, FootballDataOrgClient, type FixtureProvider, type ResultProvider, type StandingsProvider } from "@bet-stats/football-data";
import { runReplayFixtureJob } from "./jobs/fixtures.js";
import { runReplayResultJob } from "./jobs/results.js";
import { runReplayStandingsJob } from "./jobs/standings.js";
import { ensureTeamEvidence, runForecastPublicationSweep } from "./jobs/forecast-sweep.js";
import { createProductionEnrichmentExecutor } from "./jobs/enrichment.js";
import { readExperimentalForecastsConfig, startExperimentalForecasts } from "./jobs/experimental-forecasts.js";
import { createSettlementJobHandler } from "./jobs/settlement.js";
import { reconcileBacktestDelivery, runBacktestPlan } from "./jobs/backtests.js";
import { scheduleRetentionPurge } from "./jobs/retention-purge.js";
import { backupQueue, createBackupQueue, createBackupWorker, runBackup, scheduleBackupTick } from "./jobs/backup.js";
import { runBackupDrill, scheduleDrillTick } from "./jobs/backup-drill.js";
import { createBacktestQueue, createBacktestWorker, createEnrichmentQueue, createEnrichmentSchedule, createEnrichmentWorker, createReplayWorker, createSettlementQueue, createSettlementWorker, redisConnection, standardQueue, type EnrichmentJobData, type ReplayJobData } from "./queues/index.js";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { createDurableProviderCircuitRegistry } from "./resilience/circuits.js";
import { DEFAULT_ALERTS_TICK_MS, scheduleAlertingTick, type BucketReader, type DeadLetterInspector } from "./jobs/alerts.js";
import { scheduleDeliveryProbe } from "./jobs/delivery-probe.js";
import { loadUpcomingMatches, pollTelegram } from "./jobs/telegram-bot.js";
import { createSiteApi } from "./jobs/telegram-sections.js";
import { createActions, createSiteWriter } from "./jobs/telegram-actions.js";
import { callTelegram, loadTelegramCandidates, notifyCandidates, scheduleTelegramTick, sendTelegramDocument, sendTelegramMessage } from "./jobs/telegram-candidates.js";
import { calibrationIdentities, calibrationQueue, createCalibrationQueue, createCalibrationWorker, runCalibrationJob, scheduleCalibrationTick, type CalibrationJobData, type CalibrationQueue } from "./jobs/calibration.js";

export { createSyncWorkers } from "./queues/index.js";

export async function scheduleFixtureEnrichment(input: { fixtureId: string; kickoffUtc: string; policyVersion: string; enqueue: (job: EnrichmentJobData) => Promise<unknown> }): Promise<void> {
  for (const job of createEnrichmentSchedule(input)) await input.enqueue(job);
}

type ReplayProvider = FixtureProvider & Pick<ResultProvider, "fetchCompetitionResults" | "fetchCompletedResults"> & Pick<StandingsProvider, "fetchCompetitionStandings" | "fetchStandings">;

/** Without its optional key API-Football behaves like an unavailable provider, so a route ends as limited instead of crashing. */
export function createLiveProviderFactories(input: { footballDataApiToken: string; apiFootballApiKey?: string | undefined }) {
  return {
    "football-data.org": () => new FootballDataOrgClient({ apiToken: input.footballDataApiToken }),
    "api-football": () => {
      if (!input.apiFootballApiKey) throw new ApiFootballProviderError("PROVIDER_UNAVAILABLE", "fallback");
      return new ApiFootballClient({ apiKey: input.apiFootballApiKey });
    },
  } as const;
}
type ProviderFactories = ReturnType<typeof createLiveProviderFactories>;
export function resolveReplayProviderFactories(input: { footballDataApiToken: string; apiFootballApiKey?: string | undefined; providerFactories?: ProviderFactories }): ProviderFactories { return input.providerFactories ?? createLiveProviderFactories(input); }

export function startReplayWorker(input: { databaseUrl: string; redisUrl: string; footballDataApiToken: string; apiFootballApiKey?: string | undefined; prefix?: string; providerFactory?: () => ReplayProvider; providerFactories?: ProviderFactories; forecastSweep?: { intervalMs?: number } }) {
  const database = createPrismaClient(input.databaseUrl);
  const providerFactories = resolveReplayProviderFactories(input);
  const providerFactory = input.providerFactory ?? providerFactories["football-data.org"];
  const providerRoutingRepository = createProviderRoutingRepository({ database });
  const providerPolicyRepository = createReplayProviderPolicyRepository({ database, policies: DEFAULT_REPLAY_PROVIDER_POLICIES });
  const circuitRegistry = createDurableProviderCircuitRegistry({ database });
  const settlementQueueHandle = createSettlementQueue({ redisUrl: input.redisUrl, ...(input.prefix ? { prefix: input.prefix } : {}) });
  const settlementService = createSettlementPipelineService({ database });
  const backtestReceipts = createPrismaBacktestReceiptRepository({ database, settlementService });
  const backtestQueueHandle = createBacktestQueue({ redisUrl: input.redisUrl, ...(input.prefix ? { prefix: input.prefix } : {}) });
  const worker = createReplayWorker({ redisUrl: input.redisUrl, database, ...(input.prefix ? { prefix: input.prefix } : {}), execute: async (job: ReplayJobData, context) => {
    if (job.input.endpointFamily === "FIXTURES") return runReplayFixtureJob(job, { database, providerFactory, providerFactories, providerRoutingRepository, providerPolicyRepository, circuitRegistry, enrichmentQueue: enrichmentQueueHandle }, context);
    if (job.input.endpointFamily === "RESULTS") return runReplayResultJob(job, { database, providerFactory, providerFactories, providerRoutingRepository, providerPolicyRepository, circuitRegistry, settlementQueue: settlementQueueHandle }, context);
    if (job.input.endpointFamily === "STANDINGS") return runReplayStandingsJob(job, { database, providerFactory, providerFactories, providerRoutingRepository, providerPolicyRepository, circuitRegistry }, context);
    throw Object.assign(new Error("UNSUPPORTED_REPLAY_ENDPOINT"), { code: "UNSUPPORTED_REPLAY_ENDPOINT" });
  } });
  const settlementWorker = createSettlementWorker({ redisUrl: input.redisUrl, ...(input.prefix ? { prefix: input.prefix } : {}), execute: createSettlementJobHandler({ service: settlementService }) });
  const forecastRepository = createPrismaForecastRepository(database);
  // Read for every publication: the operator may choose another model on the site. Issued forecasts keep their version.
  const forecastSelection = async () => resolveForecastModelSelection(await readSettingsEnv(database, process.env));
  const enrichmentQueueHandle = createEnrichmentQueue({ redisUrl: input.redisUrl, ...(input.prefix ? { prefix: input.prefix } : {}) });
  const issueLineupForecastBase = async ({ fixtureId, cutoff }: { fixtureId: string; cutoff: string }) => (await new ForecastOrchestrator().run({ fixtureId, asOf: cutoff, kind: "LINEUP_CONFIRMED", ...await forecastSelection(), initiator: { type: "production", correlationId: `enrichment:${fixtureId}:${cutoff}` } }, forecastRepository)).id;
  const issueLineupForecast = input.forecastSweep
    ? async ({ fixtureId, cutoff }: { fixtureId: string; cutoff: string }) => {
        const fixture = await database.fixture.findUnique({ where: { id: fixtureId }, select: { homeTeamId: true, awayTeamId: true } });
        const homeBuildId = fixture ? await ensureTeamEvidence({ database, teamId: fixture.homeTeamId, opponentTeamId: fixture.awayTeamId, cutoff }) : null;
        const awayBuildId = fixture ? await ensureTeamEvidence({ database, teamId: fixture.awayTeamId, opponentTeamId: fixture.homeTeamId, cutoff }) : null;
        if (!homeBuildId || !awayBuildId) console.info(JSON.stringify({ event: "forecast.sweep.lineup_evidence_missing", fixtureId, cutoff, homeBuildId, awayBuildId }));
        return issueLineupForecastBase({ fixtureId, cutoff });
      }
    : issueLineupForecastBase;
  const enrichmentWorker = createEnrichmentWorker({ redisUrl: input.redisUrl, ...(input.prefix ? { prefix: input.prefix } : {}), execute: createProductionEnrichmentExecutor({ database, apiFootballFactory: input.providerFactories || input.apiFootballApiKey ? providerFactories["api-football"] : undefined, issueLineupForecast }) });
  const backtestWorker = createBacktestWorker({ redisUrl: input.redisUrl, ...(input.prefix ? { prefix: input.prefix } : {}), loadPlan: backtestReceipts.findPlan as never, execute: (plan, data) => runBacktestPlan({ plan, receipts: backtestReceipts as never, orchestrator: new ForecastOrchestrator(), repository: forecastRepository, correlationId: data.correlationId, resolveDixonColes: async (window) => { const fixture = await forecastRepository.findFixture(window.fixtureId); if (!fixture) return null; return fitLeagueDixonColesParameters(database, { leagueId: fixture.leagueId, asOf: window.trainingEndsAt }); } }) });
  const reconcile = () => reconcileBacktestDelivery({ receipts: backtestReceipts, queue: backtestQueueHandle }).catch(() => undefined);
  void reconcile();
  const backtestReconcileTimer = setInterval(() => { void reconcile(); }, 5_000);
  const retentionPurgeScheduler = scheduleRetentionPurge({ database, onError: (error) => console.error(JSON.stringify({ event: "privacy.retention_purge.failed", error: error instanceof Error ? error.message : "UNKNOWN" })) });
  let forecastSweepStartTimer: NodeJS.Timeout | undefined;
  let forecastSweepInterval: NodeJS.Timeout | undefined;
  let forecastSweepInFlight = false;
  if (input.forecastSweep) {
    const tick = () => {
      if (forecastSweepInFlight) return;
      forecastSweepInFlight = true;
      void forecastSelection().then((selection) => runForecastPublicationSweep({ database, forecastRepository, ...selection }))
        .catch((error) => console.error(JSON.stringify({ event: "forecast.sweep.tick_failed", error: error instanceof Error ? error.message : "UNKNOWN" })))
        .finally(() => { forecastSweepInFlight = false; });
    };
    forecastSweepStartTimer = setTimeout(tick, 5_000);
    forecastSweepInterval = setInterval(tick, input.forecastSweep.intervalMs ?? 60_000);
  }
  return { worker, settlementWorker, backtestWorker, enrichmentWorker, enrichmentQueue: enrichmentQueueHandle, async waitUntilReady() { await Promise.all([worker.waitUntilReady(), enrichmentWorker.waitUntilReady(), settlementWorker.waitUntilReady(), backtestWorker.waitUntilReady()]); return { ready: true, workers: ["replay", "enrichment", "settlement", "backtest"] as const }; }, async close() { if (forecastSweepStartTimer) clearTimeout(forecastSweepStartTimer); if (forecastSweepInterval) clearInterval(forecastSweepInterval); clearInterval(backtestReconcileTimer); retentionPurgeScheduler.close(); await worker.close(); await enrichmentWorker.close(); await settlementWorker.close(); await backtestWorker.close(); await enrichmentQueueHandle.close(); await backtestQueueHandle.close(); await settlementQueueHandle.close(); await database.$disconnect(); } };
}

/**
 * Backup runtime composition root. Enabled config with a BACKUP_DIR arms the
 * daily persisted-state backup tick plus the weekly drill tick on the
 * bet-stats-backup queue; anything else logs backup.disabled and leaves
 * backups honestly unconfigured (D-04). Both ticks are armed only on the
 * enabled path — no timers exist when backups are off.
 */
export function startBackupRuntime(input: { databaseUrl: string; redisUrl: string; prefix?: string; backupConfig: BackupConfig; env?: NodeJS.ProcessEnv; log?: (event: Readonly<Record<string, unknown>>) => void }) {
  const log = input.log ?? ((event: Readonly<Record<string, unknown>>) => console.info(JSON.stringify(event)));
  const config = input.backupConfig;
  if (!config.enabled || !config.dir) {
    log({ event: "backup.disabled" });
    return undefined;
  }
  const database = createPrismaClient(input.databaseUrl);
  // The site may change how many copies are kept and how often they are checked; folders and passwords stay in `.env`.
  const currentConfig = async (): Promise<BackupConfig> => {
    const { retentionCount, drillIntervalHours } = input.env ? readBackupConfig(await readSettingsEnv(database, input.env)) : config;
    return { ...config, retentionCount, drillIntervalHours };
  };
  const queue = createBackupQueue({ redisUrl: input.redisUrl, ...(input.prefix ? { prefix: input.prefix } : {}) });
  const worker = createBackupWorker({
    redisUrl: input.redisUrl,
    ...(input.prefix ? { prefix: input.prefix } : {}),
    execute: async (data) => runBackup({ config: await currentConfig(), database, databaseUrl: input.databaseUrl, trigger: data.trigger, logger: log }),
    executeDrill: async () => runBackupDrill({ config: await currentConfig(), database, logger: log }),
  });
  const scheduler = scheduleBackupTick({
    database,
    enqueue: queue.enqueue,
    onError: (error) => log({ event: "backup.tick_failed", error: error instanceof Error ? error.message : "UNKNOWN" }),
  });
  const drillIntervalHours = config.drillIntervalHours ?? DEFAULT_BACKUP_DRILL_INTERVAL_HOURS;
  const drillScheduler = scheduleDrillTick({
    database,
    enqueue: queue.enqueueDrill,
    intervalMs: async () => ((await currentConfig()).drillIntervalHours ?? DEFAULT_BACKUP_DRILL_INTERVAL_HOURS) * 3_600_000,
    onError: (error) => log({ event: "backup.drill_tick_failed", error: error instanceof Error ? error.message : "UNKNOWN" }),
  });
  log({ event: "backup.armed", queue: backupQueue(input.prefix), intervalHours: 24, drillIntervalHours, dir: config.dir });
  return {
    async close() {
      scheduler.close();
      drillScheduler.close();
      await worker.close();
      await queue.close();
      await database.$disconnect();
    },
  };
}

/**
 * Alerting runtime composition root (ALRT-01/02/04, D-08). Enabled config arms
 * the evaluator tick beside startBackupRuntime; a configured webhook additionally
 * arms the weekly synthetic delivery probe (D-13). Anything else logs
 * alerts.disabled and leaves alerting honestly off — no timers exist when alerting
 * is disabled. The webhook URL itself is never logged (T-09-04).
 */
export function startAlertingRuntime(input: {
  databaseUrl: string;
  redisUrl: string;
  prefix?: string;
  alertsConfig: AlertConfig;
  log?: (event: Readonly<Record<string, unknown>>) => void;
  /** Test-only seam (T-09-15): injected dependencies are caller-owned — close()
   *  never tears them down. Omitted (production) the constructed clients are
   *  owned here and closed exactly as before. */
  dependencies?: { database: PrismaClient; redis: BucketReader; inspector: DeadLetterInspector };
  setTimeout?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimeout?: (timer: ReturnType<typeof setTimeout>) => void;
}) {
  const log = input.log ?? ((event: Readonly<Record<string, unknown>>) => console.info(JSON.stringify(event)));
  const config = input.alertsConfig;
  if (!config.enabled) {
    log({ event: "alerts.disabled" });
    return undefined;
  }
  const deps = input.dependencies;
  const database = deps?.database ?? createPrismaClient(input.databaseUrl);
  const redis = deps?.redis ?? new Redis(input.redisUrl, { maxRetriesPerRequest: null });
  const webhookConfig = { webhookUrl: config.webhookUrl, webhookTimeoutMs: config.webhookTimeoutMs };
  const inspector = deps?.inspector ?? new Queue(standardQueue(input.prefix), { connection: redisConnection(input.redisUrl) });
  const scheduler = scheduleAlertingTick({
    database,
    redis,
    intervalMs: config.tickMs ?? DEFAULT_ALERTS_TICK_MS,
    webhookConfig,
    onError: (error) => log({ event: "alerts.tick_failed", error: error instanceof Error ? error.message : "UNKNOWN" }),
    log,
    // CR-01: the BullMQ inspector exists precisely for the dead-letter adapter —
    // without this key the DEAD_LETTER signal (incl. CRITICAL blocking root
    // causes, D-03) never fires in the production composition.
    inspector,
    ...(input.setTimeout ? { setTimeout: input.setTimeout } : {}),
    ...(input.clearTimeout ? { clearTimeout: input.clearTimeout } : {}),
  });
  // D-13: the weekly synthetic delivery probe is armed only with a real webhook
  // target — without one the channel is honestly «не настроен» and probing it
  // would be meaningless.
  const probe = config.webhookUrl
    ? scheduleDeliveryProbe({
        database,
        webhookConfig,
        onError: (error) => log({ event: "alerts.delivery_probe_failed", error: error instanceof Error ? error.message : "UNKNOWN" }),
        log,
      })
    : undefined;
  log({ event: "alerts.armed", intervalMs: config.tickMs ?? DEFAULT_ALERTS_TICK_MS, webhookConfigured: Boolean(config.webhookUrl), probeArmed: Boolean(probe) });
  return {
    async close() {
      scheduler.close();
      probe?.close();
      // Caller-injected dependencies are owned by the caller — never torn down
      // here (T-09-15); only internally constructed clients get torn down.
      if (deps) return;
      if (redis instanceof Redis) redis.disconnect();
      if (inspector instanceof Queue) await inspector.close();
      await database.$disconnect();
    },
  };
}

/**
 * Calibration runtime composition root (Phase 12, D-10). Arms the daily tick that queues one calibration job per known forecast
 * identity and the concurrency-1 worker that runs it. The job reads only the database and writes only calibrators and their
 * events; it never calls a data provider. Connection strings are never logged.
 */
export function startCalibrationRuntime(input: {
  databaseUrl: string;
  redisUrl: string;
  prefix?: string;
  log?: (event: Readonly<Record<string, unknown>>) => void;
  /** Test-only seam: injected dependencies are caller-owned, so close() never tears them down. Omitted (production) the
   *  database client, queue and worker are created and closed here. */
  dependencies?: { database: PrismaClient; queue: CalibrationQueue };
  now?: () => Date;
  setTimeout?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimeout?: (timer: ReturnType<typeof setTimeout>) => void;
}) {
  const log = input.log ?? ((event: Readonly<Record<string, unknown>>) => console.info(JSON.stringify(event)));
  const deps = input.dependencies;
  const database = deps?.database ?? createPrismaClient(input.databaseUrl);
  const queue: CalibrationQueue = deps?.queue ?? createCalibrationQueue({ redisUrl: input.redisUrl, ...(input.prefix ? { prefix: input.prefix } : {}) });
  const worker = deps
    ? undefined
    : createCalibrationWorker({
        redisUrl: input.redisUrl,
        ...(input.prefix ? { prefix: input.prefix } : {}),
        execute: (data: CalibrationJobData) => runCalibrationJob({ database, modelVersion: data.modelVersion, configHash: data.configHash, asOf: data.asOf, log }),
      });
  const scheduler = scheduleCalibrationTick({
    enqueue: (data) => queue.enqueue(data),
    onError: (error) => log({ event: "calibration.tick_failed", error: error instanceof Error ? error.message : "UNKNOWN" }),
    ...(input.now ? { now: input.now } : {}),
    ...(input.setTimeout ? { setTimeout: input.setTimeout } : {}),
    ...(input.clearTimeout ? { clearTimeout: input.clearTimeout } : {}),
  });
  log({ event: "calibration.armed", queue: calibrationQueue(input.prefix), identities: calibrationIdentities().length });
  return {
    async close() {
      scheduler.close();
      // Caller-injected dependencies stay open; only what this function created is closed here.
      if (deps) return;
      await worker?.close();
      await queue.close();
      await database.$disconnect();
    },
  };
}

/** Sends new value candidates to Telegram and answers team forecast requests from the same chat. What was sent is remembered in Redis for a week: losing it only repeats a message. */
export function startTelegramRuntime(input: { databaseUrl: string; redisUrl: string; prefix?: string; telegramConfig: TelegramConfig; timeZone: string; env?: NodeJS.ProcessEnv }) {
  const database = createPrismaClient(input.databaseUrl);
  const redis = new Redis(input.redisUrl, { maxRetriesPerRequest: null });
  // Refreshed with every tick, so a zone chosen on the site reaches the bot within a minute.
  let timeZone = input.timeZone;
  const key = (value: string) => `${input.prefix ?? "bet-stats"}:telegram:sent:${value}`;
  const store = {
    claim: async (value: string) => (await redis.set(key(value), "1", "EX", 7 * 86_400, "NX")) === "OK",
    release: async (value: string) => { await redis.del(key(value)); },
  };
  const scheduler = scheduleTelegramTick({
    intervalMs: 60_000,
    run: async () => {
      timeZone = displayTimeZone(await readSettingsEnv(database, input.env ?? {}));
      const sent = await notifyCandidates({ candidates: await loadTelegramCandidates(database, new Date()), store, send: (text) => sendTelegramMessage(input.telegramConfig, text), timeZone });
      if (sent > 0) console.info(JSON.stringify({ event: "telegram.candidates_sent", count: sent }));
    },
    onError: (error) => console.error(JSON.stringify({ event: "telegram.tick_failed", error: error instanceof Error ? error.message : "UNKNOWN" })),
  });
  const controller = new AbortController();
  const api = createSiteApi(input.env ?? {});
  const matches = () => loadUpcomingMatches(database, new Date());
  const actions = createActions({
    api, ...createSiteWriter(input.env ?? {}), get timeZone() { return timeZone; },
    upcoming: matches,
    matchTitle: async (fixtureId) => {
      const match = (await matches()).find((entry) => entry.fixtureId === fixtureId);
      return match ? `${match.homeTeam} — ${match.awayTeam}` : null;
    },
  });
  void pollTelegram({
    sendDocument: (name, content) => sendTelegramDocument(input.telegramConfig, name, content),
    call: (method, body) => callTelegram(input.telegramConfig, method, body, fetch, controller.signal),
    context: { chatId: input.telegramConfig.chatId, matches, get timeZone() { return timeZone; }, api, actions },
    signal: controller.signal,
    onError: (error) => console.error(JSON.stringify({ event: "telegram.poll_failed", error: error instanceof Error ? error.message : "UNKNOWN" })),
  });
  console.info(JSON.stringify({ event: "telegram.armed" }));
  return { async close() { controller.abort(); scheduler.close(); redis.disconnect(); await database.$disconnect(); } };
}

/** The experimental model is switched on and off on the site, so its runtime owns a connection only for the settings. */
export function startExperimentalForecastsRuntime(input: { databaseUrl: string; env: NodeJS.ProcessEnv }) {
  const database = createPrismaClient(input.databaseUrl);
  const settings = async () => {
    const env = await readSettingsEnv(database, input.env);
    // A bad interval in `.env` matters only while the model is on.
    return env.STRENGTH_FORECASTS_ENABLED === "true" ? readExperimentalForecastsConfig(env) : { enabled: false, intervalMs: 0 };
  };
  const job = startExperimentalForecasts({ databaseUrl: input.databaseUrl, settings });
  return { async close() { job.close(); await database.$disconnect(); } };
}

type RuntimeHandle = Readonly<{ close(): unknown }> | undefined;

export interface WorkerRuntimeStarters {
  replay(input: Parameters<typeof startReplayWorker>[0]): RuntimeHandle;
  backup(input: Parameters<typeof startBackupRuntime>[0]): RuntimeHandle;
  alerts(input: Parameters<typeof startAlertingRuntime>[0]): RuntimeHandle;
  calibration(input: Parameters<typeof startCalibrationRuntime>[0]): RuntimeHandle;
  experimentalForecasts(input: Parameters<typeof startExperimentalForecastsRuntime>[0]): RuntimeHandle;
  telegram(input: Parameters<typeof startTelegramRuntime>[0]): RuntimeHandle;
}

const PRODUCTION_STARTERS: WorkerRuntimeStarters = { replay: startReplayWorker, backup: startBackupRuntime, alerts: startAlertingRuntime, calibration: startCalibrationRuntime, experimentalForecasts: startExperimentalForecastsRuntime, telegram: startTelegramRuntime };

/**
 * Starts every runtime the configuration allows. Backups, alerting and calibration read only the database and Redis, so a
 * missing football-data.org token stops data sync alone and never the protection of the data already collected. The
 * API-Football key is optional: without it only that provider's extra data is unavailable.
 */
export function startConfiguredRuntimes(input: {
  config: Readonly<{ DATABASE_URL?: string | undefined; REDIS_URL?: string | undefined; FOOTBALL_DATA_API_TOKEN?: string | undefined; API_FOOTBALL_API_KEY?: string | undefined }>;
  env: NodeJS.ProcessEnv;
  starters?: WorkerRuntimeStarters;
}): { names: readonly string[]; close(): void } {
  const { DATABASE_URL: databaseUrl, REDIS_URL: redisUrl, FOOTBALL_DATA_API_TOKEN: footballDataApiToken, API_FOOTBALL_API_KEY: apiFootballApiKey } = input.config;
  const starters = input.starters ?? PRODUCTION_STARTERS;
  const started: Array<readonly [string, Readonly<{ close(): unknown }>]> = [];
  const add = (name: string, handle: RuntimeHandle) => { if (handle) started.push([name, handle]); };
  if (databaseUrl && redisUrl) {
    const prefix = input.env.QUEUE_PREFIX?.trim();
    const shared = { databaseUrl, redisUrl, ...(prefix ? { prefix } : {}) };
    if (footballDataApiToken) add("replay", starters.replay({ databaseUrl, redisUrl, footballDataApiToken, apiFootballApiKey, forecastSweep: { intervalMs: 60_000 } }));
    add("backup", starters.backup({ databaseUrl, redisUrl, backupConfig: readBackupConfig(input.env), env: input.env }));
    add("alerts", starters.alerts({ ...shared, alertsConfig: readAlertsConfig(input.env) }));
    add("calibration", starters.calibration(shared));
    const telegramConfig = readTelegramConfig(input.env);
    if (telegramConfig) add("telegram", starters.telegram({ ...shared, telegramConfig, timeZone: displayTimeZone(input.env), env: input.env }));
  }
  // Always watching, calculating only while switched on; its failures are logged and never reach the runtimes above.
  if (databaseUrl) add("experimentalForecasts", starters.experimentalForecasts({ databaseUrl, env: input.env }));
  return { names: started.map(([name]) => name), close: () => { for (const [, handle] of started) void handle.close(); } };
}

function start(): void {
  const config = readServerConfig(process.env);
  console.info(JSON.stringify({ event: "worker.initialized" }));
  const runtimes = startConfiguredRuntimes({ config, env: process.env });
  console.info(JSON.stringify({ event: "worker.runtimes", started: runtimes.names }));
  if (runtimes.names.length > 0) {
    process.once("SIGTERM", runtimes.close); process.once("SIGINT", runtimes.close);
  }
}

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(entry);
  } catch {
    return pathToFileURL(entry).href === import.meta.url;
  }
}

if (isDirectExecution()) {
  try {
    start();
  } catch {
    console.error("Data-sync worker configuration is invalid");
    process.exitCode = 1;
  }
}
