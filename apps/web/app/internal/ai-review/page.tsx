import type { Metadata } from "next";

import { AiReviewClient } from "./ai-review-client";

import "./ai-review.css";

export const metadata: Metadata = { title: "ИИ-разбор" };

/** Только оболочка: данные читает браузер через операторский прокси, потому что прямой запрос к web не подписан. */
export default function AiReviewPage() {
  return <AiReviewClient />;
}
