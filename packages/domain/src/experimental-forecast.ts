/** What the experimental forecast section may show. Numbers exist only in the `AVAILABLE` state. */
export type ExperimentalForecastView =
  | {
      state: "AVAILABLE";
      generatedAt: string;
      codeCommit: string;
      stale: boolean;
      leagueMissingResults: number;
      oneXTwo: { home: number; draw: number; away: number };
      over25: number;
      bothTeamsScore: number;
    }
  | { state: "NOT_COVERED" | "OUTDATED" | "UNAVAILABLE" | "STARTED" };

export interface ExperimentalListItem {
  fixtureId: string;
  leagueMissingResults: number;
  oneXTwo: { home: number; draw: number; away: number };
}

/** The match list shows 1X2 only. */
export type ExperimentalListView =
  | { state: "AVAILABLE"; generatedAt: string; stale: boolean; items: readonly ExperimentalListItem[] }
  | { state: "OUTDATED" | "UNAVAILABLE" };
