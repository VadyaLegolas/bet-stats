// The chat side of the Telegram bot: pick a league and a team (or type a name) and get the forecast of its next match.
// Only the configured chat is answered.
import type { PrismaClient } from "@bet-stats/database";
import { marketEstimate, type EnteredBook, type MarketEstimate } from "@bet-stats/domain";

import { betsSection, experimentalBlock, experimentalLines, faqSection, journalSection, mainMenu, matchExtras, MENU_BUTTON, methodologySection, resultsSection, scannerSection, type SiteApi } from "./telegram-sections.js";
import type { Actions } from "./telegram-actions.js";

export interface UpcomingMatch {
  readonly fixtureId: string; readonly leagueId: string; readonly competition: string; readonly kickoffAt: Date;
  readonly homeId: string; readonly homeTeam: string; readonly awayId: string; readonly awayTeam: string;
  /** Null until a production forecast is issued for the match. */
  readonly probabilities: unknown; readonly confidence: unknown;
  /** From the odds the user has entered for this match. */
  readonly market?: MarketEstimate;
}

export interface TelegramUpdate {
  readonly update_id: number;
  readonly message?: { readonly chat: { readonly id: number }; readonly text?: string };
  readonly callback_query?: { readonly id: string; readonly data?: string; readonly message?: { readonly chat: { readonly id: number } } };
}

export interface TelegramReply {
  readonly text: string; readonly keyboard?: readonly (readonly { text: string; callback_data: string }[])[];
  readonly document?: { readonly name: string; readonly content: Uint8Array };
}
export interface BotContext { readonly chatId: string; readonly matches: () => Promise<readonly UpcomingMatch[]>; readonly timeZone: string; readonly now?: () => Date; readonly api?: SiteApi; readonly actions?: Actions }
export type TelegramCall = (method: string, body: Record<string, unknown>) => Promise<unknown>;

const MAX_CHOICES = 40;
const DEFAULT_DAYS = 3;
const MAX_DAYS = 14;
const DAY_MS = 86_400_000;
const WARNING = "Это оценка модели, а не совет и не гарантия. Букмекерские коэффициенты на прошлых сезонах были точнее.";
const DAY_BUTTONS = [[{ text: "Все матчи: 1 день", callback_data: "d:1" }, { text: "3 дня", callback_data: "d:3" }, { text: "7 дней", callback_data: "d:7" }]];

/** Telegram refuses a message over 4096 characters; the cut falls between blocks, or between lines of a longer block. */
export function splitMessage(text: string, limit = 4000, separator = "\n\n"): string[] {
  const parts: string[] = [];
  for (const block of text.split(separator)) {
    const last = parts.at(-1);
    if (last !== undefined && last.length + block.length + separator.length <= limit) parts[parts.length - 1] = `${last}${separator}${block}`;
    else if (block.length > limit && separator === "\n\n") parts.push(...splitMessage(block, limit, "\n"));
    else parts.push(block.slice(0, limit));
  }
  return parts;
}
const plain = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function rows(entries: readonly (readonly [string, string])[]) {
  const buttons = entries.slice(0, MAX_CHOICES).map(([text, data]) => ({ text, callback_data: data }));
  return Array.from({ length: Math.ceil(buttons.length / 2) }, (_, index) => buttons.slice(index * 2, index * 2 + 2));
}

function teamsOf(matches: readonly UpcomingMatch[]): [string, string][] {
  const teams = new Map(matches.flatMap((match) => [[match.homeId, match.homeTeam], [match.awayId, match.awayTeam]] as const));
  return [...teams].sort((left, right) => left[1].localeCompare(right[1]));
}

const teamKeyboard = (teams: readonly [string, string][]) => rows(teams.map(([id, name]) => [name, `t:${id}`] as const));

function percent(stored: unknown, market: string, selection: string): string {
  const entries = (stored as Record<string, { selection?: string; probability?: number }[]> | null)?.[market];
  const found = Array.isArray(entries) ? entries.find((entry) => entry.selection === selection) : undefined;
  return typeof found?.probability === "number" ? `${(found.probability * 100).toFixed(1)}%` : "—";
}

function forecast(teamId: string, matches: readonly UpcomingMatch[], timeZone: string): TelegramReply {
  // The matches come ordered by kickoff, so the first one is the nearest.
  const match = matches.find((entry) => entry.homeId === teamId || entry.awayId === teamId);
  return match ? { text: forecastOf(match, timeZone), keyboard: [[{ text: "Коэффициенты и value", callback_data: `g:${match.fixtureId}` }, MENU_BUTTON]] } : { text: "У этой команды нет ближайших матчей." };
}

function forecastOf(match: UpcomingMatch, timeZone: string): string {
  const time = new Intl.DateTimeFormat("ru-RU", { timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const head = [`${match.homeTeam} — ${match.awayTeam}`, `${match.competition}, ${time.format(match.kickoffAt)}`];
  const p = match.probabilities;
  if (percent(p, "ONE_X_TWO", "HOME") === "—") return [...head, "", "Прогноза пока нет."].join("\n");
  const score = Number((match.confidence as { score?: unknown } | null)?.score);
  return [
      ...head, "",
      `Исход: П1 ${percent(p, "ONE_X_TWO", "HOME")} · ничья ${percent(p, "ONE_X_TWO", "DRAW")} · П2 ${percent(p, "ONE_X_TWO", "AWAY")}`,
      `Тотал 2.5: больше ${percent(p, "OVER_UNDER_2_5", "OVER_2_5")} · меньше ${percent(p, "OVER_UNDER_2_5", "UNDER_2_5")}`,
      `Обе забьют: да ${percent(p, "BTTS", "YES")} · нет ${percent(p, "BTTS", "NO")}`,
      ...(Number.isFinite(score) ? [`Уверенность ${Math.round(score * 100)}%`] : []),
      "", WARNING,
  ].join("\n");
}

const share = (value: number) => `${Math.round(value * 100)}%`;

/** The third estimate, after the two models: the entered price without the margin. Empty without odds. */
function marketBlock(match: UpcomingMatch, timeZone: string): string {
  const { oneXTwo, over25, bothTeamsScore } = match.market ?? { oneXTwo: null, over25: null, bothTeamsScore: null };
  const price = oneXTwo ?? over25 ?? bothTeamsScore;
  if (!price) return "📈 Букмекер: введите коэффициенты матча, чтобы увидеть его оценку.";
  const entered = new Intl.DateTimeFormat("ru-RU", { timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(price.enteredAt));
  return [
    `📈 Букмекер без маржи (${price.sourceLabel}, введено ${entered})`,
    ...(oneXTwo ? [`Исход: П1 ${share(oneXTwo.home)} · ничья ${share(oneXTwo.draw)} · П2 ${share(oneXTwo.away)}`] : []),
    ...(over25 ? [`Тотал 2.5: больше ${share(over25.probability)} · меньше ${share(1 - over25.probability)}`] : []),
    ...(bothTeamsScore ? [`Обе забьют: да ${share(bothTeamsScore.probability)} · нет ${share(1 - bothTeamsScore.probability)}`] : []),
    "На прошлых сезонах такая оценка была точнее обеих моделей.",
  ].join("\n");
}

function marketLine(match: UpcomingMatch): string {
  const price = match.market?.oneXTwo;
  return price ? `📈 П1 ${share(price.home)} · Х ${share(price.draw)} · П2 ${share(price.away)}` : "";
}

/** Every match of the next days, one short block each, grouped by day. */
function digest(days: number, matches: readonly UpcomingMatch[], timeZone: string, now: Date, experimental: ReadonlyMap<string, string>): TelegramReply {
  const until = now.getTime() + days * DAY_MS;
  const chosen = matches.filter((match) => match.kickoffAt.getTime() < until);
  if (chosen.length === 0) return { text: `Матчей на ${days} дн. вперёд нет.`, keyboard: DAY_BUTTONS };
  const day = new Intl.DateTimeFormat("ru-RU", { timeZone, weekday: "long", day: "2-digit", month: "2-digit" });
  const time = new Intl.DateTimeFormat("ru-RU", { timeZone, hour: "2-digit", minute: "2-digit" });
  const percentRounded = (stored: unknown, market: string, selection: string) => {
    const value = Number.parseFloat(percent(stored, market, selection));
    return Number.isFinite(value) ? `${Math.round(value)}%` : "—";
  };
  let current = "";
  const blocks = chosen.map((match) => {
    const label = day.format(match.kickoffAt);
    const head = label === current ? "" : `— ${label} —\n`;
    current = label;
    const p = match.probabilities;
    const numbers = percent(p, "ONE_X_TWO", "HOME") === "—" ? "прогноза пока нет"
      : `П1 ${percentRounded(p, "ONE_X_TWO", "HOME")} · Х ${percentRounded(p, "ONE_X_TWO", "DRAW")} · П2 ${percentRounded(p, "ONE_X_TWO", "AWAY")} | ТБ ${percentRounded(p, "OVER_UNDER_2_5", "OVER_2_5")} | ОЗ ${percentRounded(p, "BTTS", "YES")}`;
    const second = experimental.get(match.fixtureId);
    const third = marketLine(match);
    return `${head}${time.format(match.kickoffAt)} ${match.homeTeam} — ${match.awayTeam} (${match.competition})\n${numbers}${second ? `\n${second}` : ""}${third ? `\n${third}` : ""}`;
  });
  const legend = `Все матчи на ${days} дн. вперёд: ${chosen.length}. П1 / ничья / П2, ТБ — больше 2.5 гола, ОЗ — обе забьют.${experimental.size ? " Строка 🧪 — экспериментальная модель сил: она не прошла проверку." : ""}${chosen.some((match) => match.market?.oneXTwo) ? " Строка 📈 — букмекер без маржи по введённым коэффициентам." : ""}`;
  return { text: [legend, ...blocks, WARNING].join("\n\n") };
}

export async function handleTelegramUpdate(update: TelegramUpdate, context: BotContext): Promise<TelegramReply | null> {
  const chat = update.message?.chat ?? update.callback_query?.message?.chat;
  if (!chat || String(chat.id) !== context.chatId) return null;
  const data = update.callback_query?.data;
  const api: SiteApi = context.api ?? (async () => null);
  // A negative id is a group: the owner's own records are not shown to its members.
  const personal = !context.chatId.startsWith("-");
  // Writing is offered in a private chat only.
  const actions = personal ? context.actions : undefined;
  if (update.message?.text?.trim() === "/start" || update.message?.text?.trim() === "/menu" || data === "m:menu") {
    actions?.reset();
    return mainMenu(personal);
  }
  const acted = await actions?.handle({ ...(data === undefined ? {} : { data }), text: update.message?.text?.trim() ?? "" });
  if (acted) return acted;
  const writes = (reply: TelegramReply, ...more: { text: string; callback_data: string }[][]): TelegramReply => actions ? { ...reply, keyboard: [...more, ...reply.keyboard ?? []] } : reply;
  if (data === "m:scanner") return writes(await scannerSection(api, context.timeZone), [{ text: "📥 Коэффициенты STS", callback_data: "sts" }]);
  if (data === "m:results") return resultsSection(api, context.now?.() ?? new Date());
  if (data === "m:method") return methodologySection();
  if (data === "m:faq") return faqSection();
  if (data === "m:bets" || data === "m:journal") {
    if (!personal) return { text: "Этот раздел открывается только в личном чате с ботом.", keyboard: [[MENU_BUTTON]] };
    return data === "m:bets"
      ? writes(await betsSection(api), [{ text: "➕ Ставка", callback_data: "badd" }, { text: "✏️ Результат / cash out", callback_data: "blist" }])
      : writes(await journalSection(api), [{ text: "➕ Запись", callback_data: "jadd" }, { text: "✖️ Отменить запись", callback_data: "jcancel" }], [{ text: "⬇️ Журнал CSV", callback_data: "csv:trades" }, { text: "⬇️ Прогнозы CSV", callback_data: "csv:forecasts" }]);
  }
  const matches = await context.matches();
  const now = context.now?.() ?? new Date();
  const typed = update.message?.text?.trim() ?? "";
  const asked = data?.startsWith("d:") ? Number(data.slice(2)) : typed === "/all" || typed === "/прогноз" ? DEFAULT_DAYS : /^\d{1,2}$/.test(typed) ? Number(typed) : null;
  if (data === "m:list") {
    const day = new Intl.DateTimeFormat("ru-RU", { timeZone: context.timeZone, day: "2-digit", month: "2-digit" });
    const list = matches.slice(0, MAX_CHOICES).map((match) => [{ text: `${day.format(match.kickoffAt)} ${match.homeTeam} — ${match.awayTeam}`, callback_data: `g:${match.fixtureId}` }]);
    return { text: list.length ? "Выберите матч:" : "Ближайших матчей нет.", keyboard: [...list, [MENU_BUTTON]] };
  }
  if (data?.startsWith("g:")) {
    const match = matches.find((entry) => entry.fixtureId === data.slice(2));
    if (!match) return { text: "Этот матч уже начался или убран из расписания.", keyboard: [[MENU_BUTTON]] };
    const page = forecastOf(match, context.timeZone);
    return writes({ text: `${page}\n\n${await experimentalBlock(api, match.fixtureId)}\n\n${marketBlock(match, context.timeZone)}\n\n${await matchExtras(api, match.fixtureId, context.timeZone)}`, keyboard: [[{ text: "⬅️ Матчи", callback_data: "m:list" }, MENU_BUTTON]] }, [{ text: "✏️ Ввести коэффициенты", callback_data: `o:${match.fixtureId}` }, { text: "📥 Цены STS", callback_data: `sts:${match.fixtureId}` }]);
  }
  if (asked !== null) return digest(Math.min(Math.max(asked, 1), MAX_DAYS), matches, context.timeZone, now, await experimentalLines(api));
  /** The forecast of a team's nearest match with the experimental one under it. */
  const teamForecast = async (teamId: string): Promise<TelegramReply> => {
    const reply = forecast(teamId, matches, context.timeZone);
    const match = matches.find((entry) => entry.homeId === teamId || entry.awayId === teamId);
    return match ? { ...reply, text: `${reply.text}\n\n${await experimentalBlock(api, match.fixtureId)}\n\n${marketBlock(match, context.timeZone)}` } : reply;
  };
  if (data?.startsWith("t:")) return teamForecast(data.slice(2));
  if (data?.startsWith("l:")) return { text: "Выберите команду:", keyboard: teamKeyboard(teamsOf(matches.filter((match) => match.leagueId === data.slice(2)))) };

  const text = typed;
  if (text !== "" && !text.startsWith("/")) {
    const found = teamsOf(matches).filter(([, name]) => plain(name).includes(plain(text)));
    if (found.length === 1) return teamForecast(found[0]![0]);
    if (found.length > 1) return { text: "Уточните команду:", keyboard: teamKeyboard(found) };
    return { text: "Команду не нашёл. Напишите часть названия латиницей или нажмите /start." };
  }
  const leagues = [...new Map(matches.map((match) => [match.leagueId, match.competition]))];
  const refresh = [{ text: "🔄 Обновить матчи и результаты", callback_data: "refresh" }];
  if (leagues.length === 0) return writes({ text: "Ближайших матчей нет.", keyboard: [[MENU_BUTTON]] }, refresh);
  return writes({ text: "Все матчи на несколько дней — кнопки ниже (или пришлите число дней). Один матч — список. Одна команда — выберите турнир или напишите название:", keyboard: [...DAY_BUTTONS, [{ text: "Список матчей", callback_data: "m:list" }], ...rows(leagues.map(([id, name]) => [name, `l:${id}`] as const)), [MENU_BUTTON]] }, refresh);
}

/** Matches of the next three weeks with their latest issued production forecast. */
export async function loadUpcomingMatches(client: PrismaClient, now: Date): Promise<readonly UpcomingMatch[]> {
  const until = new Date(now.getTime() + 21 * 86_400_000);
  const matches = await client.$queryRaw<UpcomingMatch[]>`
SELECT fx.id AS "fixtureId", lg.id AS "leagueId", lg.name AS competition, (fx."kickoffUtc" AT TIME ZONE 'UTC') AS "kickoffAt",
       hteam.id AS "homeId", hteam.name AS "homeTeam", ateam.id AS "awayId", ateam.name AS "awayTeam",
       forecast.probabilities, forecast.confidence
FROM "Fixture" fx
JOIN "Team" hteam ON hteam.id = fx."homeTeamId"
JOIN "Team" ateam ON ateam.id = fx."awayTeamId"
JOIN "League" lg ON lg.id = fx."leagueId"
LEFT JOIN LATERAL (
  SELECT fs.probabilities, fs.confidence FROM "ForecastSnapshot" fs
  WHERE fs."fixtureId" = fx.id AND fs.state = 'ISSUED' AND fs.origin = 'PRODUCTION'
  ORDER BY fs."issuedAt" DESC, fs.id DESC LIMIT 1
) forecast ON true
WHERE fx.status = 'SCHEDULED'
  AND fx."kickoffUtc" > (${now}::timestamptz AT TIME ZONE 'UTC') AND fx."kickoffUtc" < (${until}::timestamptz AT TIME ZONE 'UTC')
ORDER BY fx."kickoffUtc", fx.id`;
  const rows = await client.manualOddsSnapshot.findMany({ where: { fixtureId: { in: matches.map((match) => match.fixtureId) } }, select: { fixtureId: true, market: true, source: true, submittedAt: true, receipt: true } });
  const books = new Map<string, EnteredBook[]>();
  for (const row of rows) {
    const selections = (row.receipt as { selections?: EnteredBook["selections"] } | null)?.selections ?? [];
    books.set(row.fixtureId, [...books.get(row.fixtureId) ?? [], { market: row.market, sourceLabel: row.source, submittedAt: row.submittedAt.toISOString(), selections }]);
  }
  return matches.map((match) => ({ ...match, market: marketEstimate(books.get(match.fixtureId) ?? []) }));
}

/** Long polling until aborted. A failed update is skipped, a failed poll is retried after a pause. */
export async function pollTelegram(input: { call: TelegramCall; context: BotContext; signal: AbortSignal; onError: (error: unknown) => void; pauseMs?: number; sendDocument?: (name: string, content: Uint8Array) => Promise<void> }): Promise<void> {
  let offset = 0;
  while (!input.signal.aborted) {
    let updates: readonly TelegramUpdate[];
    try {
      const result = await input.call("getUpdates", { offset, timeout: 25, allowed_updates: ["message", "callback_query"] });
      updates = Array.isArray(result) ? result as TelegramUpdate[] : [];
    } catch (error) {
      if (input.signal.aborted) return;
      input.onError(error);
      await new Promise((resolve) => setTimeout(resolve, input.pauseMs ?? 5_000));
      continue;
    }
    for (const update of updates) {
      offset = update.update_id + 1;
      try {
        // Answered first: Telegram refuses a late answer, and saving many matches takes longer than it waits.
        if (update.callback_query && String(update.callback_query.message?.chat.id) === input.context.chatId) {
          await input.call("answerCallbackQuery", { callback_query_id: update.callback_query.id }).catch(input.onError);
        }
        const reply = await handleTelegramUpdate(update, input.context);
        if (!reply) continue;
        if (reply.document) {
          await input.sendDocument?.(reply.document.name, reply.document.content);
          continue;
        }
        const parts = splitMessage(reply.text);
        for (const [index, text] of parts.entries()) {
          const keyboard = index === parts.length - 1 ? reply.keyboard : undefined;
          await input.call("sendMessage", { chat_id: input.context.chatId, text, ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}) });
        }
      } catch (error) {
        input.onError(error);
      }
    }
  }
}
