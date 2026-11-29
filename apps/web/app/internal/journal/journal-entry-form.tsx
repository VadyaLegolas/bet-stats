/**
 * Раздел «Новая запись» (16-UI-SPEC.md, Section A). Представление без состояния: выбор квитанции и режима держит
 * клиент. Оператор выбирает только квитанцию и режим; коэффициент, вероятность, ставку и время определяет сервер
 * (D-01, D-06), а предпросмотр берётся из ответа чтения и ничего здесь не пересчитывается (U-07).
 */
import type { JournalCommand, JournalReceiptOption, JournalRequestedReceipt, JournalStakeMode, JournalStakePreview } from "@bet-stats/domain";
import type { FormEvent, Ref } from "react";

import { forecastKindLabel, oddsMarketLabel, selectionLabelFor } from "../../../components/enum-labels";
import { formatKickoffWarsaw } from "../../../components/time-format";
import { JOURNAL_COPY, flatPreviewText, journalRefusalText, kellyPreviewText, type JournalMutationMessage } from "./journal-labels";

export type JournalStakeChoice = Pick<JournalStakePreview, "stakeMode" | "kellyFraction">;

/** Состояние формы, которое держит клиент. */
export interface JournalEntryState {
  readonly selectedReceiptId: string | null;
  /** Явный выбор оператора; null означает режим по умолчанию. */
  readonly choice: JournalStakeChoice | null;
  /** `?receipt=` в адресе не является идентификатором. */
  readonly addressInvalid: boolean;
  readonly pending: boolean;
  readonly result: JournalMutationMessage | null;
  readonly onSelect: (receiptId: string) => void;
  readonly onChoose: (choice: JournalStakeChoice) => void;
  readonly onSubmit: (command: JournalCommand) => void;
  readonly sectionRef?: Ref<HTMLElement>;
  readonly selectRef?: Ref<HTMLSelectElement>;
  readonly resultRef?: Ref<HTMLParagraphElement>;
}

export interface JournalEntryFormProps extends JournalEntryState {
  readonly receipts: readonly JournalReceiptOption[];
  readonly requestedReceipt: JournalRequestedReceipt | null;
  /** Идентификатор предупреждения об устаревших данных; пока он задан, запись отключена. */
  readonly staleAlertId: string | null;
}

const PREVIEW_ID = "journal-preview";
const FLAT_CHOICE: JournalStakeChoice = { stakeMode: "FLAT", kellyFraction: null };
const QUARTER_CHOICE: JournalStakeChoice = { stakeMode: "KELLY", kellyFraction: "QUARTER" };
const EIGHTH_CHOICE: JournalStakeChoice = { stakeMode: "KELLY", kellyFraction: "EIGHTH" };

const isOccupied = (receipt: JournalReceiptOption, mode: JournalStakeMode): boolean =>
  receipt.previews.some((preview) => preview.stakeMode === mode && preview.occupied);

/** Фиксированная ставка, если она свободна; иначе дробный Келли ¼; если заняты оба режима, ничего. */
export function defaultStakeChoice(receipt: JournalReceiptOption): JournalStakeChoice | null {
  if (!isOccupied(receipt, "FLAT")) return FLAT_CHOICE;
  return isOccupied(receipt, "KELLY") ? null : QUARTER_CHOICE;
}

interface Draft {
  readonly choice: JournalStakeChoice | null;
  /** Предпросмотр ставки или причина, по которой записать нельзя. */
  readonly text: string;
  readonly ready: boolean;
}

/**
 * Что запишет кнопка сейчас. Явный выбор не заменяется молча другим режимом: если он стал занят, виден занятый вариант
 * с причиной, а запись остаётся отключённой.
 */
function draftOf(receipt: JournalReceiptOption | null, explicit: JournalStakeChoice | null): Draft {
  const blocked = (choice: JournalStakeChoice | null, text: string): Draft => ({ choice, text, ready: false });
  if (receipt === null) return blocked(null, JOURNAL_COPY.previewNoReceipt);
  const fallback = defaultStakeChoice(receipt);
  if (fallback === null) return blocked(null, JOURNAL_COPY.occupiedBoth);
  const choice = explicit ?? fallback;
  const preview = receipt.previews.find((entry) => entry.stakeMode === choice.stakeMode && entry.kellyFraction === choice.kellyFraction);
  if (preview === undefined) return blocked(choice, journalRefusalText(null));
  if (preview.occupied) return blocked(choice, JOURNAL_COPY.occupiedMode);
  if (preview.refusal !== null) return blocked(choice, journalRefusalText(preview.refusal));
  // Разбор ответа не пропускает предпросмотр без отказа, в котором нет ставки, а для Келли ещё f* и банкролла-основы.
  const stakeUnits = preview.stakeUnits!;
  const text = preview.kellyFraction === null
    ? flatPreviewText(stakeUnits)
    : kellyPreviewText({ stakeUnits, fraction: preview.kellyFraction, optimalFraction: preview.kellyOptimalFraction!, basisUnits: preview.bankrollBasisUnits! });
  return { choice, text, ready: true };
}

/** Соседние квитанции одного матча образуют группу; порядок задаёт API, здесь ничего не сортируется. */
function groupByFixture(receipts: readonly JournalReceiptOption[]): readonly (readonly JournalReceiptOption[])[] {
  const groups: JournalReceiptOption[][] = [];
  for (const receipt of receipts) {
    const last = groups[groups.length - 1];
    if (last && last[0]?.fixtureId === receipt.fixtureId) last.push(receipt);
    else groups.push([receipt]);
  }
  return groups;
}

const pickLabel = (receipt: JournalReceiptOption): string => `${oddsMarketLabel(receipt.market)} · ${selectionLabelFor(receipt.market, receipt.selection)}`;

function ReceiptFacts({ receipt }: { receipt: JournalReceiptOption }) {
  const fixtureHref = `/fixtures/${encodeURIComponent(receipt.fixtureId)}`;
  return (
    <>
      <dl className="journal-facts">
        <div>
          <dt>{JOURNAL_COPY.factFixture}</dt>
          <dd><a href={fixtureHref}>{`${receipt.homeTeam} — ${receipt.awayTeam}`}</a></dd>
        </div>
        <div>
          <dt>{JOURNAL_COPY.factKickoff}</dt>
          <dd><time dateTime={receipt.kickoffAt}>{formatKickoffWarsaw(receipt.kickoffAt)}</time></dd>
        </div>
        <div>
          <dt>{JOURNAL_COPY.factPick}</dt>
          <dd>{pickLabel(receipt)}</dd>
        </div>
        <div>
          <dt>{JOURNAL_COPY.factOdds}</dt>
          <dd>{receipt.decimalOdds}</dd>
        </div>
        <div>
          <dt>{receipt.market.startsWith("ASIAN_HANDICAP") ? JOURNAL_COPY.factProbabilityAsianHandicap : JOURNAL_COPY.factProbability}</dt>
          <dd>{receipt.modelProbability}</dd>
        </div>
        <div>
          <dt>{JOURNAL_COPY.factForecastKind}</dt>
          <dd>{forecastKindLabel(receipt.forecastKind)}</dd>
        </div>
        <div>
          <dt>{JOURNAL_COPY.factReceipt}</dt>
          <dd><code>{receipt.receiptId}</code></dd>
          <dd>
            <a href={`/internal-api/value/${encodeURIComponent(receipt.receiptId)}`} target="_blank" rel="noopener noreferrer">{JOURNAL_COPY.receiptLink}</a>
          </dd>
        </div>
      </dl>
      <p className="journal-links">
        <a href={fixtureHref}>{JOURNAL_COPY.matchLink}</a>
      </p>
    </>
  );
}

function Choice({ name, value, label, checked, disabled = false, describedBy, onChange }: {
  name: string; value: string; label: string; checked: boolean; disabled?: boolean; describedBy?: string | undefined; onChange: () => void;
}) {
  return (
    <label className="journal-choice">
      <input type="radio" name={name} value={value} checked={checked} disabled={disabled} aria-describedby={describedBy} onChange={onChange} />
      <span>{label}</span>
    </label>
  );
}

function StakeFields({ receipt, choice, pending, onChoose }: {
  receipt: JournalReceiptOption; choice: JournalStakeChoice | null; pending: boolean; onChoose: (choice: JournalStakeChoice) => void;
}) {
  const modes = [
    { mode: "FLAT", label: JOURNAL_COPY.stakeModeFlat, next: FLAT_CHOICE },
    // Повторный выбор Келли не меняет уже выбранную долю.
    { mode: "KELLY", label: JOURNAL_COPY.stakeModeKelly, next: choice?.stakeMode === "KELLY" ? choice : QUARTER_CHOICE },
  ] as const;
  const fractions = [
    { choice: QUARTER_CHOICE, value: "QUARTER", label: JOURNAL_COPY.kellyFractionQuarter },
    { choice: EIGHTH_CHOICE, value: "EIGHTH", label: JOURNAL_COPY.kellyFractionEighth },
  ] as const;
  const kellyOccupied = isOccupied(receipt, "KELLY");
  return (
    <>
      <fieldset disabled={pending}>
        <legend>{JOURNAL_COPY.stakeModeLegend}</legend>
        {modes.map(({ mode, label, next }) => {
          const occupied = isOccupied(receipt, mode);
          const noteId = `journal-occupied-${mode.toLowerCase()}`;
          return (
            <div key={mode}>
              <Choice name="journal-stake-mode" value={mode} label={label} checked={choice?.stakeMode === mode} disabled={occupied}
                describedBy={occupied ? noteId : undefined} onChange={() => onChoose(next)} />
              {occupied ? <p className="journal-note" id={noteId}>{JOURNAL_COPY.occupiedMode}</p> : null}
            </div>
          );
        })}
      </fieldset>
      {choice?.stakeMode === "KELLY" ? (
        <fieldset disabled={pending}>
          <legend>{JOURNAL_COPY.kellyFractionLegend}</legend>
          {fractions.map((fraction) => (
            <Choice key={fraction.value} name="journal-kelly-fraction" value={fraction.value} label={fraction.label}
              checked={choice.kellyFraction === fraction.value} disabled={kellyOccupied} onChange={() => onChoose(fraction.choice)} />
          ))}
        </fieldset>
      ) : null}
    </>
  );
}

export function JournalEntryForm({
  receipts, requestedReceipt, staleAlertId, selectedReceiptId, choice: explicit, addressInvalid, pending, result,
  onSelect, onChoose, onSubmit, sectionRef, selectRef, resultRef,
}: JournalEntryFormProps) {
  const receipt = receipts.find((entry) => entry.receiptId === selectedReceiptId) ?? null;
  const draft = draftOf(receipt, explicit);
  const blocked = pending || staleAlertId !== null || !draft.ready;
  const describedBy = [staleAlertId, draft.ready ? null : PREVIEW_ID].filter((id) => id !== null).join(" ");
  const addressRefusal = addressInvalid ? "RECEIPT_NOT_FOUND" : requestedReceipt?.refusal ?? null;

  /* Отправка только обработчиком: у формы нет ни method, ни имён с данными, а запрос уходит без тела. */
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (blocked || receipt === null || draft.choice === null) return;
    onSubmit({ action: "RECORD", valueReceiptId: receipt.receiptId, ...draft.choice, supersedesPaperTradeId: null, reasonCode: null });
  };

  return (
    <section className="panel panel--grid" aria-labelledby="journal-new-heading" ref={sectionRef}>
      <h2 id="journal-new-heading">{JOURNAL_COPY.newHeading}</h2>
      <p>{`${JOURNAL_COPY.availableCount}${receipts.length}`}</p>
      {addressRefusal === null ? null : (
        <p className="state-notice tone-warning">{`${JOURNAL_COPY.addressRefusedPrefix}${journalRefusalText(addressRefusal)}`}</p>
      )}
      {receipts.length === 0 ? (
        <>
          <p>{JOURNAL_COPY.noReceiptsText}</p>
          <p>{JOURNAL_COPY.noReceiptsHint}</p>
          <p className="journal-links">
            {/* Обычная ссылка с полной загрузкой: через операторский шлюз страница матчей сама возвращается на адрес приложения. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/fixtures">{JOURNAL_COPY.openFixtures}</a>
          </p>
        </>
      ) : (
        <form className="panel--grid" onSubmit={submit}>
          <label className="field">
            <span>{JOURNAL_COPY.receiptField}</span>
            <select ref={selectRef} value={receipt?.receiptId ?? ""} disabled={pending} onChange={(event) => onSelect(event.target.value)}>
              <option value="">{JOURNAL_COPY.receiptPlaceholder}</option>
              {groupByFixture(receipts).map((group) => (
                <optgroup key={group[0]!.receiptId} label={`${formatKickoffWarsaw(group[0]!.kickoffAt)} · ${group[0]!.homeTeam} — ${group[0]!.awayTeam}`}>
                  {group.map((entry) => (
                    <option key={entry.receiptId} value={entry.receiptId}>{`${pickLabel(entry)} · ${JOURNAL_COPY.oddsOption} ${entry.decimalOdds}`}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {receipt === null ? null : (
            <>
              <ReceiptFacts receipt={receipt} />
              <StakeFields receipt={receipt} choice={draft.choice} pending={pending} onChoose={onChoose} />
            </>
          )}
          <p id={PREVIEW_ID} aria-live="polite">{draft.text}</p>
          {draft.ready ? <p className="journal-note">{JOURNAL_COPY.previewServerNote}</p> : null}
          {draft.choice?.stakeMode === "KELLY" ? <p className="journal-note">{JOURNAL_COPY.kellyNotAdvice}</p> : null}
          <div className="journal-actions">
            <button type="submit" disabled={blocked} aria-describedby={describedBy === "" ? undefined : describedBy}>
              {pending ? JOURNAL_COPY.submitting : JOURNAL_COPY.submit}
            </button>
          </div>
          <p className="journal-note">{JOURNAL_COPY.appendOnlyNote}</p>
        </form>
      )}
      {/* Область результата всегда в разметке, чтобы объявление появилось в уже существующем узле. */}
      <div role="status" className="status-line">
        {result === null ? null : (
          <p ref={resultRef} tabIndex={-1} role={result.tone === "failure" ? "alert" : undefined}
            className={`state-notice ${result.tone === "failure" ? "tone-warning" : "tone-info"}`}>
            {result.text}
          </p>
        )}
      </div>
    </section>
  );
}
