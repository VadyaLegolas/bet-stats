"use client";

import { useEffect, useState } from "react";

import type { JournalTradesSnapshot } from "@bet-stats/domain";

import { oddsMarketLabel, selectionLabelFor } from "../../../components/enum-labels";
import { RiskDisclosure } from "../../../components/risk-disclosure";

type JournalViewState =
  | { readonly kind: "loading" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "ready"; readonly snapshot: JournalTradesSnapshot };

/** Данные читаются только из браузера через операторский прокси. Любой неожиданный ответ означает «недоступно», а не пустой журнал. */
async function loadJournal(): Promise<JournalViewState> {
  try {
    const response = await fetch("/internal-api/journal", { cache: "no-store" });
    if (!response.ok) return { kind: "unavailable" };
    const snapshot = (await response.json()) as JournalTradesSnapshot;
    return Array.isArray(snapshot?.chains) ? { kind: "ready", snapshot } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

export function JournalClient() {
  const [view, setView] = useState<JournalViewState>({ kind: "loading" });

  useEffect(() => {
    let active = true;
    void loadJournal().then((next) => {
      if (active) setView(next);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="page-stack">
      <header>
        <h1>Журнал симуляции</h1>
        <p>Симуляция: реальные ставки не делаются и деньги не участвуют.</p>
      </header>
      <RiskDisclosure />
      {view.kind === "loading" && <p role="status">Загрузка журнала…</p>}
      {view.kind === "unavailable" && (
        <p role="alert">Журнал сейчас недоступен</p>
      )}
      {view.kind === "ready" && view.snapshot.chains.length === 0 && <p>В журнале пока нет записей.</p>}
      {view.kind === "ready" && view.snapshot.chains.length > 0 && (
        <ol>
          {view.snapshot.chains.map((chain) => (
            <li key={chain.chainId} className="panel panel--wrap">
              <h2>{chain.homeTeam} — {chain.awayTeam}</h2>
              <p>{oddsMarketLabel(chain.market)} · {selectionLabelFor(chain.market, chain.selection)}</p>
              <ul>
                {chain.rows.map((row) => (
                  <li key={row.tradeId}>{row.stakeUnits === null ? "Запись об отмене" : `Ставка, юн.: ${row.stakeUnits}`}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
