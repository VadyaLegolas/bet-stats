"use client";

import { useState, type FormEvent } from "react";

import { BET_STATUSES, parseMoney, parseOdds, type BetRecord, type BetStatus } from "@bet-stats/domain/bets";

import { BetForm } from "./bets-form";
import { STATUS_LABELS, closingText, expectedPayout, formatDay, formatMoney, formatOdds, moneyTone, netText } from "./bets-model";

type Save = (params: Record<string, string>) => Promise<boolean>;
type Paid = "WON" | "CASHOUT";
type Panel = Paid | "closing" | "edit" | "delete" | null;

const PAYOUT_FORM: Readonly<Record<Paid, Readonly<{ label: string; hint: string; submit: string }>>> = {
  WON: {
    label: "Сколько выплатили всего, zł (вместе со ставкой)",
    hint: "Букмекер мог удержать налог: впишите сумму, которая пришла на самом деле.",
    submit: "Сохранить выигрыш",
  },
  CASHOUT: {
    label: "Сколько вернул букмекер, zł",
    hint: "Впишите всю сумму досрочного закрытия. Разница с суммой ставки пойдёт в прибыль или убыток.",
    submit: "Сохранить cash out",
  },
};

function BetSlip({ bet, pending, onSave }: { bet: BetRecord; pending: boolean; onSave: Save }) {
  const [panel, setPanel] = useState<Panel>(null);
  const [payout, setPayout] = useState("");
  const [closing, setClosing] = useState("");
  const [error, setError] = useState(false);
  const last = closingText(bet);
  const net = netText(bet);
  const name = bet.selection || "Ставка без описания";

  const settle = async (status: BetStatus, paid?: string) => {
    if (await onSave({ action: "settle", id: bet.id, status, ...(paid === undefined ? {} : { payout: paid }) })) setPanel(null);
  };
  const openPayout = (status: Paid) => {
    // Сумму cash out называет букмекер, поэтому подсказать её нечем.
    setPayout((bet.payout ?? (status === "WON" ? expectedPayout(bet.stake, bet.odds) : "")).replace(".", ","));
    setError(false);
    setPanel(status);
  };
  const confirmPayout = (status: Paid) => (event: FormEvent) => {
    event.preventDefault();
    const paid = parseMoney(payout);
    if (paid === null) return setError(true);
    void settle(status, paid);
  };

  const openClosing = () => {
    setClosing(bet.closingOdds ? formatOdds(bet.closingOdds) : "");
    setError(false);
    setPanel("closing");
  };
  const saveClosing = async (event: FormEvent) => {
    event.preventDefault();
    // Пустое поле убирает уже записанный коэффициент; записывать пустое впервые незачем.
    const empty = closing.trim() === "" && last !== null;
    const odds = empty ? "" : parseOdds(closing);
    if (odds === null) return setError(true);
    if (await onSave({ action: "closing", id: bet.id, closingOdds: odds })) setPanel(null);
  };

  return (
    <li className="bets-slip" data-status={bet.status}>
      <div className="bets-slip-main">
        <div className="bets-slip-what">
          <h3>{name}</h3>
          <p>{formatDay(bet.placedOn)}, {formatMoney(bet.stake)} по коэффициенту {formatOdds(bet.odds)}</p>
          {last !== null && <p>{last}</p>}
        </div>
        <div className="bets-slip-result">
          {net === null
            ? <span className="bets-slip-net" data-tone="flat">{formatMoney(expectedPayout(bet.stake, bet.odds))}</span>
            : <span className="bets-slip-net" data-tone={moneyTone(net)}>{formatMoney(net, { signed: true })}</span>}
          <span className="bets-slip-status">{net === null ? "возможная выплата" : STATUS_LABELS[bet.status].toLowerCase()}</span>
        </div>
      </div>

      {panel === null && (
        <div className="bets-actions">
          {bet.status === "PENDING" ? (
            <>
              <button type="button" disabled={pending} onClick={() => openPayout("WON")}>Выиграла</button>
              <button type="button" className="bets-lost" disabled={pending} onClick={() => void settle("LOST")}>Проиграла</button>
              <button type="button" className="bets-quiet" disabled={pending} onClick={() => void settle("VOID")}>Возврат</button>
              <button type="button" className="bets-quiet" disabled={pending} onClick={() => openPayout("CASHOUT")}>Cash out</button>
            </>
          ) : (
            <>
              {bet.status === "WON" && <button type="button" className="bets-quiet" disabled={pending} onClick={() => openPayout("WON")}>Изменить выплату</button>}
              {bet.status === "CASHOUT" && <button type="button" className="bets-quiet" disabled={pending} onClick={() => openPayout("CASHOUT")}>Изменить сумму</button>}
              <button type="button" className="bets-quiet" disabled={pending} onClick={() => void settle("PENDING")}>Отменить результат</button>
            </>
          )}
          <button type="button" className="bets-quiet" onClick={openClosing}>{last === null ? "Последний коэффициент" : "Изменить последний коэффициент"}</button>
          <button type="button" className="bets-quiet" onClick={() => setPanel("edit")}>Исправить</button>
          <button type="button" className="bets-quiet" onClick={() => setPanel("delete")}>Удалить</button>
        </div>
      )}

      {(panel === "WON" || panel === "CASHOUT") && (
        <form className="bets-inline" onSubmit={confirmPayout(panel)} noValidate>
          <label className="field">
            {PAYOUT_FORM[panel].label}
            <input autoFocus inputMode="decimal" autoComplete="off" value={payout} onChange={(event) => setPayout(event.target.value)} />
          </label>
          <p className="bets-hint">{PAYOUT_FORM[panel].hint}</p>
          {error && <p className="bets-error" role="alert">Введите сумму, например 250 или 187,50.</p>}
          <div className="bets-actions">
            <button type="submit" disabled={pending}>{PAYOUT_FORM[panel].submit}</button>
            <button type="button" className="bets-quiet" onClick={() => setPanel(null)}>Отмена</button>
          </div>
        </form>
      )}

      {panel === "closing" && (
        <form className="bets-inline" onSubmit={saveClosing} noValidate>
          <label className="field">
            Последний коэффициент перед матчем
            <input autoFocus inputMode="decimal" autoComplete="off" value={closing} onChange={(event) => setClosing(event.target.value)} />
          </label>
          <p className="bets-hint">
            Тот же исход у того же букмекера перед самым началом. На прибыль и убыток это не влияет.
            {last !== null && " Чтобы убрать значение, очистите поле и сохраните."}
          </p>
          {error && <p className="bets-error" role="alert">Введите коэффициент больше 1, например 1,85.</p>}
          <div className="bets-actions">
            <button type="submit" disabled={pending}>Сохранить коэффициент</button>
            <button type="button" className="bets-quiet" onClick={() => setPanel(null)}>Отмена</button>
          </div>
        </form>
      )}

      {panel === "edit" && (
        <BetForm
          bet={bet}
          pending={pending}
          onSave={async (params) => {
            const saved = await onSave(params);
            if (saved) setPanel(null);
            return saved;
          }}
          onCancel={() => setPanel(null)}
        />
      )}

      {panel === "delete" && (
        <div className="bets-inline">
          <p>Удалить ставку «{name}» на {formatMoney(bet.stake)}? Восстановить её будет нельзя.</p>
          <div className="bets-actions">
            <button type="button" className="bets-lost" disabled={pending} onClick={() => void onSave({ action: "delete", id: bet.id })}>Удалить навсегда</button>
            <button type="button" className="bets-quiet" onClick={() => setPanel(null)}>Отмена</button>
          </div>
        </div>
      )}
    </li>
  );
}

const PAGE_SIZE = 30;

export function BetsHistory({ bets, pending, onSave }: { bets: readonly BetRecord[]; pending: boolean; onSave: Save }) {
  const [status, setStatus] = useState<BetStatus | "ALL">("ALL");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const shown = status === "ALL" ? bets : bets.filter((bet) => bet.status === status);

  return (
    <section className="bets-history" aria-labelledby="bets-history-heading">
      <h2 id="bets-history-heading">История</h2>
      <div className="bets-toggle" role="group" aria-label="Результат">
        {(["ALL", ...BET_STATUSES] as const).map((key) => (
          <button key={key} type="button" aria-pressed={status === key} onClick={() => setStatus(key)}>
            {key === "ALL" ? "Все" : STATUS_LABELS[key]}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="bets-placeholder">Таких ставок нет.</p>
      ) : (
        <ul>
          {shown.slice(0, limit).map((bet) => <BetSlip key={bet.id} bet={bet} pending={pending} onSave={onSave} />)}
        </ul>
      )}
      {shown.length > limit && (
        <button type="button" className="bets-quiet" onClick={() => setLimit(limit + PAGE_SIZE)}>Показать ещё</button>
      )}
    </section>
  );
}
