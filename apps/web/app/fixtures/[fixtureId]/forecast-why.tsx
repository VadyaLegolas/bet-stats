const FACTORS = [
  ["goalRates", "Забитые и пропущенные голы"], ["elo", "Сила команд (Elo)"], ["form", "Форма"],
  ["venue", "Дома и в гостях"], ["rest", "Отдых"], ["h2h", "Личные встречи"],
] as const;

type Side = Readonly<{ multiplier: number; components: Readonly<Record<string, Readonly<{ applied: number }> | undefined>> }>;
type Why = Readonly<{ expectedGoals: Readonly<{ home: number; away: number }>; adjustments: Readonly<{ home: Side; away: Side }> }>;

function readWhy(receipt: unknown): Why | null {
  const value = receipt as Partial<Why> | null | undefined;
  const complete = value?.expectedGoals && value.adjustments?.home?.components && value.adjustments.away?.components;
  return complete ? (value as Why) : null;
}

const signed = (value: number) => `${value > 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;

/** Contributions stored in the frozen forecast receipt; nothing is recomputed here. */
export function ForecastWhy({ receipt }: { receipt: unknown }) {
  const why = readWhy(receipt);
  if (why === null) return null;
  const { home, away } = why.adjustments;
  return <details className="well" open>
    <summary>Почему такой прогноз</summary>
    <p>Модель начинает со средних голов хозяев и гостей и меняет их по факторам. Плюс увеличивает ожидаемые голы команды, минус уменьшает.</p>
    <div className="scroll-x" role="region" aria-label="Почему такой прогноз — таблица факторов" tabIndex={0}>
      <table className="market-table">
        <thead><tr><th scope="col">Фактор</th><th scope="col">Хозяева</th><th scope="col">Гости</th></tr></thead>
        <tbody>{FACTORS.map(([key, label]) => <tr key={key}><th scope="row">{label}</th><td>{signed(home.components[key]?.applied ?? 0)}</td><td>{signed(away.components[key]?.applied ?? 0)}</td></tr>)}</tbody>
        <tfoot>
          <tr><th scope="row">Итоговая поправка</th><td>{signed(home.multiplier - 1)}</td><td>{signed(away.multiplier - 1)}</td></tr>
          <tr><th scope="row">Ожидаемые голы</th><td>{why.expectedGoals.home.toFixed(2)}</td><td>{why.expectedGoals.away.toFixed(2)}</td></tr>
        </tfoot>
      </table>
    </div>
  </details>;
}
