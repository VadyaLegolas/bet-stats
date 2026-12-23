// The site's «Загрузить коэффициенты STS» button inside the bot: load the prices, show them, save after one confirmation.
import { MENU_BUTTON } from "./telegram-sections.js";
import type { SiteWrite } from "./telegram-actions.js";
import type { TelegramReply, UpcomingMatch } from "./telegram-bot.js";

const SOURCE = "STS";
const MARKETS = [
  { market: "ONE_X_TWO", label: "1X2", order: "", selections: ["HOME", "DRAW", "AWAY"] },
  { market: "OVER_UNDER_2_5", label: "Тотал 2.5", order: " (больше / меньше)", selections: ["OVER_2_5", "UNDER_2_5"] },
  { market: "BTTS", label: "Обе забьют", order: " (да / нет)", selections: ["YES", "NO"] },
] as const;
export type StsMarket = (typeof MARKETS)[number]["market"];
/** The threshold and the wording of the site (apps/web/components/suspicious-edge.tsx). */
const SUSPICIOUS_EDGE = 0.1;
const SUSPICIOUS_TEXT = "⚠️ Модель расходится с букмекером на 10 процентных пунктов или больше. Вероятнее ошибка модели или пропущенная новость, чем выгодная ставка.";

export interface BookValue { readonly selection: string; readonly ok: boolean; readonly code: string; readonly outcome: string | undefined; readonly edge: string | null }
export type SavedBook = { readonly ok: true; readonly values: readonly BookValue[] } | { readonly ok: false; readonly code: string };

export interface StsDeps {
  readonly write: SiteWrite; readonly timeZone: string;
  readonly upcoming: () => Promise<readonly UpcomingMatch[]>;
  readonly saveBook: (fixtureId: string, market: StsMarket, sourceLabel: string, odds: readonly string[]) => Promise<SavedBook>;
  readonly confirm: (summary: string, run: () => Promise<TelegramReply>, label: string) => TelegramReply;
}

interface Item { fixtureId: string; status: "FOUND" | "NOT_FOUND" | "FAILED"; odds: Record<string, string> }

const ERRORS: Readonly<Record<string, string>> = {
  NOT_CONFIGURED: "Не задан ключ PropLine: впишите PROPLINE_API_KEY в файл .env на компьютере и перезапустите приложение.",
  KEY_REJECTED: "PropLine не принял ключ: проверьте PROPLINE_API_KEY в файле .env.",
  RATE_LIMITED: "Лимит запросов PropLine исчерпан. Попробуйте позже.",
  BUDGET_EXHAUSTED: "Дневной лимит загрузок исчерпан. Он обновится в 00:00 UTC.",
  NO_CONNECTION: "Приложение не отвечает.",
};

const reply = (text: string, back: { text: string; callback_data: string }): TelegramReply => ({ text, keyboard: [[back, MENU_BUTTON]] });
const title = (match: UpcomingMatch) => `${match.homeTeam} — ${match.awayTeam}`;

export function createStsLoader(deps: StsDeps) {
  type Book = { market: StsMarket; label: string; order: string; odds: string[] };
  type Row = { match: UpcomingMatch; books: Book[] };

  /** All loaded matches, or one of them when its page asked. */
  return async function load(fixtureId?: string): Promise<TelegramReply> {
    const back = fixtureId ? { text: "⬅️ Матч", callback_data: `g:${fixtureId}` } : { text: "🔎 Сканер", callback_data: "m:scanner" };
    const answer = await deps.write("/internal/sts-odds");
    const items = (answer.body as { items?: Item[] } | null)?.items;
    if (!answer.ok || !Array.isArray(items)) return reply(ERRORS[answer.code] ?? `Не удалось загрузить коэффициенты STS (${answer.code || "неверный ответ"}). Попробуйте ещё раз.`, back);

    const byId = new Map(items.map((item) => [item.fixtureId, item]));
    // As in the form of the site: value needs a forecast, so matches without one are left out.
    const matches = (await deps.upcoming()).filter((match) => match.probabilities && byId.has(match.fixtureId) && (!fixtureId || match.fixtureId === fixtureId));
    if (matches.length === 0) return reply(fixtureId ? "Цены STS загружаются только для матчей ближайших 7 дней, по которым есть прогноз." : "На ближайшие 7 дней нет матчей с прогнозом.", back);

    const rows: Row[] = matches.map((match) => {
      const { odds } = byId.get(match.fixtureId)!;
      return { match, books: MARKETS.filter(({ selections }) => selections.every((name) => odds[name])).map(({ market, label, order, selections }) => ({ market, label, order, odds: selections.map((name) => odds[name]!) })) };
    });
    const found = rows.filter((row) => row.books.length > 0);
    const missing = rows.filter((row) => row.books.length === 0);
    const named = (status: "FAILED" | null) => missing.filter(({ match }) => (byId.get(match.fixtureId)!.status === "FAILED") === (status === "FAILED")).map(({ match }) => title(match));
    const absent = named(null);
    const broken = named("FAILED");
    const notes = [
      ...(absent.length ? [`Нет свежей цены STS:\n${absent.join("\n")}`] : []),
      ...(broken.length ? [`Лигу не удалось загрузить:\n${broken.join("\n")}`] : []),
    ];
    if (found.length === 0) return reply(notes.join("\n\n"), back);

    const time = new Intl.DateTimeFormat("ru-RU", { timeZone: deps.timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    const summary = [
      `Коэффициенты STS, матчей: ${found.length} из ${rows.length}. Сверьте цены с сайтом STS. Пока ничего не сохранено.`,
      ...found.map(({ match, books }) => [title(match), time.format(match.kickoffAt), ...books.map((book) => `${book.label}${book.order}: ${book.odds.join(" / ")}`)].join("\n")),
      ...notes,
      "Отдельную цену здесь не изменить: если она неверна, отмените и введите матч вручную. Сохранение занимает около секунды на матч.",
    ].join("\n\n");
    return deps.confirm(summary, () => save(found, back), "✅ Сохранить всё");
  };

  async function save(rows: readonly Row[], back: { text: string; callback_data: string }): Promise<TelegramReply> {
    const candidates: string[] = [];
    const problems: string[] = [];
    let saved = 0;
    let suspicious = false;
    for (const { match, books } of rows) {
      let complete = true;
      for (const { market, label, odds } of books) {
        const result = await deps.saveBook(match.fixtureId, market, SOURCE, odds);
        if (!result.ok) {
          complete = false;
          problems.push(`${title(match)}, ${label}: не сохранено (${result.code})`);
          continue;
        }
        for (const value of result.values) {
          if (!value.ok) problems.push(`${title(match)}, ${label}: расчёт не получился (${value.code})`);
          if (value.outcome === "VALUE_CANDIDATE") {
            const edge = Number(value.edge);
            if (edge >= SUSPICIOUS_EDGE) suspicious = true;
            candidates.push(`${edge >= SUSPICIOUS_EDGE ? "⚠️ " : ""}${title(match)}, ${label}: ${value.selection}, перевес ${(edge * 100).toFixed(1)} п.п.`);
          }
        }
      }
      if (complete) saved += 1;
    }
    return reply([
      `Сохранено матчей: ${saved} из ${rows.length}.`,
      candidates.length ? `Кандидаты value (${candidates.length}):\n${candidates.join("\n")}` : "Кандидатов value нет.",
      ...(suspicious ? [SUSPICIOUS_TEXT] : []),
      ...(problems.length ? [`Проблемы:\n${problems.join("\n")}`] : []),
      "Кандидат — это расхождение модели с ценой, а не совет.",
    ].join("\n\n"), back);
  }
}
