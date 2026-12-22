/* Theme state for the «Матчдей» shell: one source of truth shared by the
   no-flash bootstrap <script> in the root layout and the header switch.

   Flow: the inline script in <head> runs during HTML parsing and stamps
   data-theme on <html> before the first paint; ThemeToggle re-applies it in a
   layout effect (React Strict Mode remounts reset <html> to JSX attributes in
   development) and persists an explicit click to localStorage. Until the user
   clicks, the system preference decides and keeps being followed. */

export const THEME_STORAGE_KEY = "matchday-theme";

export type Theme = "light" | "dark";

export const nextTheme = (theme: Theme): Theme => (theme === "light" ? "dark" : "light");

export function normalizeTheme(value: string | null | undefined): Theme | null {
  return value === "light" || value === "dark" ? value : null;
}

/** OS preference; null when there is no window (SSR) or no matchMedia. */
export function systemTheme(): Theme | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return null;
  }
}

/** What the settings page offers; "system" follows the device. */
export type ThemeChoice = Theme | "system";
export const THEME_CHOICES: readonly Readonly<{ value: ThemeChoice; label: string }>[] = [
  { value: "light", label: "Светлая" }, { value: "dark", label: "Тёмная" }, { value: "system", label: "Как в системе" },
];

/* The site and the operator gateway are different origins, so localStorage is not shared between them. A cookie ignores the
   port, which makes one choice hold on both; it wins over an older localStorage value. */
function readThemeCookie(): ThemeChoice | null {
  if (typeof document === "undefined") return null;
  return (/(?:^|; )matchday-theme=(light|dark|system)(?:;|$)/.exec(document.cookie)?.[1] ?? null) as ThemeChoice | null;
}

/** Explicit user choice; null when absent/unreadable/invalid or when the device decides. */
export function readStoredTheme(): Theme | null {
  if (typeof window === "undefined") return null;
  const chosen = readThemeCookie();
  if (chosen) return normalizeTheme(chosen);
  try {
    return normalizeTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Stored choice → system preference → light (the server-rendered default). */
export function resolveTheme(): Theme {
  return readStoredTheme() ?? systemTheme() ?? "light";
}

/** Stamp the attribute that drives every themed token in globals.css. */
export function setThemeAttribute(theme: Theme): void {
  document.documentElement.setAttribute("data-theme", theme);
}

/** Persist an explicit click; never called during mount so the OS preference keeps winning. */
export function persistTheme(theme: ThemeChoice): void {
  document.cookie = `${THEME_STORAGE_KEY}=${theme}; path=/; max-age=31536000; samesite=lax`;
  try {
    if (theme === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    /* private mode: the attribute still switches this visit */
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

const THEME_EVENT = "matchday-theme-change";

/** Keeps the header switch and the settings page showing the same choice. */
export function subscribeTheme(listener: () => void): () => void {
  window.addEventListener(THEME_EVENT, listener);
  return () => window.removeEventListener(THEME_EVENT, listener);
}

export const readThemeChoice = (): ThemeChoice => readStoredTheme() ?? "system";

export function applyThemeChoice(choice: ThemeChoice): void {
  setThemeAttribute(choice === "system" ? systemTheme() ?? "light" : choice);
  persistTheme(choice);
}

/* Runs synchronously in <head> while the HTML parses — before first paint.
   Keeps the exact same decision order as resolveTheme() (cookie → stored → system →
   light) so the attribute is already correct when React hydrates. */
export const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var t=null;var c=/(?:^|; )matchday-theme=(light|dark|system)(?:;|$)/.exec(document.cookie);if(c){t=c[1]}else try{t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})}catch(e){}if(t!=="light"&&t!=="dark"){t=(window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches)?"dark":"light"}document.documentElement.setAttribute("data-theme",t)}catch(e){}})();`;
