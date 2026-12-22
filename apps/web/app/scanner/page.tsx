import type { Metadata } from "next";

import { loadMatches, QuickOddsSection } from "../quick-odds/quick-odds-section";
import { displayTimeZone } from "../../src/display-time-zone";
import { readScanner } from "./scanner-data";
import { ScannerView } from "./scanner-view";

// Request-time data: the page must never be rendered at build time and frozen.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Сканер value" };

export default async function ScannerPage() {
  const [data, matches, timeZone] = await Promise.all([readScanner(), loadMatches(), displayTimeZone()]);
  return <>
    <ScannerView data={data} timeZone={timeZone} />
    <QuickOddsSection matches={matches} />
  </>;
}
