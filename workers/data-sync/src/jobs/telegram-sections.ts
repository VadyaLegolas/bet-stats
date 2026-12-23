// The sections of the site inside the bot, read only. Numbers come from the same API the pages read.
import { buildBetStats, type BetRecord, type ExperimentalForecastView, type ExperimentalListView } from "@bet-stats/domain";

import type { TelegramReply } from "./telegram-bot.js";

/** GET of one API path; null for every failure. */
export type SiteApi = (path: string) => Promise<unknown>;

/** The same headers as the web pages send; the operator credential goes to operator routes only. */
export function operatorHeaders(env: Record<string, string | undefined>, path: string): Record<string, string> {
  return {
    accept: "application/json",
    "x-eligibility-region": env.ELIGIBILITY_REGION ?? "",
    "x-age-acknowledged": env.ELIGIBILITY_AGE_ACKNOWLEDGED ?? "",
    "x-eligibility-checked-at": env.ELIGIBILITY_CHECKED_AT || new Date().toISOString(),
    ...(path.startsWith("/internal/") && env.OPERATOR_CREDENTIAL ? { "x-operator-credential": env.OPERATOR_CREDENTIAL } : {}),
  };
}

export function createSiteApi(env: Record<string, string | undefined>, request: typeof fetch = fetch): SiteApi {
  return async (path) => {
    try {
      const response = await request(new URL(path, env.API_ORIGIN ?? "http://127.0.0.1:3001"), {
        headers: operatorHeaders(env, path),
        signal: AbortSignal.timeout(10_000),
      });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  };
}

type Button = { text: string; callback_data: string };
export const MENU_BUTTON: Button = { text: "⬅️ Меню", callback_data: "m:menu" };
const back = (...more: Button[]): Button[][] => [[...more, MENU_BUTTON]];

export function mainMenu(personal: boolean): TelegramReply {
  const own: Button[][] = personal ? [
    [{ text: "📒 Журнал", callback_data: "m:journal" }, { text: "💰 Мои ставки", callback_data: "m:bets" }],
    [{ text: "🤖 ИИ-разбор", callback_data: "ai" }, { text: "🛠 Операции", callback_data: "ops" }],
  ] : [];
  return {
    text: "Разделы сайта. Название команды латиницей тоже можно просто прислать.",
    keyboard: [
      [{ text: "📅 Матчи", callback_data: "m:matches" }, { text: "🔎 Сканер", callback_data: "m:scanner" }, { text: "📊 Результаты", callback_data: "m:results" }],
      ...own,
      [{ text: "🧮 Методология", callback_data: "m:method" }, { text: "❓ FAQ", callback_data: "m:faq" }],
    ],
  };
}

const MARKETS: Readonly<Record<string, string>> = { ONE_X_TWO: "1X2", MATCH_RESULT: "1X2", OVER_UNDER_2_5: "Тотал 2.5", BTTS: "Обе забьют", EXACT_SCORE: "Точный счёт" };
const SELECTIONS: Readonly<Record<string, string>> = { HOME: "хозяева", DRAW: "ничья", AWAY: "гости", OVER_2_5: "больше", UNDER_2_5: "меньше", YES: "да", NO: "нет" };
export const marketName = (market: string) => MARKETS[market] ?? market.replace("ASIAN_HANDICAP:", "Фора ");
export const selectionName = (selection: string) => SELECTIONS[selection] ?? selection;
const unavailable = (section: string): TelegramReply => ({ text: `Раздел «${section}» сейчас недоступен. Проверьте, что приложение запущено целиком.`, keyboard: back() });
const share = (value: unknown) => typeof value === "string" && value !== "" ? `${(Number(value) * 100).toFixed(1)}%` : "—";
const moment = (value: string, timeZone: string) => new Intl.DateTimeFormat("ru-RU", { timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
const FRESHNESS: Readonly<Record<string, string>> = { FRESH: "свежие", AGING: "стареющие", STALE: "устаревшие" };

interface Candidate { fixtureId: string; homeTeam: string; awayTeam: string; competition: string; kickoffAt: string; market: string; selection: string; decimalOdds: string | null; modelProbability: string | null; expectedValue: string | null; oddsSource: string | null; freshness: string }

const candidateLine = (row: Candidate) => `${marketName(row.market)}: ${selectionName(row.selection)}, коэффициент ${row.decimalOdds ?? "—"}${row.oddsSource ? ` (${row.oddsSource})` : ""}\nвероятность модели ${share(row.modelProbability)}, ожидаемая выгода +${share(row.expectedValue)}, коэффициенты ${FRESHNESS[row.freshness] ?? row.freshness}`;

async function candidates(api: SiteApi): Promise<Candidate[] | null> {
  const body = await api("/value/scanner") as { items?: Candidate[] } | null;
  return Array.isArray(body?.items) ? body.items : null;
}

export async function scannerSection(api: SiteApi, timeZone: string): Promise<TelegramReply> {
  const items = await candidates(api);
  if (!items) return unavailable("Сканер");
  const blocks = items.map((row) => `${row.homeTeam} — ${row.awayTeam}\n${row.competition}, ${moment(row.kickoffAt, timeZone)}\n${candidateLine(row)}`);
  return {
    text: ["Сканер value: кандидаты на 7 суток.", ...(blocks.length ? blocks : ["Кандидатов нет. Они появляются после сохранения коэффициентов: введите их на странице матча или загрузите цены STS."]), "Кандидат значит только расхождение модели с ценой. На сезонах 2024-26 это правило было убыточным."].join("\n\n"),
    keyboard: back(),
  };
}

interface OddsEntry { market: string; sourceLabel: string; submittedAt: string; selections: { selection: string; decimalOdds: string }[] }

/** What the match page adds to the forecast: the entered odds (latest per market and source) and the value candidates. */
export async function matchExtras(api: SiteApi, fixtureId: string, timeZone: string): Promise<string> {
  const [body, found] = await Promise.all([api(`/fixtures/${encodeURIComponent(fixtureId)}/odds`) as Promise<{ items?: OddsEntry[] } | null>, candidates(api)]);
  const latest = new Map<string, OddsEntry>();
  for (const entry of [...body?.items ?? []].sort((left, right) => left.submittedAt.localeCompare(right.submittedAt))) latest.set(`${entry.market}|${entry.sourceLabel}`, entry);
  const odds = !body ? "Коэффициенты сейчас недоступны."
    : latest.size === 0 ? "Коэффициенты не введены."
      : ["Введённые коэффициенты:", ...[...latest.values()].map((entry) => `${marketName(entry.market)} (${entry.sourceLabel}): ${entry.selections.map((item) => item.decimalOdds).join(" / ")}, ${moment(entry.submittedAt, timeZone)}`)].join("\n");
  const own = (found ?? []).filter((row) => row.fixtureId === fixtureId);
  return [odds, ...(own.length ? ["Кандидаты value:", ...own.map(candidateLine)] : [])].join("\n\n");
}

const BET_STATUS: Readonly<Record<string, string>> = { PENDING: "ждёт результата", WON: "выиграна", LOST: "проиграна", VOID: "возврат", CASHOUT: "cash out" };

export async function betsSection(api: SiteApi): Promise<TelegramReply> {
  const body = await api("/internal/bets") as { bets?: BetRecord[] } | null;
  if (!Array.isArray(body?.bets)) return unavailable("Мои ставки");
  const stats = buildBetStats(body.bets);
  const lines = body.bets.slice(0, 20).map((bet) => `${bet.placedOn} ${bet.selection || "без описания"} — ${bet.stake} по ${bet.odds}, ${BET_STATUS[bet.status] ?? bet.status}${bet.payout === null ? "" : `, выплата ${bet.payout}`}${bet.closingOdds ? `, последний коэф. ${bet.closingOdds}` : ""}`);
  const summary = [
    "Мои ставки", "",
    `Итог: ${stats.net} PLN (прибыль ${stats.profit}, убыток ${stats.loss})`,
    `ROI: ${stats.roiPercent === null ? "—" : `${stats.roiPercent}%`}, выиграно: ${stats.winRatePercent === null ? "—" : `${stats.winRatePercent}%`}`,
    `В игре: ${stats.pendingStake} PLN`,
    ...(stats.closing.averagePercent === null ? [] : [`К последнему коэффициенту: ${stats.closing.averagePercent}% в среднем, ваш выше в ${stats.closing.better} из ${stats.closing.count}`]),
  ].join("\n");
  return { text: [summary, lines.length ? `Последние ${lines.length} из ${body.bets.length}:\n${lines.join("\n")}` : "Ставок ещё нет."].join("\n\n"), keyboard: back() };
}

interface Series { stakeMode: string; counts: { settled: number; pending: number }; startingBankrollUnits: string; realizedBankrollUnits: string; drawdown: { maxPercent: string } | null }
interface Chain { homeTeam: string; awayTeam: string; market: string; selection: string; rows: { status: string; stakeUnits: string | null; decimalOdds: string; resultUnits: string | null }[] }
const MODES: Readonly<Record<string, string>> = { FLAT: "Фиксированная ставка", KELLY: "Дробный Келли" };
const ROW_STATUS: Readonly<Record<string, string>> = { PENDING: "ждёт результата", SETTLED: "рассчитана", VOIDED: "аннулирована", CANCELLED: "отменена", REPLACED: "заменена", CANCEL_RECORD: "отмена" };

export async function journalSection(api: SiteApi): Promise<TelegramReply> {
  const body = await api("/internal/journal") as { series?: Series[]; chains?: Chain[] } | null;
  if (!Array.isArray(body?.series) || !Array.isArray(body.chains)) return unavailable("Журнал");
  const series = body.series.map((row) => `${MODES[row.stakeMode] ?? row.stakeMode}: банк ${row.realizedBankrollUnits} из ${row.startingBankrollUnits}\nрассчитано ${row.counts.settled}, ждут ${row.counts.pending}${row.drawdown ? `, макс. просадка ${row.drawdown.maxPercent}%` : ""}`);
  const records = body.chains.slice(0, 15).flatMap((chain) => {
    const row = chain.rows.at(-1);
    return row ? [`${chain.homeTeam} — ${chain.awayTeam}, ${marketName(chain.market)}: ${selectionName(chain.selection)}\n${row.stakeUnits ?? "—"} по ${row.decimalOdds}, ${ROW_STATUS[row.status] ?? row.status}${row.resultUnits === null ? "" : `, итог ${row.resultUnits}`}`] : [];
  });
  return { text: ["Журнал симуляции (юниты, не деньги)", ...series, ...(records.length ? records : ["Записей ещё нет."])].join("\n\n"), keyboard: back() };
}

interface Scorecard {
  health: { state: string }; denominators: { fixtureCount: number; forecastCount: number; eventCount: number; valueCount: number };
  metrics: { meanBrierScore: number; meanLogLoss: number } | null; financial: { count: number; totalProfitUnits: string; roi: string | null };
  cohortIdentity: { market: string; modelVersion: string };
}

export async function resultsSection(api: SiteApi, now: Date): Promise<TelegramReply> {
  const day = 86_400_000;
  // All three filters are named: without them the API redirects to the address of the web page.
  const body = await api(`/evaluation/scorecard?modelVersion=all&competitionId=all&market=all&from=${new Date(now.getTime() - 364 * day).toISOString()}&to=${new Date(now.getTime() + day).toISOString()}`) as Scorecard | null;
  if (!body?.denominators) return unavailable("Результаты");
  const n = body.denominators;
  return {
    text: [
      "Результаты за последние 12 месяцев",
      `Модель: ${body.cohortIdentity.modelVersion === "all" ? "все версии" : body.cohortIdentity.modelVersion}, рынок: ${body.cohortIdentity.market === "all" ? "все" : marketName(body.cohortIdentity.market)}`,
      `Матчей ${n.fixtureCount}, прогнозов ${n.forecastCount}, исходов ${n.eventCount}, кандидатов value ${n.valueCount}`,
      body.metrics ? `Brier ${body.metrics.meanBrierScore.toFixed(3)}, log loss ${body.metrics.meanLogLoss.toFixed(3)} (меньше лучше)` : "Метрик пока нет.",
      body.financial.count > 0 ? `Расчётных ставок ${body.financial.count}, итог ${body.financial.totalProfitUnits} юнит.` : "Расчётных ставок пока нет.",
      ...(body.health.state === "AVAILABLE" ? [] : ["Данных мало: выводы о качестве делать рано."]),
      "Калибровка и таблица по корзинам есть на странице «Результаты» на сайте.",
    ].join("\n\n"),
    keyboard: back(),
  };
}

export const methodologySection = (): TelegramReply => ({
  text: [
    "Как работают прогнозы (кратко)",
    "Входы. Темпы голов команд, сила Эло, недавняя форма, игра дома, отдых и личные встречи. Используются только данные, известные до отсечки прогноза.",
    "Голы. Модель считает ожидаемые голы и по ним вероятности счётов, с поправкой Диксона-Колза для счётов 0:0, 1:0, 0:1 и 1:1.",
    "Уверенность. Показывает полноту и качество данных, а не шанс выигрыша ставки.",
    "Value. Кандидат: уверенность от 65%, перевес над ценой без маржи от 3 п.п. и ожидаемая выгода от 5%.",
    "Не используется: ленты букмекеров, live-сигналы, автоматические ставки.",
    "Полный текст — на странице «Методология» на сайте.",
  ].join("\n\n"),
  keyboard: back(),
});

export const faqSection = (): TelegramReply => ({
  text: [
    "Частые вопросы",
    "Почему прогноза на матч ещё нет?\nПервый снимок выпускается за 14 дней до матча, предматчевый — за 6 часов.",
    "Почему нет результатов после матчей?\nИх загружает кнопка «Обновить матчи» на сайте.",
    "Почему сканер пуст, хотя матчи есть?\nКандидаты появляются только после сохранения коэффициентов: введите их на странице матча или загрузите цены STS.",
    "Чем «Мои ставки» отличаются от «Журнала»?\n«Мои ставки» — настоящие суммы в злотых. «Журнал» — симуляция в юнитах по расчётам модели.",
    "Есть ли гарантии выигрыша?\nНет. Вероятности — это оценки, на ставках можно потерять деньги.",
    "Пошаговая инструкция со снимками — на странице FAQ на сайте.",
  ].join("\n\n"),
  keyboard: back(),
});

const rounded = (value: number) => Math.round(value * 100);
const EXPERIMENT_WARNING = "Не прошла отложенную проверку (11 условий из 12) и не участвует в value. Это не рекомендация к ставке.";

/** The strength model of the match page, kept apart from the main one and always with its warning. */
export async function experimentalBlock(api: SiteApi, fixtureId: string): Promise<string> {
  const view = await api(`/fixtures/${encodeURIComponent(fixtureId)}/experimental-forecast`) as ExperimentalForecastView | null;
  const head = "🧪 Экспериментальная модель сил";
  if (view?.state !== "AVAILABLE") {
    return `${head}: ${view?.state === "NOT_COVERED" ? "для этого матча прогноза нет." : view?.state === "STARTED" ? "матч уже начался." : view?.state === "OUTDATED" ? "расчёт устарел и не показывается." : "сейчас недоступна."}`;
  }
  const { home, draw, away } = view.oneXTwo;
  return [
    head,
    `Исход: П1 ${rounded(home)}% · ничья ${rounded(draw)}% · П2 ${rounded(away)}%`,
    `Тотал 2.5: больше ${rounded(view.over25)}% · меньше ${rounded(1 - view.over25)}%`,
    `Обе забьют: да ${rounded(view.bothTeamsScore)}% · нет ${rounded(1 - view.bothTeamsScore)}% (на прошлых сезонах не лучше частот исходов)`,
    ...(view.stale ? ["Расчёт мог устареть: ему больше суток."] : []),
    ...(view.leagueMissingResults > 0 ? [`Прошедших матчей лиги без результата: ${view.leagueMissingResults}, прогноз их не учитывает.`] : []),
    EXPERIMENT_WARNING,
  ].join("\n");
}

/** One short 1X2 line per covered match for the list of several days; empty when the model has nothing to show. */
export async function experimentalLines(api: SiteApi): Promise<ReadonlyMap<string, string>> {
  const view = await api("/experimental-forecasts") as ExperimentalListView | null;
  if (view?.state !== "AVAILABLE") return new Map();
  return new Map(view.items.map((item) => [item.fixtureId, `🧪 П1 ${rounded(item.oneXTwo.home)}% · Х ${rounded(item.oneXTwo.draw)}% · П2 ${rounded(item.oneXTwo.away)}%`]));
}
