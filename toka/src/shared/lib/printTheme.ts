/**
 * Paleta de cores para documentos HTML/PDF gerados em janela de impressão.
 * Resolve `--primary` do tema ativo do tenant no navegador e cai para o
 * verde Suitee (#1c905b) quando indisponível (SSR/testes).
 */
export interface PrintPalette {
  primary: string;
  ink: string;
  body: string;
  muted: string;
  subtle: string;
  surface: string;
  surfaceHeader: string;
  border: string;
  divider: string;
  white: string;
}

const DEFAULT_PRIMARY = "#1c905b";

function resolvePrimaryColor(): string {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return DEFAULT_PRIMARY;
  }
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim();
  if (!raw) return DEFAULT_PRIMARY;
  if (raw.startsWith("#") || raw.startsWith("rgb") || raw.startsWith("hsl")) {
    return raw;
  }
  // Tailwind/Shadcn armazena tokens HSL como triplet "153 67% 34%".
  return `hsl(${raw})`;
}

export function getPrintPalette(): PrintPalette {
  return {
    primary: resolvePrimaryColor(),
    ink: "#0f172a",
    body: "#334155",
    muted: "#64748b",
    subtle: "#94a3b8",
    surface: "#f8fafc",
    surfaceHeader: "#f1f5f9",
    border: "#e2e8f0",
    divider: "#f1f5f9",
    white: "#ffffff",
  };
}
