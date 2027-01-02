/**
 * Acesso do CLIENTE ao próprio conteúdo no portal.
 *
 * Dois defeitos faziam as imagens/documentos que o cliente carrega no portal
 * falharem ao abrir:
 *
 * 1. O visualizador buscava a rota autenticada com o cliente do PAINEL
 *    (operadores). O token do portal não vale ali e a resposta era 401/403 —
 *    daí "o arquivo não pôde ser baixado desta rota autenticada". O portal
 *    injeta `fetchPortalContent`, que envia o Bearer em memória (com retry
 *    único via refresh em 401) e mantém `same-origin` para não quebrar URLs
 *    assinadas cross-origin do Storage.
 *
 * 2. O arquivo do checklist era salvo com a rota de OPERADOR
 *    (`/api/v1/deals/:id/checklist/:itemId/download`, que exige `deals:read`) e
 *    o cliente não passa nesse gate. `toPortalOwnedFileUrl` reescreve para a
 *    rota do portal (`/api/v1/client-portal/...`), autorizada pela identidade
 *    do cliente no negócio.
 */

import { getPortalAccessToken, refreshPortalAccessToken } from "./portal-api";

const OPS_CHECKLIST_DOWNLOAD = /^\/api\/v1\/deals\/([^/]+)\/checklist\/([^/]+)\/download/;
const PORTAL_CHECKLIST_DOWNLOAD = "/api/v1/client-portal/deals/$1/checklist/$2/download";

function hasQueryAccessToken(url: string): boolean {
  try {
    const base = typeof window !== "undefined" ? window.location.origin : "http://localhost";
    return new URL(url, base).searchParams.has("token");
  } catch {
    return false;
  }
}

function buildPortalFetchInit(tokenizedUrl: boolean): RequestInit {
  const headers: Record<string, string> = {};
  if (!tokenizedUrl) {
    const token = getPortalAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  return Object.keys(headers).length > 0
    ? { credentials: "same-origin", headers }
    : { credentials: "same-origin" };
}

/** Reescreve caminhos de arquivo do negócio para a rota do portal. */
export function toPortalOwnedFileUrl(fileUrl: string | null | undefined): string {
  const raw = String(fileUrl ?? "").trim();
  if (!raw) return "";
  return raw.replace(OPS_CHECKLIST_DOWNLOAD, PORTAL_CHECKLIST_DOWNLOAD);
}

/**
 * Busca autenticada do conteúdo pelo cliente do portal usando Authorization
 * Bearer (sem expor JWT na query string) e retry único após refresh em 401.
 */
export async function fetchPortalContent(
  url: string,
): Promise<{ blob: Blob; contentType: string | null }> {
  const tokenizedUrl = hasQueryAccessToken(url);
  let response = await fetch(url, buildPortalFetchInit(tokenizedUrl));
  if (response.status === 401 && !tokenizedUrl) {
    try {
      await refreshPortalAccessToken();
      response = await fetch(url, buildPortalFetchInit(false));
    } catch {
      // Let caller handle the original failing status below.
    }
  }
  if (!response.ok) {
    const err = new Error(`portal content request failed with status ${response.status}`) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }
  const blob = await response.blob();
  return {
    blob,
    contentType: response.headers.get("content-type") || blob.type || null,
  };
}
