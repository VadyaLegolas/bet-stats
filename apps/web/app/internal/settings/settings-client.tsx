"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import type { SettingKey, SettingsResponse, SettingView } from "@bet-stats/domain/settings";

import { THEME_CHOICES, applyThemeChoice, readThemeChoice, subscribeTheme, type ThemeChoice } from "../../../components/theme";
import {
  DRILL_CHOICES, INTERVAL_CHOICES, MODEL_CHOICES, RETENTION_CHOICES, ZONE_CHOICES,
  loadSettings, saveSetting, settingOf, sourceText, withCurrent, type Choice,
} from "./settings-model";

type Save = (key: SettingKey, value: string | null) => void;
type FieldProps = Readonly<{ setting: SettingView; pending: boolean; onSave: Save }>;

/** Откуда взято значение, и возврат к исходному, если его меняли здесь. */
function Origin({ setting, pending, onSave, name }: FieldProps & { readonly name: string }) {
  return (
    <p className="settings-origin">
      {sourceText(setting)}
      {setting.source === "SITE" && (
        <button type="button" disabled={pending} aria-label={`Вернуть исходное значение: ${name}`} onClick={() => onSave(setting.key, null)}>Вернуть исходное</button>
      )}
    </p>
  );
}

function SelectRow({ label, hint, choices, setting, pending, onSave }: FieldProps & { readonly label: string; readonly hint: ReactNode; readonly choices: readonly Choice[] }) {
  const id = `setting-${setting.key.toLowerCase()}`;
  return (
    <div className="settings-row">
      <div>
        <label htmlFor={id}>{label}</label>
        <p id={`${id}-hint`} className="settings-hint">{hint}</p>
      </div>
      <div className="settings-control">
        <select id={id} aria-describedby={`${id}-hint`} value={setting.value} disabled={pending} onChange={(event) => onSave(setting.key, event.target.value)}>
          {choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
        </select>
        <Origin setting={setting} pending={pending} onSave={onSave} name={label} />
      </div>
    </div>
  );
}

function ModelPicker({ setting, pending, onSave }: FieldProps) {
  return (
    <fieldset className="settings-models" disabled={pending}>
      <legend>Модель прогнозов</legend>
      <p className="settings-hint">Действует со следующего прогноза. Уже выпущенные прогнозы не меняются.</p>
      {MODEL_CHOICES.map((choice) => (
        <label key={choice.value} className="settings-model">
          <input type="radio" name="forecast-model" value={choice.value} checked={setting.value === choice.value} onChange={() => onSave(setting.key, choice.value)} />
          <span><strong>{choice.label}</strong><span className="settings-hint">{choice.note}</span></span>
          <span className="settings-accuracy">{choice.accuracy}</span>
        </label>
      ))}
      <p className="settings-hint">Проверка на 1751 матче сезона 2025/26: чем меньше ошибка, тем точнее. У букмекера 0,582.</p>
      <Origin setting={setting} pending={pending} onSave={onSave} name="Модель прогнозов" />
    </fieldset>
  );
}

function ThemeRow() {
  const [choice, setChoice] = useState<ThemeChoice | null>(null);
  useEffect(() => {
    const read = () => setChoice(readThemeChoice());
    read();
    return subscribeTheme(read);
  }, []);
  return (
    <div className="settings-row">
      <div>
        <p id="setting-theme" className="settings-name">Тема</p>
        <p className="settings-hint">Запоминается только в этом браузере.</p>
      </div>
      <div className="settings-segments" role="group" aria-labelledby="setting-theme">
        {THEME_CHOICES.map((entry) => (
          <button key={entry.value} type="button" aria-pressed={choice === entry.value} onClick={() => applyThemeChoice(entry.value)}>{entry.label}</button>
        ))}
      </div>
    </div>
  );
}

const KEY_ROWS = [
  ["footballData", "football-data.org", "расписание и результаты"],
  ["apiFootball", "API-Football", "дополнительные данные, необязательно"],
  ["openRouter", "OpenRouter", "ИИ-разбор"],
  ["propLine", "PropLine", "коэффициенты STS в сканере, необязательно"],
  ["telegram", "Telegram-бот", "сообщения и команды"],
] as const;

export function SettingsClient() {
  /** undefined: ещё читаем; null: прочитать не удалось. */
  const [data, setData] = useState<SettingsResponse | null | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<Readonly<{ ok: boolean; text: string }> | null>(null);
  const router = useRouter();

  const reload = () => void loadSettings().then(setData);
  useEffect(reload, []);

  const save: Save = (key, value) => {
    setPending(true);
    void saveSetting(key, value).then((outcome) => {
      setPending(false);
      setMessage(outcome.ok ? { ok: true, text: "Сохранено. Начнёт действовать в течение минуты." } : { ok: false, text: outcome.message });
      if (!outcome.ok) return;
      setData(outcome.data);
      // Пояс приходит с сервера вместе с шапкой сайта.
      if (key === "DISPLAY_TIME_ZONE") router.refresh();
    });
  };

  if (!data) {
    return (
      <div className="settings">
        <h1>Настройки</h1>
        {data === undefined ? <p role="status">Загружаю настройки…</p> : (
          <div className="state-notice tone-warning" role="alert">
            <p>Настройки сейчас недоступны. Проверьте, что запущены API и база, и что страница открыта через вход оператора.</p>
            <button type="button" className="btn-secondary" onClick={reload}>Повторить</button>
          </div>
        )}
      </div>
    );
  }

  const field = (key: SettingKey): FieldProps => ({ setting: settingOf(data, key), pending, onSave: save });
  const strength = field("STRENGTH_FORECASTS_ENABLED");
  const interval = field("STRENGTH_FORECASTS_INTERVAL_HOURS");
  const zone = field("DISPLAY_TIME_ZONE");
  const retention = field("BACKUP_RETENTION_COUNT");
  const drill = field("BACKUP_DRILL_INTERVAL_HOURS");

  return (
    <div className="settings">
      <h1>Настройки</h1>
      <p className="page-deck">Изменения сохраняются сразу, перезапуск не нужен.</p>
      <div className="settings-message" role="status">
        {message && <p className={`state-notice ${message.ok ? "tone-positive" : "tone-warning"}`}>{message.text}</p>}
      </div>

      <section aria-labelledby="settings-forecasts">
        <h2 id="settings-forecasts">Прогнозы</h2>
        <ModelPicker {...field("FORECAST_MODEL_VERSION")} />
        <SelectRow {...strength} label="Экспериментальная модель" choices={[{ value: "true", label: "Включена" }, { value: "false", label: "Выключена" }]}
          hint={data.strengthHistoryReady ? "Показывается рядом с основной. Проверку на точность она не прошла." : <>Сначала один раз скачайте прошлые сезоны командой <code>pnpm model:strength fetch</code>, иначе расчёта не будет.</>} />
        {strength.setting.value === "true" && (
          <SelectRow {...interval} label="Пересчёт экспериментальной модели" hint="Чем чаще, тем быстрее учитываются новые результаты." choices={withCurrent(INTERVAL_CHOICES, interval.setting.value, `Раз в ${interval.setting.value} ч`)} />
        )}
      </section>

      <section aria-labelledby="settings-display">
        <h2 id="settings-display">Отображение</h2>
        <SelectRow {...zone} label="Часовой пояс" hint="Время матчей на сайте и в Telegram-боте." choices={withCurrent(ZONE_CHOICES, zone.setting.value)} />
        <ThemeRow />
      </section>

      <section aria-labelledby="settings-backups">
        <h2 id="settings-backups">Резервные копии</h2>
        {data.backupsConfigured ? (
          <>
            <SelectRow {...retention} label="Сколько копий хранить" hint="Копия делается раз в сутки. Если уменьшить число, лишние старые копии удалятся при следующем копировании." choices={withCurrent(RETENTION_CHOICES, retention.setting.value)} />
            <SelectRow {...drill} label="Проверка восстановления" hint="Копия разворачивается во временной базе, чтобы убедиться, что она рабочая." choices={withCurrent(DRILL_CHOICES, drill.setting.value, `Раз в ${drill.setting.value} ч`)} />
          </>
        ) : <p className="settings-hint">Копии выключены. Папку для них задают в <code>.env</code>: <code>BACKUP_ENABLED</code> и <code>BACKUP_DIR</code>.</p>}
      </section>

      <section aria-labelledby="settings-keys">
        <h2 id="settings-keys">Ключи и доступы</h2>
        <p className="settings-hint">Ключи хранятся только в файле <code>.env</code>. Здесь видно, задан ли ключ, но не проверяется, работает ли он.</p>
        <dl className="settings-keys">
          {KEY_ROWS.map(([key, name, purpose]) => (
            <div key={key}>
              <dt>{name}<span className="settings-hint">{purpose}</span></dt>
              <dd className={`state-chip ${data.keys[key] ? "tone-positive" : "tone-neutral"}`}>{data.keys[key] ? "Задан" : "Не задан"}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
