import type { SettingKey, SettingSource, SettingsResponse, SettingView } from "@bet-stats/domain/settings";

export type Choice = Readonly<{ value: string; label: string }>;

/** Ошибка (Brier) исхода матча на сезоне 2025/26 из docs/model-experiments/2026-main-model-weights.md. */
export const MODEL_CHOICES: readonly Readonly<{ value: string; label: string; note: string; accuracy: string }>[] = [
  { value: "dixon-coles-ensemble-v2", label: "Новая, с подобранными весами", note: "Веса подобраны на прошлых сезонах. Рекомендуем её.", accuracy: "Ошибка исхода 0,593" },
  { value: "dixon-coles-ensemble-v1", label: "Прежняя", note: "Та же формула с весами, заданными вручную.", accuracy: "Ошибка исхода 0,604" },
  { value: "poisson-ensemble-v1", label: "Самая первая", note: "Без поправки на низкий счёт. Нужна в основном для сравнения.", accuracy: "На этих матчах не измерялась" },
];

const hours = (value: number): string => {
  const tail = value % 100 > 10 && value % 100 < 20 ? 0 : value % 10;
  return `${value} ${tail === 1 ? "час" : tail >= 2 && tail <= 4 ? "часа" : "часов"}`;
};
export const INTERVAL_CHOICES: readonly Choice[] = [1, 3, 6, 12, 24].map((value) => ({ value: String(value), label: value === 1 ? "Каждый час" : `Каждые ${hours(value)}` }));
export const RETENTION_CHOICES: readonly Choice[] = [7, 14, 30, 60, 90].map((value) => ({ value: String(value), label: String(value) }));
export const DRILL_CHOICES: readonly Choice[] = [
  { value: "24", label: "Каждый день" }, { value: "168", label: "Раз в неделю" }, { value: "336", label: "Раз в две недели" }, { value: "720", label: "Раз в 30 дней" },
];
const ZONES: readonly (readonly [string, string])[] = [
  ["Europe/Warsaw", "Варшава"], ["Europe/London", "Лондон"], ["Europe/Lisbon", "Лиссабон"], ["Europe/Berlin", "Берлин"], ["Europe/Paris", "Париж"], ["Europe/Madrid", "Мадрид"],
  ["Europe/Rome", "Рим"], ["Europe/Vilnius", "Вильнюс"], ["Europe/Kyiv", "Киев"], ["Europe/Minsk", "Минск"], ["Europe/Moscow", "Москва"], ["Europe/Istanbul", "Стамбул"],
  ["Asia/Tbilisi", "Тбилиси"], ["Asia/Almaty", "Алматы"], ["America/New_York", "Нью-Йорк"], ["UTC", "UTC"],
];
export const ZONE_CHOICES: readonly Choice[] = ZONES.map(([value, label]) => ({ value, label: value === label ? label : `${label} (${value})` }));

/** Значение из `.env` может не входить в список: его показываем как есть, чтобы список не соврал. */
export const withCurrent = (choices: readonly Choice[], value: string, label = value): readonly Choice[] =>
  choices.some((choice) => choice.value === value) ? choices : [...choices, { value, label }];

const SOURCES: Readonly<Record<SettingSource, string>> = { SITE: "Выбрано здесь", ENV: "Взято из .env", DEFAULT: "По умолчанию" };
export const sourceText = (setting: SettingView): string => SOURCES[setting.source];

export const settingOf = (data: SettingsResponse, key: SettingKey): SettingView =>
  data.settings.find((entry) => entry.key === key) ?? { key, value: "", source: "DEFAULT", updatedAt: null };

function parse(value: unknown): SettingsResponse | null {
  const data = value as SettingsResponse | null;
  return Array.isArray(data?.settings) && typeof data.keys === "object" && data.keys !== null ? data : null;
}

export type SaveOutcome = Readonly<{ ok: true; data: SettingsResponse }> | Readonly<{ ok: false; message: string }>;

export async function loadSettings(fetchImpl: typeof fetch = fetch): Promise<SettingsResponse | null> {
  try {
    const response = await fetchImpl("/internal-api/settings", { cache: "no-store" });
    return response.ok ? parse(await response.json()) : null;
  } catch {
    return null;
  }
}

/** Значение null возвращает настройку к `.env` или значению по умолчанию. */
export async function saveSetting(key: SettingKey, value: string | null, fetchImpl: typeof fetch = fetch): Promise<SaveOutcome> {
  const query = new URLSearchParams(value === null ? { action: "reset", key } : { action: "set", key, value });
  try {
    const response = await fetchImpl(`/internal-api/settings?${query}`, { method: "POST", cache: "no-store" });
    const data = response.ok ? parse(await response.json()) : null;
    if (data) return { ok: true, data };
    if (response.status === 400) return { ok: false, message: "Такое значение не подходит. Настройка не изменилась." };
    if (response.status === 404) return { ok: false, message: "Вход оператора истёк. Обновите страницу." };
    return { ok: false, message: "Не удалось сохранить. Проверьте, что запущены API и база." };
  } catch {
    return { ok: false, message: "Нет связи с сервером. Обновите страницу и проверьте настройку." };
  }
}
