import { betNet, closingEdgePercent, fromGrosze, toGrosze, type BetListResponse, type BetRecord, type BetStatus } from "@bet-stats/domain/bets";

export const PERIODS = [
  { key: "all", label: "Всё время" },
  { key: "30d", label: "30 дней" },
  { key: "month", label: "Этот месяц" },
  { key: "year", label: "Этот год" },
] as const;
export type Period = (typeof PERIODS)[number]["key"];

export const STATUS_LABELS: Readonly<Record<BetStatus, string>> = {
  PENDING: "Ждёт результата",
  WON: "Выиграла",
  LOST: "Проиграла",
  VOID: "Возврат",
  CASHOUT: "Cash out",
};

/** «Сегодня» в часовом поясе сайта, YYYY-MM-DD. */
export const todayWarsaw = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export function filterByPeriod(bets: readonly BetRecord[], period: Period, today: string): readonly BetRecord[] {
  if (period === "all") return bets;
  if (period === "month") return bets.filter((bet) => bet.placedOn.startsWith(today.slice(0, 7)));
  if (period === "year") return bets.filter((bet) => bet.placedOn.startsWith(today.slice(0, 4)));
  // 30 дней, считая сегодняшний.
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10);
  return bets.filter((bet) => bet.placedOn >= from);
}

const SYMBOLS: Readonly<Record<string, string>> = { PLN: "zł" };

/** «-1234.50» → «−1 234,50 zł»; `signed` добавляет плюс положительным суммам. */
export function formatMoney(value: string, { signed = false, currency = "PLN" } = {}): string {
  const grosze = toGrosze(value);
  const absolute = fromGrosze(grosze < 0n ? -grosze : grosze);
  const [whole = "0", part = "00"] = absolute.split(".");
  const sign = grosze < 0n ? "−" : signed && grosze > 0n ? "+" : "";
  return `${sign}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${part} ${SYMBOLS[currency] ?? currency}`;
}

export const formatOdds = (odds: string): string => odds.replace(/(\.\d\d)0$/, "$1").replace(".", ",");

export const formatDay = (date: string): string =>
  new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

export const formatMonth = (month: string): string =>
  new Intl.DateTimeFormat("ru-RU", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

export const moneyTone = (value: string): "up" | "down" | "flat" => {
  const grosze = toGrosze(value);
  return grosze > 0n ? "up" : grosze < 0n ? "down" : "flat";
};

/** Сумма × коэффициент, с отбрасыванием долей гроша. */
export const expectedPayout = (stake: string, odds: string): string =>
  fromGrosze((toGrosze(stake) * BigInt(Math.round(Number(odds) * 1000))) / 1000n);

export const netText = (bet: BetRecord): string | null => {
  const net = betNet(bet);
  return net === null ? null : fromGrosze(net);
};

export const formatPercent = (value: string): string => `${value.startsWith("-") ? "−" : Number(value) > 0 ? "+" : ""}${value.replace("-", "").replace(".", ",")} %`;

/** Строка о последнем коэффициенте; null, пока он не записан. */
export const closingText = (bet: BetRecord): string | null => {
  const edge = closingEdgePercent(bet);
  if (edge === null || !bet.closingOdds) return null;
  const size = Math.abs(edge).toFixed(1).replace(".", ",");
  const verdict = edge === 0 ? "такой же, как ваш" : edge > 0 ? `ваш выше на ${size} %` : `ваш ниже на ${size} %`;
  return `Последний коэффициент ${formatOdds(bet.closingOdds)}: ${verdict}`;
};

/** Ячейка CSV. Текст, который Excel принял бы за формулу, получает апостроф. */
const cell = (value: string): string => {
  const safe = /^[=+\-@\t\r]/.test(value) && !/^-?\d+(,\d+)?$/.test(value) ? `'${value}` : value;
  return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Разделитель «;», десятичная запятая и BOM: так файл без настроек открывается в русском и польском Excel. */
export function toCsv(bets: readonly BetRecord[]): string {
  const number = (value: string | null) => (value === null ? "" : value.replace(".", ","));
  const rows = bets.map((bet) => [
    bet.placedOn, bet.selection, number(bet.odds), number(bet.stake), STATUS_LABELS[bet.status], number(bet.payout), number(netText(bet)), bet.currency,
    number(bet.closingOdds), number(closingEdgePercent(bet)?.toFixed(1) ?? null),
  ]);
  const header = ["Дата", "На что", "Коэффициент", "Сумма", "Результат", "Выплата", "Итог", "Валюта", "Последний коэффициент", "Разница с последним, %"];
  return `﻿${[header, ...rows].map((row) => row.map(cell).join(";")).join("\r\n")}`;
}

export function parseBetList(value: unknown): BetListResponse | null {
  const bets = (value as BetListResponse | null)?.bets;
  return Array.isArray(bets) ? { bets } : null;
}

export type BetWriteOutcome =
  | Readonly<{ ok: true; data: BetListResponse }>
  | Readonly<{ ok: false; message: string }>;

export async function loadBets(fetchImpl: typeof fetch = fetch): Promise<BetListResponse | null> {
  try {
    const response = await fetchImpl("/internal-api/bets", { cache: "no-store" });
    return response.ok ? parseBetList(await response.json()) : null;
  } catch {
    return null;
  }
}

export async function writeBet(params: Readonly<Record<string, string>>, fetchImpl: typeof fetch = fetch): Promise<BetWriteOutcome> {
  try {
    const response = await fetchImpl(`/internal-api/bets?${new URLSearchParams(params)}`, { method: "POST", cache: "no-store" });
    const data = response.ok ? parseBetList(await response.json()) : null;
    if (data !== null) return { ok: true, data };
    if (response.status === 400) return { ok: false, message: "Проверьте введённые значения." };
    if (response.status === 404) return { ok: false, message: "Ставка не найдена или вход оператора истёк. Обновите страницу." };
    return { ok: false, message: "Не удалось сохранить. Обновите страницу и проверьте историю." };
  } catch {
    return { ok: false, message: "Нет связи с сервером. Обновите страницу и проверьте историю." };
  }
}
