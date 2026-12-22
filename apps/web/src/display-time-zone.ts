import { cache } from "react";

const TIMEOUT_MS = 1_500;

/** Часовой пояс сайта: выбранный в настройках, а если API не ответил, то из окружения. Один запрос на страницу. */
export const displayTimeZone = cache(async (): Promise<string> => {
  const fallback = process.env.DISPLAY_TIME_ZONE ?? "Europe/Warsaw";
  try {
    const response = await fetch(new URL("/display-settings", process.env.API_ORIGIN ?? "http://127.0.0.1:3001"), { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    const zone = response.ok ? ((await response.json()) as { timeZone?: unknown }).timeZone : undefined;
    return typeof zone === "string" && zone ? zone : fallback;
  } catch {
    return fallback;
  }
});
