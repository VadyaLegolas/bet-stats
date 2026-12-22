"use client";

import { useRef, useState, type FormEvent } from "react";

import { BET_SELECTION_MAX, parseMoney, parseOdds, type BetRecord } from "@bet-stats/domain/bets";

import { useSiteTimeZone } from "../../../components/site-time-zone";
import { expectedPayout, formatMoney, todayIn } from "./bets-model";

type BetFormProps = Readonly<{
  /** Ставка, которую исправляют; без неё это новая запись. */
  bet?: BetRecord;
  pending: boolean;
  onSave: (params: Record<string, string>) => Promise<boolean>;
  onCancel?: () => void;
}>;

export function BetForm({ bet, pending, onSave, onCancel }: BetFormProps) {
  const timeZone = useSiteTimeZone();
  const [placedOn, setPlacedOn] = useState(() => bet?.placedOn ?? todayIn(timeZone));
  const [selection, setSelection] = useState(bet?.selection ?? "");
  const [odds, setOdds] = useState(bet ? bet.odds.replace(/0$/, "").replace(".", ",") : "");
  const [stake, setStake] = useState(bet ? bet.stake.replace(".", ",") : "");
  const [error, setError] = useState<string | null>(null);
  /** Один id на одну запись: повторная отправка после сбоя не создаст вторую ставку. */
  const newId = useRef<string | null>(null);

  const parsedOdds = parseOdds(odds);
  const parsedStake = parseMoney(stake);
  const payout = parsedOdds !== null && parsedStake !== null && Number(parsedStake) > 0 ? expectedPayout(parsedStake, parsedOdds) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (parsedStake === null || Number(parsedStake) <= 0) return setError("Введите сумму ставки, например 50 или 12,50.");
    if (parsedOdds === null) return setError("Введите коэффициент больше 1, например 1,85.");
    setError(null);
    // randomUUID нет на странице, открытой по http с другого устройства.
    newId.current ??= "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (digit) =>
      (Number(digit) ^ (crypto.getRandomValues(new Uint8Array(1))[0]! & (15 >> (Number(digit) / 4)))).toString(16));
    const saved = await onSave({
      action: bet ? "update" : "create",
      id: bet?.id ?? newId.current,
      placedOn, selection, odds: parsedOdds, stake: parsedStake,
    });
    if (saved && !bet) {
      newId.current = null;
      setSelection("");
      setOdds("");
      setStake("");
    }
  }

  return (
    <form className="bets-form" onSubmit={submit} noValidate>
      <label className="field">
        Сумма, zł
        <input className="bets-money-input" inputMode="decimal" autoComplete="off" value={stake} onChange={(event) => setStake(event.target.value)} />
      </label>
      <label className="field">
        Коэффициент
        <input className="bets-money-input" inputMode="decimal" autoComplete="off" value={odds} onChange={(event) => setOdds(event.target.value)} />
      </label>
      <label className="field bets-form-wide">
        На что (необязательно)
        <input maxLength={BET_SELECTION_MAX} value={selection} onChange={(event) => setSelection(event.target.value)} />
      </label>
      <label className="field bets-form-wide">
        Дата
        <input type="date" required value={placedOn} onChange={(event) => setPlacedOn(event.target.value)} />
      </label>
      <p className="bets-form-wide bets-payout">
        Выплата при выигрыше: <strong>{payout === null ? "—" : formatMoney(payout)}</strong>
      </p>
      {error && <p className="bets-form-wide bets-error" role="alert">{error}</p>}
      <div className="bets-form-wide bets-actions">
        <button type="submit" disabled={pending || placedOn === ""}>{bet ? "Сохранить изменения" : "Записать ставку"}</button>
        {onCancel && <button type="button" className="bets-quiet" onClick={onCancel}>Отмена</button>}
      </div>
    </form>
  );
}
