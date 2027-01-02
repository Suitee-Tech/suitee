const EXACT_PUBLIC_ROUTES = new Set([
  "/login",
  "/portal/login",
  "/signup",
  "/cadastro",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/invite",
  "/accept-invite",
  "/privacy",
  "/terms",
  "/portal/privacy",
  "/portal/terms",
  "/verify",
]);

/**
 * Rotas públicas/anônimas que nunca devem sofrer redirect forçado para `/login`
 * quando uma sessão prévia expira ou o usuário dispara logout no fundo.
 */
export function isPublicAuthRedirectExemptPath(pathname: string | undefined | null): boolean {
  const normalized = String(pathname ?? "").trim().replace(/\/+$/, "") || "/";
  if (EXACT_PUBLIC_ROUTES.has(normalized)) return true;
  return normalized.startsWith("/verify/") || normalized.startsWith("/pagamentos/sandbox/");
}
