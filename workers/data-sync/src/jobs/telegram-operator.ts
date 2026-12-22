// The operator pages inside the bot: the AI review and the operations centre. Reached through the actions, so in a
// private chat only; everything that changes or spends something asks for confirmation first.
import { errorTextOfReview, type ReviewCandidate, type ReviewCheckResponse, type ReviewItem, type ReviewListResponse } from "./telegram-review-text.js";
import type { TelegramReply } from "./telegram-bot.js";
import { MENU_BUTTON, marketName, selectionName, type SiteApi } from "./telegram-sections.js";
import type { SiteWrite } from "./telegram-actions.js";

export interface OperatorDeps {
  readonly api: SiteApi; readonly write: SiteWrite; readonly timeZone: string; readonly now: () => Date;
  /** Shows what will happen and runs it only after the confirm button. */
  readonly confirm: (summary: string, run: () => Promise<TelegramReply>) => TelegramReply;
}

type Button = { text: string; callback_data: string };
const button = (text: string, data: string): Button => ({ text, callback_data: data });
const reply = (text: string, ...rows: Button[][]): TelegramReply => ({ text, keyboard: [...rows, [MENU_BUTTON]] });
const DAY_MS = 86_400_000;
const PENDING_STATUS: Readonly<Record<string, string>> = { PENDING: "готовится", DONE: "готов", FAILED: "не получился" };
const VERDICTS: Readonly<Record<string, string>> = { HIT: "✓ сыграл", HALF_HIT: "✓ наполовину", PUSH: "↺ возврат", HALF_MISS: "✗ наполовину", MISS: "✗ не сыграл", PENDING: "результата ещё нет", VOID: "матч отменён", UNKNOWN: "не проверяется" };
const percent = (value: number) => `${Math.round(value * 100)}%`;

export function createOperator(deps: OperatorDeps) {
  // Model names do not fit into the 64 bytes of a button, so a button carries the position in the last shown list.
  let models: readonly { id: string; name: string }[] = [];

  const reviews = async () => {
    const body = await deps.api("/internal/ai-review") as ReviewListResponse | null;
    return Array.isArray(body?.reviews) ? body : null;
  };
  const unavailable = () => reply("ИИ-разбор сейчас недоступен. Проверьте, что приложение запущено целиком.");
  const title = (row: ReviewItem) => `${row.from} … ${row.to}, ${PENDING_STATUS[row.status] ?? row.status}`;
  const day = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: deps.timeZone }).format(new Date(deps.now().getTime() + offset * DAY_MS));

  function candidateText(candidate: ReviewCandidate, review: ReviewItem, check?: { verdict: string; score: string | null }): string {
    const pick = review.answer?.picks.find((entry) => entry.key === candidate.key);
    const time = new Intl.DateTimeFormat("ru-RU", { timeZone: deps.timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(candidate.kickoffAt));
    return [
      `${candidate.home} — ${candidate.away}, ${time}`,
      `${marketName(candidate.market)}: ${selectionName(candidate.selection)}, вероятность ${percent(candidate.probability)}${candidate.decimalOdds === null ? "" : `, коэффициент ${candidate.decimalOdds}`}`,
      ...(typeof candidate.marketProbability === "number" ? [`букмекер без маржи ${percent(candidate.marketProbability)}`] : []),
      candidate.experimentalProbability === null ? "эксперимент: нет расчёта" : `эксперимент ${percent(candidate.experimentalProbability)}`,
      ...(pick?.why ? [`Почему: ${pick.why}`] : []),
      ...(pick?.risks ? [`Риски: ${pick.risks}`] : []),
      ...(check ? [`Итог: ${check.score === null ? "" : `счёт ${check.score}, `}${VERDICTS[check.verdict] ?? check.verdict}`] : []),
    ].join("\n");
  }

  function show(review: ReviewItem, checks?: ReviewCheckResponse["checks"]): TelegramReply {
    const list = (kind: ReviewCandidate["kind"]) => review.candidates.filter((candidate) => candidate.kind === kind)
      .map((candidate) => candidateText(candidate, review, checks?.[candidate.key]));
    const value = list("VALUE");
    const likely = list("LIKELY");
    const text = [
      `ИИ-разбор ${title(review)}\nМодель: ${review.model}`,
      ...(review.status === "FAILED" ? [errorTextOfReview(review.errorCode)] : []),
      ...(review.answer?.summary ? [review.answer.summary] : []),
      ...(value.length ? ["— Варианты с перевесом —", ...value] : []),
      ...(likely.length ? ["— Самые вероятные —", ...likely] : []),
      "Варианты отобраны и упорядочены расчётом приложения, языковая модель только объясняет их. Это не совет.",
    ].join("\n\n");
    return reply(text,
      [button("🔄 Обновить", `air:${review.id}`), button("✔️ Проверить", `aic:${review.id}`)],
      [button("Убрать прогноз", `airm:${review.id}`), button("🗑 Удалить разбор", `aidel:${review.id}`)],
      [button("⬅️ Разборы", "ai")]);
  }

  async function operations(): Promise<TelegramReply> {
    const body = await deps.api("/internal/operations/overview?page=1&pageSize=10&windowHours=24") as Overview | null;
    if (!body?.readiness) return reply("«Операции» сейчас недоступны. Проверьте, что приложение запущено целиком.");
    const moment = (value: string | null) => value ? new Intl.DateTimeFormat("ru-RU", { timeZone: deps.timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(value)) : "—";
    const open = body.alerts.filter((alert) => alert.status === "OPEN").slice(0, 5);
    const text = [
      `Операции за 24 часа\nСостояние: ${body.readiness.state}. ${body.readiness.services.map((service) => `${service.name}: ${service.state === "AVAILABLE" ? "работает" : "недоступен"}`).join(", ")}`,
      body.providerHealth.length ? `Провайдеры:\n${body.providerHealth.slice(0, 8).map((row) => `${row.provider} ${row.endpointFamily}: ${row.circuitState}, успех ${moment(row.lastSuccessfulObservationAt)}`).join("\n")}` : "Провайдеры: данных нет.",
      body.quotas.length ? `Квоты:\n${body.quotas.slice(0, 8).map((row) => `${row.provider} ${row.endpointFamily}: ${row.used} из ${row.effectiveAllowance ?? "—"}`).join("\n")}` : "Квоты: данных нет.",
      body.failures.groups.length ? `Сбои:\n${body.failures.groups.slice(0, 8).map((row) => `${row.rootCause} (${row.impact}) ×${row.count}, последний ${moment(row.lastOccurrence)}`).join("\n")}` : "Сбоев нет.",
      `Бэкапы: ${body.backups.state}. Последний: ${moment(body.backups.lastBackup?.completedAt ?? null)}, проверка восстановления: ${moment(body.backups.lastDrill?.completedAt ?? null)}`,
      open.length ? `Открытые оповещения:\n${open.map((alert, index) => `${index + 1}. ${alert.severity} ${alert.signal} (${alert.scope}) ×${alert.count}`).join("\n")}` : "Открытых оповещений нет.",
    ].join("\n\n");
    return reply(text,
      ...open.map((alert, index) => [button(`Принять оповещение ${index + 1}`, `opack:${alert.id}`)]),
      // The API refuses both triggers while backups are not set up, so the buttons are not offered then.
      ...(body.backups.state === "NOT_CONFIGURED" ? [] : [[button("💾 Сделать бэкап", "opbk"), button("🧪 Проверить восстановление", "opdr")]]),
      [button("🔄 Обновить", "ops")]);
  }

  const post = (path: string, done: string, back: string) => async () => {
    const result = await deps.write(path);
    return reply(result.ok ? done : `Не получилось (${result.code}).`, [button("⬅️ Назад", back)]);
  };

  /** Null when the button is not one of these pages. */
  return async function press(data: string): Promise<TelegramReply | null> {
    const [kind, first = "", second = ""] = data.split(":");
    if (kind === "ops") return operations();
    if (kind === "opbk") return deps.confirm("Запустить резервное копирование базы?", post("/internal/operations/backups/run", "Копирование поставлено в очередь.", "ops"));
    if (kind === "opdr") return deps.confirm("Запустить проверку восстановления из бэкапа?", post("/internal/operations/backups/drill", "Проверка поставлена в очередь.", "ops"));
    if (kind === "opack") return deps.confirm("Отметить оповещение принятым?", post(`/internal/operations/alerts/${encodeURIComponent(first)}/acknowledge`, "Принято.", "ops"));

    if (kind === "ai") {
      const body = await reviews();
      if (!body) return unavailable();
      const score = await deps.api("/internal/ai-review/score") as { decided?: number; hit: number; expected: number } | null;
      const tally = score?.decided ? `Сыграло ${score.hit} из ${score.decided}, по расчёту ожидалось около ${Math.round(score.expected)}. Повторы не считаются.\n\n` : "";
      return reply(body.configured ? (body.reviews.length ? `${tally}ИИ-разборы:` : "Разборов ещё нет.") : errorTextOfReview("NOT_CONFIGURED"),
        ...body.reviews.slice(0, 5).map((row) => [button(title(row), `air:${row.id}`)]),
        ...(body.configured ? [[button("➕ Новый разбор", "ainew")]] : []));
    }
    if (kind === "ainew") return reply("За сколько дней, начиная с сегодня?", [button("1 день", "aid:1"), button("3 дня", "aid:3"), button("7 дней", "aid:7")]);
    if (kind === "aid") {
      const body = await deps.api("/internal/ai-review/models") as { models?: { id: string; name: string }[] } | null;
      if (!body?.models?.length) return reply(errorTextOfReview("MODELS_UNAVAILABLE"));
      models = body.models.slice(0, 20);
      return reply("Какая бесплатная модель?", ...models.map((model, index) => [button(model.name.slice(0, 60), `aim:${first}:${index}`)]));
    }
    if (kind === "aim") {
      const model = models[Number(second)];
      const days = Number(first);
      if (!model || ![1, 3, 7].includes(days)) return reply("Список моделей устарел, начните заново.", [button("➕ Новый разбор", "ainew")]);
      const request = { from: day(0), to: day(days - 1), model: model.id };
      return deps.confirm(`Запустить разбор ${request.from} … ${request.to}?\nМодель: ${model.name}\nЭто тратит бесплатный лимит OpenRouter.`,
        post(`/internal/ai-review?${new URLSearchParams(request)}`, "Разбор запущен. Он готовится до нескольких минут, откройте его и нажмите «Обновить».", "ai"));
    }
    if (kind === "air" || kind === "aic" || kind === "aidel" || kind === "airm" || kind === "aip") {
      const review = (await reviews())?.reviews.find((row) => row.id === first);
      if (!review) return reply("Этот разбор уже удалён или недоступен.", [button("⬅️ Разборы", "ai")]);
      if (kind === "air") return show(review);
      if (kind === "aic") {
        const body = await deps.api(`/internal/ai-review/${review.id}/check`) as ReviewCheckResponse | null;
        return body?.checks ? show(review, body.checks) : unavailable();
      }
      if (kind === "aidel") return deps.confirm(`Удалить разбор ${title(review)}?`, async () => {
        const result = await deps.write(`/internal/ai-review/${review.id}`, undefined, "DELETE");
        return reply(result.ok ? "Разбор удалён." : `Не получилось (${result.code}).`, [button("⬅️ Разборы", "ai")]);
      });
      const label = (candidate: ReviewCandidate) => `${candidate.home} — ${candidate.away}: ${marketName(candidate.market)} ${selectionName(candidate.selection)}`;
      if (kind === "airm") return reply("Какой прогноз убрать из разбора?", ...review.candidates.slice(0, 25).map((candidate) => [button(label(candidate).slice(0, 60), `aip:${review.id}:${candidate.key}`)]));
      const candidate = review.candidates.find((entry) => entry.key === second);
      if (!candidate) return reply("Этого прогноза в разборе уже нет.", [button("⬅️ Разборы", "ai")]);
      return deps.confirm(`Убрать из разбора?\n${label(candidate)}`, async () => {
        const result = await deps.write(`/internal/ai-review/${review.id}/picks/${candidate.key}`, undefined, "DELETE");
        return reply(result.ok ? "Прогноз убран." : `Не получилось (${result.code}).`, [button("⬅️ К разбору", `air:${review.id}`)]);
      });
    }
    return null;
  };
}

interface Overview {
  readiness: { state: string; services: { name: string; state: string }[] };
  providerHealth: { provider: string; endpointFamily: string; circuitState: string; lastSuccessfulObservationAt: string | null }[];
  quotas: { provider: string; endpointFamily: string; used: number; effectiveAllowance: number | null }[];
  failures: { groups: { rootCause: string; impact: string; count: number; lastOccurrence: string }[] };
  backups: { state: string; lastBackup: { completedAt: string } | null; lastDrill: { completedAt: string } | null };
  alerts: { id: string; signal: string; scope: string; severity: string; status: string; count: number }[];
}
