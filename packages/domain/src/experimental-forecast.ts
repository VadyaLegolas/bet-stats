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
