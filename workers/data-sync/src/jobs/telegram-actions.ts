// The writes of the site inside the bot: odds, own bets, the simulation journal, CSV exports and the schedule refresh.
// Every write is shown first and sent only after the confirm button. Offered in a private chat only.
import { randomBytes, randomUUID } from "node:crypto";

import { canonicalizeDecimalOdds, parseBetCommand, parseOdds, type BetRecord } from "@bet-stats/domain";

import type { TelegramReply, UpcomingMatch } from "./telegram-bot.js";
import { createOperator } from "./telegram-operator.js";
import { marketName, MENU_BUTTON, operatorHeaders, selectionName, type SiteApi } from "./telegram-sections.js";
import { createStsLoader, type BookValue, type SavedBook } from "./telegram-sts.js";

export interface WriteResult { readonly ok: boolean; readonly body: unknown; readonly code: string }
/** A write to one API path, POST unless said otherwise; never throws. */
export type SiteWrite = (path: string, body?: unknown, method?: "POST" | "DELETE") => Promise<WriteResult>;
/** A file of the API as it is; null for every failure. */
export type SiteDownload = (path: string) => Promise<Uint8Array | null>;

export function createSiteWriter(env: Record<string, string | undefined>, request: typeof fetch = fetch): { write: SiteWrite; download: SiteDownload } {
  const url = (path: string) => new URL(path, env.API_ORIGIN ?? "http://127.0.0.1:3001");
  return {
    write: async (path, body, method = "POST") => {
      try {
        const response = await request(url(path), {
          method,
          headers: { ...operatorHeaders(env, path), ...(body === undefined ? {} : { "content-type": "application/json" }) },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          // The refresh of the schedule waits for the data provider.
          signal: AbortSignal.timeout(60_000),
        });
        const parsed = await response.json().catch(() => null) as { code?: unknown } | null;
        return { ok: response.ok, body: parsed, code: response.ok ? "" : typeof parsed?.code === "string" ? parsed.code : String(response.status) };
      } catch {
        return { ok: false, body: null, code: "NO_CONNECTION" };
      }
    },
    download: async (path) => {
      try {
        const response = await request(url(path), { headers: operatorHeaders(env, path), signal: AbortSignal.timeout(30_000) });
        return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
      } catch {
        return null;
      }
    },
  };
}

type Button = { text: string; callback_data: string };
const button = (text: string, data: string): Button => ({ text, callback_data: data });
const reply = (text: string, ...rows: Button[][]): TelegramReply => ({ text, keyboard: [...rows, [MENU_BUTTON]] });
const BOOKS = { ONE_X_TWO: ["HOME", "DRAW", "AWAY"], OVER_UNDER_2_5: ["OVER_2_5", "UNDER_2_5"], BTTS: ["YES", "NO"] } as const;
type Market = keyof typeof BOOKS;
const MODES = { FLAT: ["Фиксированная", {}], KQ: ["Келли 1/4", { kellyFraction: "QUARTER" }], KE: ["Келли 1/8", { kellyFraction: "EIGHTH" }] } as const;
const STATUSES = { WON: "выиграна", LOST: "проиграна", VOID: "возврат", CASHOUT: "cash out", PENDING: "ждёт результата" } as const;
const EXPIRES_MS = 10 * 60_000;

/** What the next typed message means. */
type Draft =
  | { kind: "odds"; fixtureId: string; title: string; market: Market }
  | { kind: "bet"; id: string; action: "create" | "update" }
  | { kind: "closing"; id: string; title: string }
  | { kind: "payout"; id: string; title: string; status: "WON" | "CASHOUT" };

interface Receipt { receiptId: string; homeTeam: string; awayTeam: string; market: string; selection: string; decimalOdds: string; previews?: { stakeMode: string; kellyFraction: string | null; stakeUnits: string | null }[] }
interface JournalRow { tradeId: string; receiptId: string; status: string; stakeMode: string; stakeUnits: string | null; decimalOdds: string; correctable: boolean }
interface Journal { availableReceipts?: Receipt[]; chains?: { homeTeam: string; awayTeam: string; market: string; selection: string; rows: JournalRow[] }[] }

export interface Actions {
  /** Forgets a half-finished entry: the menu and /start call it. */
  reset(): void;
  /** Null when the message is not an action, so that the viewing part answers it. */
  handle(input: { data?: string; text: string }): Promise<TelegramReply | null>;
}

export interface ActionDeps {
  readonly api: SiteApi; readonly write: SiteWrite; readonly download: SiteDownload;
  readonly matchTitle: (fixtureId: string) => Promise<string | null>;
  readonly upcoming: () => Promise<readonly UpcomingMatch[]>;
  readonly timeZone: string; readonly now?: () => Date;
}

// Plain words for the refusals a person can meet; anything else is shown as its code.
const REFUSALS: Readonly<Record<string, string>> = {
  FORECAST_KIND_NOT_SETTLEABLE: "такой прогноз не рассчитывается, нужна квитанция по предматчевому прогнозу или по прогнозу с подтверждённым составом",
  RECEIPT_SUPERSEDED: "есть более новый расчёт по этому выбору",
  FIXTURE_STARTED: "матч уже начался",
  FIXTURE_SETTLED: "по матчу уже есть результат",
  SLOT_OCCUPIED: "такая запись в этом режиме уже есть",
  KELLY_NOT_POSITIVE: "доля Келли не больше нуля",
  ODDS_SUBMITTED_NOT_BEFORE_KICKOFF: "матч уже начался",
  NO_CONNECTION: "приложение не отвечает",
  FORECAST_UNAVAILABLE: "прогноз матча недоступен",
};

const failed = (what: string, code: string) => reply(`Не получилось: ${what} (${REFUSALS[code] ?? code}).`);

export function createActions(deps: ActionDeps): Actions {
  const now = () => deps.now?.() ?? new Date();
  let draft: Draft | null = null;
  // One prepared write at a time. Its token makes an older confirm button, or a second press, do nothing.
  let pending: { token: string; until: number; run: () => Promise<TelegramReply> } | null = null;

  const confirm = (summary: string, run: () => Promise<TelegramReply>, label = "✅ Подтвердить"): TelegramReply => {
    const token = randomBytes(4).toString("hex");
    pending = { token, until: now().getTime() + EXPIRES_MS, run };
    draft = null;
    return { text: summary, keyboard: [[button(label, `ok:${token}`), button("✖️ Отмена", "no")]] };
  };

  /** Stores one market and compares every selection with the latest forecast. */
  async function saveBook(fixtureId: string, market: Market, sourceLabel: string, odds: readonly string[], oddsSnapshotId: string = randomUUID()): Promise<SavedBook> {
    const forecasts = await deps.api(`/fixtures/${encodeURIComponent(fixtureId)}/forecasts`) as { id: string; cutoff: string }[] | null;
    const forecast = [...forecasts ?? []].sort((left, right) => right.cutoff.localeCompare(left.cutoff))[0];
    if (!forecast) return { ok: false, code: "FORECAST_UNAVAILABLE" };
    const selections = BOOKS[market].map((selection, index) => ({ selection, decimalOdds: odds[index]! }));
    const saved = await deps.write(`/fixtures/${encodeURIComponent(fixtureId)}/odds`, { oddsSnapshotId, market, sourceLabel, capturedAt: now().toISOString(), selections });
    if (!saved.ok) return { ok: false, code: saved.code };
    const values: BookValue[] = [];
    for (const { selection } of selections) {
      const value = await deps.write("/value-receipts", { fixtureId, forecastSnapshotId: forecast.id, oddsSnapshotId, market, selection });
      const body = value.body as { outcome?: string; edge?: string | null } | null;
      values.push({ selection: selectionName(selection), ok: value.ok, code: value.code, outcome: body?.outcome, edge: body?.edge ?? null });
    }
    return { ok: true, values };
  }

  async function saveOdds(fixtureId: string, market: Market, sourceLabel: string, odds: readonly string[], oddsSnapshotId: string): Promise<TelegramReply> {
    const saved = await saveBook(fixtureId, market, sourceLabel, odds, oddsSnapshotId);
    if (!saved.ok) return failed("коэффициенты не сохранены", saved.code);
    const lines = saved.values.map((value) => {
      const verdict = !value.ok ? `расчёт не получился (${value.code})` : value.outcome === "VALUE_CANDIDATE" ? "кандидат value" : value.outcome === "NO_VALUE" ? "не кандидат" : "мало данных";
      return `${value.selection}: ${verdict}${value.edge ? `, перевес ${(Number(value.edge) * 100).toFixed(1)} п.п.` : ""}`;
    });
    return reply(["Коэффициенты сохранены.", ...lines, "", "Кандидат — это расхождение модели с ценой, а не совет."].join("\n"), [button("⬅️ Матч", `g:${fixtureId}`)]);
  }

  function prepareOdds(current: Extract<Draft, { kind: "odds" }>, text: string): TelegramReply {
    const names = BOOKS[current.market];
    const words = text.split(/\s+/);
    const source = words.slice(0, -names.length).join(" ");
    let odds: string[];
    try {
      if (!source || source.length > 100) throw new Error("NO_SOURCE");
      odds = words.slice(-names.length).map((word) => canonicalizeDecimalOdds(word.replace(",", ".")));
    } catch {
      return reply(`Не понял. Нужны букмекер и ${names.length} коэффициента больше 1, например: bet365 ${names.length === 3 ? "2.45 3.50 3.10" : "1.90 1.90"}`, [button("✖️ Отмена", "no")]);
    }
    const oddsSnapshotId = randomUUID();
    const summary = [`Сохранить коэффициенты?`, current.title, `${marketName(current.market)}, ${source}`, ...names.map((name, index) => `${selectionName(name)}: ${odds[index]}`)].join("\n");
    return confirm(summary, () => saveOdds(current.fixtureId, current.market, source, odds, oddsSnapshotId));
  }

  const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: deps.timeZone }).format(now());

  async function saveBet(query: Record<string, string>): Promise<TelegramReply> {
    const result = await deps.write(`/internal/bets?${new URLSearchParams(query)}`);
    return result.ok ? reply("Готово.", [button("💰 Мои ставки", "m:bets")]) : failed("запись не изменена", result.code);
  }

  function prepareBet(current: Extract<Draft, { kind: "bet" }>, text: string): TelegramReply {
    const words = text.split(/\s+/);
    const placedOn = /^\d{4}-\d{2}-\d{2}$/.test(words[0] ?? "") ? words.shift()! : today();
    const [odds = "", stake = "", ...selection] = words;
    const query = { action: current.action, id: current.id, placedOn, odds, stake, selection: selection.join(" ") };
    if (parseBetCommand(query) === null) return reply("Не понял. Формат: коэффициент сумма описание, например: 2.45 50 Aston Villa победа. Дату можно поставить первой: 2026-12-20.", [button("✖️ Отмена", "no")]);
    const title = current.action === "create" ? "Добавить ставку?" : "Изменить ставку?";
    return confirm([title, `Дата: ${placedOn}`, `Коэффициент: ${odds}`, `Сумма: ${stake} PLN`, `Описание: ${query.selection || "без описания"}`].join("\n"), () => saveBet(query));
  }

  async function bets(): Promise<BetRecord[] | null> {
    const body = await deps.api("/internal/bets") as { bets?: BetRecord[] } | null;
    return Array.isArray(body?.bets) ? body.bets : null;
  }
  const betTitle = (bet: BetRecord) => `${bet.placedOn} ${bet.selection || "без описания"} — ${bet.stake} по ${bet.odds}, ${STATUSES[bet.status]}`;

  function settle(id: string, title: string, status: keyof typeof STATUSES, payout: string | null): TelegramReply {
    const query = { action: "settle", id, status, ...(payout === null ? {} : { payout }) };
    if (parseBetCommand(query) === null) return reply("Не понял сумму. Пришлите число, например 75.50.", [button("✖️ Отмена", "no")]);
    return confirm([`Отметить ставку?`, title, `Новый результат: ${STATUSES[status]}${payout === null ? "" : `, выплата ${payout} PLN`}`].join("\n"), () => saveBet(query));
  }

  async function journal(): Promise<Journal | null> {
    const body = await deps.api("/internal/journal") as Journal | null;
    return Array.isArray(body?.chains) && Array.isArray(body.availableReceipts) ? body : null;
  }
  const receiptTitle = (row: Receipt) => `${row.homeTeam} — ${row.awayTeam}, ${marketName(row.market)}: ${selectionName(row.selection)} по ${row.decimalOdds}`;
  const cancellable = (body: Journal) => (body.chains ?? []).flatMap((chain) => chain.rows.filter((row) => row.correctable && row.status === "PENDING").map((row) => ({ row, title: `${chain.homeTeam} — ${chain.awayTeam}, ${marketName(chain.market)}: ${selectionName(chain.selection)}, ${row.stakeUnits ?? "—"} по ${row.decimalOdds}` })));

  async function journalWrite(query: Record<string, string>): Promise<TelegramReply> {
    const result = await deps.write(`/internal/journal/trades?${new URLSearchParams(query)}`);
    return result.ok ? reply("Готово.", [button("📒 Журнал", "m:journal")]) : failed("журнал не изменён", result.code);
  }

  async function refresh(): Promise<TelegramReply> {
    const fixtures = await deps.write("/internal/fixtures/sync", {});
    const results = await deps.write("/internal/fixtures/results-sync", {});
    return reply([`Расписание: ${fixtures.ok ? "обновлено" : `не обновилось (${fixtures.code})`}`, `Результаты: ${results.ok ? "обновлены" : `не обновились (${results.code})`}`].join("\n"), [button("📅 Матчи", "m:matches")]);
  }

  const operator = createOperator({ api: deps.api, write: deps.write, get timeZone() { return deps.timeZone; }, now, confirm });

  const loadSts = createStsLoader({
    write: deps.write, get timeZone() { return deps.timeZone; }, upcoming: deps.upcoming, confirm,
    saveBook: async (...book) => {
      const saved = await saveBook(...book);
      return saved.ok ? saved : { ok: false, code: REFUSALS[saved.code] ?? saved.code };
    },
  });

  async function press(data: string): Promise<TelegramReply | null> {
    const [kind, first = "", second = ""] = data.split(":");
    if (kind === "no") {
      draft = null;
      pending = null;
      return reply("Отменено, ничего не записано.");
    }
    if (kind === "ok") {
      const ready = pending;
      if (!ready || ready.token !== first || ready.until < now().getTime()) return reply("Это подтверждение устарело, ничего не записано. Начните заново.");
      pending = null;
      return ready.run();
    }
    // A new choice abandons what was being typed.
    draft = null;
    if (kind === "o") {
      const title = await deps.matchTitle(first);
      if (!title) return reply("Этот матч уже начался или убран из расписания.");
      return reply(`Какой рынок?\n${title}`, (Object.keys(BOOKS) as Market[]).map((market) => button(marketName(market), `om:${first}:${market}`)));
    }
    if (kind === "om" && second in BOOKS) {
      const title = await deps.matchTitle(first);
      if (!title) return reply("Этот матч уже начался или убран из расписания.");
      draft = { kind: "odds", fixtureId: first, title, market: second as Market };
      return reply(`${title}\nПришлите одним сообщением букмекера и коэффициенты (${BOOKS[second as Market].map(selectionName).join(" / ")}), например: bet365 ${BOOKS[second as Market].length === 3 ? "2.45 3.50 3.10" : "1.90 1.90"}`, [button("✖️ Отмена", "no")]);
    }
    if (kind === "sts") return loadSts(first || undefined);
    if (kind === "badd") {
      draft = { kind: "bet", id: randomUUID(), action: "create" };
      return reply("Пришлите: коэффициент сумма описание, например: 2.45 50 Aston Villa победа. Дату можно поставить первой: 2026-12-20.", [button("✖️ Отмена", "no")]);
    }
    if (kind === "blist") {
      const list = await bets();
      if (!list) return failed("ставки недоступны", "BETS_UNAVAILABLE");
      const open = [...list].sort((left, right) => Number(right.status === "PENDING") - Number(left.status === "PENDING")).slice(0, 10);
      return reply(open.length ? "Какую ставку изменить?" : "Ставок ещё нет.", ...open.map((bet) => [button(betTitle(bet).slice(0, 60), `b:${bet.id}`)]));
    }
    if (kind === "b" || kind === "bs" || kind === "be" || kind === "bl" || kind === "bd") {
      const bet = (await bets())?.find((entry) => entry.id === first);
      if (!bet) return reply("Такой ставки нет.");
      if (kind === "be") {
        draft = { kind: "bet", id: bet.id, action: "update" };
        return reply(`${betTitle(bet)}\nПришлите заново: коэффициент сумма описание.`, [button("✖️ Отмена", "no")]);
      }
      if (kind === "bl") {
        draft = { kind: "closing", id: bet.id, title: betTitle(bet) };
        return reply(`${betTitle(bet)}\nПришлите последний коэффициент перед матчем, например 1.85.`, [button("✖️ Отмена", "no")]);
      }
      if (kind === "bd") return confirm(`Удалить ставку без возможности восстановить?\n${betTitle(bet)}`, () => saveBet({ action: "delete", id: bet.id }));
      if (kind === "bs" && second in STATUSES) {
        const status = second as keyof typeof STATUSES;
        if (status !== "WON" && status !== "CASHOUT") return settle(bet.id, betTitle(bet), status, null);
        draft = { kind: "payout", id: bet.id, title: betTitle(bet), status };
        const full = status === "WON" ? ` (по коэффициенту это ${(Number(bet.stake) * Number(bet.odds)).toFixed(2)})` : "";
        return reply(`${betTitle(bet)}\nСколько вернул букмекер вместе со ставкой${full}? Пришлите число.`, [button("✖️ Отмена", "no")]);
      }
      return reply(betTitle(bet),
        [button("Выиграна", `bs:${bet.id}:WON`), button("Проиграна", `bs:${bet.id}:LOST`)],
        [button("Cash out", `bs:${bet.id}:CASHOUT`), button("Возврат", `bs:${bet.id}:VOID`)],
        [button("Последний коэффициент", `bl:${bet.id}`)],
        [button("Изменить", `be:${bet.id}`), button("🗑 Удалить", `bd:${bet.id}`)]);
    }
    if (kind === "jadd" || kind === "j" || kind === "jm") {
      const body = await journal();
      if (!body) return failed("журнал недоступен", "JOURNAL_UNAVAILABLE");
      const receipts = body.availableReceipts ?? [];
      if (kind === "jadd") return reply(receipts.length ? "Какой расчёт записать в журнал?" : "Расчётов, доступных для записи, нет.", ...receipts.slice(0, 10).map((row) => [button(receiptTitle(row).slice(0, 60), `j:${row.receiptId}`)]));
      const receipt = receipts.find((row) => row.receiptId === first);
      if (!receipt) return reply("Этот расчёт больше недоступен для записи.");
      if (kind === "j") return reply(`${receiptTitle(receipt)}\nКакая ставка?`, (Object.keys(MODES) as (keyof typeof MODES)[]).map((mode) => button(MODES[mode][0], `jm:${receipt.receiptId}:${mode}`)));
      if (!(second in MODES)) return null;
      const [label, extra] = MODES[second as keyof typeof MODES];
      const query = { action: "RECORD", valueReceiptId: receipt.receiptId, stakeMode: second === "FLAT" ? "FLAT" : "KELLY", ...extra };
      const units = receipt.previews?.find((preview) => preview.stakeMode === query.stakeMode && preview.kellyFraction === ("kellyFraction" in extra ? extra.kellyFraction : null))?.stakeUnits;
      return confirm([`Записать в журнал? Это симуляция, не настоящие деньги.`, receiptTitle(receipt), `${label}${units ? `, ${units} юнит.` : ""}`, "Изменить запись после начала матча нельзя."].join("\n"), () => journalWrite(query));
    }
    if (kind === "jcancel" || kind === "jc") {
      const body = await journal();
      if (!body) return failed("журнал недоступен", "JOURNAL_UNAVAILABLE");
      const rows = cancellable(body);
      if (kind === "jcancel") return reply(rows.length ? "Какую запись отменить?" : "Записей, которые можно отменить, нет.", ...rows.slice(0, 10).map((entry) => [button(entry.title.slice(0, 60), `jc:${entry.row.tradeId}`)]));
      const entry = rows.find((candidate) => candidate.row.tradeId === first);
      if (!entry) return reply("Эту запись отменить уже нельзя.");
      return confirm(`Отменить запись журнала?\n${entry.title}`, () => journalWrite({ action: "CANCEL", valueReceiptId: entry.row.receiptId, stakeMode: entry.row.stakeMode, supersedesPaperTradeId: entry.row.tradeId, reasonCode: "CHANGED_MIND" }));
    }
    if (kind === "csv") {
      const path = first === "forecasts" ? "/internal/journal/export/forecasts" : "/internal/journal/export/trades";
      const content = await deps.download(path);
      return content ? { text: "Файл выгрузки.", document: { name: first === "forecasts" ? "forecasts.csv" : "journal.csv", content } } : failed("выгрузка недоступна", "JOURNAL_UNAVAILABLE");
    }
    if (kind === "refresh") return confirm("Обновить расписание и результаты? Это тратит дневной лимит запросов к провайдеру.", refresh);
    return operator(data);
  }

  return {
    reset() {
      draft = null;
      pending = null;
    },
    async handle({ data, text }) {
      if (data !== undefined) return press(data);
      if (!draft || text === "" || text.startsWith("/")) return null;
      if (draft.kind === "odds") return prepareOdds(draft, text);
      if (draft.kind === "bet") return prepareBet(draft, text);
      if (draft.kind === "closing") {
        const { id, title } = draft;
        const closingOdds = parseOdds(text);
        if (closingOdds === null) return reply("Нужен коэффициент больше 1, например 1.85.", [button("✖️ Отмена", "no")]);
        return confirm(`Записать последний коэффициент ${closingOdds}?\n${title}`, () => saveBet({ action: "closing", id, closingOdds }));
      }
      return settle(draft.id, draft.title, draft.status, text.replace(",", "."));
    },
  };
}
