/**
 * История цепочек и панели исправления (16-UI-SPEC.md, Section C, D-13, D-14, D-21, D-22). Все строки видны сразу: заменённые,
 * отменённые и отменяющие записи не сворачиваются и не скрываются. Порядок цепочек и строк задаёт API. Можно ли исправить
 * запись, решают только поля ответа: `correctable` открывает смену режима и отмену, `releasable` только отмену записи,
 * аннулированной по расписанию. Время начала матча здесь ни с чем не сравнивается, а окончательный отказ даёт сервер.
 * Исправление это всегда новая запись; подтверждается оно внутри страницы.
 */
import type { JournalChain, JournalCommand, JournalCorrectionReason, JournalPolicyInfo, JournalStakePreview, JournalTradeRow } from "@bet-stats/domain";
import type { FormEvent, ReactNode, Ref } from "react";

import { financialOutcomeLabel, oddsMarketLabel, selectionLabelFor } from "../../../components/enum-labels";
import { formatCapturedWarsaw, formatKickoffWarsaw } from "../../../components/time-format";
import type { JournalStakeChoice } from "./journal-entry-form";
import {
  JOURNAL_COPY, JOURNAL_REASON_TEXT, JOURNAL_STATUS_CHIP, JOURNAL_STOPPED_FIXTURE_STATUSES, JOURNAL_TRADES_COPY, cancellationReasonText,
  correctionReasonText, fixtureStatusNote, flatPreviewText, journalRefusalText, kellyFractionSign, kellyPreviewText, newModeLabel, scheduleVoidedNote,
  signedUnits, stakeModeChip, stoppedMatchNote, type JournalMutationMessage,
} from "./journal-labels";
import { JournalChip } from "./journal-series";

export type JournalCorrectionKind = "cancel" | "mode";

/** Открытая панель: она одна на всю страницу. Причина и новый режим не выбраны, пока их не выберет оператор. */
export interface JournalCorrectionDraft {
  readonly tradeId: string;
  readonly kind: JournalCorrectionKind;
  readonly reason: JournalCorrectionReason | null;
  readonly mode: JournalStakeChoice | null;
  /** Чего не хватает для отправки; объявляется словами. */
  readonly problem: string | null;
}

/** Состояние исправлений, которое держит клиент. */
export interface JournalCorrectionState {
  readonly draft: JournalCorrectionDraft | null;
  /** Идёт любая запись: все кнопки мутаций отключены. */
  readonly pending: boolean;
  /** Итог последнего исправления показывается в его цепочке. */
  readonly result: Readonly<{ chainId: string; message: JournalMutationMessage }> | null;
  readonly onOpen: (tradeId: string, kind: JournalCorrectionKind) => void;
  readonly onClose: () => void;
  readonly onChange: (patch: Partial<Pick<JournalCorrectionDraft, "reason" | "mode" | "problem">>) => void;
  readonly onSubmit: (chainId: string, command: JournalCommand) => void;
  readonly headingRef?: Ref<HTMLHeadingElement>;
  readonly resultRef?: Ref<HTMLParagraphElement>;
}

export interface JournalCorrectionPanelProps {
  readonly row: JournalTradeRow;
  readonly draft: JournalCorrectionDraft;
  readonly pending: boolean;
  /** Идентификатор предупреждения об устаревших данных; пока он задан, подтверждение отключено. */
  readonly staleAlertId: string | null;
  readonly onClose: () => void;
  readonly onChange: JournalCorrectionState["onChange"];
  readonly onSubmit: (command: JournalCommand) => void;
  readonly headingRef?: Ref<HTMLHeadingElement> | undefined;
}

const PANEL_ID = "journal-correction-panel";
const PANEL_HEADING_ID = "journal-correction-heading";
const REASONS = Object.keys(JOURNAL_REASON_TEXT) as JournalCorrectionReason[];
const MODES: readonly (JournalStakeChoice & { readonly value: string })[] = [
  { stakeMode: "FLAT", kellyFraction: null, value: "FLAT" },
  { stakeMode: "KELLY", kellyFraction: "QUARTER", value: "QUARTER" },
  { stakeMode: "KELLY", kellyFraction: "EIGHTH", value: "EIGHTH" },
];

/** Идентификатор кнопки, открывающей панель: на неё возвращается фокус после закрытия. */
export const correctionTriggerId = (tradeId: string, kind: JournalCorrectionKind): string => `journal-trigger-${kind}-${tradeId}`;

const sameMode = (left: JournalStakeChoice, right: JournalStakeChoice): boolean => left.stakeMode === right.stakeMode && left.kellyFraction === right.kellyFraction;

interface ModeOption extends JournalStakeChoice {
  readonly value: string;
  readonly available: boolean;
  /** Предпросмотр ставки или причина, по которой этот режим выбрать нельзя. */
  readonly note: string;
}

function previewNote(preview: JournalStakePreview): string {
  // Разбор ответа не пропускает предпросмотр без отказа, в котором нет ставки, а для Келли ещё f* и банкролла-основы.
  const stakeUnits = preview.stakeUnits!;
  return preview.kellyFraction === null
    ? flatPreviewText(stakeUnits)
    : kellyPreviewText({ stakeUnits, fraction: preview.kellyFraction, optimalFraction: preview.kellyOptimalFraction!, basisUnits: preview.bankrollBasisUnits! });
}

function modeOptions(row: JournalTradeRow): readonly ModeOption[] {
  return MODES.map((mode) => {
    const preview = row.correctionPreviews?.find((entry) => sameMode(entry, mode));
    const blocked = (note: string): ModeOption => ({ ...mode, available: false, note });
    if (preview === undefined) return blocked(journalRefusalText(null));
    if (preview.current) return blocked(JOURNAL_TRADES_COPY.currentMode);
    if (preview.occupied) return blocked(JOURNAL_TRADES_COPY.occupiedByOther);
    if (preview.refusal !== null) return blocked(journalRefusalText(preview.refusal));
    return { ...mode, available: true, note: previewNote(preview) };
  });
}

function Choice({ name, value, label, checked, disabled = false, describedBy, onChange }: {
  name: string; value: string; label: string; checked: boolean; disabled?: boolean; describedBy?: string; onChange: () => void;
}) {
  return (
    <label className="journal-choice">
      <input type="radio" name={name} value={value} checked={checked} disabled={disabled} aria-describedby={describedBy} onChange={onChange} />
      <span>{label}</span>
    </label>
  );
}

/** Панель отмены или смены режима. Без состояния: причину и режим держит клиент. */
export function JournalCorrectionPanel({ row, draft, pending, staleAlertId, onClose, onChange, onSubmit, headingRef }: JournalCorrectionPanelProps) {
  const cancel = draft.kind === "cancel";
  const options = cancel ? [] : modeOptions(row);
  const blocked = pending || staleAlertId !== null || (!cancel && !options.some((option) => option.available));
  const confirmLabel = cancel ? JOURNAL_TRADES_COPY.confirmCancel : JOURNAL_TRADES_COPY.confirmMode;

  /* Отправка только обработчиком: у формы нет method, а запрос уходит без тела (D-01). */
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (blocked) return;
    if (draft.reason === null) {
      onChange({ problem: JOURNAL_TRADES_COPY.reasonMissing });
      return;
    }
    // Квитанция и предшественник берутся из самой записи; изменить квитанцию исправлением нельзя.
    const common = { valueReceiptId: row.receiptId, supersedesPaperTradeId: row.tradeId, reasonCode: draft.reason };
    if (cancel) {
      onSubmit({ action: "CANCEL", ...common, stakeMode: row.stakeMode, kellyFraction: null });
      return;
    }
    const chosen = options.find((option) => option.available && draft.mode !== null && sameMode(option, draft.mode));
    if (chosen === undefined) {
      onChange({ problem: JOURNAL_TRADES_COPY.modeMissing });
      return;
    }
    onSubmit({ action: "RECORD", ...common, stakeMode: chosen.stakeMode, kellyFraction: chosen.kellyFraction });
  };

  return (
    <section className="journal-correction" id={PANEL_ID} aria-labelledby={PANEL_HEADING_ID}>
      <h4 id={PANEL_HEADING_ID} ref={headingRef} tabIndex={-1}>{cancel ? JOURNAL_TRADES_COPY.cancelHeading : JOURNAL_TRADES_COPY.modeHeading}</h4>
      <p>{cancel ? (row.releasable ? JOURNAL_TRADES_COPY.cancelReleasableText : JOURNAL_TRADES_COPY.cancelText) : JOURNAL_TRADES_COPY.modeText}</p>
      <form className="panel--grid" onSubmit={submit}>
        {cancel ? null : (
          <fieldset disabled={pending}>
            <legend>{JOURNAL_TRADES_COPY.newModeLegend}</legend>
            {options.map((option) => {
              const noteId = `journal-new-mode-${option.value.toLowerCase()}`;
              return (
                <div key={option.value}>
                  <Choice name="journal-new-mode" value={option.value} label={newModeLabel(option.kellyFraction)}
                    checked={option.available && draft.mode !== null && sameMode(option, draft.mode)} disabled={!option.available} describedBy={noteId}
                    onChange={() => onChange({ mode: { stakeMode: option.stakeMode, kellyFraction: option.kellyFraction }, problem: null })} />
                  <p className="journal-note" id={noteId}>{option.note}</p>
                </div>
              );
            })}
            <p className="journal-note">{JOURNAL_COPY.kellyNotAdvice}</p>
          </fieldset>
        )}
        <fieldset disabled={pending}>
          <legend>{JOURNAL_TRADES_COPY.reasonLegend}</legend>
          {REASONS.map((reason) => (
            <Choice key={reason} name="journal-correction-reason" value={reason} label={JOURNAL_REASON_TEXT[reason]} checked={draft.reason === reason}
              onChange={() => onChange({ reason, problem: null })} />
          ))}
        </fieldset>
        {/* Область объявления всегда в разметке панели, чтобы текст появился в уже существующем узле. */}
        <div role="alert" className="status-line">
          {draft.problem === null ? null : <p className="state-notice tone-warning">{draft.problem}</p>}
        </div>
        <div className="journal-actions">
          <button type="submit" className={cancel ? "btn-compact journal-danger" : "btn-compact"} disabled={blocked} aria-describedby={staleAlertId ?? undefined}>
            {pending ? JOURNAL_COPY.submitting : confirmLabel}
          </button>
          <button type="button" className="btn-secondary btn-compact" disabled={pending} onClick={onClose}>
            {cancel ? JOURNAL_TRADES_COPY.keepTrade : JOURNAL_TRADES_COPY.keepMode}
          </button>
        </div>
      </form>
    </section>
  );
}

interface ChainText {
  readonly match: string;
  readonly pick: string;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** «Итог» и «Результат в юнитах» по статусу записи; исход посчитан расчётом, а не журналом. */
function outcomeOf(row: JournalTradeRow): readonly [string, string] {
  switch (row.status) {
    case "SETTLED":
      return [
        row.outcome === null ? JOURNAL_TRADES_COPY.noOutcome : financialOutcomeLabel(row.outcome),
        row.resultUnits === null ? JOURNAL_TRADES_COPY.noOutcome : signedUnits(row.resultUnits),
      ];
    case "PENDING":
      return [JOURNAL_TRADES_COPY.noOutcome, JOURNAL_TRADES_COPY.noOutcome];
    case "VOIDED":
      return [JOURNAL_TRADES_COPY.voidedOutcome, JOURNAL_TRADES_COPY.voidedResult];
    default:
      return [JOURNAL_TRADES_COPY.excluded, JOURNAL_TRADES_COPY.excluded];
  }
}

function notesOf(row: JournalTradeRow, fixtureStatus: string, voidWindowHours: number): readonly string[] {
  switch (row.status) {
    case "PENDING":
      return [fixtureStatusNote(fixtureStatus), ...(JOURNAL_STOPPED_FIXTURE_STATUSES.includes(fixtureStatus) ? [stoppedMatchNote(voidWindowHours)] : [])];
    case "VOIDED":
      if (row.voidReason !== "SCHEDULE") return [JOURNAL_TRADES_COPY.voidedNote];
      return [scheduleVoidedNote(voidWindowHours), ...(row.releasable ? [JOURNAL_TRADES_COPY.releaseNote] : [])];
    case "REPLACED":
      return [JOURNAL_TRADES_COPY.replacedNote];
    case "CANCELLED":
      return row.cancellationReason === null ? [] : [cancellationReasonText(row.cancellationReason)];
    default:
      return [];
  }
}

/** Действующая запись цепочки: не отменяющая, не заменённая и не отменённая. */
const isActive = (row: JournalTradeRow): boolean => row.status !== "CANCEL_RECORD" && row.status !== "REPLACED" && row.status !== "CANCELLED";

function RowDetails({ row, market }: { row: JournalTradeRow; market: string }) {
  const cancelRecord = row.status === "CANCEL_RECORD";
  const versions = [row.policyVersion, row.kellyVersion, row.settlementPolicyVersion].filter((version) => version !== null);
  return (
    <details>
      <summary>{JOURNAL_TRADES_COPY.details}</summary>
      <dl className="journal-facts">
        {cancelRecord ? null : (
          <Fact label={market.startsWith("ASIAN_HANDICAP") ? JOURNAL_COPY.factProbabilityAsianHandicap : JOURNAL_COPY.factProbability}>{row.modelProbability}</Fact>
        )}
        {row.kellyOptimalFraction === null ? null : <Fact label={JOURNAL_TRADES_COPY.factOptimalFraction}>{row.kellyOptimalFraction}</Fact>}
        {row.bankrollBasisUnits === null ? null : <Fact label={JOURNAL_TRADES_COPY.factBankrollBasis}>{row.bankrollBasisUnits}</Fact>}
        {cancelRecord || row.kellyFraction === null ? null : <Fact label={JOURNAL_TRADES_COPY.factKellyFraction}>{kellyFractionSign(row.kellyFraction)}</Fact>}
        <Fact label={JOURNAL_COPY.factReceipt}><code>{row.receiptId}</code></Fact>
        <Fact label={JOURNAL_TRADES_COPY.factTrade}><code>{row.tradeId}</code></Fact>
        <div>
          <dt>{JOURNAL_TRADES_COPY.factVersions}</dt>
          {versions.map((version) => <dd key={version}><code>{version}</code></dd>)}
        </div>
      </dl>
    </details>
  );
}

/** Скрытый суффикс делает одинаковые подписи ссылок разных записей различимыми. */
function RowLinks({ row, fixtureId, text }: { row: JournalTradeRow; fixtureId: string; text: ChainText }) {
  const suffix = <span className="sr-only">{` ${text.match}, ${text.pick}`}</span>;
  return (
    <p className="journal-links">
      <a href={`/fixtures/${encodeURIComponent(fixtureId)}`}>{JOURNAL_COPY.matchLink}{suffix}</a>
      <a href={`/internal-api/value/${encodeURIComponent(row.receiptId)}`} target="_blank" rel="noopener noreferrer">{JOURNAL_COPY.receiptLink}{suffix}</a>
      {/* Обычная ссылка с полной загрузкой, как и остальные ссылки журнала. */}
      {row.status === "SETTLED" ? <a href="/scorecards">{JOURNAL_TRADES_COPY.resultsLink}{suffix}</a> : null}
    </p>
  );
}

/** Ссылки на узлы передаются строкам отдельно от состояния: при рендере они не читаются. */
type CorrectionActions = Omit<JournalCorrectionState, "headingRef" | "resultRef">;

interface ChainProps {
  readonly chain: JournalChain;
  /** Правила журнала из ответа: из них берётся срок аннулирования по расписанию. */
  readonly policy: JournalPolicyInfo;
  readonly correction: CorrectionActions;
  readonly staleAlertId: string | null;
  readonly headingRef: JournalCorrectionState["headingRef"];
}

interface RowProps extends ChainProps {
  readonly row: JournalTradeRow;
  readonly text: ChainText;
}

function Row({ chain, policy, row, text, correction, staleAlertId, headingRef }: RowProps) {
  const chip = JOURNAL_STATUS_CHIP[row.status];
  const [outcome, result] = outcomeOf(row);
  const opened = correction.draft?.tradeId === row.tradeId ? correction.draft : null;
  /* У releasable-записи есть только отмена: панель смены режима для неё не рисуется. */
  const draft = opened !== null && (row.correctable || (row.releasable && opened.kind === "cancel")) ? opened : null;
  const trigger = (kind: JournalCorrectionKind, label: string) => {
    const expanded = draft?.kind === kind;
    return (
      <button type="button" id={correctionTriggerId(row.tradeId, kind)} className="btn-secondary btn-compact" aria-expanded={expanded}
        aria-controls={expanded ? PANEL_ID : undefined} aria-describedby={staleAlertId ?? undefined} disabled={correction.pending || staleAlertId !== null}
        onClick={() => (expanded ? correction.onClose() : correction.onOpen(row.tradeId, kind))}>
        {label}
      </button>
    );
  };
  return (
    <li className="journal-row" id={`trade-${row.tradeId}`}>
      <p className="cluster">
        <JournalChip tone={chip.tone}>{chip.label}</JournalChip>
        <JournalChip tone="neutral">{stakeModeChip(row.stakeMode, row.kellyFraction)}</JournalChip>
      </p>
      {row.correctionReason === null ? null : <p>{correctionReasonText(row.correctionReason)}</p>}
      <dl className="journal-facts">
        {/* У записи об отмене нет ни ставки, ни коэффициента, ни итога. */}
        {row.status === "CANCEL_RECORD" ? null : (
          <>
            <Fact label={JOURNAL_TRADES_COPY.factStake}>{row.stakeUnits}</Fact>
            <Fact label={JOURNAL_COPY.factOdds}>{row.decimalOdds}</Fact>
            <Fact label={JOURNAL_TRADES_COPY.factOutcome}>{outcome}</Fact>
            <Fact label={JOURNAL_TRADES_COPY.factResult}>{result}</Fact>
          </>
        )}
        <Fact label={JOURNAL_TRADES_COPY.factRecorded}><time dateTime={row.recordedAt}>{formatCapturedWarsaw(row.recordedAt)}</time></Fact>
      </dl>
      {notesOf(row, chain.fixtureStatus, policy.scheduleVoidWindowHours).map((note) => <p key={note} className="journal-note">{note}</p>)}
      <RowDetails row={row} market={chain.market} />
      <RowLinks row={row} fixtureId={chain.fixtureId} text={text} />
      {row.correctable || row.releasable ? (
        <div className="journal-actions">
          {row.correctable ? trigger("mode", JOURNAL_TRADES_COPY.changeModeAction) : null}
          {trigger("cancel", JOURNAL_TRADES_COPY.cancelAction)}
        </div>
      ) : isActive(row) ? <p className="journal-note">{JOURNAL_TRADES_COPY.immutableNote}</p> : null}
      {draft === null ? null : (
        <JournalCorrectionPanel key={draft.kind} row={row} draft={draft} pending={correction.pending} staleAlertId={staleAlertId} headingRef={headingRef}
          onClose={correction.onClose} onChange={correction.onChange} onSubmit={(command) => correction.onSubmit(chain.chainId, command)} />
      )}
    </li>
  );
}

function Chain({ chain, policy, correction, staleAlertId, headingRef, resultRef }: ChainProps & { readonly resultRef: JournalCorrectionState["resultRef"] }) {
  const text: ChainText = {
    match: `${chain.homeTeam} — ${chain.awayTeam}`,
    pick: `${oddsMarketLabel(chain.market)}, ${selectionLabelFor(chain.market, chain.selection)}`,
  };
  const result = correction.result?.chainId === chain.chainId ? correction.result.message : null;
  return (
    <li className="panel panel--grid journal-chain">
      <h3><a href={`/fixtures/${encodeURIComponent(chain.fixtureId)}`}>{text.match}</a></h3>
      <p>{`${chain.competition} · `}<time dateTime={chain.kickoffAt}>{formatKickoffWarsaw(chain.kickoffAt)}</time></p>
      <p className="journal-pick">{`${oddsMarketLabel(chain.market)} · ${selectionLabelFor(chain.market, chain.selection)}`}</p>
      <ol className="journal-rows">
        {chain.rows.map((row) => (
          <Row key={row.tradeId} chain={chain} policy={policy} row={row} text={text} correction={correction} staleAlertId={staleAlertId} headingRef={headingRef} />
        ))}
      </ol>
      {/* Область итога всегда в разметке цепочки; фокус переходит на сообщение после успешного исправления. */}
      <div role="status" className="status-line">
        {result === null ? null : (
          <p ref={resultRef} tabIndex={-1} role={result.tone === "failure" ? "alert" : undefined}
            className={`state-notice ${result.tone === "failure" ? "tone-warning" : "tone-info"}`}>
            {result.text}
          </p>
        )}
      </div>
    </li>
  );
}

export interface JournalTradesProps {
  readonly chains: readonly JournalChain[];
  readonly policy: JournalPolicyInfo;
  readonly correction: JournalCorrectionState;
  readonly staleAlertId: string | null;
}

export function JournalTrades({ chains, policy, correction, staleAlertId }: JournalTradesProps) {
  const { headingRef, resultRef, ...actions } = correction;
  return (
    <section className="panel--grid" aria-labelledby="journal-trades-heading">
      <h2 id="journal-trades-heading">{JOURNAL_TRADES_COPY.heading}</h2>
      <p>{JOURNAL_TRADES_COPY.intro}</p>
      <ol className="journal-chains">
        {chains.map((chain) => (
          <Chain key={chain.chainId} chain={chain} policy={policy} correction={actions} staleAlertId={staleAlertId} headingRef={headingRef} resultRef={resultRef} />
        ))}
      </ol>
    </section>
  );
}
