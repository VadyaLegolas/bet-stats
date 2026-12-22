/**
 * Состояния страницы журнала (16-UI-SPEC.md «Page States», D-19). Чистое представление по пропсам: пометка симуляции и
 * раскрытие рисков есть всегда, а недоступное чтение не выглядит пустым журналом.
 */
import type { JournalResponse } from "@bet-stats/domain";

import { RiskDisclosure } from "../../../components/risk-disclosure";
import { useSiteTimeZone } from "../../../components/site-time-zone";
import { formatCapturedWarsaw } from "../../../components/time-format";
import { JournalEntryForm, type JournalEntryState } from "./journal-entry-form";
import { JOURNAL_COPY, JOURNAL_SERIES_COPY } from "./journal-labels";
import { JournalChip, JournalSeriesSection } from "./journal-series";
import { JournalTrades, type JournalCorrectionState } from "./journal-trades";

export type JournalViewState =
  | { readonly kind: "loading" }
  | { readonly kind: "unavailable" }
  /** `stale`: последнее обновление не удалось, показаны прежние данные. */
  | { readonly kind: "ready"; readonly data: JournalResponse; readonly stale: boolean };

export interface JournalViewProps {
  readonly view: JournalViewState;
  readonly refreshing: boolean;
  readonly onRefresh: () => void;
  readonly entry: JournalEntryState;
  readonly correction: JournalCorrectionState;
}

const STALE_ALERT_ID = "journal-stale-alert";

function Unavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="state-notice tone-warning" role="alert">
      <h2>{JOURNAL_COPY.unavailableHeading}</h2>
      <p><JournalChip tone="warning">{JOURNAL_COPY.unavailableChip}</JournalChip></p>
      <p>{JOURNAL_COPY.unavailableText}</p>
      <p>{JOURNAL_COPY.unavailableHint}</p>
      <button type="button" className="btn-secondary" onClick={onRetry}>{JOURNAL_COPY.retry}</button>
    </div>
  );
}

function StaleAlert({ generatedAt }: { generatedAt: string }) {
  const timeZone = useSiteTimeZone();
  return (
    <div id={STALE_ALERT_ID} className="state-notice tone-warning" role="alert">
      <p>
        {JOURNAL_COPY.staleBeforeTime}
        <time dateTime={generatedAt}>{formatCapturedWarsaw(generatedAt, timeZone)}</time>
        {JOURNAL_COPY.staleAfterTime}
      </p>
    </div>
  );
}

function EmptyJournal({ hasReceipts }: { hasReceipts: boolean }) {
  return (
    <section className="journal-empty" aria-labelledby="journal-empty-heading">
      <h2 id="journal-empty-heading">{JOURNAL_COPY.emptyHeading}</h2>
      <p><JournalChip tone="neutral">{JOURNAL_COPY.emptyChip}</JournalChip></p>
      {hasReceipts ? <p>{JOURNAL_COPY.emptyText}</p> : (
        <>
          <p>{JOURNAL_COPY.emptyWithoutReceiptsText}</p>
          <p className="journal-links">
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/fixtures">{JOURNAL_COPY.openFixtures}</a>
          </p>
        </>
      )}
    </section>
  );
}

export function JournalView({ view, refreshing, onRefresh, entry, correction }: JournalViewProps) {
  /* Пока показаны устаревшие данные, запись и исправления отключены и ссылаются на это предупреждение. */
  const staleAlertId = view.kind === "ready" && view.stale ? STALE_ALERT_ID : null;
  return (
    <div className="page-stack journal">
      <header>
        <h1 className="page-title">{JOURNAL_COPY.title}</h1>
        <p className="page-deck">{JOURNAL_COPY.deck}</p>
        <aside className="state-notice tone-info">
          <p>{JOURNAL_COPY.simulationNotice}</p>
        </aside>
        <button type="button" className="btn-secondary" onClick={onRefresh} disabled={refreshing || view.kind === "loading"} aria-busy={refreshing || undefined}>
          {refreshing ? JOURNAL_COPY.refreshing : JOURNAL_COPY.refresh}
        </button>
      </header>
      <RiskDisclosure />
      <p className="journal-links">
        <a href="/internal-api/journal/export/trades" download>Скачать журнал (CSV)</a>
        <a href="/internal-api/journal/export/forecasts" download>Скачать прогнозы с результатами (CSV)</a>
      </p>
      {view.kind === "loading" ? <p role="status">{JOURNAL_COPY.loading}</p> : null}
      {view.kind === "unavailable" ? <Unavailable onRetry={onRefresh} /> : null}
      {view.kind === "ready" ? (
        <>
          {view.stale ? <StaleAlert generatedAt={view.data.generatedAt} /> : null}
          <JournalEntryForm {...entry} receipts={view.data.availableReceipts} requestedReceipt={view.data.requestedReceipt} staleAlertId={staleAlertId} />
          {view.data.state === "EMPTY" ? <EmptyJournal hasReceipts={view.data.availableReceipts.length > 0} /> : null}
          {/* Две серии всегда в порядке ответа и друг под другом; общего итога нет (D-10). */}
          {view.data.series.map((series) => <JournalSeriesSection key={series.stakeMode} series={series} policy={view.data.policy} />)}
          {view.data.chains.length > 0 ? <JournalTrades chains={view.data.chains} policy={view.data.policy} correction={correction} staleAlertId={staleAlertId} /> : null}
          <p className="journal-links">
            {/* Обычная ссылка с полной загрузкой, как и остальные ссылки журнала. */}
            <a href="/methodology#journal">{JOURNAL_SERIES_COPY.methodologyLink}</a>
          </p>
        </>
      ) : null}
    </div>
  );
}
