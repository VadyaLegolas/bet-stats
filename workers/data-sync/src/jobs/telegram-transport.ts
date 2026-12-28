import type { TelegramConfig } from "@bet-stats/config";

/** Один запрос к Bot API. Ошибки сети не должны раскрывать URL с токеном. */
export async function callTelegram(config: TelegramConfig, method: string, body: Record<string, unknown>, request: typeof fetch = fetch, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    const limit = AbortSignal.timeout(35_000);
    response = await request(`https://api.telegram.org/bot${config.botToken}/${method}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
  } catch {
    throw new Error("TELEGRAM_SEND_FAILED");
  }
  if (!response.ok) throw new Error(`TELEGRAM_SEND_FAILED: ${response.status}`);
  return ((await response.json().catch(() => null)) as { result?: unknown } | null)?.result;
}

/** Файл отправляется по запросу оператора. */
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
