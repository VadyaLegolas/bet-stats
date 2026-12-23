---
status: complete
---

# STS odds button in the scanner's quick entry form

- `POST /internal/sts-odds` (operator credential + eligibility) reads STS prices from PropLine for the scheduled matches of the next 7 days. One request per league, 60 s cache, 500 requests a day through `ProviderRequestReservation`. Nothing is stored.
- A match needs both team names and a kickoff within 2 hours; ambiguous matches and prices older than an hour stay empty.
- The form fills whole empty markets, never replaces typed values and never saves by itself.
- OddsPapi was rejected: STS is not in its free plan (`403 RESTRICTED_ACCESS`).
- Checked on 2026-12-23: 53 PropLine prices equal to sts.pl; all 117 events of six competitions read in full, every team name resolved to one of ours.
- Needs `PROPLINE_API_KEY`. Not covered: Europa League (not configured in the app).
