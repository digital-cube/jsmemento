import { isLocale, LOCALE_STORAGE_KEY, type Locale, storage } from "@jsudc/react";

/**
 * The router's base: `/en` when the page was opened under `/en/` (the server serves the
 * site there too, so the links people already have keep working), `/` otherwise.
 */
export function routerBasename(pathname: string): string {
  return /^\/en(\/|$)/.test(pathname) ? "/en" : "/";
}

/**
 * The languages the two sites are written in, and so what the header offers: pass it as
 * `<UdcI18nProvider locales>`. Without it the provider offers every locale `@jsudc/react` has
 * a dictionary for (`de` and `it` too since 0.12), which would draw the library's chrome in a
 * language the site's own pages are not in.
 */
export const SITE_LOCALES: readonly Locale[] = ["en", "sr"];

/**
 * The language the visitor picked last (the header's EN / SR), `en` the first time and for a
 * stored locale the sites do not have.
 */
export function storedLocale(): Locale {
  const stored = storage.get(LOCALE_STORAGE_KEY);
  return isLocale(stored) && SITE_LOCALES.includes(stored) ? stored : "en";
}

/** Remembers the header's language for the next visit. */
export function storeLocale(locale: Locale): void {
  storage.set(LOCALE_STORAGE_KEY, locale);
}
