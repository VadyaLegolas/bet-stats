// Accounting of a flat one-unit strategy; no model code here.
import { blockBootstrap, BOOTSTRAP_RESAMPLES, BOOTSTRAP_SEED } from "../strength-experiment/metrics.ts";

export interface Bet { readonly block: string; readonly odds: number; readonly won: boolean; readonly clv: number | null }
export interface Summary { bets: number; wins: number; profit: number; roi: number | null; lower: number | null; upper: number | null; clv: number | null }

export function noVig(prices: readonly number[]): number[] {
  const total = prices.reduce((sum, price) => sum + 1 / price, 0);
  return prices.map((price) => 1 / price / total);
}

/** Expected return of the price taken, judged by the margin-free closing probability. */
export const closingLineValue = (odds: number, fairClosingProbability: number) => odds * fairClosingProbability - 1;

export function summarize(bets: readonly Bet[]): Summary {
  if (bets.length === 0) return { bets: 0, wins: 0, profit: 0, roi: null, lower: null, upper: null, clv: null };
  const returns = bets.map((bet) => ({ block: bet.block, value: bet.won ? bet.odds - 1 : -1 }));
  const profit = returns.reduce((sum, entry) => sum + entry.value, 0);
  const interval = blockBootstrap(returns, BOOTSTRAP_SEED, BOOTSTRAP_RESAMPLES);
  const closing = bets.flatMap((bet) => bet.clv === null ? [] : [bet.clv]);
  return {
    bets: bets.length, wins: bets.filter((bet) => bet.won).length,
    profit: Math.round(profit * 100) / 100, roi: profit / bets.length, lower: interval.lower, upper: interval.upper,
    clv: closing.length === 0 ? null : closing.reduce((sum, value) => sum + value, 0) / closing.length,
  };
}
