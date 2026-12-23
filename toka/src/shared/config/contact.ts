/**
 * Canais oficiais de atendimento da plataforma Suitee.
 *
 * Fonte única para superfícies da própria plataforma (Central de Ajuda,
 * Assinatura, planos Enterprise e fallbacks legais). Não use estes e-mails em
 * páginas white-label do Portal do Cliente ou do site da imobiliária — lá o
 * contato exibido deve ser o da própria imobiliária.
 */
export const SUITEE_SUPPORT_EMAIL = "suporte@suitee.com.br";
export const SUITEE_COMMERCIAL_EMAIL = "comercial@suitee.com.br";

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const MAILTO_HREF_RE = /^mailto:[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:\?[^<>\s]*)?$/i;

export const SUITEE_CONTACT_CHANNELS = [
  {
    id: "support",
    label: "Suporte, dúvidas e sugestões",
    description: "Atendimento técnico, ajuda no uso e sugestões de melhoria.",
    email: SUITEE_SUPPORT_EMAIL,
    defaultSubject: "Suporte Suitee",
  },
  {
    id: "commercial",
    label: "Comercial",
    description: "Planos, Enterprise, upgrades e parcerias.",
    email: SUITEE_COMMERCIAL_EMAIL,
    defaultSubject: "Contato Comercial Suitee",
  },
] as const;

export function buildMailtoHref(email: string, subject?: string): string {
  if (!subject) return `mailto:${email}`;
  return `mailto:${email}?subject=${encodeURIComponent(subject)}`;
}

export function safeMailtoUrl(url: string | null | undefined): string | undefined {
  const raw = String(url ?? "").trim();
  if (!raw || CONTROL_CHARS_RE.test(raw) || !MAILTO_HREF_RE.test(raw)) {
    return undefined;
  }
  return raw;
}
