/**
 * Cor em hexadecimal — a forma que a API, o tema e o `<input type="color">`
 * aceitam.
 *
 * O seletor nativo do navegador só aceita `#rrggbb` completo e minúsculo. O
 * campo de texto ao lado aceita qualquer coisa enquanto o operador digita, e o
 * banco pode ter valores antigos em caixa alta (os presets do white-label são
 * gravados como `#1C905B`). Sem normalizar, o seletor cai para preto e o tema
 * aplica uma cor diferente da que está escrita na tela.
 */
export function normalizeHexColor(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim().replace(/^#/, "");
  // `#abc` é a forma curta de `#aabbcc`.
  const expanded =
    raw.length === 3
      ? raw
          .split("")
          .map((char) => char + char)
          .join("")
      : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(expanded)) return null;
  return `#${expanded.toLowerCase()}`;
}

/** `true` quando o valor é uma cor hexadecimal que o tema consegue aplicar. */
export function isHexColor(value: string | null | undefined): boolean {
  return normalizeHexColor(value) !== null;
}
