"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { JournalCommand, JournalResponse } from "@bet-stats/domain";

import type { JournalStakeChoice } from "./journal-entry-form";
import { journalMutationMessage, type JournalMutationMessage } from "./journal-labels";
import { parseJournalResponse, readJournalAddress, submitJournalTrade, type JournalAddress, type JournalSubmitOutcome } from "./journal-types";
import { JournalView, type JournalViewState } from "./journal-view";

/** Данные читаются только из браузера через операторский прокси. Любой неожиданный ответ означает «недоступно», а не пустой журнал. */
export async function fetchJournal(fetchImpl: typeof fetch, receiptId: string | null): Promise<JournalResponse | null> {
  try {
    const search = receiptId === null ? "" : `?${new URLSearchParams({ receipt: receiptId })}`;
    const response = await fetchImpl(`/internal-api/journal${search}`, { cache: "no-store" });
    return response.ok ? parseJournalResponse(await response.json()) : null;
  } catch {
    return null;
  }
}

/** Новое чтение заменяет данные; после сбоя прежние данные остаются с пометкой об устаревании. */
export function nextJournalView(previous: JournalViewState, data: JournalResponse | null): JournalViewState {
  if (data !== null) return { kind: "ready", data, stale: false };
  return previous.kind === "ready" ? { ...previous, stale: true } : { kind: "unavailable" };
}

const browserFetch: typeof fetch = (input, init) => fetch(input, init);

/** После конфликта или отказа правила данные на странице устарели: они читаются заново. */
const reloadsAfterRefusal = (outcome: JournalSubmitOutcome): boolean => outcome.kind === "response" && (outcome.status === 409 || outcome.status === 422);

/** Куда перевести фокус; новый объект на каждый запрос, чтобы эффект сработал снова. */
type FocusRequest = Readonly<{ target: "receipt" | "result" }>;

export function JournalClient() {
  const [view, setView] = useState<JournalViewState>({ kind: "loading" });
  const [refreshing, setRefreshing] = useState(false);
  const [addressInvalid, setAddressInvalid] = useState(false);
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | null>(null);
  const [choice, setChoice] = useState<JournalStakeChoice | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<JournalMutationMessage | null>(null);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);

  const address = useRef<JournalAddress>({ receiptId: null, invalid: false });
  /** Предвыбор по адресу делается один раз, после первого удачного чтения. */
  const addressApplied = useRef(false);
  /** Только ответ на последнее чтение меняет страницу. */
  const latestRead = useRef(0);
  const submitting = useRef(false);
  const sectionRef = useRef<HTMLElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);

  const load = useCallback(async () => {
    const read = ++latestRead.current;
    const data = await fetchJournal(browserFetch, address.current.receiptId);
    if (read !== latestRead.current) return;
    setRefreshing(false);
    setView((previous) => nextJournalView(previous, data));
    if (data === null || addressApplied.current) return;
    addressApplied.current = true;
    const { receiptId, invalid } = address.current;
    setAddressInvalid(invalid);
    // Предвыбор ничего не отправляет: запись требует действия оператора (T-16-22).
    if (receiptId !== null && data.availableReceipts.some((entry) => entry.receiptId === receiptId)) {
      setSelectedReceiptId(receiptId);
      setFocusRequest({ target: "receipt" });
    }
  }, []);

  useEffect(() => {
    address.current = readJournalAddress(window.location.search);
    // Первое чтение при монтировании: состояние меняется только после ответа.
    void load();
  }, [load]);

  useEffect(() => {
    if (focusRequest === null) return;
    if (focusRequest.target === "result") {
      resultRef.current?.focus();
      return;
    }
    sectionRef.current?.scrollIntoView({ block: "start" });
    selectRef.current?.focus({ preventScroll: true });
  }, [focusRequest]);

  const refresh = () => {
    setRefreshing(true);
    setView((previous) => (previous.kind === "unavailable" ? { kind: "loading" } : previous));
    void load();
  };

  const select = (receiptId: string) => {
    setSelectedReceiptId(receiptId === "" ? null : receiptId);
    setChoice(null);
    setResult(null);
  };

  const choose = (next: JournalStakeChoice) => {
    setChoice(next);
    setResult(null);
  };

  const submit = async (command: JournalCommand) => {
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setResult(null);
    // Отправленный режим закрепляется: после обновления кнопка не переключится сама на другой режим той же квитанции.
    setChoice({ stakeMode: command.stakeMode, kellyFraction: command.kellyFraction });
    const outcome = await submitJournalTrade(browserFetch, command);
    const message = journalMutationMessage(command, outcome);
    setResult(message);
    if (message.tone === "success" || reloadsAfterRefusal(outcome)) {
      setRefreshing(true);
      // Кнопка остаётся отключённой, пока предпросмотр и занятые режимы не прочитаны заново.
      await load();
    }
    if (message.tone === "success") setFocusRequest({ target: "result" });
    submitting.current = false;
    setPending(false);
  };

  return (
    <JournalView
      view={view}
      refreshing={refreshing}
      onRefresh={refresh}
      entry={{
        selectedReceiptId, choice, addressInvalid, pending, result,
        onSelect: select, onChoose: choose, onSubmit: (command) => void submit(command),
        sectionRef, selectRef, resultRef,
      }}
    />
  );
}
