import type { Metadata } from "next";

import { SettingsClient } from "./settings-client";

import "./settings.css";

export const metadata: Metadata = { title: "Настройки" };

/** Только оболочка: данные читает браузер через операторский прокси, потому что прямой запрос к web не подписан. */
export default function SettingsPage() {
  return <SettingsClient />;
}
