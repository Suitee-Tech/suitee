/**
 * Shared HTML, CSV, CSS, and URL sanitization helpers for client-side sinks.
 */

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const SAFE_HTTP_SCHEME_RE = /^https?:$/i;
const SAFE_RASTER_DATA_URI_RE =
  /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|ico);base64,[A-Za-z0-9+/=\s]+$/i;
const CSS_IDENT_RE = /[^a-zA-Z0-9_-]/g;
const SAFE_CSS_COLOR_RE =
  /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla|oklch|oklab|lch|lab)\([^;{}<>\\]+\)|var\(--[a-zA-Z0-9_-]+\)|[a-zA-Z]{1,32})$/;
const FORMULA_PREFIX_RE = /^[\t\r\n =+\-@]/;

export function escapeHtml(value: unknown): string {
  if (value == null) return "";
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

/**
 * Formats and quotes a single CSV cell while neutralizing spreadsheet formula
 * injection (`=`, `+`, `-`, `@`, leading tabs/carriage returns).
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value == null ? "" : String(value);
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export interface SafeUrlOptions {
  allowBlob?: boolean;
  allowRelative?: boolean;
  httpsOnly?: boolean;
}

export function safeExternalUrl(
  url: string | null | undefined,
  options: SafeUrlOptions = {},
): string | undefined {
  const raw = String(url ?? "").trim();
  if (!raw || CONTROL_CHARS_RE.test(raw)) return undefined;

  const { allowBlob = false, allowRelative = true, httpsOnly = false } = options;
  if (allowRelative && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\")) {
    return raw;
  }
  if (allowBlob && /^blob:/i.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== "blob:") return undefined;
      if (typeof window !== "undefined" && window.location?.origin) {
        const inner = new URL(raw.slice(5));
        if (inner.origin !== window.location.origin) return undefined;
      }
      return raw;
    } catch {
      return undefined;
    }
  }

  try {
    const parsed = new URL(raw);
    if (!SAFE_HTTP_SCHEME_RE.test(parsed.protocol)) return undefined;
    if (httpsOnly && parsed.protocol !== "https:") return undefined;
    // Reject embedded credentials (userinfo phishing like https://asaas.com@evil.com/pay)
    // unconditionally, regardless of path/query/hash.
    if (parsed.username || parsed.password) return undefined;
    if (
      parsed.pathname === "/" &&
      !raw.endsWith("/") &&
      !parsed.search &&
      !parsed.hash &&
      !raw.includes("?") &&
      !raw.includes("#")
    ) {
      return parsed.origin;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function openSafeExternalUrl(
  url: string | null | undefined,
  options: SafeUrlOptions = {},
): boolean {
  const safe = safeExternalUrl(url, options);
  if (!safe || typeof window === "undefined") return false;
  window.open(safe, "_blank", "noopener,noreferrer");
  return true;
}

export function safeRasterDataUri(raw: string | null | undefined): string | undefined {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed)) return undefined;
  if (/^blob:/i.test(trimmed)) {
    return safeExternalUrl(trimmed, { allowBlob: true, allowRelative: false });
  }
  return SAFE_RASTER_DATA_URI_RE.test(trimmed) ? trimmed : undefined;
}

/**
 * Converts a backend WhatsApp QR payload (raster data URI, inline SVG markup,
 * or raw base64 PNG) into a safe `<img src>` URL without inline SVG DOM injection.
 */
export function safeQrCodeSrc(raw: string | null | undefined): string | undefined {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return undefined;

  if (/^(?:data:|blob:)/i.test(trimmed)) {
    return safeRasterDataUri(trimmed);
  }

  if (trimmed.startsWith("<svg") || trimmed.startsWith("<?xml")) {
    const stripped = trimmed
      .replace(/<\?xml[\s\S]*?\?>/gi, "")
      .replace(/<script\b[\s\S]*?<\/script>/gi, "")
      .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, "")
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/\s(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript|data|vbscript):[^"]*"|'\s*(?:javascript|data|vbscript):[^']*')/gi, "");
    if (!stripped.trimStart().startsWith("<svg")) return undefined;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(stripped)}`;
  }

  if (/^[A-Za-z0-9+/=\s]+$/.test(trimmed)) {
    return `data:image/png;base64,${trimmed.replace(/\s+/g, "")}`;
  }

  return undefined;
}

export function safeCssColor(value: string | null | undefined, fallback = ""): string {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return fallback;
  if (/url\s*\(|expression\s*\(/i.test(trimmed)) return fallback;
  return SAFE_CSS_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

export function safeCssIdentifier(value: string): string {
  return String(value ?? "").replace(CSS_IDENT_RE, "");
}
