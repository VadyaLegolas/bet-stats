/**
 * Состояния страницы журнала (16-UI-SPEC.md «Page States», D-19). Чистое представление по пропсам: пометка симуляции и
 * раскрытие рисков есть всегда, а недоступное чтение не выглядит пустым журналом.
 */
import type { JournalResponse } from "@bet-stats/domain";

import { RiskDisclosure } from "../../../components/risk-disclosure";
import { formatCapturedWarsaw } from "../../../components/time-format";
import { JournalEntryForm, type JournalEntryState } from "./journal-entry-form";
import { JOURNAL_COPY } from "./journal-labels";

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
}

const STALE_ALERT_ID = "journal-stale-alert";

/** Состояние всегда названо словами; точка только повторяет тон. */
function Chip({ tone, children }: { tone: "neutral" | "warning"; children: string }) {
  return (
    <span className={`state-chip state-chip--md tone-${tone}`}>
      <span className="state-dot" />
      {children}
    </span>
  );
}

function Unavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="state-notice tone-warning" role="alert">
      <h2>{JOURNAL_COPY.unavailableHeading}</h2>
      <p><Chip tone="warning">{JOURNAL_COPY.unavailableChip}</Chip></p>
      <p>{JOURNAL_COPY.unavailableText}</p>
      <p>{JOURNAL_COPY.unavailableHint}</p>
      <button type="button" className="btn-secondary" onClick={onRetry}>{JOURNAL_COPY.retry}</button>
    </div>
  );
}

function StaleAlert({ generatedAt }: { generatedAt: string }) {
  return (
    <div id={STALE_ALERT_ID} className="state-notice tone-warning" role="alert">
      <p>
        {JOURNAL_COPY.staleBeforeTime}
        <time dateTime={generatedAt}>{formatCapturedWarsaw(generatedAt)}</time>
        {JOURNAL_COPY.staleAfterTime}
      </p>
    </div>
  );
}

function EmptyJournal({ hasReceipts }: { hasReceipts: boolean }) {
  return (
    <section className="journal-empty" aria-labelledby="journal-empty-heading">
      <h2 id="journal-empty-heading">{JOURNAL_COPY.emptyHeading}</h2>
      <p><Chip tone="neutral">{JOURNAL_COPY.emptyChip}</Chip></p>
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

export function JournalView({ view, refreshing, onRefresh, entry }: JournalViewProps) {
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
      {view.kind === "loading" ? <p role="status">{JOURNAL_COPY.loading}</p> : null}
      {view.kind === "unavailable" ? <Unavailable onRetry={onRefresh} /> : null}
      {view.kind === "ready" ? (
        <>
          {view.stale ? <StaleAlert generatedAt={view.data.generatedAt} /> : null}
          <JournalEntryForm {...entry} receipts={view.data.availableReceipts} requestedReceipt={view.data.requestedReceipt} staleAlertId={view.stale ? STALE_ALERT_ID : null} />
          {view.data.state === "EMPTY" ? <EmptyJournal hasReceipts={view.data.availableReceipts.length > 0} /> : null}
        </>
      ) : null}
    </div>
  );
}
