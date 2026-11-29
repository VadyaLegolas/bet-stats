"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { JournalAction, JournalCommand, JournalResponse } from "@bet-stats/domain";

import type { JournalStakeChoice } from "./journal-entry-form";
import { journalMutationMessage, type JournalMutationMessage } from "./journal-labels";
import { correctionTriggerId, type JournalCorrectionDraft, type JournalCorrectionKind, type JournalCorrectionState } from "./journal-trades";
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

/**
 * Остаётся ли открытая панель исправления после повторного чтения. Решают только поля ответа: `correctable`, а для отмены
 * ещё и `releasable` (запись, аннулированную по расписанию, можно только отменить). Без новых данных (чтение не удалось)
 * на странице прежняя запись, и панель не закрывается.
 */
export function isCorrectable(data: JournalResponse | null, tradeId: string, action: JournalAction): boolean {
  return data === null || data.chains.some((chain) => chain.rows.some((row) =>
    row.tradeId === tradeId && (row.correctable || (action === "CANCEL" && row.releasable))));
}

const browserFetch: typeof fetch = (input, init) => fetch(input, init);

/** После конфликта или отказа правила данные на странице устарели: они читаются заново. */
const reloadsAfterRefusal = (outcome: JournalSubmitOutcome): boolean => outcome.kind === "response" && (outcome.status === 409 || outcome.status === 422);

/** Куда перевести фокус; новый объект на каждый запрос, чтобы эффект сработал снова. */
type FocusRequest =
  | Readonly<{ target: "receipt" | "result" | "panel" | "correction-result" }>
  | Readonly<{ target: "trigger"; id: string }>;

export function JournalClient() {
  const [view, setView] = useState<JournalViewState>({ kind: "loading" });
  const [refreshing, setRefreshing] = useState(false);
  const [addressInvalid, setAddressInvalid] = useState(false);
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | null>(null);
  const [choice, setChoice] = useState<JournalStakeChoice | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<JournalMutationMessage | null>(null);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [draft, setDraft] = useState<JournalCorrectionDraft | null>(null);
  const [correctionResult, setCorrectionResult] = useState<JournalCorrectionState["result"]>(null);

  const address = useRef<JournalAddress>({ receiptId: null, invalid: false });
  /** Предвыбор по адресу делается один раз, после первого удачного чтения. */
  const addressApplied = useRef(false);
  /** Только ответ на последнее чтение меняет страницу. */
  const latestRead = useRef(0);
  const submitting = useRef(false);
  const sectionRef = useRef<HTMLElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  const panelHeadingRef = useRef<HTMLHeadingElement>(null);
  const correctionResultRef = useRef<HTMLParagraphElement>(null);

  /** Читает журнал и возвращает прочитанное; null, если чтение не удалось или его обогнало более новое. */
  const load = useCallback(async (): Promise<JournalResponse | null> => {
    const read = ++latestRead.current;
    const data = await fetchJournal(browserFetch, address.current.receiptId);
    if (read !== latestRead.current) return null;
    setRefreshing(false);
    setView((previous) => nextJournalView(previous, data));
    if (data === null || addressApplied.current) return data;
    addressApplied.current = true;
    const { receiptId, invalid } = address.current;
    setAddressInvalid(invalid);
    // Предвыбор ничего не отправляет: запись требует действия оператора (T-16-22).
    if (receiptId !== null && data.availableReceipts.some((entry) => entry.receiptId === receiptId)) {
      setSelectedReceiptId(receiptId);
      setFocusRequest({ target: "receipt" });
    }
    return data;
  }, []);

  useEffect(() => {
    address.current = readJournalAddress(window.location.search);
    // Первое чтение при монтировании: состояние меняется только после ответа.
    void load();
  }, [load]);

  useEffect(() => {
    if (focusRequest === null) return;
    switch (focusRequest.target) {
      case "result":
        resultRef.current?.focus();
        return;
      case "panel":
        panelHeadingRef.current?.focus();
        return;
      case "correction-result":
        correctionResultRef.current?.focus();
        return;
      case "trigger":
        document.getElementById(focusRequest.id)?.focus();
        return;
      case "receipt":
        sectionRef.current?.scrollIntoView({ block: "start" });
        selectRef.current?.focus({ preventScroll: true });
    }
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

  /**
   * Новая сделка, смена режима и отмена идут одним путём, по одной записи за раз. После успеха, конфликта и отказа правила
   * данные читаются заново, и до конца чтения все кнопки мутаций остаются отключёнными.
   */
  const write = async (
    command: JournalCommand,
    show: (message: JournalMutationMessage) => void,
    after: (success: boolean, data: JournalResponse | null) => void,
  ) => {
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setResult(null);
    setCorrectionResult(null);
    const outcome = await submitJournalTrade(browserFetch, command);
    const message = journalMutationMessage(command, outcome);
    show(message);
    let data: JournalResponse | null = null;
    if (message.tone === "success" || reloadsAfterRefusal(outcome)) {
      setRefreshing(true);
      data = await load();
    }
    after(message.tone === "success", data);
    submitting.current = false;
    setPending(false);
  };

  const submit = (command: JournalCommand) => {
    if (submitting.current) return;
    // Отправленный режим закрепляется: после обновления кнопка не переключится сама на другой режим той же квитанции.
    setChoice({ stakeMode: command.stakeMode, kellyFraction: command.kellyFraction });
    void write(command, setResult, (success) => {
      if (success) setFocusRequest({ target: "result" });
    });
  };

  const submitCorrection = (chainId: string, command: JournalCommand) => {
    void write(command, (message) => setCorrectionResult({ chainId, message }), (success, data) => {
      // Панель закрывается после успеха и тогда, когда новые данные больше не позволяют исправить эту запись.
      if (!success && isCorrectable(data, command.supersedesPaperTradeId ?? "", command.action)) return;
      setDraft(null);
      setFocusRequest({ target: "correction-result" });
    });
  };

  const openCorrection = (tradeId: string, kind: JournalCorrectionKind) => {
    setDraft({ tradeId, kind, reason: null, mode: null, problem: null });
    setCorrectionResult(null);
    setFocusRequest({ target: "panel" });
  };

  /** Закрытие без отправки возвращает фокус на кнопку, которой панель открыли. */
  const closeCorrection = () => {
    if (draft !== null) setFocusRequest({ target: "trigger", id: correctionTriggerId(draft.tradeId, draft.kind) });
    setDraft(null);
  };

  return (
    <JournalView
      view={view}
      refreshing={refreshing}
      onRefresh={refresh}
      entry={{
        selectedReceiptId, choice, addressInvalid, pending, result,
        onSelect: select, onChoose: choose, onSubmit: submit,
        sectionRef, selectRef, resultRef,
      }}
      correction={{
        draft, pending, result: correctionResult,
        onOpen: openCorrection, onClose: closeCorrection, onSubmit: submitCorrection,
        onChange: (patch) => setDraft((previous) => (previous === null ? null : { ...previous, ...patch })),
        headingRef: panelHeadingRef, resultRef: correctionResultRef,
      }}
    />
  );
}
