import { FORECAST_CONFIG } from "../forecast/config.js";
import type { StrengthFit, TeamStrength } from "./fit.js";

/** Expected goals of a pairing, held within the same bounds as product forecasts. */
export function predictGoals(fit: StrengthFit, home: string, away: string, fallback: TeamStrength): { home: number; away: number } {
  const [minimum, maximum] = FORECAST_CONFIG.lambdaBounds;
  const bounded = (value: number) => Math.min(maximum, Math.max(minimum, value));
  const homeTeam = fit.teams[home] ?? fallback;
  const awayTeam = fit.teams[away] ?? fallback;
  return {
    home: bounded(Math.exp(fit.mu + fit.homeAdvantage + homeTeam.attack - awayTeam.defence)),
    away: bounded(Math.exp(fit.mu + awayTeam.attack - homeTeam.defence)),
  };
}
