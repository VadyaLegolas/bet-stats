import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { headers } from "next/headers";

import { BackToTop } from "../components/back-to-top";
import { QuotaCounter } from "../components/quota-counter";
import { BrandIcon } from "../components/brand-icon";
import { copyrightYears } from "../components/copyright-years";
import { ReleaseNavigation } from "../components/release-navigation";
import { ThemeToggle } from "../components/theme-toggle";
import { SettingsLink } from "../components/settings-link";
import { SiteTimeZoneProvider } from "../components/site-time-zone";
import { ThemeBootstrapScript } from "../components/theme-bootstrap";
import { GatewayHomeRedirect } from "../components/gateway-home-redirect";
import { displayTimeZone } from "../src/display-time-zone";

import { inter, interCyrillic, spaceGrotesk } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "Матчдей — достоверные футбольные прогнозы",
  description: "Прозрачные данные о футбольных матчах и аналитическая информация.",
  icons: {
    icon: [
      { url: '/favicon.ico' },
      { url: '/favicon-96x96.png', sizes: '96x96', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
    apple: '/apple-touch-icon.png',
  },
  manifest: '/site.webmanifest',
  appleWebApp: {
    title: 'Матчдей',
  },
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  // Stamped by the operator gateway only for loopback WEB_ORIGIN; null on a
  // direct :3000 request (async headers() from Next 16).
  const [requestHeaders, timeZone] = await Promise.all([headers(), displayTimeZone()]);
  const homeOrigin = requestHeaders.get("x-operator-gateway-origin");
  return (
    /* data-theme="light" is the server default; ThemeBootstrapScript restamps
       it from localStorage/system preference while the HTML parses (before the
       first paint), and suppressHydrationWarning tells React to accept that
       stamped value. The script lives in components/theme-bootstrap and is
       emitted by the server render only — the client render returns null, so
       hydration never expects the <script> node and cannot fail on it. */
    <html lang="ru" data-theme="light" suppressHydrationWarning className={`${spaceGrotesk.variable} ${inter.variable} ${interCyrillic.variable}`}>
      <head>
        <ThemeBootstrapScript />
      </head>
      <body>
        <a className="skip-link" href="#main-content">Перейти к основному содержимому</a>
        <header className="release-header">
          <div className="release-frame release-header-inner">
            <Link href={homeOrigin ? `${homeOrigin}/` : "/"} className="release-brand"><BrandIcon />Матчдей</Link>
            <div className="release-header-tools">
              <QuotaCounter />
              <ReleaseNavigation homeOrigin={homeOrigin} />
              <ThemeToggle />
              <SettingsLink />
            </div>
          </div>
        </header>
        <GatewayHomeRedirect homeOrigin={homeOrigin} />
        <main id="main-content" className="release-frame release-main" tabIndex={-1}><SiteTimeZoneProvider timeZone={timeZone}>{children}</SiteTimeZoneProvider></main>
        <footer className="release-footer">
          <div className="release-frame release-footer-inner">
            <div className="release-disclosure">
              <span className="release-age-badge">18+</span>
              <p>
                Только футбольные данные и аналитическая информация. Исходы остаются неопределёнными. Если ставки законны там, где вы находитесь, помните о риске финансовых потерь.
              </p>
            </div>
            <p className="release-copyright">© {copyrightYears(new Date())} Матчдей</p>
          </div>
        </footer>
        <BackToTop />
      </body>
    </html>
  );
}
