"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { AI_REVIEW_MAX_DAYS, type ReviewCandidate, type ReviewCheck, type ReviewItem, type ReviewListResponse, type ReviewResultsLoad, type ReviewScore } from "@bet-stats/domain/ai-review";

import { oddsMarketLabel, selectionLabelFor } from "../../../components/enum-labels";
import { useSiteTimeZone } from "../../../components/site-time-zone";
import {
  checkReview, checkSummary, deleteReview, edgeText, errorText, experimentalText, goalsText, isDoubtful, kickoffText, loadModels, loadReviews, loadScore,
  percentText, ranked, resultsLoad, scoreText, startReview, todayIn, verdictText, type FreeModelOption, type RankedCandidate,
} from "./ai-review-model";

const MODEL_KEY = "ai-review-model";
const POLL_MS = 3_000;

interface CardActions {
  readonly checks: Readonly<Record<string, ReviewCheck>> | null;
  readonly busy: boolean;
  readonly onDelete: (candidate: ReviewCandidate) => void;
}

function Variant({ entry, checks, busy, onDelete }: { entry: RankedCandidate } & CardActions) {
  const { candidate, why, risks } = entry;
  const timeZone = useSiteTimeZone();
  const check = checks?.[candidate.key];
  return (
    <li className="ai-card" data-kind={candidate.kind}>
      <div className="ai-card-head">
        <p>{kickoffText(candidate.kickoffAt, timeZone)}, {candidate.competition}</p>
        <h3><Link href={`/fixtures/${candidate.fixtureId}`}>{candidate.home} – {candidate.away}</Link></h3>
        <p className="ai-pick">{oddsMarketLabel(candidate.market)}: {selectionLabelFor(candidate.market, candidate.selection)}</p>
      </div>
      <dl>
        <div><dt>Расчёт</dt><dd>{percentText(candidate.probability)}</dd></div>
        {candidate.marketProbability !== null && <div><dt>Букмекер без маржи</dt><dd>{percentText(candidate.marketProbability)}</dd></div>}
        {candidate.decimalOdds !== null && <div><dt>Коэффициент</dt><dd>{String(candidate.decimalOdds).replace(".", ",")}</dd></div>}
        {candidate.edge !== null && <div><dt>Перевес</dt><dd className={isDoubtful(candidate) ? undefined : "ai-edge"}>{edgeText(candidate.edge)}</dd></div>}
        {candidate.expectedGoals !== null && <div><dt>Ожидаемые голы</dt><dd>{goalsText(candidate.expectedGoals)}</dd></div>}
      </dl>
      {isDoubtful(candidate) && <p className="state-notice tone-warning">Расчёт расходится с букмекером на 10 процентных пунктов или больше. Вероятнее ошибка расчёта, чем выгодная ставка.</p>}
      {check && <p className="ai-verdict" data-verdict={check.verdict}>{verdictText(check)}</p>}
      <p className="ai-second">{experimentalText(candidate)}</p>
      {why && <p><strong>Почему:</strong> {why}</p>}
      {risks && <p><strong>Риски:</strong> {risks}</p>}
      <button type="button" className="btn-secondary ai-remove" disabled={busy} onClick={() => onDelete(candidate)}>Удалить прогноз</button>
    </li>
  );
}

function Group({ review, kind, title, note, ...actions }: { review: ReviewItem; kind: ReviewCandidate["kind"]; title: string; note: string } & CardActions) {
  const entries = ranked(review, kind);
  return (
    <section>
      <h2>{title}</h2>
      {entries.length === 0
        ? <p className="ai-muted">{kind === "VALUE" ? "Вариантов с перевесом нет. Коэффициенты учитываются после кнопки «Сравнить» на странице матча." : "Таких матчей нет."}</p>
        : <><p className="ai-muted">{note}</p><ol>{entries.map((entry) => <Variant key={entry.candidate.key} entry={entry} {...actions} />)}</ol></>}
    </section>
  );
}

function Result({ review, ...actions }: { review: ReviewItem } & CardActions) {
  if (review.status === "PENDING") return <p className="ai-panel" role="status">Модель готовит разбор. Бесплатные модели могут отвечать до 10 минут. Страница обновится сама.</p>;
  if (review.status === "FAILED") return <p className="state-notice tone-warning" role="alert">{errorText(review.errorCode)}</p>;
  return (
    <>
      {actions.checks && <p className="ai-panel ai-tally" role="status">{checkSummary(review.candidates, actions.checks)}</p>}
      {review.answer?.summary && <p className="ai-summary">{review.answer.summary}</p>}
      <Group {...actions} review={review} kind="VALUE" title="Варианты с перевесом" note="Есть ваш коэффициент, и расчёт приложения видит в нём перевес." />
      <Group {...actions} review={review} kind="LIKELY" title="Вероятные исходы без коэффициента" note="Выгодно ли это, неизвестно: введите коэффициент на странице матча и нажмите «Сравнить»." />
      <p className="ai-muted">Порядок и числа взяты из расчётов проекта: выше стоят варианты, где вероятность больше по более осторожной из оценок приложения и букмекера. Тексты составил ИИ, он может ошибаться; пропущенное им приложение дописывает само. Это не обещание выигрыша.</p>
    </>
  );
}

const reviewTitle = (review: ReviewItem, timeZone: string) => `${kickoffText(review.createdAt, timeZone)}: матчи с ${review.from} по ${review.to}`;

function resultsNotice(status: ReviewResultsLoad): string | null {
  if (status.state === "PENDING") return "Загружаем результаты матчей…";
  if (status.state === "FAILED") {
    const reasons: Readonly<Record<string, string>> = {
      DETERMINISTIC_MODE: "Поставщик данных работает в тестовом режиме.",
      PROVIDER_TOKEN_NOT_CONFIGURED: "Не настроен ключ поставщика данных.",
      REDIS_NOT_CONFIGURED: "Не настроено подключение Redis.",
      DATABASE_NOT_CONFIGURED: "Не настроено подключение базы данных.",
    };
    return `Не удалось загрузить результаты. ${reasons[status.reason] ?? "Повторите попытку позже."}`;
  }
  if (status.state !== "DONE") return null;
  if (status.reason === "NO_STARTED_MATCHES") return "Матчи этого разбора ещё не начались.";
  const updated = status.results.reduce((sum, entry) => sum + (entry.results ?? 0), 0);
  const unavailable = status.results.filter((entry) => entry.status === "failed" || entry.status === "denied").length;
  const budget = status.results.some((entry) => entry.reason === "ALLOWANCE_EXHAUSTED");
  return `Загрузка завершена. Новых версий результатов: ${updated}.${unavailable ? ` Не удалось обновить лиг: ${unavailable}.` : ""}${budget ? " Дневной лимит запросов исчерпан." : ""}`;
}

export function AiReviewClient() {
  const timeZone = useSiteTimeZone();
  const [from, setFrom] = useState(() => todayIn(timeZone));
  const [to, setTo] = useState(() => todayIn(timeZone, 6));
  const [models, setModels] = useState<readonly FreeModelOption[] | null>(null);
  const [model, setModel] = useState("");
  const [list, setList] = useState<ReviewListResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState<{ id: string; checks: Readonly<Record<string, ReviewCheck>> } | null>(null);
  const [resultsJob, setResultsJob] = useState<{ id: string; status: ReviewResultsLoad } | null>(null);

  const [score, setScore] = useState<ReviewScore | null>(null);

  const refreshScore = useCallback(async () => {
    const outcome = await loadScore();
    if (outcome.ok) setScore(outcome.data);
  }, []);

  const refresh = useCallback(async () => {
    const outcome = await loadReviews();
    if (outcome.ok) setList(outcome.data);
    else setFailure("История разборов недоступна: проверьте, что запущены API и база, и что страница открыта через вход оператора.");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set after the request resolves
    void refresh();
    void refreshScore();
    void loadModels().then((outcome) => {
      if (!outcome.ok) return setFailure(errorText(outcome.code));
      setModels(outcome.data.models);
      const saved = localStorage.getItem(MODEL_KEY);
      setModel(outcome.data.models.some((entry) => entry.id === saved) ? saved! : (outcome.data.models[0]?.id ?? ""));
    });
  }, [refresh, refreshScore]);

  const pending = list?.reviews.some((review) => review.status === "PENDING") ?? false;
  const loadingResultsId = resultsJob?.status.state === "PENDING" ? resultsJob.id : null;
  useEffect(() => {
    if (!loadingResultsId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const outcome = await resultsLoad(loadingResultsId, false);
      if (!active) return;
      const status: ReviewResultsLoad = outcome.ok ? outcome.data : { state: "FAILED", reason: "RESULTS_SYNC_FAILED" };
      setResultsJob({ id: loadingResultsId, status: status.state === "IDLE" ? { state: "FAILED", reason: "RESULTS_SYNC_INTERRUPTED" } : status });
      if (status.state === "PENDING") timer = setTimeout(() => void poll(), POLL_MS);
    };
    timer = setTimeout(() => void poll(), POLL_MS);
    return () => { active = false; clearTimeout(timer); };
  }, [loadingResultsId]);
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [pending, refresh]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setStarting(true);
    setFailure(null);
    const outcome = await startReview({ from, to, model });
    setStarting(false);
    if (!outcome.ok) return setFailure(errorText(outcome.code));
    setList(outcome.data);
    setSelectedId(null);
  }

  const selected = list?.reviews.find((review) => review.id === selectedId) ?? list?.reviews[0];

  async function check(id: string) {
    setBusy(true);
    setFailure(null);
    setChecked(null);
    const outcome = await checkReview(id);
    setBusy(false);
    if (!outcome.ok) return setFailure(errorText(outcome.code));
    setChecked({ id, checks: outcome.data.checks });
    void refreshScore();
  }

  async function loadResults(id: string) {
    setBusy(true);
    setFailure(null);
    setChecked(null);
    const outcome = await resultsLoad(id, true);
    setBusy(false);
    if (!outcome.ok) return setFailure("Не удалось запустить загрузку результатов. Повторите позже.");
    setResultsJob({ id, status: outcome.data });
  }

  async function remove(id: string, question: string, key?: string) {
    if (!window.confirm(question)) return;
    setBusy(true);
    setFailure(null);
    const outcome = await deleteReview(id, key);
    setBusy(false);
    if (!outcome.ok) return setFailure(errorText(outcome.code));
    setList(outcome.data);
    void refreshScore();
  }

  return (
    <div className="ai">
      <h1>ИИ-разбор</h1>
      <p className="ai-muted">Бесплатная модель просматривает расчёты за выбранные дни и объясняет варианты. Ваша история ставок ей не отправляется. Для большого разбора потребуется до четырёх запросов к модели, возможен один повтор каждого запроса.</p>

      {list && !list.configured && <p className="state-notice tone-warning">{errorText("NOT_CONFIGURED")}</p>}

      <form className="ai-panel ai-form" onSubmit={submit}>
        <label className="field">
          Модель (только бесплатные)
          <select value={model} onChange={(event) => { setModel(event.target.value); localStorage.setItem(MODEL_KEY, event.target.value); }}>
            {models === null && <option value="">Загружаю список…</option>}
            {models?.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </label>
        <label className="field">
          Матчи с
          <input type="date" required value={from} min={todayIn(timeZone)} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label className="field">
          по (не больше {AI_REVIEW_MAX_DAYS} дней)
          <input type="date" required value={to} min={from} onChange={(event) => setTo(event.target.value)} />
        </label>
        <button type="submit" disabled={starting || pending || model === "" || list?.configured !== true}>Сделать разбор</button>
      </form>

      {score && <p className="ai-muted">{scoreText(score)}</p>}

      {failure && <p className="state-notice tone-warning" role="alert">{failure}</p>}

      {selected && (
        <>
          <div className="ai-history">
            <label className="field">
              Сохранённые разборы
              <select value={selected.id} onChange={(event) => setSelectedId(event.target.value)}>
                {list!.reviews.map((review) => <option key={review.id} value={review.id}>{reviewTitle(review, timeZone)}</option>)}
              </select>
            </label>
            <div className="ai-actions">
              <button type="button" disabled={busy || !!loadingResultsId || selected.status !== "DONE"} onClick={() => void check(selected.id)}>Проверить результаты</button>
              <button type="button" disabled={busy || !!loadingResultsId || selected.status !== "DONE"} onClick={() => void loadResults(selected.id)}>Загрузить результаты</button>
              <button
                type="button" className="btn-secondary" disabled={busy}
                onClick={() => void remove(selected.id, `Удалить разбор «${reviewTitle(selected, timeZone)}» со всеми прогнозами? Вернуть его будет нельзя.`)}
              >
                Удалить разбор
              </button>
              {checked?.id === selected.id && <span className="ai-muted" role="status">Результаты обновлены.</span>}
            </div>
            {resultsJob?.id === selected.id && resultsNotice(resultsJob.status) && <p className="ai-muted" role="status">{resultsNotice(resultsJob.status)}</p>}
            <p className="ai-muted ai-model">Модель: {selected.model}</p>
          </div>
          <Result
            review={selected}
            busy={busy}
            checks={checked?.id === selected.id ? checked.checks : null}
            onDelete={(candidate) => void remove(selected.id, `Удалить прогноз «${candidate.home} – ${candidate.away}»? Вернуть его будет нельзя.`, candidate.key)}
          />
        </>
      )}
    </div>
  );
}
