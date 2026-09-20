import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from "react";
import { useOptionalAuth } from "./AuthContext";
import { settingsService } from "../services/settings.service";
import { DEFAULT_LOGIN_BANNER_ID } from "../loginBanners";

// ============================================================
// TOKEN CONTRACT
// ============================================================
//
// The theme is split into two layers:
//
//   1. BRANDABLE (white-label). Tenant-specific values that flow through
//      ThemeSettings. The provider applies them to the DOM at runtime via
//      `applyThemeToDOM` — they ultimately mutate the shadcn base CSS vars
//      (--primary, --color-primary-50…950, --foreground, etc.).
//
//        primaryColor, accentColor, fontFamily, logoUrl, sidebarStyle,
//        loginTagline, emailFooter, customDomain, theme (light/dark/auto)
//
//   2. FIXED. Centralized design tokens defined in toka/src/app/tokens and
//      backed by CSS vars in styles/tailwind.css. NEVER tenant-customizable:
//
//        - Status colors (--status-ok / warning / pending / critical / info /
//          neutral). "Erro" is always rose, "ok" is always emerald — the
//          reading vocabulary is shared across the platform for safety.
//        - Stage colors (--stage-negotiation … --stage-cancelled). Each
//          stage carries a distinct semantic meaning that the user learns
//          once.
//        - Elevation (--shadow-token-*), radius scale (--radius-*),
//          typography utilities (text-micro, text-caption, …), z-index.
//
// Consequence for component authors: when expressing semantic intent
// ("approved", "rejected", "rejected document") use status tokens — never
// reach for `bg-status-ok` directly. White-label primary should be reached
// via `bg-primary` (or the runtime palette `--color-primary-{50..950}`).
// ============================================================

// ============================================================
// TYPES
// ============================================================

export interface ThemeSettings {
  primaryColor: string;
  accentColor: string;
  sidebarStyle: "default" | "compact" | "minimal";
  theme: "light" | "dark" | "auto";
  fontFamily: string;
  showLogoLogin: boolean;
  darkModeEnabled: boolean;
  customDomain: string;
  domainVerified: boolean;
  loginTagline: string;
  // Painel esquerdo da tela de login (desktop). White-label: a imobiliária
  // edita em Configurações > Aparência (`settings:manage_appearance` = admin e
  // marketing) e o valor vale para todos os usuários do tenant.
  //
  // A tela de login é pré-autenticação, então não há como buscar o tema no
  // servidor: ela lê a última sessão gravada no localStorage — o mesmo caminho
  // que o resto do tema já usa (STORAGE_KEY, abaixo).
  loginSubtitle: string;
  loginBannerPreset: string;
  loginBannerUrl: string;
  // Qual das duas imagens acima está ativa ("custom" | "preset"). As duas ficam
  // guardadas, para a troca entre elas ser um clique; vazio = sessão gravada
  // antes deste campo, resolvido por `effectiveLoginBannerSource`.
  loginBannerSource: string;
  emailFooter: string;
  logoUrl?: string;
}

interface ThemeContextType {
  theme: ThemeSettings;
  updateTheme: <K extends keyof ThemeSettings>(key: K, value: ThemeSettings[K]) => void;
  setTheme: (settings: ThemeSettings) => void;
  resolvedMode: "light" | "dark";
}

// ============================================================
// DEFAULTS
// ============================================================

export const DEFAULT_THEME: ThemeSettings = {
  primaryColor: "#1C905B",
  accentColor: "#10b981",
  sidebarStyle: "default",
  theme: "light",
  fontFamily: "Inter",
  showLogoLogin: true,
  darkModeEnabled: true,
  customDomain: "crm.suaimobiliaria.com.br",
  domainVerified: false,
  // Os três textos abaixo são os MESMOS defaults de toca-core
  // (settings_service.GetAppearance). Antes divergiam: o frontend trazia
  // "O CRM Imobiliario mais inteligente do mercado." e o Login tinha um
  // fallback próprio, então a primeira visita (sem localStorage) mostrava um
  // texto diferente do que a imobiliária via depois de logar.
  loginTagline: "Sua plataforma imobiliária",
  loginSubtitle:
    "Gerencie leads, automatize sua esteira digital e feche mais negócios com inteligência de dados.",
  loginBannerPreset: DEFAULT_LOGIN_BANNER_ID,
  loginBannerUrl: "",
  // Vazio de propósito: `effectiveLoginBannerSource` decide (URL preenchida →
  // custom), mantendo o comportamento de quem já tem sessão gravada.
  loginBannerSource: "",
  emailFooter: "Enviado por suitee - Gestao Inteligente",
};

const STORAGE_KEY = "suitee-theme-settings";

// ============================================================
// COLOR UTILITIES
// ============================================================

function hexToHSL(hex: string): { h: number; s: number; l: number } {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!result) return { h: 210, s: 40, l: 40 };

  let r = parseInt(result[1], 16) / 255;
  let g = parseInt(result[2], 16) / 255;
  let b = parseInt(result[3], 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
    case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
    case g: h = ((b - r) / d + 2) / 6; break;
    case b: h = ((r - g) / d + 4) / 6; break;
    }
  }

  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToHex(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export function generatePalette(hex: string): Record<string, string> {
  const { h, s } = hexToHSL(hex);

  const shades: [string, number, number][] = [
    ["50", Math.min(s, 30), 96],
    ["100", Math.min(s, 35), 92],
    ["200", Math.min(s + 5, 50), 82],
    ["300", Math.min(s + 5, 55), 72],
    ["400", Math.min(s + 5, 60), 60],
    ["500", s, 48],
    ["600", s, 38],
    ["700", s, 30],
    ["800", s, 22],
    ["900", Math.max(s - 5, 15), 15],
    ["950", Math.max(s - 10, 10), 8],
  ];

  const palette: Record<string, string> = {};
  for (const [shade, colorSat, light] of shades) {
    palette[shade] = hslToHex(h, colorSat, light);
  }
  return palette;
}

// ============================================================
// APPLY THEME TO DOM
// ============================================================

function applyThemeToDOM(settings: ThemeSettings, resolvedMode: "light" | "dark") {
  const root = document.documentElement;

  const primaryPalette = generatePalette(settings.primaryColor);
  for (const [shade, color] of Object.entries(primaryPalette)) {
    root.style.setProperty(`--color-primary-${shade}`, color);
  }

  const { h, s, l } = hexToHSL(settings.primaryColor);
  root.style.setProperty("--primary", `${h} ${s}% ${l}%`);
  root.style.setProperty("--ring", `${h} ${s}% ${l}%`);
 
  const fgLightness = l > 60 ? "11%" : "100%";
  root.style.setProperty("--primary-foreground", `0 0% ${fgLightness}`);

  const fontStack = `"${settings.fontFamily}", ui-sans-serif, system-ui, sans-serif`;
  root.style.setProperty("--font-sans", fontStack);

  if (resolvedMode === "dark") {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
}

// ============================================================
// CONTEXT
// ============================================================

const ThemeContext = createContext<ThemeContextType>({
  theme: DEFAULT_THEME,
  updateTheme: () => { },
  setTheme: () => { },
  resolvedMode: "light",
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const [settings, setSettings] = useState<ThemeSettings>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        return { ...DEFAULT_THEME, ...JSON.parse(stored) };
      }
    } catch {
    }
    return DEFAULT_THEME;
  });

  useEffect(() => {
    if (user) {
      Promise.all([
        settingsService.getAppearance().catch(() => null),
        settingsService.getCompanySettings().catch(() => null),
      ]).then(([apiSettings, companySettings]) => {
        if (apiSettings && Object.keys(apiSettings).length > 0 && apiSettings.primaryColor) {
          setSettings(prev => ({
            ...prev,
            ...apiSettings,
            theme: (["light", "dark", "auto"].includes(String(apiSettings.theme))
              ? (apiSettings.theme as ThemeSettings["theme"])
              : prev.theme),
            sidebarStyle: (apiSettings.sidebarStyle as "default" | "compact" | "minimal") || prev.sidebarStyle,
            logoUrl: companySettings?.logoPreview || prev.logoUrl,
          }));
        } else if (companySettings?.logoPreview) {
          setSettings(prev => ({
            ...prev,
            logoUrl: companySettings.logoPreview,
          }));
        }
      }).catch(console.error);
    }
  }, [user]);

  const resolvedMode: "light" | "dark" = (() => {
    if (settings.theme === "auto") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return settings.theme;
  })();

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
    }
  }, [settings]);

  useEffect(() => {
    applyThemeToDOM(settings, resolvedMode);
  }, [settings, resolvedMode]);

  useEffect(() => {
    if (settings.theme !== "auto") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => applyThemeToDOM(settings, mq.matches ? "dark" : "light");
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [settings]);

  const updateTheme = useCallback(<K extends keyof ThemeSettings>(key: K, value: ThemeSettings[K]) => {
    setSettings(prev => ({ ...prev, [key]: value }));
  }, []);

  return (
    <ThemeContext.Provider value={{ theme: settings, updateTheme, setTheme: setSettings, resolvedMode }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

