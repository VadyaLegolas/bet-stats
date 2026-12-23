"use client";

import { useState } from "react";

import { SUSPICIOUS_EDGE_TEXT } from "../../components/suspicious-edge";
import { useSiteTimeZone } from "../../components/site-time-zone";
import { formatKickoffWarsaw } from "../../components/time-format";
import { QUICK_MARKETS, STS_SOURCE, fillRow, loadSts, readRow, saveRow, type RowFields } from "./quick-odds-model";

export type QuickMatch = Readonly<{ id: string; home: string; away: string; competition: string; kickoff: string }>;
type Status = Readonly<{ tone: "info" | "warning"; text: string }>;

export function QuickOddsForm({ matches }: { matches: readonly QuickMatch[] }) {
  const timeZone = useSiteTimeZone();
  const [sourceLabel, setSourceLabel] = useState("");
  const [rows, setRows] = useState<Readonly<Record<string, RowFields>>>({});
  const [statuses, setStatuses] = useState<Readonly<Record<string, Status>>>({});
  const [summary, setSummary] = useState("");
  const [pending, setPending] = useState<"save" | "load" | null>(null);
  const [loaded, setLoaded] = useState<Readonly<Record<string, RowFields>>>({});
  const [loadNote, setLoadNote] = useState("");

  async function load() {
    const source = sourceLabel.trim();
    if (source && source.toUpperCase() !== STS_SOURCE) return setLoadNote(`В поле источника указан «${source}». Очистите его, чтобы загрузить коэффициенты STS.`);
    setPending("load");
    setLoadNote("");
    const answer = await loadSts((input, init) => fetch(input, init));
    setPending(null);
    if ("error" in answer) return setLoadNote(answer.error);
    const nextRows = { ...rows };
    const nextLoaded = { ...loaded };
    const nextStatuses: Record<string, Status> = {};
    let filledMatches = 0;
    for (const match of matches) {
      const item = answer.items.find((entry) => entry.fixtureId === match.id);
      if (item?.status !== "FOUND") {
        nextStatuses[match.id] = { tone: "warning", text: item?.status === "FAILED" ? "Не удалось загрузить коэффициенты этой лиги." : "У STS не нашлось свежих коэффициентов на этот матч." };
      }
      const row = fillRow(rows[match.id] ?? {}, loaded[match.id] ?? {}, item?.odds ?? {});
      nextRows[match.id] = row.fields;
      nextLoaded[match.id] = row.loaded;
      if (row.filled > 0) filledMatches += 1;
      if (item?.status === "FOUND") {
        const missing = QUICK_MARKETS.length - row.filled - row.kept;
        const notes = [row.kept > 0 ? "Введённые вами коэффициенты не изменены." : "", missing > 0 ? "Не для всех рынков есть свежая цена STS." : ""].filter(Boolean);
        if (notes.length > 0) nextStatuses[match.id] = { tone: "info", text: notes.join(" ") };
      }
    }
    setRows(nextRows);
    setLoaded(nextLoaded);
    setStatuses(nextStatuses);
    if (filledMatches > 0) setSourceLabel(STS_SOURCE);
    setLoadNote(`Заполнено матчей: ${filledMatches} из ${matches.length}.${filledMatches > 0 ? " Проверьте цены и нажмите «Сохранить всё»." : ""}`);
  }

  async function save() {
    if (!sourceLabel.trim()) return setSummary("Укажите букмекера или источник.");
    const filled = matches.map((match) => ({ match, ...readRow(rows[match.id] ?? {}) })).filter((row) => row.error !== null || row.books.length > 0);
    if (filled.length === 0) return setSummary("Заполните коэффициенты хотя бы для одного матча.");
    setPending("save");
    let saved = 0;
    for (const { match, books, error } of filled) {
      const report = (status: Status) => setStatuses((current) => ({ ...current, [match.id]: status }));
      if (error !== null) { report({ tone: "warning", text: error }); continue; }
      const result = await saveRow((input, init) => fetch(input, init), match.id, sourceLabel, books);
      if (!result.ok) { report({ tone: "warning", text: `Не сохранено (код ${result.code}).` }); continue; }
      saved += 1;
      setRows((current) => ({ ...current, [match.id]: {} }));
      report(result.suspicious
        ? { tone: "warning", text: `Сохранено. Кандидатов value: ${result.candidates}. ${SUSPICIOUS_EDGE_TEXT}` }
        : { tone: "info", text: `Сохранено. Кандидатов value: ${result.candidates}.` });
    }
    setSummary(`Сохранено матчей: ${saved} из ${filled.length}.`);
    setPending(null);
  }

  return (
    <div className="page-stack">
      <p className="field">
        <label htmlFor="quick-source">Букмекер или источник</label><br />
        <input id="quick-source" value={sourceLabel} onChange={(event) => setSourceLabel(event.target.value)} autoComplete="off" />
      </p>
      <p className="cluster">
        <button type="button" className="btn-secondary" onClick={() => void load()} disabled={pending !== null}>{pending === "load" ? "Загружаю…" : "Загрузить коэффициенты STS"}</button>
        <span className="market-sub">Заполнит пустые поля, ничего не сохраняя.</span>
      </p>
      {loadNote ? <p role="status">{loadNote}</p> : null}
      {matches.map((match) => {
        const status = statuses[match.id];
        return (
          <fieldset key={match.id} disabled={pending !== null}>
            <legend>{match.home} — {match.away}</legend>
            <p className="market-sub">{match.competition} · {formatKickoffWarsaw(match.kickoff, timeZone)}</p>
            {QUICK_MARKETS.map(({ market, label, fields }) => (
              <p key={market} className="cluster">
                <span className="market-sub">{label}</span>
                {fields.map(([selection, name]) => (
                  <label key={selection}>{name}{" "}
                    <input inputMode="decimal" size={5} autoComplete="off" value={rows[match.id]?.[selection] ?? ""}
                      onChange={(event) => setRows((current) => ({ ...current, [match.id]: { ...current[match.id], [selection]: event.target.value } }))} />
                  </label>
                ))}
              </p>
            ))}
            {status ? <p role="status" className={`state-notice tone-${status.tone}`}>{status.text}</p> : null}
          </fieldset>
        );
      })}
      <p className="cluster">
        <button type="button" onClick={() => void save()} disabled={pending !== null}>{pending === "save" ? "Сохраняю…" : "Сохранить всё"}</button>
        <a className="link-touch" href="/scanner">Обновить список сканера</a>
      </p>
      {summary ? <p role="status">{summary}</p> : null}
    </div>
  );
}
