/**
 * Одна из двух независимых серий (16-UI-SPEC.md, Section B, D-10, D-14..D-17, D-19). Все числа приходят из домена готовыми
 * строками; здесь добавляются только знак и единица. Общего итога по сериям и по правилам расчёта нет. Результаты не
 * окрашиваются: смысл несут знак и подпись.
 */
import type { JournalPolicyInfo, JournalPolicySplit, JournalSeries } from "@bet-stats/domain";

import { JournalCurves } from "./journal-charts";
import {
  JOURNAL_COPY, JOURNAL_SERIES_COPY, JOURNAL_SERIES_TEXT, JOURNAL_SPLIT_HEADING, gateText, includedPoliciesText, percentOfPeak, roiNote, signedUnits,
  smallSampleText, splitCountNote, startNote,
} from "./journal-labels";

export type JournalChipTone = "neutral" | "info" | "warning";

/** Состояние всегда названо словами; точка только повторяет тон. */
export function JournalChip({ tone, children }: { tone: JournalChipTone; children: string }) {
  return (
    <span className={`state-chip state-chip--md tone-${tone}`}>
      <span className="state-dot" />
      {children}
    </span>
  );
}

function Counts({ series }: { series: JournalSeries }) {
  const tiles = [
    [JOURNAL_SERIES_COPY.countSettled, series.counts.settled],
    [JOURNAL_SERIES_COPY.countPending, series.counts.pending],
    [JOURNAL_SERIES_COPY.countVoided, series.counts.voided],
    [JOURNAL_SERIES_COPY.countCancelled, series.counts.cancelled],
    [JOURNAL_SERIES_COPY.countPendingStake, series.pendingStakeUnits],
  ] as const;
  return (
    <dl className="journal-counts">
      {tiles.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {note === undefined ? null : <dd><span className="journal-note">{note}</span></dd>}
    </div>
  );
}

function Split({ split, sampleGate, start }: { split: JournalPolicySplit; sampleGate: number; start: string }) {
  // Ниже порога цифра не показывается, даже если ответ её содержит: ворота это и порог ответа, и признак домена.
  const open = split.gateReached && split.settledCount >= sampleGate;
  const rate = (value: string | null): string => (open && value !== null ? `${signedUnits(value)} %` : gateText(split.settledCount, sampleGate));
  return (
    <div className="panel--grid">
      <h4>{JOURNAL_SPLIT_HEADING[split.policyVersion]}</h4>
      <p><code>{split.policyVersion}</code></p>
      <dl className="journal-facts">
        <Fact label={JOURNAL_SERIES_COPY.splitCount} value={String(split.settledCount)} note={splitCountNote(split.pushCount, split.halfCount)} />
        <Fact label={JOURNAL_SERIES_COPY.splitStaked} value={split.stakedUnits} />
        <Fact label={JOURNAL_SERIES_COPY.splitResult} value={signedUnits(split.resultUnits)} />
        <Fact label={JOURNAL_SERIES_COPY.splitYield} value={rate(split.yieldPercent)} note={JOURNAL_SERIES_COPY.splitYieldNote} />
        <Fact label={JOURNAL_SERIES_COPY.splitRoi} value={rate(split.roiPercent)} note={roiNote(start)} />
      </dl>
    </div>
  );
}

/** Банкролл «не больше нуля» читается по строке: она показывается как посчитана. */
const notPositive = (value: string): boolean => value.startsWith("-") || /^0+(?:\.0+)?$/.test(value);

function Figures({ series, policy }: { series: JournalSeries; policy: JournalPolicyInfo }) {
  const { drawdown, policySplits, realizedBankrollUnits, startingBankrollUnits } = series;
  if (drawdown === null) return null;
  const countOf = (version: JournalPolicySplit["policyVersion"]) => policySplits.find((split) => split.policyVersion === version)?.settledCount ?? 0;
  return (
    <>
      {series.belowSampleGate ? (
        <>
          <p><JournalChip tone="warning">{JOURNAL_SERIES_COPY.smallSampleChip}</JournalChip></p>
          <p>{smallSampleText(series.counts.settled, policy.sampleGate)}</p>
        </>
      ) : null}
      <dl className="journal-facts">
        <div>
          <dt>{JOURNAL_SERIES_COPY.realizedBankroll}</dt>
          <dd className="journal-key">{realizedBankrollUnits}</dd>
          <dd><span className="journal-note">{startNote(startingBankrollUnits)}</span></dd>
        </div>
        <Fact label={JOURNAL_SERIES_COPY.maxDrawdownUnits} value={drawdown.maxUnits} />
        <Fact label={JOURNAL_SERIES_COPY.maxDrawdownPercent} value={drawdown.maxPercent} />
        <Fact label={JOURNAL_SERIES_COPY.currentDrawdown} value={`${drawdown.currentUnits} юн.`} note={percentOfPeak(drawdown.currentPercent)} />
      </dl>
      <p className="journal-note">{JOURNAL_SERIES_COPY.independentMaxima}</p>
      {notPositive(realizedBankrollUnits) ? (
        <p className="state-notice tone-warning">
          {series.stakeMode === "KELLY" ? `${JOURNAL_SERIES_COPY.bankrollNotPositive} ${JOURNAL_SERIES_COPY.noNewKellyRecords}` : JOURNAL_SERIES_COPY.bankrollNotPositive}
        </p>
      ) : null}
      <p className="journal-note">{includedPoliciesText(countOf("flat-one-unit-v1"), countOf("flat-one-unit-v2"))}</p>
      <h3>{JOURNAL_SERIES_COPY.splitsHeading}</h3>
      {policySplits.map((split) => <Split key={split.policyVersion} split={split} sampleGate={policy.sampleGate} start={startingBankrollUnits} />)}
      <JournalCurves series={series} seriesName={JOURNAL_SERIES_TEXT[series.stakeMode].name} />
    </>
  );
}

export function JournalSeriesSection({ series, policy }: { series: JournalSeries; policy: JournalPolicyInfo }) {
  const headingId = `journal-series-${series.stakeMode.toLowerCase()}-heading`;
  return (
    <section className="panel panel--grid" aria-labelledby={headingId}>
      <h2 id={headingId}>{JOURNAL_SERIES_TEXT[series.stakeMode].heading}</h2>
      {series.stakeMode === "KELLY" ? <p className="journal-note">{JOURNAL_COPY.kellyNotAdvice}</p> : null}
      <Counts series={series} />
      {series.state === "NO_TRADES" ? <p>{JOURNAL_SERIES_COPY.noTrades}</p> : null}
      {series.state === "NOTHING_SETTLED" ? (
        <>
          <p><JournalChip tone="neutral">{JOURNAL_SERIES_COPY.nothingSettledChip}</JournalChip></p>
          <p>{JOURNAL_SERIES_COPY.nothingSettledText}</p>
        </>
      ) : null}
      {series.state === "AVAILABLE" ? <Figures series={series} policy={policy} /> : null}
    </section>
  );
}
