import type { Metadata } from "next";

import { BetsClient } from "./bets-client";

import "./bets.css";

export const metadata: Metadata = { title: "Мои ставки" };

/** Только оболочка: данные читает браузер через операторский прокси, потому что прямой запрос к web не подписан. */
export default function BetsPage() {
  return <BetsClient />;
}
