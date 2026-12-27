import { AlertCircle, AlertTriangle, CheckCircle2, Clock, ShieldCheck } from "lucide-react";
import { clsx } from "clsx";
import type { ContractGuaranteeSnapshot } from "../../contracts/types";
import type { RentalGuaranteeSummary } from "../../services/rental.service";
import { formatCurrencyBRL, formatISODateBR } from "../../utils/format";

type GuaranteeLike = ContractGuaranteeSnapshot | RentalGuaranteeSummary | null | undefined;

const TYPE_LABELS: Record<string, string> = {
  CAUCAO: "Caução",
  FIADOR: "Fiador",
  SEGURO_FIANCA: "Seguro-fiança",
  TITULO_CAPITALIZACAO: "Título de capitalização",
  GARANTIA_DIGITAL: "Garantia digital",
  CARTA_FIANCA_BANCARIA: "Carta fiança bancária",
  CESSAO_FIDUCIARIA: "Cessão fiduciária de fundo",
  SEM_GARANTIA: "Sem garantia",
};

const SUBTYPE_LABELS: Record<string, string> = {
  DINHEIRO: "em dinheiro",
  IMOVEL: "de imóvel",
  MOVEL: "de bem móvel",
  TITULOS_CDB: "de títulos/CDB",
};

const STATUS_LABELS: Record<string, string> = {
  RASCUNHO: "Rascunho",
  DOCUMENTACAO_PENDENTE: "Documentação pendente",
  EM_VALIDACAO_OCR: "Em validação documental",
  EXIGENCIA_DOCUMENTAL: "Exigência documental",
  EM_ANALISE_RISCO: "Em análise de risco",
  APROVADA: "Aprovada",
  APROVADA_COM_RESSALVA: "Aprovada com ressalva",
  RECUSADA: "Recusada",
  MINUTA_GERADA: "Minuta gerada",
  ASSINADA: "Assinada",
  PENDING_POST_SIGN: "Aguardando ativação",
  GARANTIA_ATIVA: "Ativa",
  GARANTIA_DESCOBERTA: "Descoberta",
};

const BILLING_CHANNEL_LABELS: Record<string, string> = {
  BOLETO: "Cobrada no boleto mensal",
  EXTERNAL_CARD: "Pago à parte (cartão)",
  INSURER_DIRECT: "Pago à parte (seguradora)",
  BANK_DIRECT: "Pago à parte (banco)",
};

function humanizeEnumFallback(value: string): string {
  const cleaned = value.trim().replace(/_/g, " ").toLowerCase();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : "Não informado";
}

export function formatGuaranteeTypeLabel(type?: string, subtype?: string): string {
  if (!type) return "Não registrada (legado)";
  const base = TYPE_LABELS[type] ?? humanizeEnumFallback(type);
  if (type === "CAUCAO" && subtype) {
    return `${base} ${SUBTYPE_LABELS[subtype] ?? humanizeEnumFallback(subtype).toLowerCase()}`;
  }
  return base;
}

export function formatGuaranteeStatusLabel(status?: string): string {
  if (!status) return "Não informada";
  return STATUS_LABELS[status] ?? humanizeEnumFallback(status);
}

export function formatGuaranteePayoutLabel(payoutMode?: string): string {
  if (payoutMode === "GUARANTEED_PAYOUT") return "Repasse garantido";
  if (payoutMode === "OWN_PORTFOLIO") return "Carteira própria";
  return "Não definido";
}

export function formatBillingChannelLabel(channel?: string): string | null {
  if (!channel || channel === "NONE") return null;
  return BILLING_CHANNEL_LABELS[channel] ?? channel;
}

export function getGuaranteeValidityAlert(validUntil?: string): { tone: "critical" | "warning"; message: string } | null {
  if (!validUntil) return null;
  const iso = validUntil.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const target = new Date(`${iso}T00:00:00Z`).getTime();
  const now = new Date();
  const todayUTC = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const days = Math.round((target - todayUTC) / 86_400_000);
  if (days < 0) return { tone: "critical", message: `Vigência vencida há ${Math.abs(days)} dia(s)` };
  if (days <= 30) return { tone: "critical", message: `Vence em ${days} dia(s) — renovar agora` };
  if (days <= 60) return { tone: "warning", message: `Vence em ${days} dia(s)` };
  return null;
}

export function extractGuaranteeDepositHeld(guarantee?: GuaranteeLike, legacyDeposit?: number): number {
  if (typeof legacyDeposit === "number" && legacyDeposit > 0) return legacyDeposit;
  if (!guarantee) return 0;
  if ("security_deposit_held_cents" in guarantee && (guarantee.security_deposit_held_cents ?? 0) > 0) {
    return (guarantee.security_deposit_held_cents ?? 0) / 100;
  }
  if (
    "total_amount_cents" in guarantee &&
    guarantee.type === "CAUCAO" &&
    guarantee.subtype === "DINHEIRO" &&
    (guarantee.total_amount_cents ?? 0) > 0
  ) {
    return (guarantee.total_amount_cents ?? 0) / 100;
  }
  return 0;
}

function statusBadgeStyle(status?: string) {
  if (status === "GARANTIA_ATIVA" || status === "APROVADA") {
    return {
      cls: "bg-status-ok-soft text-status-ok border-status-ok/20",
      Icon: CheckCircle2,
    };
  }
  if (status === "GARANTIA_DESCOBERTA" || status === "RECUSADA") {
    return {
      cls: "bg-status-critical-soft text-status-critical border-status-critical/20",
      Icon: AlertCircle,
    };
  }
  if (status === "PENDING_POST_SIGN" || status === "EXIGENCIA_DOCUMENTAL" || status === "APROVADA_COM_RESSALVA") {
    return {
      cls: "bg-status-warning-soft text-status-warning border-status-warning/20",
      Icon: AlertTriangle,
    };
  }
  return {
    cls: "bg-muted text-muted-foreground border-border",
    Icon: Clock,
  };
}

export interface ContractGuaranteeCardProps {
  guarantee?: GuaranteeLike;
  legacyDeposit?: number;
  className?: string;
  compact?: boolean;
  variant?: "admin" | "portal";
}

export function ContractGuaranteeCard({
  guarantee,
  legacyDeposit,
  className,
  compact = false,
  variant = "admin",
}: ContractGuaranteeCardProps) {
  const isPortal = variant === "portal";
  const depositHeld = extractGuaranteeDepositHeld(guarantee, legacyDeposit);
  const validityAlert = getGuaranteeValidityAlert(guarantee?.valid_until);
  const billingLabel = formatBillingChannelLabel(guarantee?.billing_channel);

  const totalAmountCents =
    guarantee && "total_amount_cents" in guarantee ? guarantee.total_amount_cents ?? 0 : 0;
  const installmentCents = guarantee?.installment_cents ?? 0;
  const displayAmount = depositHeld > 0 ? depositHeld : totalAmountCents > 0 ? totalAmountCents / 100 : 0;
  const amountLabel =
    guarantee?.type === "CAUCAO" && guarantee?.subtype === "DINHEIRO"
      ? "Caução custodiada"
      : guarantee?.type === "SEGURO_FIANCA" || guarantee?.type === "GARANTIA_DIGITAL"
        ? "Valor contratado"
        : "Valor / cobertura";

  const hasLegacyOnly = !guarantee && depositHeld > 0;
  const isUnregistered = !guarantee && depositHeld <= 0;

  const badge = guarantee ? statusBadgeStyle(guarantee.workflow_status) : null;
  const BadgeIcon = badge?.Icon ?? AlertCircle;

  return (
    <div className={clsx("bg-card rounded-2xl border border-border shadow-sm", compact ? "p-4" : "p-6", className)}>
      <div className={clsx("flex flex-wrap items-center justify-between gap-2", compact ? "mb-3 pb-2" : "mb-5 pb-4", "border-b border-border")}>
        <h3 className={clsx("font-bold text-foreground flex items-center gap-2", compact ? "text-sm" : "text-base")}>
          <ShieldCheck className={clsx(compact ? "w-4 h-4" : "w-5 h-5", "text-primary-600")} />
          Garantia Locatícia
        </h3>
        {guarantee && badge ? (
          <span className={clsx("px-2.5 py-1 text-caption font-bold uppercase tracking-wider rounded-md border inline-flex items-center gap-1", badge.cls)}>
            <BadgeIcon className="w-3 h-3" />
            {formatGuaranteeStatusLabel(guarantee.workflow_status)}
          </span>
        ) : hasLegacyOnly ? (
          <span className="px-2.5 py-1 bg-status-info-soft text-status-info text-caption font-bold uppercase tracking-wider rounded-md border border-status-info/20 inline-flex items-center gap-1">
            Caução legada
          </span>
        ) : (
          <span className="px-2.5 py-1 bg-muted text-muted-foreground text-caption font-bold uppercase tracking-wider rounded-md border border-border inline-flex items-center gap-1">
            Não registrada (legado)
          </span>
        )}
      </div>

      {validityAlert && (
        <div
          className={clsx(
            "mb-4 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium",
            validityAlert.tone === "critical"
              ? "border-status-critical/30 bg-status-critical-soft text-status-critical"
              : "border-status-warning/30 bg-status-warning-soft text-status-warning",
          )}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{validityAlert.message}</span>
        </div>
      )}

      {isUnregistered ? (
        <p className="text-sm text-muted-foreground">
          Este contrato não possui garantia registrada na nova estrutura de garantias locatícias.
          Isso <strong>não</strong> significa contratação &ldquo;Sem garantia&rdquo; (Art. 42) — revise o instrumento assinado antes de cobrar antecipado.
        </p>
      ) : (
        <div className={clsx("grid grid-cols-1 gap-4", compact ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3")}>
          <div>
            <p className="text-xs text-muted-foreground mb-1">Modalidade</p>
            <p className="text-sm font-bold text-foreground">
              {guarantee ? formatGuaranteeTypeLabel(guarantee.type, guarantee.subtype) : "Caução em dinheiro (legado)"}
            </p>
            {guarantee?.provider_name && (
              <p className="text-xs text-muted-foreground mt-0.5">{guarantee.provider_name}</p>
            )}
          </div>

          <div>
            <p className="text-xs text-muted-foreground mb-1">{hasLegacyOnly ? "Caução registrada" : amountLabel}</p>
            <p className="text-sm font-bold text-foreground">
              {displayAmount > 0 ? formatCurrencyBRL(displayAmount) : installmentCents > 0 ? `${formatCurrencyBRL(installmentCents / 100)}/mês` : "—"}
            </p>
            {installmentCents > 0 && displayAmount > 0 && (
              <p className="text-xs text-muted-foreground mt-0.5">
                {guarantee?.installments ? `${guarantee.installments}× de ` : ""}
                {formatCurrencyBRL(installmentCents / 100)}
              </p>
            )}
            {billingLabel && <p className="text-xs text-muted-foreground mt-0.5">{billingLabel}</p>}
          </div>

          {!isPortal && (
            <div>
              <p className="text-xs text-muted-foreground mb-1">Operação / Repasse</p>
              <p className="text-sm font-bold text-foreground">
                {guarantee ? formatGuaranteePayoutLabel(guarantee.payout_mode) : "Carteira própria"}
              </p>
              {guarantee?.policy_or_ref && (
                <p className="text-xs text-muted-foreground mt-0.5">Apólice/Ref.: {guarantee.policy_or_ref}</p>
              )}
            </div>
          )}

          {(guarantee?.valid_from || guarantee?.valid_until) && (
            <div>
              <p className="text-xs text-muted-foreground mb-1">Vigência</p>
              <p className="text-sm font-bold text-foreground">
                {guarantee.valid_from ? formatISODateBR(guarantee.valid_from) : "—"}
                {" → "}
                {guarantee.valid_until ? formatISODateBR(guarantee.valid_until) : "—"}
              </p>
            </div>
          )}

          {!isPortal && guarantee?.commission_cents && guarantee.commission_cents > 0 ? (
            <div>
              <p className="text-xs text-muted-foreground mb-1">Comissão acessória (3.1.05)</p>
              <p className="text-sm font-bold text-foreground">{formatCurrencyBRL(guarantee.commission_cents / 100)}</p>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
