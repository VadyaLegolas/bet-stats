import type { Metadata } from "next";

import { JournalClient } from "./journal-client";

export const metadata: Metadata = { title: "Журнал симуляции" };

/**
 * Только оболочка: сервер страницы не читает данные журнала. Прямое обращение к web не несёт подписи шлюза,
 * поэтому все данные запрашивает клиентский компонент через защищённый прокси.
 */
export default function JournalPage() {
  return <JournalClient />;
}
