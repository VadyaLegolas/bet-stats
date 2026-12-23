const CREATED = 2026;

/** «2026» in the first year, then «2026–2027» and so on: the year of creation always stays. */
export function copyrightYears(now: Date): string {
  const year = now.getFullYear();
  return year > CREATED ? `${CREATED}–${year}` : String(CREATED);
}
