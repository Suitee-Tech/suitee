import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Copy,
  DollarSign,
  ExternalLink,
  FileText,
  History as HistoryIcon,
  Home,
  Link2,
  ListTree,
  Loader2,
  Pencil,
  Receipt,
  RotateCcw,
  Send,
  User,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { useNavigate } from "react-router";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ConfirmDialog } from "./ConfirmDialog";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../ui/sheet";
import { TooltipText } from "../ui/TooltipText";
import { formatCompetencia, formatISODateBR, formatTimestampBR } from "../utils/format";
import { formatPaymentMethodLabel } from "../contracts/contractSemantics";
import { safeExternalUrl } from "../utils/sanitizeHtmlUrl";
import { DivergenceResolutionCard } from "./lancamentos/DivergenceResolutionCard";
import { FinancialProofCard } from "./lancamentos/FinancialProofCard";
import { auditService, type AuditTrailEntry } from "../services/audit.service";
import { chargeToLancamento } from "../lib/lancamentos/mappers";
import {
  chargeService,
  formatCentsBRL,
  type Charge,
  type PaymentTimelineEntry,
} from "../services/charge.service";
import { notifyApiError } from "../services/errorToast";
import { availableChargeActions, mapChargeStatus, normalizeChargeStatus, type ChargeAction } from "../utils/charge";
import { usePermissionsContext } from "../context/PermissionsContext";
import { useRepairRentalAllocationsEligibilityQuery, useRepairRentalAllocationsMutation } from "../hooks/useContracts";
import { CancelarCobrancaDialog } from "./CancelarCobrancaDialog";
import { getChargeComposition } from "../utils/chargeComposition";
import { getChargeContextLabels } from "../lib/finance/chargeLabels";
import { ALLOCATION_TYPE_LABEL } from "../lib/finance/allocationLabels";

export interface ChargeDetailContractInfo {
  id?: string;
  status?: string;
  type?: string;
  property_title?: string;
  client?: string;
}

const CONSOLIDATED_RENTAL_CONTRACT_STATUSES = new Set([
  "SIGNED",
  "ACTIVE",
  "SUPERSEDED",
  "ENDED",
  "TERMINATED",
]);

interface ChargeDetailDrawerProps {
  charge: Charge | null;
  contract?: ChargeDetailContractInfo;
  ownerLabel?: string;
  tenantLabel?: string;
  propertyLabel?: string;
  onClose: () => void;
  onAction: (action: ChargeAction, charge: Charge) => void;
  onResolveDivergence?: () => void;
}

const formatBRL = (cents: number | undefined) => {
  if (cents === undefined || cents === null || isNaN(cents)) return "—";
  return cents.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
};

const formatDate = (iso?: string) => {
  if (!iso) return "—";
  const out = formatISODateBR(iso);
  return out || "—";
};

const formatDateTime = (iso?: string) => {
  if (!iso) return "—";
  const out = formatTimestampBR(iso);
  return out || "—";
};

const CHARGE_TYPE_LABEL: Record<string, string> = {
  RENT: "Aluguel",
  MAINTENANCE: "Manutenção",
  CONDOMINIO: "Condomínio",
  IPTU: "IPTU",
  FEE: "Taxa Administrativa",
  OTHER: "Outros",
  SALE: "Venda",
  UTILITY: "Concessionária",
};

const SETTLEMENT_MODE_LABEL: Record<string, string> = {
  arrecadacao: "Arrecadação",
  liquidacao_direta: "Liquidação direta",
  reembolso: "Reembolso",
  compensacao: "Compensação",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const shortRef = (value: string) => (UUID_RE.test(value) ? `#${value.slice(0, 8)}` : value);

const partyLabel = (partyId: string | undefined, charge: Charge, ownerLabel?: string) => {
  if (!partyId) return "Não informado";
  if (partyId === charge.owner_id) return ownerLabel || "Proprietário";
  if (partyId === charge.tenant_id) return "Imobiliária";
  return partyId;
};

// Raio econômico da cobrança de locação: quanto do valor colecionado vai para
// cada dono econômico. Prefere os ALLOCATIONS realizados (por pagamento, já
// com allocation_type); sem pagamentos, usa os LineItems como projeção.
export type EconomicBreakdown = {
  valor: number;
  desconto: number;
  total: number;
  pago: number;
  aReceber: number;
  imobiliaria: number;
  corretor: number;
  proprietario: number;
  parceiro: number;
  tributario: number;
  outros: number;
};

const isImobiliariaItem = (item: { allocation_type?: string; economic_owner_id?: string; settlement_mode?: string }) =>
  item.allocation_type === "revenue" || item.settlement_mode === "arrecadacao";

const formatGatewayProviderLabel = (raw?: string) => {
  const key = (raw ?? "").toLowerCase().trim();
  if (key === "asaas") return "Asaas";
  if (key === "stripe") return "Stripe";
  if (key === "mercadopago") return "Mercado Pago";
  if (key === "pagarme") return "Pagar.me";
  if (key === "abacatepay") return "AbacatePay";
  if (key === "sandbox") return "Simulador Interno";
  return raw?.trim() || "";
};

const TIMELINE_STATUS_LABEL: Record<string, string> = {
  received: "Recebido",
  processing: "Processando",
  processed: "Processado",
  duplicate: "Duplicado",
  ignored: "Ignorado",
  error: "Erro",
  signature_invalid: "Assinatura inválida",
  ip_blocked: "IP bloqueado",
  tenant_mismatch: "Empresa divergente",
  environment_mismatch: "Ambiente divergente",
  amount_mismatch: "Valor divergente",
};

const classifyByAllocationType = (
  t: string | undefined,
  sourceType?: string,
  purpose?: string,
): keyof EconomicBreakdown => {
  if (
    sourceType === "sale_commission_payable" ||
    purpose === "sale_commission_broker" ||
    purpose === "rental_intermediation_broker"
  ) {
    return "corretor";
  }
  switch (t) {
    case "revenue":
      return "imobiliaria";
    case "owner_payable":
      return "proprietario";
    case "commission_payable":
      return "corretor";
    case "partner_payable":
      return "parceiro";
    case "tax_withheld":
      return "tributario";
    default:
      return "outros";
  }
};

const BREAKDOWN_DEST_KEYS = [
  "imobiliaria",
  "corretor",
  "proprietario",
  "parceiro",
  "tributario",
  "outros",
] as const;

type BreakdownDestKey = (typeof BREAKDOWN_DEST_KEYS)[number];

function computePlannedBucketsCents(charge: Charge): Record<BreakdownDestKey, number> {
  const buckets: Record<BreakdownDestKey, number> = {
    imobiliaria: 0,
    corretor: 0,
    proprietario: 0,
    parceiro: 0,
    tributario: 0,
    outros: 0,
  };
  for (const li of charge.line_items ?? []) {
    const cents = Math.max(0, Math.round(li.amount_cents ?? 0));
    if (li.allocation_type) {
      const key = classifyByAllocationType(li.allocation_type, li.source_type) as BreakdownDestKey;
      buckets[key] += cents;
    } else if (li.economic_owner_id && li.economic_owner_id === charge.tenant_id) {
      buckets.imobiliaria += cents;
    } else if (li.economic_owner_id && li.economic_owner_id === charge.owner_id) {
      buckets.proprietario += cents;
    } else if (isImobiliariaItem(li)) {
      buckets.imobiliaria += cents;
    } else {
      buckets.outros += cents;
    }
  }
  return buckets;
}

/**
 * Projeta os destinos econômicos da PRÓXIMA baixa considerando apenas o saldo
 * ainda não alocado nos itens originais e escalando proporcionalmente quando o
 * valor pago for menor que o saldo aberto (baixa parcial).
 */
export function computeRemainingEconomicBreakdown(
  charge: Charge,
  paidAmount?: number,
): EconomicBreakdown {
  const valor = charge.amount ?? 0;
  const desconto = charge.discount ?? 0;
  const total = charge.total_amount ?? valor;
  const paid = charge.payments?.length
    ? charge.payments.reduce((sum, p) => sum + (p.amount_cents ?? 0), 0) / 100
    : (charge.paid_amount ?? 0);

  const statusNorm = normalizeChargeStatus(charge.status);
  const isClosed = statusNorm === "CANCELLED" || statusNorm === "REVERSED" || statusNorm === "PAID";

  const result: EconomicBreakdown = {
    valor,
    desconto,
    total,
    pago: paid,
    aReceber: isClosed ? 0 : Math.max(total - paid, 0),
    imobiliaria: 0,
    corretor: 0,
    proprietario: 0,
    parceiro: 0,
    tributario: 0,
    outros: 0,
  };

  if (!(charge.line_items ?? []).length) {
    return result;
  }

  const remainingCents = computePlannedBucketsCents(charge);
  for (const p of charge.payments ?? []) {
    for (const a of p.allocations ?? []) {
      const key = classifyByAllocationType(a.allocation_type, undefined, a.purpose) as BreakdownDestKey;
      remainingCents[key] = Math.max(0, remainingCents[key] - Math.round(a.amount_cents ?? 0));
    }
  }

  const totalRemainingCents = BREAKDOWN_DEST_KEYS.reduce((sum, key) => sum + remainingCents[key], 0);
  if (totalRemainingCents <= 0) {
    return result;
  }

  const targetCents =
    typeof paidAmount === "number" && Number.isFinite(paidAmount)
      ? Math.min(totalRemainingCents, Math.max(0, Math.round(paidAmount * 100)))
      : totalRemainingCents;

  if (targetCents <= 0) {
    return result;
  }

  if (targetCents >= totalRemainingCents) {
    for (const key of BREAKDOWN_DEST_KEYS) {
      result[key] = remainingCents[key] / 100;
    }
    return result;
  }

  // Distribuição proporcional exata em centavos (Hamilton / maior resto) para a
  // prévia da baixa parcial fechar exatamente com o valor digitado.
  const scaled = BREAKDOWN_DEST_KEYS.map((key) => {
    const exact = (remainingCents[key] * targetCents) / totalRemainingCents;
    const floored = Math.floor(exact);
    return { key, floored, remainder: exact - floored };
  });
  let leftover = targetCents - scaled.reduce((sum, entry) => sum + entry.floored, 0);
  const byRemainder = [...scaled].sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < leftover && i < byRemainder.length; i++) {
    byRemainder[i].floored += 1;
  }
  for (const entry of scaled) {
    result[entry.key] = entry.floored / 100;
  }
  return result;
}

export function computeEconomicBreakdown(charge: Charge): EconomicBreakdown {
  const valor = charge.amount ?? 0;
  const desconto = charge.discount ?? 0;
  const total = charge.total_amount ?? valor;
  const paid = charge.payments?.length
    ? charge.payments.reduce((sum, p) => sum + (p.amount_cents ?? 0), 0) / 100
    : (charge.paid_amount ?? 0);

  const statusNorm = normalizeChargeStatus(charge.status);
  const isClosed = statusNorm === "CANCELLED" || statusNorm === "REVERSED" || statusNorm === "PAID";

  const buckets: EconomicBreakdown = {
    valor,
    desconto,
    total,
    pago: paid,
    aReceber: isClosed ? 0 : Math.max(total - paid, 0),
    imobiliaria: 0,
    corretor: 0,
    proprietario: 0,
    parceiro: 0,
    tributario: 0,
    outros: 0,
  };

  // Allocations realizados (fonte da verdade após a baixa).
  const allocs = (charge.payments ?? []).flatMap((p) => p.allocations ?? []);
  if (allocs.length > 0) {
    for (const a of allocs) {
      const key = classifyByAllocationType(a.allocation_type, undefined, a.purpose);
      buckets[key] = (buckets[key] ?? 0) + (a.amount_cents ?? 0) / 100;
    }
    return buckets;
  }

  // Sem pagamento ainda: projeção pelos LineItems (composição econômica).
  const items = charge.line_items ?? [];
  if (items.length === 0) return buckets;
  for (const li of items) {
    const cents = (li.amount_cents ?? 0) / 100;
    if (li.allocation_type) {
      const key = classifyByAllocationType(li.allocation_type, li.source_type);
      buckets[key] = (buckets[key] ?? 0) + cents;
    } else if (li.economic_owner_id && li.economic_owner_id === charge.tenant_id) {
      // A imobiliária é o dono econômico (ex.: taxa de administração).
      buckets.imobiliaria += cents;
    } else if (li.economic_owner_id && li.economic_owner_id === charge.owner_id) {
      // O aluguel base e encargos do proprietário vão para o repasse.
      buckets.proprietario += cents;
    } else if (isImobiliariaItem(li)) {
      buckets.imobiliaria += cents;
    } else {
      buckets.outros += cents;
    }
  }
  // Na projeção (antes da baixa), aplica o desconto conforme discount_scope:
  // "proportional" rateia em todos os destinos; padrão/rent_only abate
  // primeiro do proprietário (aluguel base), preservando encargos fixos.
  if (desconto > 0) {
    // Align with backend allocation semantics: empty/unspecified discount_scope means proportional.
    if (charge.discount_scope === "rent_only") {
      let remainingDiscount = desconto;
      const ownerCut = Math.min(buckets.proprietario, remainingDiscount);
      buckets.proprietario = Math.max(0, Math.round((buckets.proprietario - ownerCut) * 100) / 100);
      remainingDiscount = Math.round((remainingDiscount - ownerCut) * 100) / 100;
      if (remainingDiscount > 0) {
        const otherCut = Math.min(buckets.outros, remainingDiscount);
        buckets.outros = Math.max(0, Math.round((buckets.outros - otherCut) * 100) / 100);
      }
    } else {
      const grossTotalCents = BREAKDOWN_DEST_KEYS.reduce((sum, key) => sum + Math.round((buckets[key] ?? 0) * 100), 0);
      const discCents = Math.min(grossTotalCents, Math.round(desconto * 100));
      if (grossTotalCents > 0 && discCents > 0) {
        const cuts = BREAKDOWN_DEST_KEYS.map((key) => {
          const exact = (Math.round((buckets[key] ?? 0) * 100) * discCents) / grossTotalCents;
          return { key, floored: Math.floor(exact), remainder: exact - Math.floor(exact) };
        });
        const leftover = discCents - cuts.reduce((sum, c) => sum + c.floored, 0);
        const byRem = [...cuts].sort((a, b) => b.remainder - a.remainder);
        for (let i = 0; i < leftover && i < byRem.length; i++) byRem[i].floored += 1;
        for (const c of cuts) {
          buckets[c.key] = Math.max(0, Math.round((buckets[c.key] ?? 0) * 100) - c.floored) / 100;
        }
      }
    }
  }
  return buckets;
}

const StatusPill = ({ status }: { status: string }) => {
  const label = mapChargeStatus(status);
  const style = useMemo(() => {
    switch (label) {
      case "Pago":
        return "bg-status-ok-soft text-status-ok border-status-ok/30";
      case "Em Atraso":
        return "bg-status-critical-soft text-status-critical border-status-critical/30";
      case "Cancelada":
      case "Reversada":
        return "bg-muted text-muted-foreground border-border";
      default:
        return "bg-status-warning-soft text-status-warning border-status-warning/30";
    }
  }, [label]);
  const Icon = label === "Pago" ? CheckCircle2 : label === "Cancelada" ? XCircle : label === "Reversada" ? RotateCcw : AlertTriangle;
  return (
    <span className={clsx("inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border", style)}>
      <Icon className="w-3.5 h-3.5" /> {label}
    </span>
  );
};

const ACTION_META: Record<ChargeAction, { label: string; icon: typeof DollarSign; variant?: "default" | "destructive" | "outline" | "warning" }> = {
  pay: { label: "Marcar Pago", icon: DollarSign, variant: "default" },
  edit: { label: "Editar", icon: Pencil, variant: "outline" },
  cancel: { label: "Cancelar", icon: XCircle, variant: "destructive" },
  notify: { label: "Notificar", icon: Send, variant: "outline" },
  receipt: { label: "Recibo", icon: Receipt, variant: "outline" },
  reverse: { label: "Estornar", icon: RotateCcw, variant: "warning" },
};

export function ChargeDetailDrawer({ charge, contract, ownerLabel, tenantLabel, propertyLabel, onClose, onAction, onResolveDivergence }: ChargeDetailDrawerProps) {
  const navigate = useNavigate();
  const { can } = usePermissionsContext();
  const canWriteCharges = can("charges:write");
  const [repairOpen, setRepairOpen] = useState(false);
  const [generatingLink, setGeneratingLink] = useState(false);
  const [confirmLinkOpen, setConfirmLinkOpen] = useState<{ force: boolean } | null>(null);
  const [generatedLink, setGeneratedLink] = useState<{
    chargeId: string;
    url: string;
    expiresAt?: string | null;
    provider?: string;
  } | null>(null);
  const [timeline, setTimeline] = useState<PaymentTimelineEntry[]>([]);
  const [hydratedCharge, setHydratedCharge] = useState<Charge | null>(null);
  const [recoveredEvidences, setRecoveredEvidences] = useState<AuditTrailEntry[]>([]);
  const [refreshingReceiptId, setRefreshingReceiptId] = useState<string | null>(null);
  const canViewAuditTrail = can("system:view_audit_trail");
  const repairMutationHook = useRepairRentalAllocationsMutation(charge?.contract_id ?? null);
  const effectiveCharge = hydratedCharge && charge && hydratedCharge.id === charge.id ? { ...charge, ...hydratedCharge } : charge;
  const labels = getChargeContextLabels(effectiveCharge?.type, contract?.type);

  const hasGatewayContext = Boolean(charge?.gateway_context);
  const needsAuditRecovery = Boolean(
    charge?.id &&
      canViewAuditTrail &&
      (charge.payments ?? []).some((p) => p.source !== "gateway" && !p.proof_url),
  );

  useEffect(() => {
    setConfirmLinkOpen(null);
    setTimeline([]);
    setHydratedCharge(null);
    setRecoveredEvidences([]);
    if (!charge?.id) {
      return;
    }
    let cancelled = false;
    const targetId = charge.id;
    chargeService
      .getPaymentTimeline(targetId)
      .then((rows) => {
        if (!cancelled) setTimeline(rows);
      })
      .catch(() => {
        if (!cancelled) setTimeline([]);
      });
    if (typeof chargeService.getById === "function" && !hasGatewayContext) {
      Promise.resolve(chargeService.getById(targetId))
        .then((res) => {
          const fresh = res?.data;
          if (!cancelled && fresh?.id === targetId) {
            setHydratedCharge(fresh);
          }
        })
        .catch(() => {
          // Best-effort hydration for gateway_context without disrupting drawer.
        });
    }
    if (needsAuditRecovery && typeof auditService?.listAuditTrail === "function") {
      Promise.resolve(
        auditService.listAuditTrail({
          entity_type: "Charge",
          entity_id: targetId,
          action: "charge.reconciled",
          limit: 20,
        }),
      )
        .then((rows) => {
          if (!cancelled && Array.isArray(rows)) {
            setRecoveredEvidences(rows);
          }
        })
        .catch(() => {
          if (!cancelled) setRecoveredEvidences([]);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [charge?.id, hasGatewayContext, needsAuditRecovery]);

  const handleRefreshPaymentReceipt = async (paymentId?: string) => {
    if (!effectiveCharge?.id) return;
    setRefreshingReceiptId(paymentId ?? "__latest__");
    try {
      const res = await chargeService.refreshPaymentReceipt(effectiveCharge.id, paymentId);
      if (res?.data?.id === effectiveCharge.id) {
        setHydratedCharge(res.data);
      }
      toast.success("Comprovante do provedor atualizado.");
    } catch (err) {
      notifyApiError(err, { context: "Buscar comprovante no provedor" });
    } finally {
      setRefreshingReceiptId(null);
    }
  };

  const activePersistedUrl =
    (generatedLink && effectiveCharge && generatedLink.chargeId === effectiveCharge.id ? generatedLink.url : undefined) ??
    effectiveCharge?.payment_url ??
    "";
  const safePaymentHref = activePersistedUrl
    ? safeExternalUrl(activePersistedUrl, { allowRelative: false, httpsOnly: !effectiveCharge?.is_sandbox }) ?? ""
    : "";
  const isLocallyRegenerated = Boolean(generatedLink && effectiveCharge && generatedLink.chargeId === effectiveCharge.id);
  const isStaleLink = !isLocallyRegenerated && Boolean(effectiveCharge?.stale_payment_link || effectiveCharge?.payment_link_state === "stale");
  const effectiveExpiresAt =
    (generatedLink && effectiveCharge && generatedLink.chargeId === effectiveCharge.id ? generatedLink.expiresAt : undefined) ??
    effectiveCharge?.payment_expires_at ??
    null;
  const isExpiredLink = Boolean(
    effectiveExpiresAt &&
      !effectiveExpiresAt.startsWith("0001-") &&
      new Date(effectiveExpiresAt).getTime() < Date.now(),
  );
  const hasUsableLink = Boolean(activePersistedUrl && !isStaleLink && !isExpiredLink);
  const canGenerateOrReissue =
    Boolean(charge) &&
    canWriteCharges &&
    ["PENDING", "OVERDUE", "PARTIALLY_PAID"].includes(normalizeChargeStatus(charge!.status));
  const remainingAmountReais = charge
    ? Math.max(0, (charge.total_amount ?? charge.amount ?? 0) - (charge.paid_amount ?? 0))
    : 0;

  const copyLinkUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link de pagamento copiado!");
    } catch {
      toast.error("Não foi possível copiar o link automaticamente. Use o botão Abrir.");
    }
  };

  const executeGenerateLink = async (force: boolean) => {
    if (!charge) return;
    const requestedId = charge.id;
    setGeneratingLink(true);
    try {
      const link = await chargeService.generatePaymentLink(requestedId, { force });
      const url = link.url || activePersistedUrl;
      if (!url) {
        toast.error("O provedor não retornou um link de pagamento.");
        return;
      }
      setGeneratedLink({
        chargeId: requestedId,
        url,
        expiresAt: link.expires_at ?? null,
        provider: link.provider,
      });
      if (charge?.id !== requestedId) return;
      try {
        await navigator.clipboard.writeText(url);
        toast.success(force ? "Novo link gerado e copiado!" : "Link de pagamento gerado e copiado!");
      } catch {
        toast.success(
          force
            ? "Novo link gerado! Copie manualmente pelo botão Copiar."
            : "Link gerado! Copie manualmente pelo botão Copiar.",
        );
      }
    } catch (err) {
      notifyApiError(err, { context: "Link de pagamento" });
    } finally {
      setGeneratingLink(false);
    }
  };

  // Pré-condições baratas (tipo/status/permissão) antes de consultar o backend:
  // a elegibilidade real (plano congelado com saldo + pagamento sem
  // intermediação) vem do endpoint read-only e é o gate do botão.
  const repairPrerequisitesMet =
    Boolean(charge) &&
    charge!.type === "RENT" &&
    normalizeChargeStatus(charge!.status) === "PAID" &&
    can("finance:approve_transfer");
  const repairEligibility = useRepairRentalAllocationsEligibilityQuery(
    charge?.id ?? null,
    repairPrerequisitesMet,
  );
  const canRepairIntermediation = repairPrerequisitesMet && repairEligibility.data?.eligible === true;

  const copyId = () => {
    if (!charge?.id) return;
    navigator.clipboard
      .writeText(charge.id)
      .then(() => toast.success("ID copiado"))
      .catch(() => toast.error("Não foi possível copiar o ID."));
  };

  const canApproveTransfer = can("finance:approve_transfer");
  const actions = charge
    ? availableChargeActions(charge.status).filter((a) => a !== "reverse" || canApproveTransfer)
    : [];
  const lancamento = charge ? chargeToLancamento(charge) : null;
  const breakdown = useMemo(() => (charge ? computeEconomicBreakdown(charge) : null), [charge]);
  const composition = charge ? getChargeComposition(charge) : null;

  return (
    <>
      {/*
        Primitiva compartilhada (Radix Dialog via Sheet): papel de diálogo,
        título associado, portal, contenção de foco, Escape e retorno do foco
        ao gatilho. O overlay artesanal com motion.div não tinha nenhum disso.
      */}
      <Sheet open={Boolean(charge)} onOpenChange={(next) => { if (!next) onClose(); }}>
      <SheetContent
        side="right"
        expandable
        className="w-full gap-0 overflow-hidden p-0 sm:max-w-lg"
        data-testid="charge-detail-drawer"
      >
        {charge && (
          <>
            <div className="px-6 py-4 border-b border-border flex items-start justify-between gap-3 pr-14">
              <div className="min-w-0">
                <SheetTitle className="text-xl font-bold text-foreground flex items-center gap-2">
                  <FileText className="w-5 h-5 text-primary-600" />
                  Detalhes da Cobrança
                  {effectiveCharge?.is_sandbox && <Badge variant="warning">TESTE</Badge>}
                </SheetTitle>
                <SheetDescription className="sr-only">
                  Composição, titularidade e ações da cobrança selecionada.
                </SheetDescription>
                <button
                  type="button"
                  onClick={copyId}
                  title={charge.id}
                  className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors group"
                  aria-label={`Copiar ID da cobrança ${charge.id}`}
                >
                  <span className="font-mono truncate max-w-[260px]">{shortRef(charge.id)}</span>
                  <Copy className="w-3 h-3 opacity-50 group-hover:opacity-100" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-muted-foreground mb-1">Descrição</p>
                  <p className="text-base font-bold text-foreground break-words">{charge.description || "(sem descrição)"}</p>
                </div>
                <StatusPill status={charge.status} />
              </div>

              {lancamento && (
                <DivergenceResolutionCard
                  lancamento={lancamento}
                  actionLabel={onResolveDivergence ? "Abrir conciliação" : undefined}
                  onAction={onResolveDivergence}
                />
              )}

              {(activePersistedUrl || charge.settlement_status === "awaiting_settlement" || charge.settlement_status === "settled" || (charge.gateway_fee_cents ?? 0) > 0 || timeline.length > 0) && (
                <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-xs font-bold text-foreground">Pagamento Online & Conciliação</p>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {charge.is_sandbox && <Badge variant="warning">TESTE</Badge>}
                      {hasUsableLink && <Badge variant="success">Link ativo</Badge>}
                      {isStaleLink && <Badge variant="warning">Link desatualizado</Badge>}
                      {!isStaleLink && isExpiredLink && <Badge variant="warning">Link expirado</Badge>}
                      {charge.payment_link_state === "cancelling" && <Badge variant="warning">Cancelando link</Badge>}
                      {charge.payment_link_state === "cancel_failed" && <Badge variant="critical">Falha ao cancelar link</Badge>}
                    </div>
                  </div>

                  {activePersistedUrl && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Button variant="outline" size="sm" onClick={() => void copyLinkUrl(activePersistedUrl)}>
                        <Copy className="w-3.5 h-3.5" /> Copiar link
                      </Button>
                      {safePaymentHref && (
                        <a
                          href={safePaymentHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-border bg-card text-xs font-medium text-foreground hover:bg-muted"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Abrir checkout
                        </a>
                      )}
                      {effectiveExpiresAt && !effectiveExpiresAt.startsWith("0001-") && (
                        <span className="text-muted-foreground">
                          Validade: {formatDateTime(effectiveExpiresAt)}
                        </span>
                      )}
                    </div>
                  )}

                  {((charge.gateway_fee_cents ?? 0) > 0 ||
                    charge.settlement_status === "awaiting_settlement" ||
                    charge.settlement_status === "settled") && (
                    <div className="grid grid-cols-2 gap-2 text-xs border-t border-border pt-2">
                      <div>
                        <span className="text-muted-foreground block">Tarifa do gateway</span>
                        <span className="font-mono font-semibold text-foreground">
                          {formatCentsBRL(charge.gateway_fee_cents ?? 0)}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground block">Líquido recebido</span>
                        <span className="font-mono font-semibold text-foreground">
                          {charge.gateway_net_cents != null ? formatCentsBRL(charge.gateway_net_cents) : "—"}
                        </span>
                      </div>
                      <div className="col-span-2 text-muted-foreground">
                        Liquidação:{" "}
                        <strong className="text-foreground">
                          {charge.settlement_status === "settled"
                            ? `Liquidado${charge.settled_at ? ` em ${formatDateTime(charge.settled_at)}` : ""}`
                            : "Aguardando compensação do gateway"}
                        </strong>
                      </div>
                    </div>
                  )}

                  {timeline.length > 0 && (
                    <div className="space-y-1.5 border-t border-border pt-2">
                      <p className="text-caption font-semibold text-muted-foreground">
                        Notificações do provedor ({timeline.length})
                      </p>
                      <ul className="space-y-1">
                        {timeline.slice(0, 5).map((ev) => (
                          <li key={ev.id} className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate text-foreground font-mono">
                              {ev.event_type}
                              {ev.is_simulated ? " (teste)" : ""}
                            </span>
                            <span className="shrink-0 text-muted-foreground">
                              {TIMELINE_STATUS_LABEL[ev.status] ?? ev.status} · {formatDateTime(ev.received_at)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <FactCell icon={ListTree} label="Tipo" value={CHARGE_TYPE_LABEL[charge.type] || charge.type} />
                <FactCell icon={FileText} label="Contrato" value={contract?.property_title || charge.contract_id || "Avulso"} />
                <FactCell icon={Calendar} label="Vencimento" value={formatDate(charge.due_date)} />
                <FactCell icon={Calendar} label="Mês de Referência" value={formatCompetencia(charge.reference_month)} />
                {charge.paid_at && <FactCell icon={CheckCircle2} label="Data do Pagamento" value={formatDateTime(charge.paid_at)} accent="ok" />}
                {charge.payment_method && <FactCell icon={DollarSign} label="Método" value={charge.payment_method.toUpperCase()} />}
              </div>

              {charge.contract_id && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => { onClose(); navigate(`/contratos/${charge.contract_id}`); }}>
                    <FileText className="w-4 h-4" /> Ver contrato
                  </Button>
                  {!labels.isSale && (() => {
                    const hasConsolidatedRental =
                      !contract?.status || CONSOLIDATED_RENTAL_CONTRACT_STATUSES.has(contract.status);
                    const target = hasConsolidatedRental
                      ? `/locacao/${charge.contract_id}`
                      : `/contratos/${charge.contract_id}?aba=locacao`;
                    return (
                      <Button
                        variant="outline"
                        size="sm"
                        title={hasConsolidatedRental ? "Visão consolidada da locação" : "Abrir aba de locação do contrato"}
                        onClick={() => { onClose(); navigate(target); }}
                      >
                        <Home className="w-4 h-4" /> Ver locação
                      </Button>
                    );
                  })()}
                </div>
              )}

              <div className="bg-muted rounded-xl p-5 border border-border space-y-3">
                <RowKV label="Valor Original" value={formatBRL(charge.amount)} />
                {charge.late_fee > 0 && <RowKV label="Multa" value={formatBRL(charge.late_fee)} accent="warning" />}
                {charge.interest > 0 && <RowKV label="Juros" value={formatBRL(charge.interest)} accent="warning" />}
                {charge.discount > 0 && <RowKV label="Desconto" value={`- ${formatBRL(charge.discount)}`} accent="ok" />}
                <div className="h-px bg-border w-full" />
                <RowKV label="Total" value={formatBRL(charge.total_amount)} totalStyle />
                {charge.paid_amount !== undefined && <RowKV label="Pago" value={formatBRL(charge.paid_amount)} accent="ok" />}
              </div>

              <Section title="Contraparte">
                <FactCell icon={User} label={labels.buyer} value={tenantLabel || contract?.client || charge.tenant_party_id} />
                <FactCell icon={Home} label="Imóvel" value={propertyLabel || contract?.property_title || charge.property_id} />
                <FactCell icon={Building2} label={labels.seller} value={ownerLabel || charge.owner_id} />
              </Section>

              {breakdown && (
                <Section title="Destinos do valor">
                  <div className="col-span-2 rounded-xl border border-border overflow-hidden">
                    <BreakdownRow label={labels.original} value={breakdown.valor} />
                    {breakdown.desconto > 0 && <BreakdownRow label={labels.discounts} value={-breakdown.desconto} negative />}
                    <BreakdownRow label={labels.total} value={breakdown.total} bold />
                    <BreakdownRow label={labels.paid} value={breakdown.pago} tone={breakdown.pago > 0 ? "ok" : "muted"} />
                    <BreakdownRow label={labels.agencyFee} value={breakdown.imobiliaria} prefix="→" tone="primary" />
                    <BreakdownRow label={labels.brokerFee} value={breakdown.corretor} prefix="→" tone="primary" />
                    <BreakdownRow label={labels.ownerTransfer} value={breakdown.proprietario} prefix="→" tone="ok" />
                    {breakdown.parceiro > 0 && <BreakdownRow label={labels.partnerTransfer} value={breakdown.parceiro} prefix="→" />}
                    {breakdown.tributario > 0 && <BreakdownRow label={labels.taxWithheld} value={breakdown.tributario} prefix="→" />}
                    {breakdown.outros > 0 && <BreakdownRow label={labels.other} value={breakdown.outros} prefix="→" tone="muted" />}
                    {breakdown.aReceber > 0 && (
                      <BreakdownRow label={labels.outstanding} value={breakdown.aReceber} tone="warning" />
                    )}
                  </div>
                  <p className="col-span-2 text-caption text-muted-foreground">{labels.nature}</p>
                  {breakdown.total - breakdown.pago <= 0 &&
                    (breakdown.imobiliaria +
                      breakdown.corretor +
                      breakdown.proprietario +
                      breakdown.parceiro +
                      breakdown.tributario +
                      breakdown.outros) <
                      breakdown.pago - 0.01 && (
                    <p className="col-span-2 text-xs text-status-warning">
                      Parte do valor pago ainda não foi alocada a um destino econômico — verifique a composição abaixo.
                    </p>
                  )}
                </Section>
              )}

              {charge.line_items && charge.line_items.length > 0 && (
                <Section title="Composição da cobrança">
                  <div className="col-span-2 rounded-xl border border-border overflow-hidden">
                    {composition?.items.map((item) => (
                      <BreakdownRow key={item.key} label={item.description} value={item.amountCents / 100} />
                    ))}
                  </div>
                  {composition?.rentalSplit && (
                    <p className="col-span-2 text-xs text-muted-foreground">
                      A taxa de administração de {formatBRL(composition.rentalSplit.administrationCents / 100)} está incluída no aluguel e é deduzida da parcela do proprietário. O aluguel líquido do proprietário é {formatBRL(composition.rentalSplit.ownerRentCents / 100)}.
                    </p>
                  )}
                </Section>
              )}

              {charge.line_items && charge.line_items.length > 0 && (
                <Section title="Composição econômica">
                  <div className="col-span-2 rounded-xl border border-border overflow-hidden">
                    {charge.line_items.map((li, i) => (
                      <div
                        key={li.id || `${li.source_id || i}-${li.description}`}
                        className={clsx("px-3 py-3 text-sm", i !== 0 && "border-t border-border")}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <span className="font-bold text-foreground">{composition?.rentalSplit?.ownerItemIndex === i ? "Aluguel líquido do proprietário" : li.description}</span>
                          <span className="shrink-0 font-mono font-bold text-foreground">{formatBRL(li.amount_cents / 100)}</span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-full border border-primary-200 bg-primary-50 px-2 py-0.5 font-bold text-primary-700">
                            {SETTLEMENT_MODE_LABEL[li.settlement_mode || ""] || li.settlement_mode || "Modo não informado"}
                          </span>
                          {li.allocation_type && (
                            <span className="rounded-full border border-status-ok/30 bg-status-ok-soft px-2 py-0.5 font-bold text-status-ok">
                              {ALLOCATION_TYPE_LABEL[li.allocation_type] || li.allocation_type}
                            </span>
                          )}
                          <span className="text-muted-foreground" title={li.economic_owner_id}>
                            Titular econômico: <strong className="text-foreground">{partyLabel(li.economic_owner_id, charge, ownerLabel)}</strong>
                          </span>
                        </div>
                        {(li.id || li.rule_version_id) && (
                          <TooltipText
                            text={[li.id && `Item ${li.id}`, li.rule_version_id && `Regra ${li.rule_version_id}`].filter(Boolean).join(" · ")}
                            className="mt-2 block truncate font-mono text-caption text-muted-foreground"
                          >
                            {li.id && `Item ${shortRef(li.id)}`}
                            {li.id && li.rule_version_id && " · "}
                            {li.rule_version_id && `Regra ${shortRef(li.rule_version_id)}`}
                          </TooltipText>
                        )}
                      </div>
                    ))}
                  </div>
                </Section>
              )}

              {(effectiveCharge?.payments ?? charge.payments) && (effectiveCharge?.payments ?? charge.payments)!.length > 0 && (() => {
                const displayPayments = (effectiveCharge?.payments ?? charge.payments)!;
                const usedAuditIds = new Set<string>();
                const matchLegacyAudit = (payment: (typeof displayPayments)[number]) => {
                  if (payment.proof_url || payment.source === "gateway") return undefined;
                  const exact = recoveredEvidences.find((ev) => {
                    if (usedAuditIds.has(ev.id)) return false;
                    const metaAmount = Number(ev.metadata?.paid_amount);
                    const amountMatch = Number.isFinite(metaAmount) && Math.round(metaAmount * 100) === payment.amount_cents;
                    return amountMatch && Boolean(ev.metadata?.proof_url || ev.metadata?.note);
                  });
                  if (exact) {
                    usedAuditIds.add(exact.id);
                    return exact;
                  }
                  return undefined;
                };
                return (
                <Section title={`Pagamentos e comprovantes (${displayPayments.length})`}>
                  <div className="col-span-2 space-y-3">
                    {displayPayments.map((payment, paymentIndex) => {
                      const allocations = payment.allocations ?? [];
                      const allocatedCents = allocations.reduce((sum, allocation) => sum + allocation.amount_cents, 0);
                      const allocationMismatch = allocations.length > 0 && allocatedCents !== payment.amount_cents;
                      const isGateway =
                        payment.source === "gateway" ||
                        (!payment.source &&
                          Boolean(payment.external_id || payment.psp_receipt_url));
                      const providerName = formatGatewayProviderLabel(
                        payment.provider || (isGateway ? effectiveCharge?.payment_provider : ""),
                      );
                      const legacyMatch = !isGateway ? matchLegacyAudit(payment) : undefined;
                      const resolvedProofUrl =
                        payment.proof_url ||
                        (typeof legacyMatch?.metadata?.proof_url === "string" ? legacyMatch.metadata.proof_url : "");
                      const isRecoveredProof = !payment.proof_url && Boolean(resolvedProofUrl);
                      const resolvedNote =
                        payment.note ||
                        (typeof legacyMatch?.metadata?.note === "string" ? legacyMatch.metadata.note : "");
                      const safePspReceipt = payment.psp_receipt_url
                        ? safeExternalUrl(payment.psp_receipt_url, { allowRelative: false, httpsOnly: true }) ?? ""
                        : "";
                      const pspTxId =
                        payment.external_id ||
                        (isGateway
                          ? effectiveCharge?.psp_charge_id ||
                            effectiveCharge?.psp_payment_intent_id ||
                            effectiveCharge?.psp_session_id ||
                            effectiveCharge?.payment_external_id ||
                            ""
                          : "");
                      const busyRefresh = refreshingReceiptId === (payment.id ?? "__latest__");
                      return (
                        <div key={payment.id || `${payment.paid_at}-${paymentIndex}`} className="rounded-xl border border-border p-3 space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-sm font-bold text-foreground">Pagamento {paymentIndex + 1}</p>
                                {isGateway ? (
                                  <Badge variant={effectiveCharge?.is_sandbox ? "warning" : "success"}>
                                    Gateway{providerName ? ` · ${providerName}` : ""}
                                    {effectiveCharge?.is_sandbox ? " (TESTE)" : ""}
                                  </Badge>
                                ) : (
                                  <Badge variant="neutral">Baixa manual</Badge>
                                )}
                              </div>
                              <p className="text-xs text-muted-foreground">
                                {formatDateTime(payment.paid_at)} · {formatPaymentMethodLabel(payment.method) || payment.method || "Método não informado"}
                                {payment.allocation_method && ` · ${payment.allocation_method}`}
                              </p>
                              {isGateway && pspTxId && (
                                <button
                                  type="button"
                                  title={pspTxId}
                                  onClick={() => {
                                    navigator.clipboard
                                      ?.writeText(pspTxId)
                                      .then(() => toast.success("ID da transação copiado."))
                                      .catch(() => toast.error("Não foi possível copiar o ID."));
                                  }}
                                  className="inline-flex items-center gap-1 font-mono text-caption text-muted-foreground hover:text-foreground transition-colors"
                                >
                                  <span>PSP: {shortRef(pspTxId)}</span>
                                  <Copy className="w-3 h-3" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                            <span className="shrink-0 font-mono text-sm font-bold text-status-ok">
                              {formatBRL(payment.amount_cents / 100)}
                            </span>
                          </div>

                          {isGateway && (
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              {safePspReceipt && !effectiveCharge?.is_sandbox && (
                                <a
                                  href={safePspReceipt}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-border bg-card text-xs font-medium text-foreground hover:bg-muted transition-colors"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                  Abrir comprovante do provedor
                                </a>
                              )}
                              {!safePspReceipt && !effectiveCharge?.is_sandbox && canWriteCharges && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={Boolean(refreshingReceiptId)}
                                  onClick={() => void handleRefreshPaymentReceipt(payment.id)}
                                >
                                  {busyRefresh ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
                                  Buscar comprovante no provedor
                                </Button>
                              )}
                              {!safePspReceipt && effectiveCharge?.is_sandbox && (
                                <span className="text-muted-foreground">Pagamento simulado (sem comprovante externo real).</span>
                              )}
                              {(payment.gateway_fee_cents ?? 0) > 0 && (
                                <span className="text-muted-foreground">
                                  Tarifa: <strong className="text-foreground font-mono">{formatCentsBRL(payment.gateway_fee_cents ?? 0)}</strong>
                                </span>
                              )}
                            </div>
                          )}

                          {resolvedProofUrl && (
                            <FinancialProofCard
                              url={resolvedProofUrl}
                              title={isRecoveredProof ? "Comprovante recuperado do histórico" : "Comprovante da baixa manual"}
                            />
                          )}

                          {resolvedNote && (
                            <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                              <strong className="text-foreground">Observação:</strong> {resolvedNote}
                            </p>
                          )}

                          {!isGateway && !resolvedProofUrl && (
                            <p className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                              Baixa manual registrada sem comprovante anexado.
                            </p>
                          )}

                          {allocations.length > 0 ? (
                            <div className="mt-3 overflow-hidden rounded-lg border border-border">
                              {allocations.map((allocation, allocationIndex) => {
                                const item = charge.line_items?.find((candidate) => candidate.id === allocation.charge_item_id);
                                return (
                                  <div
                                    key={allocation.id || `${allocation.charge_item_id}-${allocationIndex}`}
                                    className={clsx("flex items-start justify-between gap-3 px-3 py-2", allocationIndex !== 0 && "border-t border-border")}
                                  >
                                    <div className="min-w-0">
                                      <p className="text-xs font-bold text-foreground">
                                        {item?.description || `Item ${allocation.charge_item_id}`}
                                      </p>
                                      <p className="text-xs text-muted-foreground">
                                        {ALLOCATION_TYPE_LABEL[allocation.allocation_type] || allocation.allocation_type}
                                        {" · "}Beneficiário: {partyLabel(allocation.beneficiary_party_id, charge, ownerLabel)}
                                      </p>
                                      {allocation.rule_version_id && (
                                        <TooltipText
                                          text={allocation.rule_version_id}
                                          className="block truncate font-mono text-caption text-muted-foreground"
                                        >
                                          Regra {shortRef(allocation.rule_version_id)}
                                        </TooltipText>
                                      )}
                                    </div>
                                    <span className="shrink-0 font-mono text-xs font-bold text-foreground">
                                      {formatBRL(allocation.amount_cents / 100)}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="mt-3 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                              Pagamento sem composição econômica registrada (legado).
                            </p>
                          )}

                          {allocations.length > 0 && (
                            <p className={clsx("mt-2 text-right text-xs", allocationMismatch ? "font-bold text-status-warning" : "text-muted-foreground")}>
                              Alocado: {formatBRL(allocatedCents / 100)} de {formatBRL(payment.amount_cents / 100)}
                            </p>
                          )}
                        </div>
                      );
                    })}
                    {recoveredEvidences
                      .filter((ev) => !usedAuditIds.has(ev.id) && typeof ev.metadata?.proof_url === "string" && ev.metadata.proof_url)
                      .map((ev) => (
                        <FinancialProofCard
                          key={ev.id}
                          url={String(ev.metadata!.proof_url)}
                          title={`Comprovante recuperado do histórico (${formatDateTime(ev.created_at)})`}
                        />
                      ))}
                  </div>
                </Section>
                );
              })()}

              {charge.reminders_sent && charge.reminders_sent.length > 0 && (
                <Section title={`Lembretes Enviados (${charge.reminders_sent.length})`}>
                  <div className="col-span-2 space-y-2">
                    {charge.reminders_sent.map((r, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
                        <HistoryIcon className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <div>
                          <span className="font-bold text-foreground">{formatDateTime(r.sent_at)}</span>
                          {r.channels?.length > 0 && <span> · {r.channels.join(", ")}</span>}
                          {r.sent_by_label && <span> · por {r.sent_by_label}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </Section>
              )}

              <Section title="Metadados">
                <FactCell icon={Calendar} label="Criado em" value={formatDateTime(charge.created_at)} />
                <FactCell icon={Calendar} label="Atualizado em" value={formatDateTime(charge.updated_at)} />
              </Section>
            </div>

            <div className="px-6 py-4 border-t border-border bg-muted/30 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
              <Button variant="ghost" size="sm" onClick={onClose} className="shrink-0 self-start sm:self-auto">
                Fechar
              </Button>
              <div className="flex items-center gap-2 flex-wrap justify-start sm:justify-end">
                {canRepairIntermediation && (
                  <Button variant="outline" size="sm" onClick={() => setRepairOpen(true)}>
                    <Wrench className="w-4 h-4" /> Reparar alocações
                  </Button>
                )}
                {canGenerateOrReissue && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={generatingLink}
                    onClick={() => {
                      // Sandbox runs immediately (zero real-money risk); production always confirms first.
                      if (charge.is_sandbox) {
                        void executeGenerateLink(hasUsableLink);
                        return;
                      }
                      setConfirmLinkOpen({ force: hasUsableLink || isStaleLink });
                    }}
                  >
                    {generatingLink ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                    {hasUsableLink ? "Regerar link" : "Gerar link"}
                  </Button>
                )}
                {actions.length === 0 && !canRepairIntermediation ? (
                  <span className="text-xs text-muted-foreground italic">Nenhuma ação disponível para este status</span>
                ) : (
                  actions.map((a) => {
                    const meta = ACTION_META[a];
                    const Icon = meta.icon;
                    return (
                      <Button key={a} variant={meta.variant || "default"} size="sm" onClick={() => onAction(a, charge)}>
                        <Icon className="w-4 h-4" /> {meta.label}
                      </Button>
                    );
                  })
                )}
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>

    <ConfirmDialog
      open={Boolean(confirmLinkOpen && effectiveCharge)}
      variant={confirmLinkOpen?.force ? "warning" : "default"}
      title={confirmLinkOpen?.force ? "Gerar nova via do link de pagamento?" : "Emitir link de pagamento real?"}
      description={
        effectiveCharge
          ? [
              `Valor a cobrar: ${formatBRL(remainingAmountReais)}${effectiveCharge.gateway_context?.provider_display_name ? ` via ${effectiveCharge.gateway_context.provider_display_name}` : ""}.`,
              effectiveCharge.gateway_context?.enabled_methods?.length
                ? `Métodos: ${effectiveCharge.gateway_context.enabled_methods.join(", ")}.`
                : null,
              confirmLinkOpen?.force
                ? "O link anterior será substituído e (quando suportado pelo provedor) enfileirado para cancelamento."
                : null,
              effectiveCharge.gateway_context?.missing_payer_fields?.length
                ? `Atenção: dados do pagador incompletos (${effectiveCharge.gateway_context.missing_payer_fields.join(", ")}). Complete o cadastro antes de emitir.`
                : null,
              "Gerar o link não registra pagamento, não lança no razão contábil e não gera repasse.",
            ]
              .filter(Boolean)
              .join(" ")
          : ""
      }
      confirmLabel={confirmLinkOpen?.force ? "Gerar nova via" : "Confirmar emissão"}
      onCancel={() => setConfirmLinkOpen(null)}
      onConfirm={async () => {
        const force = Boolean(confirmLinkOpen?.force);
        setConfirmLinkOpen(null);
        await executeGenerateLink(force);
      }}
    />

    <CancelarCobrancaDialog
      open={repairOpen}
      title="Reparar alocação da intermediação"
      description="Use quando as primeiras cobranças foram baixadas antes de o plano de intermediação existir: a comissão do corretor não foi financiada e o repasse ao proprietário saiu cheio. A ação re-deriva as alocações, estorna e regrava o lançamento do recebimento e recalcula o repasse. É idempotente — se já estiver correto, nada muda."
      contextLine={charge ? `${charge.description} · ${charge.reference_month}` : undefined}
      confirmLabel="Reparar alocações"
      loadingText="Reparando..."
      minReasonLength={10}
      wide
      onCancel={() => setRepairOpen(false)}
      onConfirm={async (reason) => {
        if (!charge) return;
        try {
          await repairMutationHook.mutateAsync({ chargeId: charge.id, reason });
          setRepairOpen(false);
        } catch {
          // toast já tratado no hook; mantém o diálogo aberto para nova tentativa
        }
      }}
    />
    </>
  );
}

function FactCell({
  icon: Icon,
  label,
  value,
  accent,
}: {
  icon: typeof DollarSign;
  label: string;
  value: React.ReactNode;
  accent?: "ok" | "warning" | "critical";
}) {
  const color =
    accent === "ok"
      ? "text-status-ok"
      : accent === "warning"
        ? "text-status-warning"
        : accent === "critical"
          ? "text-status-critical"
          : "text-foreground";
  return (
    <div>
      <p className="text-xs font-bold text-muted-foreground mb-1">{label}</p>
      <div className={clsx("flex items-center gap-2 text-sm font-bold", color)}>
        <Icon className={clsx("w-4 h-4 shrink-0", accent ? color : "text-primary-600")} />
        <span className="truncate" title={typeof value === "string" ? value : undefined}>
          {value || "—"}
        </span>
      </div>
    </div>
  );
}

function RowKV({
  label,
  value,
  accent,
  totalStyle,
}: {
  label: string;
  value: React.ReactNode;
  accent?: "ok" | "warning";
  totalStyle?: boolean;
}) {
  const color = accent === "ok" ? "text-status-ok" : accent === "warning" ? "text-status-warning" : "text-foreground";
  return (
    <div className={clsx("flex justify-between items-center", totalStyle ? "text-base" : "text-sm")}>
      <span className={clsx(totalStyle ? "font-bold text-foreground" : "text-muted-foreground")}>{label}</span>
      <span className={clsx("font-bold", totalStyle ? "text-primary-600 text-xl" : color)}>{value}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">{title}</h3>
      <div className="grid grid-cols-2 gap-4">{children}</div>
    </div>
  );
}

function BreakdownRow({
  label,
  value,
  negative,
  prefix,
  tone,
  bold,
}: {
  label: string;
  value: number;
  negative?: boolean;
  prefix?: string;
  tone?: "ok" | "primary" | "warning" | "muted";
  bold?: boolean;
}) {
  const color =
    tone === "ok"
      ? "text-status-ok"
      : tone === "primary"
        ? "text-primary-700"
        : tone === "warning"
          ? "text-status-warning"
          : tone === "muted"
            ? "text-muted-foreground"
            : "text-foreground";
  const abs = Math.abs(value);
  const sign = negative ? "− " : prefix ? `${prefix} ` : "";
  return (
    <div className={clsx("flex items-start justify-between gap-3 px-3 py-2 text-sm border-t border-border first:border-t-0")}>
      <span className="min-w-0 text-muted-foreground">{label}</span>
      <span className={clsx("shrink-0 font-mono font-bold tabular-nums", color, bold && "text-base")}>
        {sign}
        {abs.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
      </span>
    </div>
  );
}
