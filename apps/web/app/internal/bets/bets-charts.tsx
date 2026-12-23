"use client";

import { useState } from "react";

import type { BetStats } from "@bet-stats/domain/bets";

import { formatDay, formatMoney, formatMonth, moneyTone } from "./bets-model";

/** Накопленный итог. Ряд один, поэтому легенды нет; значения повторены в истории ниже. */
function BalanceChart({ curve }: { curve: BetStats["curve"] }) {
  const [active, setActive] = useState<number | null>(null);
  // Кривая начинается с нуля: так видно, откуда пришёл первый результат.
  const points = [{ date: null, net: "0.00" }, ...curve];
  const values = points.map((point) => Number(point.net));
  const top = Math.max(0, ...values);
  const bottom = Math.min(0, ...values);
  const span = top - bottom || 1;
  const x = (index: number) => (index / (points.length - 1)) * 100;
  const y = (value: number) => 6 + ((top - value) / span) * 88;
  const line = values.map((value, index) => `${x(index)},${y(value)}`).join(" ");
  const shown = active ?? points.length - 1;
  const point = points[shown]!;

  return (
    <figure className="bets-chart">
      <figcaption>
        <h2>Баланс по дням</h2>
        <p>
          <span>{point.date ? formatDay(point.date) : "Начало"}</span>{" "}
          <strong data-tone={moneyTone(point.net)}>{formatMoney(point.net, { signed: true })}</strong>
        </p>
      </figcaption>
      <div
        className="bets-plot"
        tabIndex={0}
        role="img"
        aria-label={`Накопленный итог: сейчас ${formatMoney(curve.at(-1)!.net, { signed: true })}, дней с результатом: ${curve.length}. Стрелки влево и вправо переключают дни.`}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const index = Math.round(((event.clientX - box.left) / box.width) * (points.length - 1));
          setActive(Math.min(points.length - 1, Math.max(0, index)));
        }}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          setActive(Math.min(points.length - 1, Math.max(0, shown + (event.key === "ArrowLeft" ? -1 : 1))));
        }}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <line className="bets-zero" x1="0" x2="100" y1={y(0)} y2={y(0)} />
          <polygon className="bets-area" points={`0,${y(0)} ${line} 100,${y(0)}`} />
          <polyline className="bets-line" points={line} />
          {active !== null && <line className="bets-crosshair" x1={x(shown)} x2={x(shown)} y1="0" y2="100" />}
        </svg>
        <span className="bets-dot" style={{ left: `${x(shown)}%`, top: `${y(values[shown]!)}%` }} />
      </div>
    </figure>
  );
}

/** Итог по месяцам: прибыль вверх от нуля, убыток вниз; знак написан и в подписи. */
function MonthsChart({ months }: { months: BetStats["months"] }) {
  const recent = months.slice(-12);
  const values = recent.map((month) => Number(month.net));
  const top = Math.max(0, ...values);
  const bottom = Math.min(0, ...values);
  const span = top - bottom || 1;
  const zero = (top / span) * 100;

  return (
    <figure className="bets-chart">
      <figcaption>
        <h2>По месяцам</h2>
      </figcaption>
      <ol className="bets-months" aria-label="Итоги по месяцам" tabIndex={0}>
        {recent.map((month) => {
          const value = Number(month.net);
          const height = (Math.abs(value) / span) * 100;
          const label = `${formatMonth(month.month)}: ${formatMoney(month.net, { signed: true })}`;
          return (
            <li key={month.month} title={label}>
              <span className="bets-month-value" data-tone={moneyTone(month.net)}>{formatMoney(month.net, { signed: true })}</span>
              <span className="bets-month-track">
                <span className="bets-month-zero" style={{ top: `${zero}%` }} />
                <span
                  className="bets-month-bar"
                  data-tone={moneyTone(month.net)}
                  style={{ top: `${value >= 0 ? zero - height : zero}%`, height: `${height}%` }}
                />
              </span>
              <span className="bets-month-name">{formatMonth(month.month)}</span>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

export function BetsCharts({ stats }: { stats: BetStats }) {
  if (stats.curve.length === 0) {
    return <p className="bets-placeholder">Графики появятся, когда у первой ставки будет результат.</p>;
  }
  return (
    <div className="bets-charts">
      <BalanceChart curve={stats.curve} />
      <MonthsChart months={stats.months} />
    </div>
  );
}
