"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { AI_REVIEW_MAX_DAYS, type ReviewCandidate, type ReviewItem, type ReviewListResponse } from "@bet-stats/domain/ai-review";

import { oddsMarketLabel, selectionLabelFor } from "../../../components/enum-labels";
import {
  edgeText, errorText, experimentalText, kickoffText, loadModels, loadReviews, percentText, ranked, startReview, todayWarsaw,
  type FreeModelOption, type RankedCandidate,
} from "./ai-review-model";

const MODEL_KEY = "ai-review-model";
const POLL_MS = 3_000;

function Variant({ entry }: { entry: RankedCandidate }) {
  const { candidate, why, risks } = entry;
  return (
    <li className="ai-card" data-kind={candidate.kind}>
      <div className="ai-card-head">
        <p>{kickoffText(candidate.kickoffAt)}, {candidate.competition}</p>
        <h3><Link href={`/fixtures/${candidate.fixtureId}`}>{candidate.home} – {candidate.away}</Link></h3>
        <p className="ai-pick">{oddsMarketLabel(candidate.market)}: {selectionLabelFor(candidate.market, candidate.selection)}</p>
      </div>
      <dl>
        <div><dt>Расчёт</dt><dd>{percentText(candidate.probability)}</dd></div>
        {candidate.decimalOdds !== null && <div><dt>Коэффициент</dt><dd>{String(candidate.decimalOdds).replace(".", ",")}</dd></div>}
        {candidate.edge !== null && <div><dt>Перевес</dt><dd className="ai-edge">{edgeText(candidate.edge)}</dd></div>}
      </dl>
      <p className="ai-second">{experimentalText(candidate)}</p>
      {why && <p><strong>Почему:</strong> {why}</p>}
      {risks && <p><strong>Риски:</strong> {risks}</p>}
    </li>
  );
}

function Group({ review, kind, title, note }: { review: ReviewItem; kind: ReviewCandidate["kind"]; title: string; note: string }) {
  const entries = ranked(review, kind);
  return (
    <section>
      <h2>{title}</h2>
      {entries.length === 0
        ? <p className="ai-muted">{kind === "VALUE" ? "Вариантов с перевесом нет. Коэффициенты учитываются после кнопки «Сравнить» на странице матча." : "Таких матчей нет."}</p>
        : <><p className="ai-muted">{note}</p><ol>{entries.map((entry) => <Variant key={entry.candidate.key} entry={entry} />)}</ol></>}
    </section>
  );
}

function Result({ review }: { review: ReviewItem }) {
  if (review.status === "PENDING") return <p className="ai-panel" role="status">Модель готовит разбор. Обычно это занимает до пары минут, страница обновится сама.</p>;
  if (review.status === "FAILED") return <p className="state-notice tone-warning" role="alert">{errorText(review.errorCode)}</p>;
  return (
    <>
      {review.answer?.summary && <p className="ai-summary">{review.answer.summary}</p>}
      <Group review={review} kind="VALUE" title="Лучшие варианты" note="Есть ваш коэффициент, и расчёт приложения видит в нём перевес." />
      <Group review={review} kind="LIKELY" title="Вероятные исходы без коэффициента" note="Выгодно ли это, неизвестно: введите коэффициент на странице матча." />
      <p className="ai-muted">Порядок и тексты составил ИИ, он может ошибаться. Числа взяты из расчётов проекта. Это не обещание выигрыша.</p>
    </>
  );
}

const reviewTitle = (review: ReviewItem) => `${kickoffText(review.createdAt)}: матчи с ${review.from} по ${review.to}`;

export function AiReviewClient() {
  const [from, setFrom] = useState(() => todayWarsaw());
  const [to, setTo] = useState(() => todayWarsaw(6));
  const [models, setModels] = useState<readonly FreeModelOption[] | null>(null);
  const [model, setModel] = useState("");
  const [list, setList] = useState<ReviewListResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const refresh = useCallback(async () => {
    const outcome = await loadReviews();
    if (outcome.ok) setList(outcome.data);
    else setFailure("История разборов недоступна: проверьте, что запущены API и база, и что страница открыта через вход оператора.");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set after the request resolves
    void refresh();
    void loadModels().then((outcome) => {
      if (!outcome.ok) return setFailure(errorText(outcome.code));
      setModels(outcome.data.models);
      const saved = localStorage.getItem(MODEL_KEY);
      setModel(outcome.data.models.some((entry) => entry.id === saved) ? saved! : (outcome.data.models[0]?.id ?? ""));
    });
  }, [refresh]);

  const pending = list?.reviews.some((review) => review.status === "PENDING") ?? false;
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

  return (
    <div className="ai">
      <h1>ИИ-разбор</h1>
      <p className="ai-muted">Бесплатная модель просматривает расчёты за выбранные дни и объясняет варианты. Ваша история ставок ей не отправляется.</p>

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
          <input type="date" required value={from} min={todayWarsaw()} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label className="field">
          по (не больше {AI_REVIEW_MAX_DAYS} дней)
          <input type="date" required value={to} min={from} onChange={(event) => setTo(event.target.value)} />
        </label>
        <button type="submit" disabled={starting || pending || model === "" || list?.configured !== true}>Сделать разбор</button>
      </form>

      {failure && <p className="state-notice tone-warning" role="alert">{failure}</p>}

      {selected && (
        <>
          <div className="ai-history">
            <label className="field">
              Сохранённые разборы
              <select value={selected.id} onChange={(event) => setSelectedId(event.target.value)}>
                {list!.reviews.map((review) => <option key={review.id} value={review.id}>{reviewTitle(review)}</option>)}
              </select>
            </label>
            <p className="ai-muted">Модель: {selected.model}</p>
          </div>
          <Result review={selected} />
        </>
      )}
    </div>
  );
}
