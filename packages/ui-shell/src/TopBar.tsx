import { useI18n, useTheme } from "@jsudc/react";
import { Segmented } from "@jsudc/react/ui";
import { Moon, Sun } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The header: the brand (`APP.NAME`, `APP.TAGLINE`), then the site's tools — `children`
 * before light / dark and EN / SR, `end` after them. Needs `ThemeProvider` from `@jsudc/react`
 * above it.
 */
export function TopBar({ children, end }: { children?: ReactNode; end?: ReactNode }) {
  const { t } = useI18n();
  return (
    <header className="topbar">
      <div className="brand" data-testid="app-name">
        <span className="brand__mark">{t("APP", "NAME")}</span>
        <span className="brand__sub">{t("APP", "TAGLINE")}</span>
      </div>
      <div className="topbar__tools">
        {children}
        <ThemeSwitch />
        <LocaleSwitch />
        {end}
      </div>
    </header>
  );
}

/** EN / SR: the strings of the site and the `rendered` text of every row. */
export function LocaleSwitch() {
  const { t, locale, locales, setLocale } = useI18n();
  return (
    <Segmented
      aria-label={t("APP", "LANGUAGE")}
      data-testid="locale-switch"
      value={locale}
      onChange={setLocale}
      options={locales.map((l) => ({ value: l, label: l.toUpperCase(), testId: `locale-${l}` }))}
    />
  );
}

/**
 * Light / dark: `@jsudc/react`'s `useTheme()` — the `dark` class on `<html>`, kept in
 * localStorage `udc-theme` (`THEME_STORAGE_KEY`). The shell's `--cm-*` tokens and jsudc's own
 * tokens both follow `html.dark`. The icon shows the theme a click switches to.
 */
export function ThemeSwitch() {
  const { t } = useI18n();
  const { theme, toggle } = useTheme();
  const dark = theme === "dark";
  const label = t("APP", dark ? "THEME_LIGHT" : "THEME_DARK");
  return (
    <button
      type="button"
      className="btn btn--ghost btn--icon"
      data-testid="theme-switch"
      data-theme={theme}
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      {dark ? (
        <Sun className="btn__icon" aria-hidden />
      ) : (
        <Moon className="btn__icon" aria-hidden />
      )}
    </button>
  );
}
