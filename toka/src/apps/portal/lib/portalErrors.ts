import { isAxiosError } from "axios";
import { supportErrorMessage } from "../../../shared/lib/errorDiagnostics";

/**
 * Extrai mensagem de erro para exibição ao usuário no portal.
 * Prioriza mensagem da API (4xx), cai em fallback genérico para 5xx/rede.
 */
export function extractPortalErrorMessage(err: unknown, fallback: string): string {
  if (isAxiosError<{ message?: string }>(err) && (err.response?.status ?? 500) < 500) {
    return err.response?.data?.message || fallback;
  }
  return supportErrorMessage(err, fallback);
}
