import ptBR from "./pt-BR";

/**
 * Minimal i18n shim. Goal is to give us a single grep-able lookup
 * (`t("documents.status.assinado")`) for user-facing copy so the next
 * step — wiring in `react-intl` / `i18next` proper with locale
 * switching, plural rules, and ICU formatting — can land without
 * having to chase down every hardcoded string in the codebase first.
 *
 * Today this resolves only pt-BR; the locale parameter exists so call
 * sites can already pass it explicitly and future-proof their reads.
 * Unknown keys return the key itself (with a console warning in dev)
 * — that's loud enough to catch typos in review without crashing the
 * UI in production.
 *
 * Variables: pass `{ name: "Maria" }` as the second arg and use
 * `{name}` in the source string. No pluralization or formatting yet
 * — those wait for the real library.
 */

export type Locale = "pt-BR";

const DICTIONARIES: Record<Locale, Record<string, string>> = {
  "pt-BR": ptBR,
};

const DEFAULT_LOCALE: Locale = "pt-BR";

export function t(key: string, vars?: Record<string, string | number>, locale: Locale = DEFAULT_LOCALE): string {
  const dict = DICTIONARIES[locale] ?? DICTIONARIES[DEFAULT_LOCALE];
  let value = dict[key];
  if (value === undefined) {
    if (typeof process !== "undefined" && process.env?.NODE_ENV !== "production") {
      // eslint-disable-next-line no-console
      console.warn(`[i18n] missing key for locale ${locale}: ${key}`);
    }
    value = key;
  }
  if (!vars) return value;
  return value.replace(/\{(\w+)\}/g, (_, name) => {
    const v = vars[name];
    return v === undefined || v === null ? `{${name}}` : String(v);
  });
}

/** Exported for tests so the parity check between Go and TS doesn't
 * need to redefine the canonical key set. */
export const DICT_PT_BR = ptBR;
