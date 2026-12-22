"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Часовой пояс из настроек для клиентских компонентов; без провайдера действует значение по умолчанию. */
const SiteTimeZone = createContext("Europe/Warsaw");

export function SiteTimeZoneProvider({ timeZone, children }: Readonly<{ timeZone: string; children: ReactNode }>) {
  return <SiteTimeZone value={timeZone}>{children}</SiteTimeZone>;
}

export const useSiteTimeZone = (): string => useContext(SiteTimeZone);
