"use client";

import { useEffect, useRef, useState } from "react";

import { buildBetStats, type BetRecord } from "@bet-stats/domain/bets";

import { useSiteTimeZone } from "../../../components/site-time-zone";
import { BetsCharts } from "./bets-charts";
import { BetForm } from "./bets-form";
import { BetsHistory } from "./bets-history";
import { PERIODS, filterByPeriod, formatMoney, formatPercent, loadBets, moneyTone, todayIn, toCsv, writeBet, type Period } from "./bets-model";

function download(bets: readonly BetRecord[], today: string) {
  const url = URL.createObjectURL(new Blob([toCsv(bets)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `stavki-${today}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function BetsClient() {
  /** undefined: ещё читаем; null: прочитать не удалось (это не пустая история). */
  const [bets, setBets] = useState<readonly BetRecord[] | null | undefined>(undefined);
  const [period, setPeriod] = useState<Period>("all");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const busy = useRef(false);
  const today = todayIn(useSiteTimeZone());

  const reload = () => void loadBets().then((data) => setBets(data?.bets ?? null));
  useEffect(reload, []);

  async function save(params: Record<string, string>): Promise<boolean> {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    const outcome = await writeBet(params);
    busy.current = false;
    setPending(false);
    setFailure(outcome.ok ? null : outcome.message);
    if (outcome.ok) setBets(outcome.data.bets);
    return outcome.ok;
  }

  if (bets === undefined) return <div className="bets"><h1>Мои ставки</h1><p role="status">Загружаю историю…</p></div>;
  if (bets === null) {
    return (
      <div className="bets">
        <h1>Мои ставки</h1>
        <div className="state-notice tone-warning" role="alert">
          <p>История сейчас недоступна. Записи не потеряны: проверьте, что запущены API и база, и что страница открыта через вход оператора.</p>
          <button type="button" className="btn-secondary" onClick={reload}>Повторить</button>
        </div>
      </div>
    );
  }

  const inPeriod = filterByPeriod(bets, period, today);
  const stats = buildBetStats(inPeriod);

  return (
    <div className="bets">
      <div className="bets-head">
        <h1>Мои ставки</h1>
        {bets.length > 0 && <button type="button" className="bets-quiet" onClick={() => download(inPeriod, today)}>Скачать CSV</button>}
      </div>

      <div className="bets-toggle" role="group" aria-label="Период">
        {PERIODS.map((entry) => (
          <button key={entry.key} type="button" aria-pressed={period === entry.key} onClick={() => setPeriod(entry.key)}>{entry.label}</button>
        ))}
      </div>

      <section className="bets-summary" aria-label="Итоги за период">
        <div className="bets-total">
          <h2>Итог</h2>
          <p data-tone={moneyTone(stats.net)}>{formatMoney(stats.net, { signed: true })}</p>
        </div>
        <dl>
          <div><dt>Прибыль</dt><dd data-tone={moneyTone(stats.profit)}>{formatMoney(stats.profit)}</dd></div>
          <div><dt>Убыток</dt><dd data-tone={stats.loss === "0.00" ? "flat" : "down"}>{formatMoney(stats.loss)}</dd></div>
          <div><dt>ROI</dt><dd>{stats.roiPercent === null ? "—" : `${stats.roiPercent.replace(".", ",")} %`}</dd></div>
          <div><dt>Выиграно ставок</dt><dd>{stats.winRatePercent === null ? "—" : `${stats.counts.won} из ${stats.counts.won + stats.counts.lost}`}</dd></div>
          <div>
            <dt>К последнему коэффициенту</dt>
            <dd>{stats.closing.averagePercent === null ? "—" : formatPercent(stats.closing.averagePercent)}</dd>
            {stats.closing.count > 0 && <dd className="bets-hint">ваш выше в {stats.closing.better} из {stats.closing.count}</dd>}
          </div>
          <div><dt>Ждут результата</dt><dd>{formatMoney(stats.pendingStake)}</dd></div>
        </dl>
      </section>

      {failure && <p className="state-notice tone-warning" role="alert">{failure}</p>}

      <div className="bets-workspace">
        <section className="bets-new" aria-labelledby="bets-new-heading">
          <h2 id="bets-new-heading">Новая ставка</h2>
          <BetForm pending={pending} onSave={save} />
        </section>
        <BetsCharts stats={stats} />
      </div>

      {bets.length === 0
        ? <p className="bets-placeholder">Запишите первую ставку, и здесь появится история.</p>
        : <BetsHistory bets={inPeriod} pending={pending} onSave={save} />}
    </div>
  );
}
