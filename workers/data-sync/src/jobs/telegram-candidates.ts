// Sends new value candidates to the operator's Telegram chat. Off unless TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set.
import type { TelegramConfig } from "@bet-stats/config";
import type { PrismaClient } from "@bet-stats/database";

export interface TelegramCandidate {
  readonly fixtureId: string; readonly market: string; readonly selection: string; readonly decimalOdds: string;
  readonly modelProbability: string; readonly expectedValue: string;
  readonly competition: string; readonly homeTeam: string; readonly awayTeam: string; readonly kickoffAt: Date; readonly source: string;
}

/** Remembers what was sent. `claim` is true only for the first caller. */
export interface SentStore { claim(key: string): Promise<boolean>; release(key: string): Promise<void> }

const PER_MESSAGE = 10;
const NEW_FOR_MS = 86_400_000;
const MARKETS: Readonly<Record<string, string>> = { ONE_X_TWO: "1X2", MATCH_RESULT: "1X2", OVER_UNDER_2_5: "Тотал 2.5", BTTS: "Обе забьют" };
const SELECTIONS: Readonly<Record<string, string>> = { HOME: "хозяева", DRAW: "ничья", AWAY: "гости", OVER_2_5: "больше", UNDER_2_5: "меньше", YES: "да", NO: "нет" };

export function formatCandidates(candidates: readonly TelegramCandidate[], timeZone: string): string {
  const time = new Intl.DateTimeFormat("ru-RU", { timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const lines = candidates.map((row) => [
    `${row.homeTeam} — ${row.awayTeam}`,
    `${row.competition}, ${time.format(row.kickoffAt)}`,
    `${MARKETS[row.market] ?? row.market}: ${SELECTIONS[row.selection] ?? row.selection}, коэффициент ${row.decimalOdds} (${row.source})`,
    `вероятность модели ${(Number(row.modelProbability) * 100).toFixed(1)}%, ожидаемая выгода +${(Number(row.expectedValue) * 100).toFixed(1)}%`,
  ].join("\n"));
  return ["Кандидаты value", ...lines, "Это расчёт модели, а не совет и не гарантия. На сезонах 2024-26 это правило было убыточным."].join("\n\n");
}

/** One Bot API method; returns its `result`. */
export async function callTelegram(config: TelegramConfig, method: string, body: Record<string, unknown>, request: typeof fetch = fetch, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    // getUpdates holds the connection for 25 seconds, so the limit is above that.
    const limit = AbortSignal.timeout(35_000);
    response = await request(`https://api.telegram.org/bot${config.botToken}/${method}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
  } catch {
    // The cause of a network error can quote the URL, and the URL holds the token.
    throw new Error("TELEGRAM_SEND_FAILED");
  }
  if (!response.ok) throw new Error(`TELEGRAM_SEND_FAILED: ${response.status}`);
  return ((await response.json().catch(() => null)) as { result?: unknown } | null)?.result;
}

/** A file to the configured chat; `sendDocument` takes a form, not JSON. */
export async function sendTelegramDocument(config: TelegramConfig, name: string, content: Uint8Array, request: typeof fetch = fetch): Promise<void> {
  const form = new FormData();
  form.set("chat_id", config.chatId);
  form.set("document", new Blob([new Uint8Array(content)], { type: "text/csv" }), name);
  let response: Response;
  try {
    response = await request(`https://api.telegram.org/bot${config.botToken}/sendDocument`, { method: "POST", body: form, signal: AbortSignal.timeout(35_000) });
  } catch {
    throw new Error("TELEGRAM_SEND_FAILED");
  }
  if (!response.ok) throw new Error(`TELEGRAM_SEND_FAILED: ${response.status}`);
}

export async function sendTelegramMessage(config: TelegramConfig, text: string, request: typeof fetch = fetch): Promise<void> {
  await callTelegram(config, "sendMessage", { chat_id: config.chatId, text }, request);
}

export async function notifyCandidates(input: { candidates: readonly TelegramCandidate[]; store: SentStore; send: (text: string) => Promise<void>; timeZone: string }): Promise<number> {
  const fresh: { key: string; row: TelegramCandidate }[] = [];
  for (const row of input.candidates) {
    // The same price entered again is the same news; a changed price is not.
    const key = [row.fixtureId, row.market, row.selection, row.decimalOdds].join("|");
    if (await input.store.claim(key)) fresh.push({ key, row });
  }
  for (let from = 0; from < fresh.length; from += PER_MESSAGE) {
    try {
      await input.send(formatCandidates(fresh.slice(from, from + PER_MESSAGE).map((entry) => entry.row), input.timeZone));
    } catch (error) {
      for (const entry of fresh.slice(from)) await input.store.release(entry.key);
      throw error;
    }
  }
  return fresh.length;
}

/** The latest receipt of every match, market and selection; only candidates of matches that have not started. */
export async function loadTelegramCandidates(client: PrismaClient, now: Date): Promise<readonly TelegramCandidate[]> {
  const since = new Date(now.getTime() - NEW_FOR_MS);
  return client.$queryRaw<TelegramCandidate[]>`
SELECT l."fixtureId", l.market, l.selection, sel."decimalOdds"::text AS "decimalOdds", l."modelProbability"::text AS "modelProbability",
       l."expectedValue"::text AS "expectedValue", lg.name AS competition, hteam.name AS "homeTeam", ateam.name AS "awayTeam",
       (fx."kickoffUtc" AT TIME ZONE 'UTC') AS "kickoffAt", o.source
FROM (
  SELECT DISTINCT ON (vr."fixtureId", vr.market, vr.selection) vr.*
  FROM "ValueReceipt" vr
  JOIN "ForecastSnapshot" fs ON fs.id = vr."forecastSnapshotId"
  WHERE fs.state = 'ISSUED' AND fs.origin = 'PRODUCTION'
    AND NOT EXISTS (SELECT 1 FROM "ValueReceipt" sup WHERE sup."supersedesValueReceiptId" = vr.id)
  ORDER BY vr."fixtureId", vr.market, vr.selection, vr."createdAt" DESC, vr.id DESC
) l
JOIN "Fixture" fx ON fx.id = l."fixtureId"
JOIN "Team" hteam ON hteam.id = fx."homeTeamId"
JOIN "Team" ateam ON ateam.id = fx."awayTeamId"
JOIN "League" lg ON lg.id = fx."leagueId"
JOIN "ManualOddsSnapshot" o ON o.id = l."oddsSnapshotId"
JOIN "ManualOddsSelection" sel ON sel."oddsSnapshotId" = l."oddsSnapshotId" AND sel.selection = l.selection
WHERE l.outcome = 'VALUE_CANDIDATE' AND fx.status = 'SCHEDULED'
  AND fx."kickoffUtc" > (${now}::timestamptz AT TIME ZONE 'UTC')
  AND l."createdAt" >= (${since}::timestamptz AT TIME ZONE 'UTC')
ORDER BY fx."kickoffUtc", l."fixtureId", l.market, l.selection`;
}

export function scheduleTelegramTick(input: { run: () => Promise<unknown>; intervalMs: number; onError: (error: unknown) => void }): { close(): void } {
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    void input.run().catch(input.onError).finally(() => { running = false; });
  };
  const timer = setInterval(tick, input.intervalMs);
  tick();
  return { close: () => clearInterval(timer) };
}
