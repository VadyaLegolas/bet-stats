import { normalizeOddsBook } from "./normalize.js";
import type { OddsBookInput, OddsSelection } from "./contract.js";

/** What the market says, read off the odds the user has entered: the price without the bookmaker's margin. */
export interface MarketPrice { readonly sourceLabel: string; readonly enteredAt: string }
export interface MarketEstimate {
  readonly oneXTwo: (MarketPrice & { readonly home: number; readonly draw: number; readonly away: number }) | null;
  readonly over25: (MarketPrice & { readonly probability: number }) | null;
  readonly bothTeamsScore: (MarketPrice & { readonly probability: number }) | null;
}

export interface EnteredBook {
  readonly market: string; readonly sourceLabel: string; readonly submittedAt: string;
  readonly selections: readonly { readonly selection: string; readonly decimalOdds: string }[];
}

/** The newest complete book of each market; null where nothing usable was entered. */
export function marketEstimate(books: readonly EnteredBook[]): MarketEstimate {
  const newest = [...books].sort((left, right) => Date.parse(right.submittedAt) - Date.parse(left.submittedAt));
  const read = (market: OddsBookInput["market"]) => {
    for (const book of newest) {
      if (book.market !== market) continue;
      try {
        const normalized = normalizeOddsBook({
          fixtureId: "market", oddsSnapshotId: "market", market, sourceLabel: book.sourceLabel, capturedAt: book.submittedAt,
          selections: book.selections.map(({ selection, decimalOdds }) => ({ selection: selection as OddsSelection, decimalOdds })),
        });
        const fair = new Map(normalized.selections.map((entry) => [entry.selection as string, Number(entry.noVigProbability)]));
        return { price: { sourceLabel: book.sourceLabel, enteredAt: book.submittedAt }, of: (selection: string) => fair.get(selection) };
      } catch {
        // A book that does not parse says nothing; an older one may still.
      }
    }
    return null;
  };
  const outcome = read("ONE_X_TWO");
  const total = read("OVER_UNDER_2_5");
  const both = read("BTTS");
  const home = outcome?.of("HOME"), draw = outcome?.of("DRAW"), away = outcome?.of("AWAY");
  const over = total?.of("OVER_2_5"), yes = both?.of("YES");
  return {
    oneXTwo: outcome && home !== undefined && draw !== undefined && away !== undefined ? { ...outcome.price, home, draw, away } : null,
    over25: total && over !== undefined ? { ...total.price, probability: over } : null,
    bothTeamsScore: both && yes !== undefined ? { ...both.price, probability: yes } : null,
  };
}
