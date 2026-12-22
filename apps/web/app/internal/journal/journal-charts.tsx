/**
 * Кривые серии и их таблица-дубль (16-UI-SPEC.md «Кривые», D-16, D-19). Простой inline SVG: все подписи стоят в HTML вне
 * рисунка, слоя наведения и анимации нет, а каждое значение повторено в таблице. Значения приходят готовыми строками;
 * число из строки получается только для координат.
 */
import type { JournalCurvePoint, JournalRange, JournalSeries } from "@bet-stats/domain";

import { useSiteTimeZone } from "../../../components/site-time-zone";
import { formatKickoffWarsaw } from "../../../components/time-format";
import {
  JOURNAL_SERIES_COPY, curveCaption, curveDescription, curveMaximum, curveMinimum, curveTableCaption, curveTableRegion, signedUnits,
} from "./journal-labels";

export interface CurveInput {
  /** Значения по порядку точек, первая точка это старт. */
  readonly values: readonly string[];
  readonly min: string;
  readonly max: string;
  readonly start: string;
  /** Для банкролла: отметить ноль, если минимум не выше нуля. */
  readonly markZero: boolean;
}

export interface CurveGeometry {
  readonly points: readonly Readonly<{ x: number; y: number }>[];
  readonly baselineY: number;
  readonly zeroY: number | null;
}

const WIDTH = 100;
const HEIGHT = 40;
/** Поле со всех сторон: круг последней точки и крайние значения не обрезаются краем рисунка. */
const MARGIN = 2;

const coordinate = (value: number): number => Math.round(value * 1000) / 1000;
const numberOf = (value: string): number => (value.trim() === "" ? Number.NaN : Number(value));

/**
 * Точки равномерно по порядковому номеру; по вертикали видны все значения и старт, при равных крайних значениях диапазон
 * расширяется на 1 в обе стороны. null, если точек меньше двух или значение не читается: тогда графика нет.
 */
export function curveGeometry({ values, min, max, start, markZero }: CurveInput): CurveGeometry | null {
  const series = values.map(numberOf);
  const [lowest, highest, baseline] = [numberOf(min), numberOf(max), numberOf(start)];
  if (series.length < 2 || ![...series, lowest, highest, baseline].every(Number.isFinite)) return null;
  const zeroLine = markZero && lowest <= 0;
  const bounds = zeroLine ? [lowest, highest, baseline, 0] : [lowest, highest, baseline];
  let bottom = Math.min(...bounds);
  let top = Math.max(...bounds);
  if (top === bottom) {
    bottom -= 1;
    top += 1;
  }
  const y = (value: number): number => coordinate(MARGIN + ((top - value) / (top - bottom)) * (HEIGHT - 2 * MARGIN));
  const x = (index: number): number => coordinate(MARGIN + (index / (series.length - 1)) * (WIDTH - 2 * MARGIN));
  return { points: series.map((value, index) => ({ x: x(index), y: y(value) })), baselineY: y(baseline), zeroY: zeroLine ? y(0) : null };
}

interface Curve extends CurveInput {
  readonly title: string;
  readonly current: string;
  /** Как значение этой кривой показывается словами. */
  readonly show: (value: string) => string;
}

function Baseline({ y }: { y: number }) {
  return <path className="journal-baseline" d={`M 0 ${y} L ${WIDTH} ${y}`} strokeWidth={1} vectorEffect="non-scaling-stroke" />;
}

function CurveBlock({ curve }: { curve: Curve }) {
  const geometry = curveGeometry(curve);
  const last = geometry?.points[geometry.points.length - 1];
  return (
    <>
      <h3>{curve.title}</h3>
      {geometry === null || last === undefined ? null : (
        <figure className="journal-chart">
          <p className="journal-note">{curveMaximum(curve.show(curve.max))}</p>
          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={curveDescription({
              title: curve.title, settled: geometry.points.length - 1, start: curve.show(curve.start), current: curve.show(curve.current),
              min: curve.show(curve.min), max: curve.show(curve.max),
            })}
          >
            <Baseline y={geometry.baselineY} />
            {geometry.zeroY === null ? null : <Baseline y={geometry.zeroY} />}
            <path className="journal-line" d={`M ${geometry.points.map((point) => `${point.x} ${point.y}`).join(" L ")}`} strokeWidth={2} vectorEffect="non-scaling-stroke" />
            {/* Отрезок нулевой длины с круглым концом: точка 8 px, которая не искажается растяжением рисунка. */}
            <path className="journal-line" d={`M ${last.x} ${last.y} L ${last.x} ${last.y}`} strokeWidth={8} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <p className="journal-note">{curveMinimum(curve.show(curve.min))}</p>
          <figcaption className="journal-note">{curveCaption(curve.show(curve.start), geometry.zeroY !== null)}</figcaption>
        </figure>
      )}
    </>
  );
}

const COLUMNS = [
  JOURNAL_SERIES_COPY.columnIndex, JOURNAL_SERIES_COPY.columnFixture, JOURNAL_SERIES_COPY.columnKickoff,
  JOURNAL_SERIES_COPY.columnBankroll, JOURNAL_SERIES_COPY.columnUnitResult, JOURNAL_SERIES_COPY.columnDrawdown,
] as const;

function CurveTable({ points, seriesName }: { points: readonly JournalCurvePoint[]; seriesName: string }) {
  const timeZone = useSiteTimeZone();
  return (
    <details>
      <summary>{JOURNAL_SERIES_COPY.tableSummary}</summary>
      <div className="scroll-x journal-scroll" role="region" aria-label={curveTableRegion(seriesName)} tabIndex={0}>
        <table className="journal-table">
          <caption>{curveTableCaption(seriesName)}</caption>
          <thead>
            <tr>
              {COLUMNS.map((column) => <th key={column} scope="col">{column}</th>)}
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.index}>
                <th scope="row">{point.index}</th>
                <td>{point.fixtureId === null ? JOURNAL_SERIES_COPY.startPoint : `${point.homeTeam} — ${point.awayTeam}`}</td>
                <td>{point.kickoffAt === null ? JOURNAL_SERIES_COPY.notApplicable : <time dateTime={point.kickoffAt}>{formatKickoffWarsaw(point.kickoffAt, timeZone)}</time>}</td>
                <td>{point.bankrollUnits}</td>
                <td>{signedUnits(point.unitResult)}</td>
                <td>{point.drawdownUnits}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Банкролл и юниты это два графика, каждый со своей осью (U-06). Без расчётов ничего не рисуется. */
export function JournalCurves({ series, seriesName }: { series: JournalSeries; seriesName: string }) {
  const { points, bankrollRange, unitRange, startingBankrollUnits } = series;
  const [start, last] = [points[0], points[points.length - 1]];
  if (start === undefined || last === undefined || bankrollRange === null || unitRange === null) return null;
  const curve = (title: string, range: JournalRange, rest: Omit<Curve, "title" | "min" | "max">): Curve => ({ title, ...range, ...rest });
  return (
    <>
      <CurveBlock curve={curve(JOURNAL_SERIES_COPY.bankrollCurve, bankrollRange, {
        values: points.map((point) => point.bankrollUnits), start: startingBankrollUnits, current: last.bankrollUnits, markZero: true, show: (value) => value,
      })} />
      <CurveBlock curve={curve(JOURNAL_SERIES_COPY.unitCurve, unitRange, {
        values: points.map((point) => point.unitResult), start: start.unitResult, current: last.unitResult, markZero: false, show: signedUnits,
      })} />
      <CurveTable points={points} seriesName={seriesName} />
    </>
  );
}
