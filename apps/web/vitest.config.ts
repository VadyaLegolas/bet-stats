import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Домен подключается из исходников: пакет отдаёт dist только после сборки, а тесты модели читают его во время выполнения.
export default defineConfig({
  resolve: { alias: { "@bet-stats/domain/ai-review": fileURLToPath(new URL("../../packages/domain/src/ai-review/index.ts", import.meta.url)), "@bet-stats/domain/bets": fileURLToPath(new URL("../../packages/domain/src/bets/index.ts", import.meta.url)), "@bet-stats/domain/settings": fileURLToPath(new URL("../../packages/domain/src/settings/index.ts", import.meta.url)), "@bet-stats/domain": fileURLToPath(new URL("../../packages/domain/src/index.ts", import.meta.url)) } },
  test: { environment: "node", include: ["app/**/*.test.ts", "components/**/*.test.ts"] },
});
