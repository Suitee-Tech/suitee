import { toast } from 'sonner';
import { isAbortedError } from '../lib/retry';
import { isPlanDeniedError } from './planDenied';

interface NotifyOptions {
  context: string;
  silent?: boolean;
}

// Translate well-known backend error strings into actionable pt-BR copy.
// Keys are matched as case-insensitive substrings against the server's
// `message` field, so a partial match like "limit exceeds maximum of 100"
// fires regardless of the exact number.
const KNOWN_MESSAGES: Array<{ pattern: RegExp; copy: string }> = [
  { pattern: /limit exceeds maximum/i, copy: 'A página solicitada é muito grande. O sistema vai recarregar paginando — tente novamente em instantes.' },
  { pattern: /invalid limit value/i, copy: 'Parâmetro de paginação inválido.' },
  { pattern: /invalid phone/i, copy: 'Telefone em formato inválido. Use DDD + número (ex: (11) 99999-9999).' },
  { pattern: /invalid_cpf|cpf inválido/i, copy: 'CPF inválido.' },
  { pattern: /invalid_cnpj|cnpj inválido/i, copy: 'CNPJ inválido.' },
  { pattern: /search required for tenant scope/i, copy: 'Informe um termo de busca para listar leads de toda a empresa.' },
  { pattern: /lead not found/i, copy: 'Lead não encontrado.' },
  { pattern: /atualizado por outra pessoa/i, copy: 'Este lead foi alterado por outra pessoa enquanto você editava. Recarregue e tente novamente.' },
  { pattern: /invalid signatory role/i, copy: 'Um dos papéis de assinatura não é compatível com este tipo de contrato.' },
  { pattern: /invalid contract type/i, copy: 'O tipo de contrato informado não é válido.' },
  { pattern: /end_date must be >= start_date/i, copy: 'A data de término não pode ser anterior à data de início.' },
  { pattern: /invalid capturing broker/i, copy: 'O corretor captador selecionado não está cadastrado ou ativo nesta imobiliária. Selecione um corretor válido ou remova o vínculo para adicioná-lo depois.' },
  { pattern: /invalid owner (lead )?for tenant/i, copy: 'O proprietário selecionado não foi encontrado nesta imobiliária. Selecione um cliente/lead válido ou remova o vínculo.' },
  { pattern: /exclusive capture cannot be shared/i, copy: 'Imóveis com captação exclusiva não podem ser compartilhados no portfólio de parceiros.' },
  { pattern: /payment_gateway_not_configured/i, copy: 'Nenhum gateway de pagamento ativo foi configurado para esta imobiliária. Configure em Configurações Financeiras.' },
  { pattern: /gateway_key_env_mismatch/i, copy: 'A chave de API não corresponde ao ambiente selecionado (teste vs produção).' },
  { pattern: /gateway_ssrf_blocked/i, copy: 'A URL customizada informada não é permitida pela política de segurança.' },
  { pattern: /invalid_allowed_ip|invalid CIDR|invalid IP/i, copy: 'Um ou mais IPs/CIDRs informados são inválidos. Use um endereço IPv4/IPv6 ou CIDR por linha.' },
  { pattern: /invalid_redirect_url/i, copy: 'URL de retorno inválida. Em produção, use https://.' },
  { pattern: /invalid_enabled_methods/i, copy: 'Selecione ao menos um método de pagamento compatível com este provedor.' },
  { pattern: /invalid_sig_algo/i, copy: 'Algoritmo de assinatura não permitido para este provedor.' },
  { pattern: /invalid_sig_encoding/i, copy: 'Formato de assinatura inválido.' },
  { pattern: /invalid_fee_bearer/i, copy: 'Responsável pela tarifa inválido. Use imobiliária ou proprietário.' },
  { pattern: /invalid_settlement_policy/i, copy: 'Política de liberação de repasse inválida.' },
  { pattern: /unknown_provider/i, copy: 'Provedor de pagamento desconhecido.' },
  { pattern: /invalid_environment/i, copy: 'Ambiente inválido. Escolha teste ou produção.' },
  { pattern: /sandbox_in_production_env/i, copy: 'O simulador interno não pode ser usado em produção.' },
  { pattern: /sandbox_disabled_in_prod/i, copy: 'O ambiente de simulação está desativado neste servidor.' },
  { pattern: /invalid_amount/i, copy: 'Valor inválido para esta operação.' },
  { pattern: /invalid_grace_hours/i, copy: 'A janela de convivência deve ser um número inteiro entre 0 e 72 horas.' },
  { pattern: /rotation_in_progress/i, copy: 'Já existe uma troca de endereço de notificações em andamento. Aguarde a janela atual expirar ou force a substituição.' },
  { pattern: /revision_conflict|modified concurrently/i, copy: 'Este registro foi alterado por outra pessoa. Recarregue a versão atual antes de continuar.' },
  { pattern: /charge_already_paid/i, copy: 'Esta cobrança já está quitada.' },
  { pattern: /charge_cancelled/i, copy: 'Não é possível gerar link para uma cobrança cancelada ou estornada.' },
  { pattern: /charge_closed/i, copy: 'Esta cobrança já foi encerrada.' },
  { pattern: /payment_link_in_progress/i, copy: 'Já existe uma geração ou cancelamento de link em andamento. Aguarde alguns segundos.' },
  { pattern: /no_remaining_balance/i, copy: 'Esta cobrança não possui saldo em aberto.' },
  { pattern: /endpoint_deprecated/i, copy: 'Esta rota antiga foi desativada. Atualize a página e tente novamente.' },
  { pattern: /api_key_required_for_url_override/i, copy: 'Informe a chave de API ao testar um endereço personalizado não salvo.' },
  { pattern: /gateway_already_exists/i, copy: 'Já existe uma configuração para este provedor neste ambiente.' },
  { pattern: /revision_required/i, copy: 'Recarregue a configuração antes de confirmar alterações em produção.' },
  { pattern: /invalid_state_transition/i, copy: 'Esta ação não é permitida no status atual.' },
  { pattern: /gateway_checklist_incomplete/i, copy: 'Conclua o checklist de produção ou informe uma justificativa com ao menos 15 caracteres.' },
  { pattern: /gateway_environment_mismatch/i, copy: 'O ambiente do gateway não corresponde ao tipo desta cobrança (teste vs real).' },
  { pattern: /provider_circuit_open/i, copy: 'Conexão com o provedor pausada temporariamente por falhas seguidas. Tente novamente em instantes.' },
  { pattern: /provider_rejected/i, copy: 'O provedor recusou a emissão do link. Verifique os dados do pagador e a configuração da conta.' },
  { pattern: /payer_data_incomplete/i, copy: 'Complete CPF/CNPJ, e-mail ou telefone do pagador antes de gerar o link.' },
  { pattern: /amount_below_minimum/i, copy: 'O valor da cobrança está abaixo do mínimo aceito pelo provedor.' },
  { pattern: /invalid_due_date/i, copy: 'A data de vencimento não é aceita pelo provedor.' },
  { pattern: /action_not_retryable/i, copy: 'Esta ação não está em estado que permita nova tentativa.' },
  { pattern: /action_already_queued/i, copy: 'Já existe uma tentativa pendente para esta ação.' },
  { pattern: /rate_limited/i, copy: 'Muitas tentativas em pouco tempo. Aguarde alguns instantes e tente novamente.' },
  { pattern: /step_up_required|security_code required/i, copy: 'Informe o código 2FA de 6 dígitos para confirmar a alteração em produção.' },
  { pattern: /step_up_invalid|invalid or expired security_code/i, copy: 'Código 2FA inválido ou expirado.' },
  { pattern: /step_up_unavailable/i, copy: 'Serviço de verificação 2FA temporariamente indisponível.' },
  { pattern: /gateway_not_tested/i, copy: 'Execute o teste de conexão antes de ativar este gateway ou informe uma justificativa.' },
  { pattern: /segregation of duties.*requester cannot approve/i, copy: 'Segregação de funções: quem criou a solicitação não pode aprová-la. Peça a outro responsável financeiro para aprovar.' },
  { pattern: /segregation of duties.*approver cannot settle/i, copy: 'Segregação de funções: quem aprovou não pode registrar o pagamento. Outro operador deve concluir a baixa.' },
  { pattern: /segregation of duties/i, copy: 'Segregação de funções: esta etapa exige um operador diferente da etapa anterior.' },
  { pattern: /not fully funded/i, copy: 'A cobertura de caixa desta comissão/ordem ainda não está completa. Aguarde os recebimentos vinculados.' },
  { pattern: /funding gate conflicts/i, copy: 'A regra de cobertura de caixa entrou em conflito com o status atual. Atualize a página e tente novamente.' },
  { pattern: /changed concurrently/i, copy: 'Este registro foi alterado por outra pessoa ao mesmo tempo. Atualize a página e tente novamente.' },
  { pattern: /payment exceeds outstanding balance/i, copy: 'O valor informado é maior que o saldo em aberto da cobrança.' },
  { pattern: /charge is already paid/i, copy: 'Esta cobrança já está quitada.' },
  { pattern: /held by delinquency|retido por inadimplência/i, copy: 'Este repasse está retido por inadimplência vinculada. Libere a retenção antes de aprovar ou processar.' },
];

function statusFallback(status?: number): string | null {
  switch (status) {
    case 400: return 'Requisição inválida.';
    case 403: return 'Você não tem permissão para essa ação.';
    case 404: return 'Recurso não encontrado.';
    case 409: return 'Conflito detectado. Atualize a página e tente novamente.';
    case 412: return 'O registro foi modificado por outra pessoa. Recarregue para continuar.';
    case 429: return 'Muitas requisições em pouco tempo. Aguarde um momento.';
    case 500:
    case 502:
    case 503:
    case 504:
      return 'Serviço temporariamente indisponível. Tente novamente em instantes.';
    default:
      return null;
  }
}

export function translateApiErrorMessage(err: unknown, fallback: string): string {
  const anyErr = err as any;
  const status = anyErr?.response?.status as number | undefined;
  const rawCode: string | undefined = anyErr?.response?.data?.code;
  const rawMessage: string | undefined =
    anyErr?.response?.data?.error ??
    anyErr?.response?.data?.message ??
    anyErr?.message;
  const known =
    (rawCode ? KNOWN_MESSAGES.find(k => k.pattern.test(rawCode))?.copy : undefined) ??
    (rawMessage ? KNOWN_MESSAGES.find(k => k.pattern.test(rawMessage))?.copy : undefined);
  return known ?? rawMessage ?? statusFallback(status) ?? fallback;
}

export function notifyApiError(err: unknown, opts: NotifyOptions): void {
  const anyErr = err as any;
  const status = anyErr?.response?.status as number | undefined;

  // 401 is handled by the axios refresh interceptor; avoid duplicate toasts.
  if (status === 401) return;

  // Plan/quota denials trigger the global upgrade dialog instead of generic error toasts.
  if (isPlanDeniedError(err)) return;

  // Aborted / canceled requests happen during navigation (first-load
  // auth transition, tab close, etc.). They are not real application
  // errors — the browser cancels the XHR and the caller already has
  // no interest in the result. Logging them only adds console noise.
  if (!status && isAbortedError(anyErr)) return;

  const rawCode: string | undefined = anyErr?.response?.data?.code;
  const rawMessage: string | undefined =
    anyErr?.response?.data?.error ??
    anyErr?.response?.data?.message ??
    anyErr?.message;

  // Prefer a translated copy over the raw backend message — the raw form
  // is often technical and not localized.
  const known =
    (rawCode ? KNOWN_MESSAGES.find(k => k.pattern.test(rawCode))?.copy : undefined) ??
    (rawMessage ? KNOWN_MESSAGES.find(k => k.pattern.test(rawMessage))?.copy : undefined);
  const fallback = statusFallback(status);
  const message = known ?? rawMessage ?? fallback ?? 'Erro desconhecido';

  if (!opts.silent) {
    toast.error(`${opts.context}: ${message}`);
  }

  // 404s são probes esperados; requisições silenciosas (ex: initAuth do portal)
  // não devem gerar ruído no console — o caller já trata o estado internamente.
  if (status !== 404 && !opts.silent) {
    console.error(`[${opts.context}]`, { status: status ?? null, code: rawCode ?? null, message });
  }
}

/**
 * Extrai a mensagem de erro retornada pela API, incluindo respostas em Blob
 * JSON enviadas por endpoints de download (`responseType: "blob"`).
 */
export async function extractApiErrorMessage(err: unknown, fallback: string): Promise<string> {
  const anyErr = err as { response?: { data?: unknown }; message?: string } | undefined;
  const data = anyErr?.response?.data;

  if (typeof Blob !== "undefined" && data instanceof Blob) {
    try {
      const text = await data.text();
      if (text) {
        try {
          const parsed = JSON.parse(text) as { message?: string; error?: string };
          if (parsed.message) return parsed.message;
          if (parsed.error) return parsed.error;
        } catch {
          return text.trim() || fallback;
        }
      }
    } catch {
      return fallback;
    }
  }

  const obj = data as { message?: string; error?: string } | undefined;
  return obj?.message || obj?.error || anyErr?.message || fallback;
}
