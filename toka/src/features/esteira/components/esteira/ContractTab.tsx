import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, Check, CheckCircle2, ChevronsUpDown, Clock, CreditCard, Download, Eye, ExternalLink, FileCheck, FileSignature, FileText, Loader2, Lock, Maximize2, Minimize2, Plus, Send, User, UserPlus, X } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "../../../../shared/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "../../../../shared/ui/command";
import { PreviewVariableForm } from "../../../../shared/components/contract-editor/PreviewVariableForm";
import { useDealsContext } from "../../../../shared/context/DealsContext";
import { useDealContractMutationsContext } from "../../../../shared/context/DealContractMutationsContext";
import { useDealChecklistsContext } from "../../../../shared/context/DealChecklistsContext";
import { dealService, DealDTO, Proposal } from "../../../../shared/services/deal.service";
import { leadService, ApiLead } from "../../../../shared/services/lead.service";
import { contractService } from "../../../../shared/services/contract.service";
import { signatureService } from "../../../../shared/services/signature.service";
import type { Contract, CreateContractRequest, SendForSignatureRequest, SignatureEnvelope, SignatureEnvelopeSigner, SignerAuthMethod } from "../../../../shared/contracts/types";
import { SignatureStatusBadge } from "../../../../shared/components/signature/SignatureStatusBadge";
import { SignedDocumentsSection } from "../../../../shared/components/signature/SignedDocumentsSection";
import { SignerFormModal, type SignerFormValues } from "../../../../shared/components/signature/SignerFormModal";
import { SendForSignatureModal, type SignerPatch } from "../../../../shared/components/signature/SendForSignatureModal";
import { SigningGroupBadge } from "../../../../shared/components/signature/SigningGroupBadge";
import { useWsSubscription } from "../../../../shared/ws/useWsSubscription";
import { rentalChargeConfigService } from "../../../../shared/services/rentalChargeConfig.service";
import { saleBillingPlanService, SaleBillingPlanDraft } from "../../../../shared/services/saleBillingPlan.service";
import { BillingPlanWizard } from "../../../../shared/components/BillingPlanWizard";
import { propertyService, PropertyDTO } from "../../../../shared/services/property.service";
import { brokerService, BrokerDTO } from "../../../../shared/services/broker.service";
import { templateService, ContractTemplate } from "../../../../shared/services/template.service";
import type { FirstChargeType } from "../../../../shared/rentals/types";
import { unwrapApiData } from "../../../../shared/services/api";
import { fillDocxTemplate, base64ToFile } from "../../../../shared/utils/docx";
import { buildRoleLegacy as buildRoleLegacyUtil, toPartyLoopItem as toPartyLoopItemUtil } from "../../../../shared/utils/contractParties";
import { capitalizeFirst, currencyToWordsBRL, formatCurrencyBRL, formatISODateBR } from "../../../../shared/utils/format";
import { formatPhoneBR } from "../../../../shared/utils/masks";
import { logger } from "../../../../lib/logger";
import { SuperDocEditor, SuperDocRef } from "@superdoc-dev/react";
import "@superdoc-dev/react/style.css";
import { flags } from "../../../../shared/config/flags";
import { Button } from "../../../../shared/ui/button";
import { StatusDot, StatusPill, type StatusTone } from "./PanelPrimitives";

/**
 * Local helper for the "blocking requirement" cards at the top of the tab
 * (Partes primárias, Documentos pendentes, Aceite de proposta). Three cards
 * shared the same shape but were inline duplicated — extracting them keeps
 * the visual rhythm consistent and removes ~50 lines of repetition.
 */
function RequirementCard({
  eyebrow,
  status,
  hint,
  blocking,
  ctaLabel,
  onCta,
}: {
  eyebrow: string;
  status: string;
  hint?: string;
  blocking: boolean;
  ctaLabel?: string;
  onCta?: () => void;
}) {
  const tone: StatusTone = blocking ? "warning" : "ok";
  return (
    <div className={clsx(
      "p-4 rounded-2xl border shadow-sm flex items-start justify-between gap-3",
      blocking ? "bg-status-warning-soft border-status-warning/30" : "bg-card border-border",
    )}>
      <div className="min-w-0 flex items-start gap-2.5">
        <StatusDot tone={tone} className="mt-1.5" />
        <div>
          <p className="text-micro font-bold text-muted-foreground uppercase tracking-wide">{eyebrow}</p>
          <p className={clsx("mt-0.5 text-sm font-bold", blocking ? "text-status-warning" : "text-foreground")}>{status}</p>
          {hint && blocking && <p className="text-caption text-status-warning/85 mt-0.5">{hint}</p>}
        </div>
      </div>
      {blocking && ctaLabel && onCta && (
        <Button
          size="sm"
          variant="outline"
          className="h-8 border-status-warning/30 text-status-warning hover:bg-status-warning-soft shrink-0"
          onClick={onCta}
        >
          {ctaLabel}
        </Button>
      )}
    </div>
  );
}

type TabType = "proposta" | "partes" | "documentacao" | "analise" | "contrato";

const ROLE_LABEL: Record<string, string> = {
  tenant: "Inquilino",
  buyer: "Comprador",
  owner: "Proprietário",
  guarantor: "Fiador/Avalista",
  witness: "Testemunha",
  spouse: "Cônjuge",
  attorney: "Procurador",
  legal_representative: "Representante legal",
  guardian: "Tutor",
  curator: "Curador",
};

// Contract status badge config moved to SignatureStatusBadge (single source
// of truth shared with portal + DealPartiesSection). See the canonical
// mapping in toka/src/shared/components/signature/SignatureStatusBadge.tsx.

export function ContractTab({
  dealDetails,
  onRefresh,
  onGoToTab,
}: {
  dealDetails: DealDTO | null;
  onRefresh: () => void;
  onGoToTab: (t: TabType) => void;
}) {
  const { createContractFromDeal } = useDealContractMutationsContext();
  const { inviteSigner } = useDealsContext();
  const { dealChecklists } = useDealChecklistsContext();
  const navigate = useNavigate();
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState(dealDetails?.type === "SALE" ? "comprador" : "inquilino");
  const [isFullScreen, setIsFullScreen] = useState(false);

  const [buyerLead, setBuyerLead] = useState<ApiLead | null>(null);
  const [sellerLead, setSellerLead] = useState<ApiLead | null>(null);
  const [brokersById, setBrokersById] = useState<Record<string, BrokerDTO>>({});
  const [ownerLeadsById, setOwnerLeadsById] = useState<Record<string, ApiLead>>({});

  const [contract, setContract] = useState<Contract | null>(null);
  const [property, setProperty] = useState<PropertyDTO | null>(null);
  const [sendingForSignature, setSendingForSignature] = useState(false);
  const [sendForSignatureOpen, setSendForSignatureOpen] = useState(false);

  // FASE C — billing plan draft (SALE pré-assinatura). O draft é
  // gravado pelo BillingPlanWizard em mode='draft' e consumido pelo
  // handler contract.signed para materializar o SaleBillingPlan real.
  // Quando ausente, o handler cai no fallback SINGLE (à vista) com
  // warning no log + aviso visual aqui.
  const [showBillingDraftWizard, setShowBillingDraftWizard] = useState(false);
  const [billingDraft, setBillingDraft] = useState<SaleBillingPlanDraft | null>(null);

  // Carrega o draft ativo do deal (somente SALE). Re-busca sempre que o
  // deal muda ou após o wizard salvar (via refreshBillingDraft).
  const refreshBillingDraft = useMemo(() => {
    return () => {
      if (!dealDetails?.id || dealDetails?.type !== "SALE") {
        setBillingDraft(null);
        return;
      }
      saleBillingPlanService
        .getDraft(dealDetails.id)
        .then((d) => setBillingDraft(d))
        .catch(() => setBillingDraft(null));
    };
  }, [dealDetails?.id, dealDetails?.type]);

  useEffect(() => {
    refreshBillingDraft();
  }, [refreshBillingDraft]);
  const todayDate = new Date().toISOString().split("T")[0];
  const addMonthsToDate = (dateStr: string, months: number): string => {
    const d = new Date(`${dateStr}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return "";
    d.setUTCMonth(d.getUTCMonth() + months);
    return d.toISOString().split("T")[0];
  };

  const [rentalStartDate, setRentalStartDate] = useState<string>(todayDate);
  const [rentalEndDate, setRentalEndDate] = useState<string>(() => addMonthsToDate(todayDate, 30));
  // Track whether the user has manually edited the end date so we can keep
  // the field synced to the 30-month default while the start date is the
  // only thing changing, but stop auto-updating once they take ownership.
  const rentalEndUserEdited = useRef(false);
  const [defaultDueDay, setDefaultDueDay] = useState<number>(7);
  const [firstChargeType, setFirstChargeType] = useState<FirstChargeType>("same_month_pro_rata");
  const [firstChargeDate, setFirstChargeDate] = useState<string>(todayDate);

  const computedEndDate = addMonthsToDate(rentalStartDate, 30);

  useEffect(() => {
    if (rentalEndUserEdited.current) return;
    if (!computedEndDate) return;
    setRentalEndDate(computedEndDate);
  }, [computedEndDate]);

  useEffect(() => {
    if (!dealDetails) return;
    if (dealDetails.customer_id) {
      leadService
        .getById(dealDetails.customer_id)
        .then((data) => setBuyerLead(data))
        .catch(() => logger.debug("Could not fetch buyer lead details"));
    }
  }, [dealDetails]);

  useEffect(() => {
    if (!dealDetails) return;
    if (dealDetails.owner_id) {
      leadService
        .getById(dealDetails.owner_id)
        .then((data) => setSellerLead(data))
        .catch(() => logger.debug("Could not fetch seller lead details"));
    }
  }, [dealDetails]);

  useEffect(() => {
    const ownerIds = property?.owners?.map((o) => o.id).filter(Boolean) || [];
    if (ownerIds.length === 0) {
      setOwnerLeadsById({});
      return;
    }

    const uniqueOwnerIds = Array.from(new Set(ownerIds));
    Promise.all(uniqueOwnerIds.map((id) => leadService.getById(id).then((data) => ({ id, data })).catch(() => null))).then((results) => {
      const next: Record<string, ApiLead> = {};
      for (const r of results) {
        if (!r?.data) continue;
        next[r.id] = r.data;
      }
      setOwnerLeadsById(next);
    });
  }, [property?.id, property?.owners?.length]);

  useEffect(() => {
    const ids = new Set<string>();
    if (dealDetails?.broker_id) ids.add(dealDetails.broker_id);
    for (const p of dealDetails?.broker_participations || []) ids.add(p.broker_id);
    for (const b of property?.capturing_brokers || []) ids.add(b.id);

    const missing = Array.from(ids).filter((id) => id && !brokersById[id]);
    if (missing.length === 0) return;

    Promise.all(missing.map((id) => brokerService.getById(id).then((res) => ({ id, data: unwrapApiData<BrokerDTO>(res) })).catch(() => null))).then(
      (results) => {
        const next = { ...brokersById };
        let changed = false;
        for (const r of results) {
          if (!r?.data) continue;
          next[r.id] = r.data;
          changed = true;
        }
        if (changed) setBrokersById(next);
      },
    );
  }, [dealDetails?.id, property?.id, property?.capturing_brokers?.length, dealDetails?.broker_participations?.length, brokersById]);

  const [loadingContract, setLoadingContract] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [showPreview, setShowPreview] = useState(false);
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [showVariableForm, setShowVariableForm] = useState(false);
  const [autoFilledData, setAutoFilledData] = useState<Record<string, any>>({});
  const editorRef = useRef<SuperDocRef>(null);

  const signers = dealDetails?.signers || [];
  const proposals = dealDetails?.proposals || [];
  const latestProposal = proposals.length > 0 ? proposals[proposals.length - 1] : null;
  const parties = dealDetails?.parties ?? [];
  const customerRole = dealDetails?.type === "RENT" ? "tenant" : "buyer";
  const primaryCustomer = parties.find((p) => p.role === customerRole && p.is_primary);
  const primaryOwner = parties.find((p) => p.role === "owner" && p.is_primary);
  const acceptedBy = latestProposal?.accepted_by ?? [];
  const isAcceptedBy = (partyId?: string) => !!partyId && acceptedBy.some((a) => a.party_id === partyId);
  // Required = configured on the party (signature_required) or fallback to is_primary,
  // limited to the customer/owner roles that actually accept proposals.
  const requiredPartyIDs = parties
    .filter((p) => (p.signature_required ?? p.is_primary))
    .filter((p) => p.role === customerRole || p.role === "owner")
    .map((p) => p.id);
  const requiredAccepted = requiredPartyIDs.length > 0 && requiredPartyIDs.every((id) => isAcceptedBy(id));
  const canProceedContract = !flags.multiPartyUI || !latestProposal || latestProposal.status === "ACCEPTED" || requiredAccepted;

  const isMultiParty = !!(flags.multiPartyUI && parties.length > 0);
  const checklist = dealDetails?.id ? (dealChecklists[dealDetails.id] ?? []) : [];
  const pendingDocs = checklist.filter((i) => (i.status === "pending" || i.status === "rejected") && !i.solicited).length;
  const requiredSigners = signers.filter((s) => s.is_required ?? true);
  const signersCount = signers.length;
  const requiredSignersCount = requiredSigners.length;
  const missingPrimaries = isMultiParty && (!primaryCustomer || !primaryOwner);

  const signerRoleLabel: Record<string, string> = {
    comprador: "Comprador",
    vendedor: "Vendedor",
    inquilino: "Inquilino",
    locatario: "Locatário",
    locador: "Locador",
    proprietario: "Proprietário",
    fiador: "Fiador",
    avalista: "Avalista",
    testemunha: "Testemunha",
    conjuge: "Cônjuge",
    procurador: "Procurador",
    representante_legal: "Representante legal",
    tutor: "Tutor",
    curador: "Curador",
  };

  const roleOrder = (dealDetails?.type === "SALE"
    ? (["comprador", "vendedor", "avalista", "procurador", "representante_legal", "conjuge", "testemunha"] as const)
    : (["inquilino", "locatario", "proprietario", "locador", "fiador", "procurador", "representante_legal", "conjuge", "testemunha"] as const)) as unknown as string[];

  const signersByRole = signers.reduce<Record<string, typeof signers>>((acc, s) => {
    const k = (s.role ?? "").toLowerCase();
    acc[k] = [...(acc[k] ?? []), s];
    return acc;
  }, {});

  useEffect(() => {
    templateService
      .list()
      .then((data) => {
        setTemplates(data || []);
        if (data && data.length > 0) {
          setSelectedTemplateId(data[0].id);
        }
      })
      .catch((err) => console.error("Error loading templates", err));
  }, []);

  useEffect(() => {
    if (!dealDetails?.id) return;
    setLoadingContract(true);
    contractService
      .listByDeal(dealDetails.id)
      .then((contracts) => {
        setContract(contracts?.length > 0 ? contracts[0] : null);
      })
      .catch(() => setContract(null))
      .finally(() => setLoadingContract(false));
  }, [dealDetails?.id]);

  // Envelope state — used to expose admin operations like Reconcile.
  // Loaded when the contract is in a signature flow OR when the contract
  // is already SIGNED but the deal-side Signers projection still shows
  // pending entries. The second case is the recovery path for the drift
  // bug — without it, operators can't reach the Reconciliar button on a
  // deal whose contract finished but whose badge stayed 0/N. See audit
  // §8.5/§8.10.
  const [envelope, setEnvelope] = useState<SignatureEnvelope | null>(null);
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const envelopeFlowStatuses = ["PENDING_SIGNATURE", "PARTIALLY_SIGNED"];
  const dealHasPendingSigners = useMemo(() => {
    const signers = dealDetails?.signers ?? [];
    if (signers.length === 0) return false;
    return signers.some((s) => (s as any)?.status && (s as any).status !== "SIGNED" && (s as any).status !== "REJECTED");
  }, [dealDetails?.signers]);
  const shouldLoadEnvelope = useMemo(() => {
    if (!contract?.id) return false;
    if (envelopeFlowStatuses.includes(contract.status as string)) return true;
    // Recovery path: contract reports SIGNED but the projection didn't
    // follow — surface the Reconciliar button so operators can heal it.
    if (contract.status === "SIGNED" && dealHasPendingSigners) return true;
    return false;
  }, [contract?.id, contract?.status, dealHasPendingSigners]);
  useEffect(() => {
    if (!shouldLoadEnvelope) {
      setEnvelope(null);
      return;
    }
    signatureService
      .getByContract(contract!.id)
      .then((env) => setEnvelope(env))
      .catch(() => setEnvelope(null));
  }, [shouldLoadEnvelope, contract?.id]);

  const handleReconcile = async () => {
    if (!envelope?.id || reconcileBusy) return;
    setReconcileBusy(true);
    try {
      // Step 1: pull canonical state from Clicksign and republish events.
      // Updates the local envelope row and re-emits the matching domain
      // events so any downstream subscriber that missed earlier deliveries
      // gets another chance.
      const updated = await signatureService.reconcile(envelope.id);
      setEnvelope(updated);

      // Step 2: explicitly force a deal-side projection sync. Step 1
      // depends on event redelivery to update Deal.Signers — if that
      // chain is broken (which is exactly the drift symptom the operator
      // is hitting), the badge stays 0/2 even after the success toast.
      // Calling reconcileSigners runs the same SyncDealSignersFromActiveContract
      // the gate uses, so the next "Concluído" attempt sees fresh data.
      if (dealDetails?.id) {
        try {
          await dealService.reconcileSigners(dealDetails.id);
        } catch (dealErr) {
          logger.error("deal-side reconcile failed", dealErr);
          // Don't surface a second toast — the signature reconcile
          // already succeeded; the deal-side error is recoverable via
          // a second click or the admin endpoint.
        }
      }

      toast.success("Status sincronizado.");
      if (onRefresh) onRefresh();
    } catch (e) {
      logger.error("reconcile failed", e);
      toast.error("Não foi possível sincronizar agora. Tente novamente em instantes.");
    } finally {
      setReconcileBusy(false);
    }
  };

  // Cancel needs a confirmation step because Clicksign rejects cancel as a
  // terminal action — there's no undo on the provider side. Resend operations
  // are non-destructive so they fire immediately on click.
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [resendAllBusy, setResendAllBusy] = useState(false);
  const [resendingSignerId, setResendingSignerId] = useState<string | null>(null);

  const handleCancel = async () => {
    if (!envelope?.id || cancelBusy) return;
    setCancelBusy(true);
    try {
      const updated = await signatureService.cancel(envelope.id);
      setEnvelope(updated);
      toast.success("Assinatura cancelada.");
      setCancelConfirmOpen(false);
      if (onRefresh) onRefresh();
    } catch (e) {
      logger.error("cancel envelope failed", e);
      toast.error("Não foi possível cancelar agora. Tente novamente em instantes.");
    } finally {
      setCancelBusy(false);
    }
  };

  const handleResendAll = async () => {
    if (!envelope?.id || resendAllBusy) return;
    setResendAllBusy(true);
    try {
      await signatureService.resend(envelope.id);
      toast.success("Notificações reenviadas para todos os pendentes.");
    } catch (e) {
      logger.error("resend envelope failed", e);
      toast.error("Não foi possível reenviar agora. Tente novamente em instantes.");
    } finally {
      setResendAllBusy(false);
    }
  };

  const handleResendSigner = async (signerId: string) => {
    if (!envelope?.id || resendingSignerId) return;
    setResendingSignerId(signerId);
    try {
      await signatureService.resend(envelope.id, signerId);
      toast.success("Notificação reenviada.");
    } catch (e) {
      logger.error("resend signer failed", e);
      toast.error("Não foi possível reenviar para este assinante.");
    } finally {
      setResendingSignerId(null);
    }
  };

  const envelopeIsActive = envelope?.status === "RUNNING" || envelope?.status === "PARTIALLY_SIGNED";
  const envelopeHasPendingSigner = envelope?.signers?.some((s) => (s.status ?? "").toUpperCase() !== "SIGNED") ?? false;

  // A signed contract's legal artifact is the Clicksign PDF, not the editable
  // DOCX draft. When true, the Contrato tab swaps the draft preview/download
  // for SignedDocumentsSection (the signed-PDF viewer).
  const contractSigned = (contract?.status ?? "").toString().toUpperCase() === "SIGNED";

  // Source-of-truth lookups for signer status. The deal.signers projection
  // can lag behind the Clicksign envelope (event delivery, ID drift, etc.),
  // which paints the UI with stale "Pendente" badges even after the contract
  // has been marked SIGNED. We always prefer the envelope's signer record
  // (match by signer_id, then by email) when it reports a terminal status.
  const envelopeSignerById = new Map<string, SignatureEnvelopeSigner>();
  const envelopeSignerByEmail = new Map<string, SignatureEnvelopeSigner>();
  for (const s of envelope?.signers ?? []) {
    if (s.signer_id) envelopeSignerById.set(s.signer_id, s);
    if (s.email) envelopeSignerByEmail.set(s.email.toLowerCase(), s);
  }
  const effectiveSignerStatus = (s: { id?: string; email?: string; status?: string }): string => {
    const envSig =
      (s.id ? envelopeSignerById.get(s.id) : undefined) ??
      (s.email ? envelopeSignerByEmail.get(s.email.toLowerCase()) : undefined);
    const envStatus = (envSig?.status ?? "").toUpperCase();
    if (envStatus === "SIGNED" || envStatus === "REFUSED") return envStatus;
    return (s.status ?? "PENDING").toUpperCase();
  };

  // Signing-order helpers. `group` is canonical on the envelope (we mirror it
  // back via Reconcile/webhooks), so we read it from there and fall back to
  // the contract.signatory record for envelopes that haven't been touched
  // since the multi-doc rollout.
  const groupForSigner = (s: { id?: string; email?: string }): number => {
    const envSig =
      (s.id ? envelopeSignerById.get(s.id) : undefined) ??
      (s.email ? envelopeSignerByEmail.get(s.email.toLowerCase()) : undefined);
    if (envSig?.group != null && envSig.group > 0) return envSig.group;
    const contractSig = contract?.signatories.find(
      (cs) => cs.id === s.id || (s.email && cs.email && cs.email.toLowerCase() === s.email.toLowerCase()),
    );
    return contractSig?.group ?? 0;
  };

  // activeGroup is the lowest signing-order group that still has a pending
  // signer in the envelope. Used to highlight which group is "now" and to
  // gray out the future groups. Returns 0 when ordering isn't configured
  // (legacy parallel envelopes) or when every grouped signer has finished.
  const activeGroup = (() => {
    const pendingGroups = (envelope?.signers ?? [])
      .filter((s) => (s.group ?? 0) > 0 && (s.status ?? "").toUpperCase() !== "SIGNED")
      .map((s) => s.group ?? 0);
    if (pendingGroups.length === 0) return 0;
    return Math.min(...pendingGroups);
  })();
  const hasSigningOrder = (envelope?.signers ?? []).some((s) => (s.group ?? 0) > 0);

  const signedCount = signers.filter((s) => effectiveSignerStatus(s) === "SIGNED").length;
  const signedRequiredCount = requiredSigners.filter((s) => effectiveSignerStatus(s) === "SIGNED").length;
  // Modal state for edit/add signer flows. signerEditing carries the signer
  // the operator clicked Edit on; null means the add modal is open.
  const [signerEditing, setSignerEditing] = useState<SignatureEnvelopeSigner | null>(null);
  const [envelopeAddOpen, setEnvelopeAddOpen] = useState(false);

  const handleEditSignerSubmit = async (values: SignerFormValues) => {
    if (!envelope?.id || !signerEditing) return;
    const updated = await signatureService.editSigner(envelope.id, signerEditing.signer_id, {
      name: values.name,
      email: values.email,
      phone_number: values.phone_number,
      documentation: values.documentation,
      birthday: values.birthday,
    });
    setEnvelope(updated);
    toast.success("Signatário atualizado.");
    if (onRefresh) onRefresh();
  };

  const handleAddSignerToEnvelope = async (values: SignerFormValues) => {
    if (!envelope?.id) return;
    const updated = await signatureService.addSigner(envelope.id, {
      name: values.name,
      email: values.email,
      phone_number: values.phone_number,
      documentation: values.documentation,
      birthday: values.birthday,
      role: values.role,
      auth: values.auth,
    });
    setEnvelope(updated);
    toast.success("Signatário adicionado ao envelope.");
    if (onRefresh) onRefresh();
  };

  const findEnvelopeSigner = (signerId: string): SignatureEnvelopeSigner | undefined =>
    envelope?.signers?.find((s) => s.signer_id === signerId);

  // Realtime: refresh deal+contract+envelope when toca-signature publishes
  // signature.* events (broadcast via toca-comm → WS as "signature_update").
  //
  // We filter by contract_id (always present in the payload — see
  // pkg/events/contracts/signature_events.go) rather than envelope_id, because
  // local `envelope` state is null whenever the contract is outside the active
  // signing window. The SIGNED transition itself clears envelope first, and
  // late-arriving signer_signed / envelope_finished events used to be dropped
  // by the old `if (!envelope?.id) return` guard — leaving dealDetails.signers
  // permanently stale with "Pendente" badges in the admin sidebar.
  useWsSubscription("signature_update", (evt) => {
    if (!contract?.id) return;
    if (evt.payload?.contract_id !== contract.id) return;

    // Re-fetch the contract so contract.status reflects the SIGNED transition.
    // Without this, the envelope useEffect above stays on PENDING_SIGNATURE and
    // the "Minuta Gerada" header badge lags behind the truth.
    if (dealDetails?.id) {
      contractService
        .listByDeal(dealDetails.id)
        .then((contracts) => {
          if (contracts?.length) setContract(contracts[0]);
        })
        .catch(() => {
          /* keep last known contract */
        });
    }

    // Only refetch envelope while one is mounted; once the contract is SIGNED
    // the envelope state clears and getByContract isn't needed.
    if (envelope?.id) {
      signatureService
        .getByContract(contract.id)
        .then((env) => setEnvelope(env))
        .catch(() => {
          /* silent — UI keeps the last known state */
        });
    }
    if (onRefresh) onRefresh();
  });

  useEffect(() => {
    if (!dealDetails?.property_id) return;
    propertyService
      .getById(dealDetails.property_id)
      .then((data) => setProperty(unwrapApiData(data)))
      .catch((err) => console.error("Error loading property", err));
  }, [dealDetails?.property_id]);

  const buildVariableData = (): Record<string, any> => {
    if (!dealDetails) return {};

    const PLACEHOLDER = "______________________";
    const isRentalDeal = dealDetails.type === "RENT";

    let formattedAddress = "N/A";
    if (property?.address) {
      const { street, number, complement, neighborhood, city, state } = property.address;
      const postal = (property.address as any).postalCode ?? (property.address as any).postal_code ?? "";
      formattedAddress = `${street}, ${number}${complement ? " - " + complement : ""}, ${neighborhood}, ${city} - ${state}, CEP ${postal}`;
    }

    const parties = dealDetails.parties || [];
    const tenants = parties.filter((p) => p.role === "tenant");
    const buyers = parties.filter((p) => p.role === "buyer");
    const owners = parties.filter((p) => p.role === "owner");
    const guarantors = parties.filter((p) => p.role === "guarantor");
    const witnesses = parties.filter((p) => p.role === "witness");
    const spouses = parties.filter((p) => p.role === "spouse");
    const attorneys = parties.filter((p) => p.role === "attorney");
    const legalReps = parties.filter((p) => p.role === "legal_representative");
    const guardians = parties.filter((p) => p.role === "guardian");
    const curators = parties.filter((p) => p.role === "curator");

    const primaryTenant = tenants.find((p) => p.is_primary) || tenants[0];
    const primaryBuyer = buyers.find((p) => p.is_primary) || buyers[0];
    const primaryOwner = owners.find((p) => p.is_primary) || owners[0];

    const buyerSigner = signers.find((s) => s.role.toLowerCase() === "comprador" || s.role.toLowerCase() === "inquilino");
    const sellerSigner = signers.find((s) => s.role.toLowerCase() === "vendedor" || s.role.toLowerCase() === "proprietario");

    const buyerParty = isRentalDeal ? primaryTenant : primaryBuyer;
    const sellerParty = primaryOwner;

    const buyerName = buyerParty?.name || buyerSigner?.name || buyerLead?.name || PLACEHOLDER;
    const buyerEmail = buyerParty?.email || buyerSigner?.email || buyerLead?.email || PLACEHOLDER;
    const buyerPhone = buyerParty?.phone || buyerLead?.phone || PLACEHOLDER;

    const sellerName = sellerParty?.name || sellerSigner?.name || sellerLead?.name || PLACEHOLDER;
    const sellerEmail = sellerParty?.email || sellerSigner?.email || sellerLead?.email || PLACEHOLDER;
    const sellerPhone = sellerParty?.phone || sellerLead?.phone || PLACEHOLDER;

    const proposal: Proposal | undefined = dealDetails.proposals?.[0];
    const dealValue = dealDetails.value || 0;
    const downPayment = proposal?.down_payment || 0;
    const installments = proposal?.installments || 1;
    const financedValue = Math.max(dealValue - downPayment, 0);
    const installmentValue = installments > 0 ? financedValue / installments : 0;

    const commissionPct = dealDetails.commission || 0;
    const commissionValue = (dealValue * commissionPct) / 100;

    const firstChargeTypeLabel = firstChargeType === "same_month_pro_rata" ? "Mesmo mês (pro rata)" : "Próximo mês (acumulado)";

    const rentalEndBase = rentalEndDate || computedEndDate;
    const contractStartIso = isRentalDeal ? new Date(`${rentalStartDate}T00:00:00Z`).toISOString() : new Date().toISOString();
    const contractEndIso = isRentalDeal && rentalEndBase ? new Date(`${rentalEndBase}T00:00:00Z`).toISOString() : "";

    const firstChargeIso = isRentalDeal ? new Date(`${firstChargeDate}T00:00:00Z`).toISOString() : "";

    const computeNextDueDate = (baseDate: string, dueDay: number): string => {
      const base = new Date(baseDate);
      if (Number.isNaN(base.getTime())) return "";
      const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), 1));
      d.setUTCDate(dueDay);
      if (d <= base) d.setUTCMonth(d.getUTCMonth() + 1);
      return d.toISOString();
    };

    const standardDueIso = isRentalDeal && firstChargeIso ? computeNextDueDate(firstChargeIso, defaultDueDay) : "";

    const propertyTypeLabel =
      property?.property_type === "apartment"
        ? "Apartamento"
        : property?.property_type === "house"
          ? "Casa"
          : property?.property_type === "commercial"
            ? "Comercial"
            : property?.property_type === "land"
              ? "Terreno"
              : "";

    const listingTypeLabel =
      property?.listing_type === "sale" ? "Venda" : property?.listing_type === "rent" ? "Locação" : property?.listing_type === "exchange" ? "Permuta" : "";

    const propertySalePrice = property?.pricing?.sale_price?.current_amount ?? null;
    const propertyRentPrice = property?.pricing?.rent_price?.current_amount ?? null;
    const propertyCondoFee = property?.pricing?.condominium_fee?.current_amount ?? null;
    const propertyPropertyTax = property?.pricing?.property_tax?.current_amount ?? null;

    const dd = dealDetails.due_diligence;
    const checklist = dealDetails.checklist || [];
    const checklistPending = checklist.filter((i) => i.status === "PENDING" || i.status === "UPLOADED").length;
    const checklistApproved = checklist.filter((i) => i.status === "APPROVED").length;
    const checklistRejected = checklist.filter((i) => i.status === "REJECTED").length;
    const checklistPendingRequired = checklist.filter((i) => i.required && (i.status === "PENDING" || i.status === "UPLOADED")).length;

    const primaryBroker = dealDetails.broker_id ? brokersById[dealDetails.broker_id] : undefined;
    const participations = dealDetails.broker_participations || [];
    const captador = participations.find((p) => p.role === "captador");
    const visitador = participations.find((p) => p.role === "visitador");
    const fechamento = participations.find((p) => p.role === "fechamento");

    const participationToText = (p: typeof captador) => {
      if (!p) return "";
      const b = brokersById[p.broker_id];
      const name = b?.name || p.broker_id;
      const pct = typeof p.percentage === "number" ? `${p.percentage}%` : typeof p.commission === "number" ? `${p.commission}%` : "";
      return pct ? `${name} (${pct})` : name;
    };

    const brokerParticipationsSummary =
      [captador ? `captador: ${participationToText(captador)}` : "", visitador ? `visitador: ${participationToText(visitador)}` : "", fechamento ? `fechamento: ${participationToText(fechamento)}` : ""]
        .filter(Boolean)
        .join(" | ") || PLACEHOLDER;

    const propertyOwners = property?.owners || [];
    const propertyOwnerIds = propertyOwners.map((o) => o.id).filter(Boolean);
    const propertyOwnerNames =
      propertyOwners
        .map((o) => {
          const lead = ownerLeadsById[o.id];
          const name = lead?.name || o.id;
          const pct = typeof o.percentage === "number" ? ` (${o.percentage}%)` : "";
          return `${name}${pct}`;
        })
        .filter(Boolean)
        .join("; ") || PLACEHOLDER;

    const capturing = property?.capturing_brokers || [];
    const capturingSummary =
      capturing
        .map((c) => {
          const b = brokersById[c.id];
          const name = b?.name || c.id;
          return `${c.role}: ${name}`;
        })
        .join(" | ") || PLACEHOLDER;

    const buyerObj = {
      id: buyerParty?.id || "",
      name: buyerName,
      email: buyerEmail,
      phone: buyerPhone,
      document: PLACEHOLDER,
      address: PLACEHOLDER,
    };

    const sellerObj = {
      id: sellerParty?.id || "",
      name: sellerName,
      email: sellerEmail,
      phone: sellerPhone,
      document: PLACEHOLDER,
      address: PLACEHOLDER,
    };

    const tenantObj = isRentalDeal ? buyerObj : { id: "", name: PLACEHOLDER, email: PLACEHOLDER, phone: PLACEHOLDER, document: PLACEHOLDER, address: PLACEHOLDER };
    const landlordObj = isRentalDeal ? sellerObj : { id: "", name: PLACEHOLDER, email: PLACEHOLDER, phone: PLACEHOLDER, document: PLACEHOLDER, address: PLACEHOLDER };

    const partiesArray = parties.map((p) => ({
      id: p.id,
      lead_id: p.lead_id,
      account_id: p.account_id,
      name: p.name,
      email: p.email,
      phone: p.phone,
      document: p.document,
      role: p.role,
      is_primary: p.is_primary,
      share_pct: p.share_pct,
    }));

    const toPartyLoopItem = (p: any) => toPartyLoopItemUtil(p, PLACEHOLDER);
    const buildRoleLegacy = (singular: string, plural: string, arr: any[], primary: any) =>
      buildRoleLegacyUtil(singular, plural, arr, primary, PLACEHOLDER);

    const tenantsLegacy = buildRoleLegacy("tenant", "tenants", tenants, primaryTenant);
    const buyersLegacy = buildRoleLegacy("buyer", "buyers", buyers, primaryBuyer);
    const ownersLegacy = buildRoleLegacy("owner", "owners", owners, primaryOwner);
    const guarantorsLegacy = buildRoleLegacy("guarantor", "guarantors", guarantors, guarantors.find((p) => p.is_primary) || guarantors[0]);
    const witnessesLegacy = buildRoleLegacy("witness", "witnesses", witnesses, witnesses.find((p) => p.is_primary) || witnesses[0]);
    const spousesLegacy = buildRoleLegacy("spouse", "spouses", spouses, spouses.find((p) => p.is_primary) || spouses[0]);
    const attorneysLegacy = buildRoleLegacy("attorney", "attorneys", attorneys, attorneys.find((p) => p.is_primary) || attorneys[0]);
    const legalRepsLegacy = buildRoleLegacy("legal_representative", "legal_representatives", legalReps, legalReps.find((p) => p.is_primary) || legalReps[0]);
    const guardiansLegacy = buildRoleLegacy("guardian", "guardians", guardians, guardians.find((p) => p.is_primary) || guardians[0]);
    const curatorsLegacy = buildRoleLegacy("curator", "curators", curators, curators.find((p) => p.is_primary) || curators[0]);

    return {
      buyer_name: buyerName,
      buyer_email: buyerEmail,
      buyer_document: PLACEHOLDER,
      buyer_phone: buyerPhone,
      buyer_address: PLACEHOLDER,

      tenant_name: isRentalDeal ? buyerName : PLACEHOLDER,
      tenant_email: isRentalDeal ? buyerEmail : PLACEHOLDER,
      tenant_document: PLACEHOLDER,
      tenant_phone: isRentalDeal ? buyerPhone : PLACEHOLDER,
      tenant_address: PLACEHOLDER,

      seller_name: sellerName,
      seller_email: sellerEmail,
      seller_document: PLACEHOLDER,
      seller_phone: sellerPhone,
      seller_address: PLACEHOLDER,

      landlord_name: isRentalDeal ? sellerName : PLACEHOLDER,
      landlord_email: isRentalDeal ? sellerEmail : PLACEHOLDER,
      landlord_document: PLACEHOLDER,
      landlord_phone: isRentalDeal ? sellerPhone : PLACEHOLDER,
      landlord_address: PLACEHOLDER,

      buyer: buyerObj,
      seller: sellerObj,
      tenant: tenantObj,
      landlord: landlordObj,
      parties: partiesArray,
      buyers: buyers.map(toPartyLoopItem),
      tenants: tenants.map(toPartyLoopItem),
      owners: owners.map(toPartyLoopItem),
      guarantors: guarantors.map(toPartyLoopItem),
      witnesses: witnesses.map(toPartyLoopItem),
      spouses: spouses.map(toPartyLoopItem),
      attorneys: attorneys.map(toPartyLoopItem),
      legal_representatives: legalReps.map(toPartyLoopItem),
      guardians: guardians.map(toPartyLoopItem),
      curators: curators.map(toPartyLoopItem),

      ...tenantsLegacy,
      ...buyersLegacy,
      ...ownersLegacy,
      ...guarantorsLegacy,
      ...witnessesLegacy,
      ...spousesLegacy,
      ...attorneysLegacy,
      ...legalRepsLegacy,
      ...guardiansLegacy,
      ...curatorsLegacy,

      property_title: property?.title || "",
      property_display_id: property?.display_id || "",
      property_address: formattedAddress,
      property_street: property?.address?.street || "",
      property_number: property?.address?.number || "",
      property_complement: property?.address?.complement || "",
      property_neighborhood: property?.address?.neighborhood || "",
      property_city: property?.address?.city || "",
      property_state: property?.address?.state || "",
      property_zip: (property?.address as any)?.postalCode || (property?.address as any)?.postal_code || "",
      property_registration: PLACEHOLDER,
      property_area: property?.areas?.total_area_m2?.toString() || "",
      property_rooms: property?.features?.bedrooms?.toString() || "",
      property_type: propertyTypeLabel,
      property_listing_type: listingTypeLabel,
      property_sale_price: propertySalePrice !== null ? formatCurrencyBRL(propertySalePrice) : PLACEHOLDER,
      property_rent_price: propertyRentPrice !== null ? formatCurrencyBRL(propertyRentPrice) : PLACEHOLDER,
      property_condominium_fee: propertyCondoFee !== null ? formatCurrencyBRL(propertyCondoFee) : PLACEHOLDER,
      property_property_tax: propertyPropertyTax !== null ? formatCurrencyBRL(propertyPropertyTax) : PLACEHOLDER,
      property_owners_count: String(propertyOwnerIds.length),
      property_owner_ids: propertyOwnerIds.join(", ") || PLACEHOLDER,
      property_owner_names: propertyOwnerNames,
      property_capturing_brokers_count: String(capturing.length),
      property_capturing_brokers_summary: capturingSummary,

      deal_value: formatCurrencyBRL(dealValue),
      deal_value_written: currencyToWordsBRL(dealValue),
      down_payment: formatCurrencyBRL(downPayment),
      installments: String(installments),
      installment_value: formatCurrencyBRL(installmentValue),
      financed_value: formatCurrencyBRL(financedValue),
      financed_value_written: currencyToWordsBRL(financedValue),
      commission_value: formatCurrencyBRL(commissionValue),
      commission_pct: String(commissionPct),
      payment_method: proposal?.payment_method || "À Vista",

      deal_id: dealDetails.id,
      deal_display_id: dealDetails.display_id || "",
      deal_type: dealDetails.type,
      deal_type_label: dealDetails.type === "SALE" ? "Venda" : "Locação",
      deal_status: dealDetails.status,
      proposal_value: formatCurrencyBRL(proposal?.value || dealValue),
      proposal_payment_method: proposal?.payment_method || "",
      proposal_installments: proposal?.installments ? String(proposal.installments) : "",
      proposal_down_payment: formatCurrencyBRL(proposal?.down_payment || 0),
      signers_count: String(signers.length),
      signers_list: signers.map((s) => `${s.name} (${s.role})`).join("; ") || PLACEHOLDER,
      broker_primary_id: dealDetails.broker_id || PLACEHOLDER,
      broker_primary_name: primaryBroker?.name || PLACEHOLDER,
      broker_primary_email: primaryBroker?.email || PLACEHOLDER,
      broker_participations_count: String(participations.length),
      broker_participations_summary: brokerParticipationsSummary,
      broker_captador_name: captador ? brokersById[captador.broker_id]?.name || captador.broker_id : PLACEHOLDER,
      broker_visitador_name: visitador ? brokersById[visitador.broker_id]?.name || visitador.broker_id : PLACEHOLDER,
      broker_fechamento_name: fechamento ? brokersById[fechamento.broker_id]?.name || fechamento.broker_id : PLACEHOLDER,
      due_diligence_status: dd?.status || PLACEHOLDER,
      due_diligence_score_serasa: typeof dd?.score_serasa === "number" ? String(dd.score_serasa) : PLACEHOLDER,
      due_diligence_cnd_status: dd?.cnd_status || PLACEHOLDER,
      due_diligence_legal_opinion: dd?.legal_opinion || PLACEHOLDER,
      due_diligence_updated_at: dd?.updated_at ? formatISODateBR(dd.updated_at) : PLACEHOLDER,
      checklist_total: String(checklist.length),
      checklist_pending: String(checklistPending),
      checklist_approved: String(checklistApproved),
      checklist_rejected: String(checklistRejected),
      checklist_pending_required: String(checklistPendingRequired),

      rent_monthly_amount: isRentalDeal ? formatCurrencyBRL(dealValue) : PLACEHOLDER,
      rent_monthly_amount_written: isRentalDeal ? currencyToWordsBRL(dealValue) : PLACEHOLDER,
      rent_default_due_day: isRentalDeal ? String(defaultDueDay) : PLACEHOLDER,
      rent_first_charge_date: isRentalDeal ? formatISODateBR(firstChargeIso) : PLACEHOLDER,
      rent_first_charge_type: isRentalDeal ? firstChargeType : PLACEHOLDER,
      rent_first_charge_type_label: isRentalDeal ? firstChargeTypeLabel : PLACEHOLDER,
      rent_standard_due_date: isRentalDeal ? formatISODateBR(standardDueIso) : PLACEHOLDER,

      contract_id: contract?.id || PLACEHOLDER,
      contract_display_id: contract?.display_id || PLACEHOLDER,
      contract_status: contract?.status || PLACEHOLDER,
      contract_value: contract?.value !== undefined ? formatCurrencyBRL(contract.value) : PLACEHOLDER,
      contract_commission_pct: contract?.commission_pct !== undefined ? String(contract.commission_pct) : PLACEHOLDER,
      contract_adjust_index: contract?.index || PLACEHOLDER,
      contract_auto_adjust: contract?.autoIndex !== undefined ? (contract.autoIndex ? "Sim" : "Não") : PLACEHOLDER,
      contract_next_adjustment: contract?.nextAdjustment ? formatISODateBR(contract.nextAdjustment) : PLACEHOLDER,
      contract_start_date: formatISODateBR(contractStartIso),
      contract_end_date: contractEndIso ? formatISODateBR(contractEndIso) : PLACEHOLDER,
      contract_start_date_iso: contractStartIso,
      contract_end_date_iso: contractEndIso || PLACEHOLDER,
      contract_term_months: isRentalDeal ? "30" : "",

      current_date: new Date().toLocaleDateString("pt-BR"),
      current_day: new Date().getDate().toString(),
      current_month: capitalizeFirst(new Date().toLocaleString("pt-BR", { month: "long" })),
      current_year: new Date().getFullYear().toString(),
      city_date: property?.address?.city ? `${property.address.city}, ${new Date().toLocaleDateString("pt-BR")}` : new Date().toLocaleDateString("pt-BR"),
    };
  };

  const handlePreviewContract = () => {
    if (!dealDetails) return;
    const template = templates.find((t) => t.id === selectedTemplateId);
    if (!template) {
      toast.error("Selecione um template");
      return;
    }

    const data = buildVariableData();
    setAutoFilledData(data);
    setShowVariableForm(true);
  };

  const handleVariableFormConfirm = (finalData: Record<string, any>) => {
    const template = templates.find((t) => t.id === selectedTemplateId);
    if (!template) return;

    setShowVariableForm(false);

    try {
      const base64Filled = fillDocxTemplate(template.content, finalData);
      const file = base64ToFile(base64Filled, `Preview_${template.name}.docx`);
      setPreviewFile(file);
      setShowPreview(true);
    } catch (e: any) {
      if (e.properties && e.properties.errors) {
        const errorMessages = e.properties.errors.map((err: any) => err.properties.explanation || err.message).join(", ");
        toast.error(`Erro de formatação no template: ${errorMessages}`);
      } else {
        toast.error("Erro ao gerar preview. Verifique as variáveis do template.");
      }
      console.error(e);
    }
  };

  const fileToBase64 = (file: File | Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = (error) => reject(error);
    });
  };

  const handleGenerateContract = async () => {
    if (!dealDetails) return;
    setGenerating(true);
    try {
      let finalContent = "";

      if (showPreview && editorRef.current) {
        const superdoc = editorRef.current.getInstance();
        if (superdoc) {
          try {
            const blobs = await superdoc.exportEditorsToDOCX();
            if (blobs && blobs.length > 0) {
              finalContent = await fileToBase64(blobs[0]);
            }
          } catch (e) {
            console.error("Failed to export docx from editor, falling back to original preview file", e);
          }
        }
      }

      if (!finalContent && previewFile) {
        finalContent = await fileToBase64(previewFile);
      }

      if (!finalContent) {
        toast.error("Gere o preview antes de salvar");
        setGenerating(false);
        return;
      }

      const signatories = signers.map((s) => ({
        id: s.id || crypto.randomUUID(),
        name: s.name,
        email: s.email,
        role: s.role,
      }));

      const isRentalDeal = dealDetails.type !== "SALE";
      const startDateIso = isRentalDeal ? new Date(`${rentalStartDate}T00:00:00Z`).toISOString() : new Date().toISOString();
      const endDateBase = isRentalDeal ? rentalEndDate || computedEndDate : "";
      const endDateIso = isRentalDeal ? new Date(`${endDateBase}T00:00:00Z`).toISOString() : undefined;

      if (isRentalDeal && (!rentalStartDate || isNaN(Date.parse(`${rentalStartDate}T00:00:00Z`)))) {
        toast.error("Informe a data de início do contrato (locação).");
        setGenerating(false);
        return;
      }
      if (isRentalDeal && (!endDateBase || isNaN(Date.parse(`${endDateBase}T00:00:00Z`)))) {
        toast.error("Não foi possível calcular a data de término (30 meses). Informe manualmente.");
        setGenerating(false);
        return;
      }
      if (isRentalDeal && new Date(`${endDateBase}T00:00:00Z`) < new Date(`${rentalStartDate}T00:00:00Z`)) {
        toast.error("A data de término não pode ser menor que a data de início.");
        setGenerating(false);
        return;
      }

      const req: CreateContractRequest = {
        deal_id: dealDetails.id,
        content: finalContent,
        signatories,
        start_date: startDateIso,
        end_date: endDateIso,
        type: dealDetails.type === "SALE" ? "venda" : "locacao",
        property_title: property?.title || "",
      };

      const created = await createContractFromDeal(dealDetails.id, req);
      if (created) {
        if (isRentalDeal) {
          try {
            await rentalChargeConfigService.create({
              contract_id: created.id,
              tenant_party_id: dealDetails.customer_id,
              owner_id: dealDetails.owner_id,
              property_id: dealDetails.property_id,
              start_date: startDateIso,
              end_date: endDateIso || startDateIso,
              first_charge_date: new Date(`${firstChargeDate}T00:00:00Z`).toISOString(),
              first_charge_type: firstChargeType,
              default_due_day: defaultDueDay,
              monthly_amount: dealDetails.value || 0,
            });
          } catch (e: any) {
            toast.error(e?.response?.data?.error || "Erro ao configurar cobrança da locação.");
          }
        }
        setContract(created);
        setShowPreview(false);
        toast.success("Contrato gerado com sucesso!");
      }
    } catch (error: any) {
      console.error("Erro ao gerar contrato:", error);
      toast.error(error?.response?.data?.error || "Erro ao gerar contrato. Verifique os assinantes.");
    } finally {
      setGenerating(false);
    }
  };

  const handleSendForSignature = async (
    req: SendForSignatureRequest,
    patches: Record<string, SignerPatch>,
  ) => {
    if (!contract) return;

    setSendingForSignature(true);
    try {
      // Persist signer patches (CPF/birthday/phone) before kicking off the
      // signature flow so Clicksign gets the complete signer payload on the
      // first try and the contract reflects the new data going forward.
      if (Object.keys(patches).length > 0) {
        const nextSignatories = contract.signatories.map((s) => {
          const p = patches[s.id];
          if (!p) return s;
          return {
            ...s,
            documentation: p.documentation ?? s.documentation,
            birthday: p.birthday ?? s.birthday,
            phone_number: p.phone_number ?? s.phone_number,
          };
        });
        await contractService.update(contract.id, { signatories: nextSignatories });
      }

      const updated = await contractService.sendForSignature(contract.id, req);
      setContract(updated);
      toast.success("Contrato enviado para Clicksign. Aguardando assinaturas.");
      onRefresh();
    } catch (error: any) {
      const message =
        error?.response?.data?.message || error?.response?.data?.error || "Erro ao enviar para assinatura.";
      toast.error(message);
      // Re-throw so the modal can show the error inline and stay open if
      // there's still work for the operator to fix.
      throw new Error(message);
    } finally {
      setSendingForSignature(false);
    }
  };

  const handleAddSigner = async () => {
    if (!dealDetails) return;
    try {
      await dealService.addSigner(dealDetails.id, { name, email, role: role.toLowerCase() });
      toast.success("Assinante adicionado com sucesso!");
      setIsAdding(false);
      setName("");
      setEmail("");
      setSearchLeadTerm("");
      setManualEntryMode(false);
      setSelectedLead(null);
      setSuggestedLeads([]);
      onRefresh();
    } catch (error: any) {
      console.error(error);
      toast.error(error?.response?.data?.error || "Erro ao adicionar assinante. Verifique o tipo de negócio.");
    }
  };

  const [searchLeadTerm, setSearchLeadTerm] = useState("");
  const [suggestedLeads, setSuggestedLeads] = useState<ApiLead[]>([]);
  const [searchingLeads, setSearchingLeads] = useState(false);
  const [manualEntryMode, setManualEntryMode] = useState(false);
  const [selectedLead, setSelectedLead] = useState<ApiLead | null>(null);
  const [leadComboOpen, setLeadComboOpen] = useState(false);

  const translateLeadRole = (role?: string): string => {
    switch (role) {
      case "owner":
        return "Proprietário";
      case "buyer":
        return "Comprador";
      case "tenant":
        return "Inquilino";
      case "guarantor":
        return "Fiador";
      default:
        return "Lead";
    }
  };

  const leadRoleToBadgeColor = (role?: string): string => {
    switch (role) {
      case "owner":
        return "bg-status-info-soft text-status-info";
      case "buyer":
        return "bg-stage-contract/15 text-stage-contract";
      case "tenant":
        return "bg-status-warning-soft text-status-warning";
      case "guarantor":
        return "bg-status-critical-soft text-status-critical";
      default:
        return "bg-muted text-muted-foreground";
    }
  };

  const mapLeadRoleToSignerRole = (leadRole: string, dealType?: string): string | null => {
    switch (leadRole) {
      case "buyer":
        return dealType === "SALE" ? "comprador" : "locatario";
      case "owner":
        return dealType === "SALE" ? "vendedor" : "locador";
      case "tenant":
        return "inquilino";
      case "guarantor":
        return dealType === "SALE" ? "avalista" : "fiador";
      default:
        return null;
    }
  };

  const getAutoRoleByContext = (dealType?: string): string => {
    return dealType === "SALE" ? "comprador" : "inquilino";
  };

  const handleSelectLead = (lead: ApiLead) => {
    setSelectedLead(lead);
    setName(lead.name);
    setEmail(lead.email);
    if (lead.role) {
      const signerRole = mapLeadRoleToSignerRole(lead.role, dealDetails?.type);
      if (signerRole) {
        setRole(signerRole);
      } else {
        setRole(getAutoRoleByContext(dealDetails?.type));
      }
    } else {
      setRole(getAutoRoleByContext(dealDetails?.type));
    }
    setLeadComboOpen(false);
  };

  const handleClearSelection = () => {
    setSelectedLead(null);
    setName("");
    setEmail("");
    setManualEntryMode(false);
  };

  const handleEnterManualMode = () => {
    setManualEntryMode(true);
    setSelectedLead(null);
    setLeadComboOpen(false);
  };

  useEffect(() => {
    if (!leadComboOpen) return;

    if (!searchLeadTerm || searchLeadTerm.length < 2) {
      if (suggestedLeads.length === 0) {
        setSearchingLeads(true);
        leadService
          .getAll({ limit: 10 })
          .then((data) => setSuggestedLeads(data.data || []))
          .catch((err) => console.error("Error loading leads:", err))
          .finally(() => setSearchingLeads(false));
      }
      return;
    }

    const timer = setTimeout(() => {
      setSearchingLeads(true);
      leadService
        .getAll({ search: searchLeadTerm, limit: 10 })
        .then((data) => setSuggestedLeads(data.data || []))
        .catch((err) => console.error("Error searching leads:", err))
        .finally(() => setSearchingLeads(false));
    }, 300);

    return () => clearTimeout(timer);
  }, [searchLeadTerm, leadComboOpen]);

  if (loadingContract) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> Carregando contrato...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {isMultiParty && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <RequirementCard
            eyebrow="Partes"
            status={missingPrimaries ? "Primários pendentes" : "Primários OK"}
            hint={`Defina ${ROLE_LABEL[customerRole] ?? customerRole} primário e Proprietário primário.`}
            blocking={missingPrimaries}
            ctaLabel="Ir"
            onCta={() => onGoToTab("partes")}
          />
          <RequirementCard
            eyebrow="Documentos"
            status={pendingDocs > 0 ? `${pendingDocs} pendente(s)` : "Sem pendências"}
            hint="Solicite os itens pendentes por parte."
            blocking={pendingDocs > 0}
            ctaLabel="Ver"
            onCta={() => onGoToTab("documentacao")}
          />
          <RequirementCard
            eyebrow="Proposta"
            status={!canProceedContract ? "Aceite pendente" : "Aceite OK"}
            hint="É necessário o aceite das partes primárias."
            blocking={!canProceedContract}
            ctaLabel="Ver"
            onCta={() => onGoToTab("proposta")}
          />
        </div>
      )}

      {!contract ? (
        <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
          <div className="flex items-start gap-4 mb-5">
            <div className="w-14 h-14 bg-primary/10 rounded-2xl flex items-center justify-center flex-shrink-0">
              <FileText className="w-7 h-7 text-primary" />
            </div>
            <div>
              <h3 className="font-bold text-foreground text-lg">Gerar Contrato</h3>
              <p className="text-sm text-muted-foreground mt-1">Selecione o template e gere o contrato automaticamente com os dados da esteira.</p>
            </div>
          </div>

          <div className="mb-5">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2 block">Template</label>
            {templates.length === 0 ? (
              <div className="text-sm text-muted-foreground p-3 border border-border rounded-lg">Nenhum template encontrado. Crie um em Configurações.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {templates.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSelectedTemplateId(t.id)}
                    className={clsx(
                      "p-3 rounded-xl border-2 text-left transition-all text-sm font-medium",
                      selectedTemplateId === t.id ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:border-border",
                    )}
                  >
                    <FileText className="w-4 h-4 mb-1" />
                    {t.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="bg-muted rounded-xl p-4 mb-5 border border-border">
            <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Dados do Contrato</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <span className="text-muted-foreground text-xs">Tipo</span>
                <p className="font-medium text-foreground">{dealDetails?.type === "SALE" ? "Venda" : "Locação"}</p>
              </div>
              <div>
                <span className="text-muted-foreground text-xs">Valor</span>
                <p className="font-medium text-foreground">{(dealDetails?.value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p>
              </div>
              <div>
                <span className="text-muted-foreground text-xs">Comissão</span>
                <p className="font-medium text-foreground">{dealDetails?.commission || 0}%</p>
              </div>
              <div>
                <span className="text-muted-foreground text-xs">Signatários</span>
                <p className="font-medium text-foreground">{signers.length} pessoa(s)</p>
              </div>
            </div>
            {signers.length === 0 && (
              <p className="text-xs text-status-warning mt-3 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" />
                Adicione pelo menos um signatário antes de gerar o contrato.
              </p>
            )}
          </div>

          {showVariableForm && (
            <div className="mb-5 border border-border rounded-xl bg-card overflow-hidden shadow-sm">
              <PreviewVariableForm
                templateVariables={templates.find((t) => t.id === selectedTemplateId)?.variables || []}
                autoFilledData={autoFilledData}
                onConfirm={handleVariableFormConfirm}
                onCancel={() => setShowVariableForm(false)}
              />
            </div>
          )}

          {showPreview && previewFile && (
            <div className={clsx("flex flex-col bg-card", isFullScreen ? "fixed inset-0 z-50 p-4 bg-muted" : "mb-5 border border-border rounded-xl h-[500px]")}>
              <div className="flex justify-between items-center px-4 py-2 border-b border-border bg-card">
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Editor de Contrato</h4>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsFullScreen(!isFullScreen)}
                  className="gap-1 text-xs font-medium text-muted-foreground"
                >
                  {isFullScreen ? (
                    <>
                      <Minimize2 className="w-4 h-4" /> Sair da Tela Cheia
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-4 h-4" /> Tela Cheia
                    </>
                  )}
                </Button>
              </div>
              <div className={clsx("flex-1 overflow-hidden", isFullScreen ? "flex justify-center bg-[#f3f3f3]" : "")}>
                <div className={clsx("h-full overflow-y-auto", isFullScreen ? "w-full max-w-[850px] bg-card shadow-xl" : "w-full")}>
                  <div className="min-h-full">
                    <SuperDocEditor ref={editorRef} document={previewFile} user={{ name: "Admin", email: "admin@suitee.com" }} isInternal={true} hideToolbar={false} />
                  </div>
                </div>
              </div>
            </div>
          )}

          {dealDetails?.type !== "SALE" && (
            <div className="bg-card p-5 rounded-2xl border border-border shadow-sm mb-5">
              <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-4">Configuração de Cobrança (Locação)</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1.5">Início do contrato</label>
                  <input
                    type="date"
                    value={rentalStartDate}
                    onChange={(e) => setRentalStartDate(e.target.value)}
                    className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary transition-all"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1.5">Término do contrato</label>
                  <input
                    type="date"
                    value={rentalEndDate}
                    onChange={(e) => {
                      rentalEndUserEdited.current = true;
                      setRentalEndDate(e.target.value);
                    }}
                    className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary transition-all"
                  />
                  {computedEndDate && (
                    <p className="text-micro text-muted-foreground mt-1">
                      Padrão: 30 meses a partir do início ({formatISODateBR(computedEndDate)})
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1.5">Tipo do 1º vencimento</label>
                  <select
                    value={firstChargeType}
                    onChange={(e) => setFirstChargeType(e.target.value as FirstChargeType)}
                    className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary transition-all"
                  >
                    <option value="same_month_pro_rata">Pró-rata no mês</option>
                    <option value="next_month_accumulated">Acumulado no próximo mês</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1.5">Dia padrão de vencimento</label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={defaultDueDay}
                    onChange={(e) => setDefaultDueDay(parseInt(e.target.value || "0", 10) || 1)}
                    className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary transition-all"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-foreground mb-1.5">Data do 1º vencimento</label>
                  <input
                    type="date"
                    value={firstChargeDate}
                    onChange={(e) => setFirstChargeDate(e.target.value)}
                    className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary transition-all"
                  />
                </div>
              </div>
            </div>
          )}

          {flags.multiPartyUI && latestProposal && !canProceedContract && (
            <div className="p-4 bg-status-warning-soft border border-status-warning/30 rounded-xl text-sm text-status-warning">É necessário o aceite das partes primárias para gerar o contrato.</div>
          )}
          <div className="flex gap-3">
            {!showPreview ? (
              <Button
                variant="outline"
                size="lg"
                onClick={handlePreviewContract}
                disabled={templates.length === 0 || signers.length === 0 || !canProceedContract}
                className="flex-1 border-primary/20 bg-primary/10 font-bold text-primary hover:bg-primary/15 hover:text-primary"
              >
                <Eye className="w-4 h-4" /> Pré-visualizar Contrato
              </Button>
            ) : (
              <Button
                size="lg"
                onClick={handleGenerateContract}
                loading={generating}
                loadingText="Gerando contrato..."
                className="flex-1 font-bold"
              >
                <FileText className="w-4 h-4" /> Finalizar e Gerar Contrato
              </Button>
            )}
          </div>
        </div>
      ) : (
        <>
        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
          <div className="flex flex-col sm:flex-row gap-5 items-start">
            <div className="w-14 h-14 bg-status-ok-soft rounded-2xl flex items-center justify-center flex-shrink-0">
              <FileCheck className="w-7 h-7 text-status-ok" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3 mb-1">
                <h3 className="font-bold text-foreground text-lg">Minuta Gerada</h3>
                <SignatureStatusBadge kind="contract" status={envelope?.status ?? contract.status} hideIcon />
              </div>
              <p className="text-sm text-muted-foreground">
                Contrato gerado em {new Date(contract.created_at).toLocaleDateString("pt-BR")} usando template com dados validados na esteira.
              </p>
              <div className="mt-3">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate(`/contratos/${contract.id}`)}
                  className="gap-1.5 text-xs font-bold"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Abrir página do contrato
                </Button>
              </div>
              {!contractSigned && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (!showPreview) {
                      setIsFullScreen(true);
                      setShowPreview(true);
                    } else {
                      setIsFullScreen(false);
                      setShowPreview(false);
                    }
                  }}
                  className="gap-1.5 bg-primary/10 text-xs font-bold text-primary hover:bg-primary/15 hover:text-primary"
                >
                  <Eye className="w-3.5 h-3.5" /> {showPreview ? "Ocultar Preview" : "Revisar Documento"}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const file = base64ToFile(contract.content, `Contrato_${dealDetails?.id}.docx`);
                    const url = URL.createObjectURL(file);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = file.name;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="gap-1.5 text-xs font-bold text-muted-foreground"
                >
                  <Download className="w-3.5 h-3.5" /> Baixar DOCX
                </Button>
                {contract.status === "DRAFT" && dealDetails?.type === "SALE" && (
                  <Button
                    variant={billingDraft ? "secondary" : "outline"}
                    size="sm"
                    onClick={() => setShowBillingDraftWizard(true)}
                    className="gap-1.5 text-xs font-bold"
                    title={billingDraft
                      ? `Configurada: ${billingDraft.mode === "INSTALLMENTS" ? `${billingDraft.installment_count}x` : "à vista"}`
                      : "Sem forma de pagamento configurada — será gerada 1 cobrança à vista ao assinar"}
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    {billingDraft ? "Editar forma de pagamento" : "Configurar forma de pagamento"}
                  </Button>
                )}
                {contract.status === "DRAFT" && (
                  <Button
                    variant="success"
                    size="sm"
                    loading={sendingForSignature}
                    loadingText="Enviando..."
                    onClick={() => setSendForSignatureOpen(true)}
                    className="gap-1.5 text-xs font-bold"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Enviar para Assinatura
                  </Button>
                )}
              </div>
              )}
              {contract.status === "DRAFT" && dealDetails?.type === "SALE" && !billingDraft && (
                <div className="mt-2 flex items-start gap-2 rounded-lg border border-status-warning/30 bg-status-warning-soft px-3 py-2 text-xs text-status-warning">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                  <p>
                    Sem forma de pagamento configurada — ao assinar, será gerada <strong>1 cobrança à vista</strong>{" "}
                    no valor total do contrato. Configure parcelamento, entrada, saldo ou dação antes de assinar.
                  </p>
                </div>
              )}
            </div>
          </div>

          <AnimatePresence>
            {showPreview && contract.content && !contractSigned && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className={clsx("overflow-hidden", isFullScreen ? "fixed inset-0 z-50 flex flex-col bg-muted p-4" : "")}
              >
                {isFullScreen && (
                  <div className="flex justify-between items-center px-4 py-2 mb-4 border-b border-border bg-card rounded-xl shadow-sm">
                    <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Visualização do Contrato</h4>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setIsFullScreen(false)}
                      className="gap-1 text-xs font-medium text-muted-foreground"
                    >
                      <Minimize2 className="w-4 h-4" /> Sair da Tela Cheia
                    </Button>
                  </div>
                )}

                <div className={clsx("flex-1 overflow-hidden", isFullScreen ? "flex justify-center bg-[#f3f3f3]" : "mt-4 border border-border rounded-xl h-[500px]")}>
                  <div className={clsx("h-full overflow-y-auto", isFullScreen ? "w-full max-w-[850px] bg-card shadow-xl" : "w-full")}>
                    <div className="min-h-full">
                      <SuperDocEditor document={base64ToFile(contract.content, "contrato.docx")} user={{ name: "Admin", email: "admin@suitee.com" }} isInternal={true} hideToolbar={true} />
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        {contractSigned && <SignedDocumentsSection contract={contract} />}
        </>
      )}

      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
        <div className="bg-muted border-b border-border p-4 flex justify-between items-center gap-2 flex-wrap">
          <h3 className="font-bold text-foreground flex items-center gap-2">
            <FileSignature className="w-5 h-5 text-primary" />
            Assinatura Eletrônica
          </h3>
          <div className="flex items-center gap-2 flex-wrap">
            {envelope?.id && envelopeIsActive && envelopeHasPendingSigner && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleResendAll}
                loading={resendAllBusy}
                loadingText="Reenviando…"
                title="Reenvia o email/whatsapp/sms de assinatura para todos os pendentes."
                className="gap-1 text-xs font-bold"
              >
                <Send className="w-3 h-3" />
                Reenviar a todos
              </Button>
            )}
            {envelope?.id && envelopeIsActive && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCancelConfirmOpen(true)}
                loading={cancelBusy}
                loadingText="Cancelando…"
                title="Cancela a assinatura na Clicksign. Não pode ser desfeito."
                className="gap-1 border-status-critical/30 bg-status-critical-soft text-xs font-bold text-status-critical hover:bg-status-critical/15 hover:text-status-critical"
              >
                <X className="w-3 h-3" />
                Cancelar assinatura
              </Button>
            )}
            {envelope?.id && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleReconcile}
                loading={reconcileBusy}
                loadingText="Sincronizando…"
                title="Resincronizar com a Clicksign — útil se o estado parou de atualizar."
                className="gap-1 text-xs font-bold"
              >
                <Download className="w-3 h-3" />
                Reconciliar
              </Button>
            )}
            {envelope?.id && envelope.status !== "FINISHED" && envelope.status !== "REFUSED" && envelope.status !== "CANCELED" && envelope.status !== "EXPIRED" && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEnvelopeAddOpen(true)}
                title="Adicionar um novo signatário ao envelope já criado."
                className="gap-1 text-xs font-bold"
              >
                <Plus className="w-3 h-3" /> Adicionar ao envelope
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setIsAdding(!isAdding)} className="gap-1 text-xs font-bold">
              <Plus className="w-3 h-3" /> Adicionar Assinante
            </Button>
          </div>
        </div>

        {cancelConfirmOpen && (
          <div className="px-4 py-3 bg-status-critical-soft border-b border-status-critical/30 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-status-critical shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-status-critical">Cancelar a assinatura deste contrato?</p>
              <p className="text-xs text-status-critical/80 mt-0.5">
                Esta ação encerra o envelope na Clicksign. Os assinantes não poderão mais assinar. Não pode ser desfeito.
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCancelConfirmOpen(false)}
                disabled={cancelBusy}
                className="text-xs font-bold"
              >
                Voltar
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={handleCancel}
                loading={cancelBusy}
                className="text-xs font-bold"
              >
                Confirmar cancelamento
              </Button>
            </div>
          </div>
        )}

        {isAdding && (
          <div className="p-4 bg-muted border-b border-border animate-in fade-in slide-in-from-top-2">
            <h4 className="font-bold text-sm text-foreground mb-3">Novo Assinante</h4>

            <div className="mb-4">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5 block">Contato</label>
              {!manualEntryMode ? (
                <div className="flex gap-2">
                  <Popover
                    open={leadComboOpen}
                    onOpenChange={(open) => {
                      setLeadComboOpen(open);
                      if (open) {
                        setSearchLeadTerm("");
                        setSuggestedLeads([]);
                      }
                    }}
                  >
                    <PopoverTrigger asChild>
                      <button
                        role="combobox"
                        aria-expanded={leadComboOpen}
                        className="flex-1 flex items-center justify-between px-3 py-2 bg-card border border-border rounded-lg text-sm hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary min-h-[38px]"
                      >
                        {selectedLead ? (
                          <div className="flex items-center gap-2 truncate">
                            <User className="w-4 h-4 text-muted-foreground shrink-0" />
                            <span className="font-medium text-foreground truncate">{selectedLead.name}</span>
                            <span className="text-xs text-muted-foreground truncate">{selectedLead.email}</span>
                            <span className={`text-micro px-1.5 py-0.5 rounded font-bold shrink-0 ${leadRoleToBadgeColor(selectedLead.role)}`}>
                              {translateLeadRole(selectedLead.role)}
                            </span>
                            {selectedLead.is_client && (
                              <span className="text-micro bg-status-ok-soft text-status-ok px-1.5 py-0.5 rounded font-bold shrink-0">Cliente</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">Buscar lead ou cliente...</span>
                        )}
                        <ChevronsUpDown className="w-4 h-4 text-muted-foreground shrink-0 ml-2" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
                      <Command shouldFilter={false}>
                        <CommandInput placeholder="Buscar por nome ou email..." onValueChange={setSearchLeadTerm} />
                        <CommandList>
                          {searchingLeads && (
                            <div className="flex items-center justify-center py-4">
                              <Loader2 className="w-4 h-4 text-primary animate-spin" />
                            </div>
                          )}
                          {!searchingLeads && suggestedLeads.length === 0 && searchLeadTerm.length > 1 && <CommandEmpty>Nenhum contato encontrado.</CommandEmpty>}
                          {!searchingLeads && suggestedLeads.length === 0 && searchLeadTerm.length <= 1 && <CommandEmpty>Digite para buscar...</CommandEmpty>}
                          {suggestedLeads.length > 0 && (
                            <CommandGroup heading="Leads / Clientes">
                              {suggestedLeads.map((lead) => (
                                <CommandItem key={lead.id} value={lead.id} onSelect={() => handleSelectLead(lead)} className="flex items-center justify-between cursor-pointer">
                                  <div className="flex items-center gap-2 truncate">
                                    <Check className={clsx("w-4 h-4 shrink-0", selectedLead?.id === lead.id ? "opacity-100 text-primary" : "opacity-0")} />
                                    <div className="truncate">
                                      <p className="font-medium text-foreground truncate text-sm">{lead.name}</p>
                                      <p className="text-xs text-muted-foreground truncate">
                                        {lead.email}
                                        {lead.phone ? ` · ${formatPhoneBR(lead.phone)}` : ""}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0 ml-2">
                                    <span className={`text-micro px-1.5 py-0.5 rounded font-bold ${leadRoleToBadgeColor(lead.role)}`}>{translateLeadRole(lead.role)}</span>
                                    {lead.is_client && <span className="text-micro bg-status-ok-soft text-status-ok px-1.5 py-0.5 rounded font-bold">Cliente</span>}
                                  </div>
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          )}
                          <CommandSeparator />
                          <CommandGroup>
                            <CommandItem onSelect={handleEnterManualMode} className="cursor-pointer text-primary">
                              <UserPlus className="w-4 h-4 mr-2" />
                              <span className="font-medium">Destinatário não cadastrado</span>
                            </CommandItem>
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                  {selectedLead && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={handleClearSelection}
                      className="size-9 text-muted-foreground"
                      title="Limpar seleção"
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 px-3 py-2 bg-status-warning-soft border border-status-warning/30 rounded-lg text-xs text-status-warning">
                    <UserPlus className="w-4 h-4 shrink-0" />
                    <span>Preenchimento manual — destinatário não cadastrado no sistema.</span>
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      onClick={() => setManualEntryMode(false)}
                      className="ml-auto h-auto whitespace-nowrap p-0 font-bold text-status-warning hover:text-status-warning"
                    >
                      Buscar existente
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      placeholder="Nome do destinatário"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                    <input
                      type="email"
                      placeholder="Email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="mb-4">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5 block">Papel na assinatura</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              >
                {dealDetails?.type === "SALE" ? (
                  <>
                    <option value="comprador">Comprador</option>
                    <option value="vendedor">Vendedor</option>
                    <option value="avalista">Avalista</option>
                    <option value="testemunha">Testemunha</option>
                  </>
                ) : (
                  <>
                    <option value="inquilino">Inquilino</option>
                    <option value="proprietario">Proprietário</option>
                    <option value="fiador">Fiador</option>
                    <option value="locador">Locador</option>
                    <option value="locatario">Locatário</option>
                    <option value="testemunha">Testemunha</option>
                  </>
                )}
              </select>
            </div>

            {selectedLead && !manualEntryMode && (
              <div className="mb-4 px-3 py-2.5 bg-primary/10 border border-primary-200 rounded-lg text-sm text-foreground">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-primary/15 rounded-full flex items-center justify-center shrink-0">
                    <User className="w-4 h-4 text-primary" />
                  </div>
                  <div className="truncate">
                    <p className="font-medium text-foreground">{selectedLead.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {selectedLead.email}
                      {selectedLead.phone ? ` · ${selectedLead.phone}` : ""}
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-1 justify-end">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setIsAdding(false);
                  setManualEntryMode(false);
                  setSelectedLead(null);
                  setSuggestedLeads([]);
                }}
                className="text-xs font-bold"
              >
                Cancelar
              </Button>
              <Button
                size="sm"
                onClick={handleAddSigner}
                disabled={!name || !email}
                className="text-xs font-bold"
              >
                Adicionar
              </Button>
            </div>
          </div>
        )}

        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs text-muted-foreground">{signersCount > 0 ? `Progresso: ${signedCount}/${signersCount} assinados` : "Nenhum assinante ainda."}</div>
            {hasSigningOrder && (
              <div className="text-xs text-muted-foreground flex items-center gap-2">
                <span>Assinatura sequencial:</span>
                {activeGroup > 0 ? (
                  <SigningGroupBadge group={activeGroup} active suffix="em andamento" />
                ) : (
                  <span className="font-bold text-status-ok">Todos os grupos concluídos</span>
                )}
              </div>
            )}
          </div>

          {signersCount === 0 ? (
            <div className="p-4 border border-border rounded-2xl bg-muted text-sm text-muted-foreground">
              Adicione os assinantes (partes e representantes) para habilitar convites e assinatura.
            </div>
          ) : (
            <div className="space-y-4">
              {roleOrder.map((r) => {
                const items = signersByRole[r] ?? [];
                if (items.length === 0) return null;
                return (
                  <div key={r} className="border border-border rounded-2xl bg-card overflow-hidden">
                    <div className="px-4 py-3 border-b border-border flex items-center justify-between">
                      <div className="text-sm font-bold text-foreground">{signerRoleLabel[r] ?? r}</div>
                      <div className="text-xs text-muted-foreground">{items.length}</div>
                    </div>
                    <div className="divide-y divide-border">
                      {items.map((signer) => {
                        const status = effectiveSignerStatus(signer);
                        const isSigned = status === "SIGNED";
                        const canInvite = !isSigned && !!signer.email && !!dealDetails?.id && !!signer.id;
                        const signerGroup = groupForSigner(signer);
                        const groupActive = signerGroup > 0 && signerGroup === activeGroup;
                        const groupWaiting = signerGroup > 0 && activeGroup > 0 && signerGroup > activeGroup && !isSigned;
                        return (
                          <div key={signer.id} className="px-4 py-3 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <div
                                  className={clsx(
                                    "w-9 h-9 rounded-full flex items-center justify-center border",
                                    isSigned ? "bg-status-ok-soft border-status-ok/30 text-status-ok" : "bg-status-warning-soft border-status-warning/30 text-status-warning",
                                  )}
                                >
                                  {isSigned ? <CheckCircle2 className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-sm font-bold text-foreground truncate">{signer.name || signer.email || signer.id}</div>
                                  <div className="text-xs text-muted-foreground truncate">{signer.email}</div>
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-col items-end gap-2 shrink-0">
                              <div className="flex items-center gap-2 flex-wrap justify-end">
                                {signerGroup > 0 && (
                                  <SigningGroupBadge
                                    group={signerGroup}
                                    active={groupActive}
                                    suffix={groupWaiting ? "aguardando" : undefined}
                                  />
                                )}
                                <SignatureStatusBadge kind="signer" status={status} size="sm" />
                              </div>
                              <div className="flex gap-2">
                                {signer.signature_url && (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => window.open(signer.signature_url, "_blank")}
                                    className="text-xs font-bold"
                                  >
                                    Abrir
                                  </Button>
                                )}
                                {envelope?.id && !isSigned && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                      const envSigner = findEnvelopeSigner(signer.id);
                                      if (envSigner) setSignerEditing(envSigner);
                                    }}
                                    title="Editar nome/email/telefone/CPF do signatário"
                                    className="gap-1 text-xs font-bold"
                                  >
                                    <FileText className="w-3 h-3" /> Editar
                                  </Button>
                                )}
                                {envelope?.id && envelopeIsActive && !isSigned && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    loading={resendingSignerId === signer.id}
                                    onClick={() => handleResendSigner(signer.id)}
                                    title="Reenviar email/whatsapp/sms de assinatura"
                                    className="gap-1 border-status-warning/30 bg-status-warning-soft text-xs font-bold text-status-warning hover:bg-status-warning/15 hover:text-status-warning"
                                  >
                                    <Send className="w-3 h-3" />
                                    Reenviar
                                  </Button>
                                )}
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={!canInvite}
                                  onClick={() => inviteSigner(dealDetails!.id, signer.id)}
                                  className="border-status-info/30 bg-status-info-soft text-xs font-bold text-status-info hover:bg-status-info-soft hover:text-status-info"
                                >
                                  Convidar portal
                                </Button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-foreground rounded-2xl p-5 text-white flex items-center gap-4">
          <div className="w-12 h-12 bg-card/10 rounded-full flex items-center justify-center">
            <Lock className="w-6 h-6 text-primary-300" />
          </div>
          <div>
            <h4 className="font-bold">Cofre Digital</h4>
            <p className="text-xs text-muted-foreground mt-0.5">Criptografia AES-256 ativa.</p>
          </div>
        </div>
        <div className="bg-card rounded-2xl p-5 border border-border flex items-center gap-4 shadow-sm">
          <div className="w-12 h-12 bg-status-ok-soft rounded-full flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6 text-status-ok" />
          </div>
          <div>
            <h4 className="font-bold text-foreground">Gatilhos Pós-Assinatura</h4>
            <p className="text-xs text-muted-foreground mt-0.5">Financeiro e chaves configurados.</p>
          </div>
        </div>
      </div>

      <SignerFormModal
        mode="edit"
        open={signerEditing !== null}
        onClose={() => setSignerEditing(null)}
        onSubmit={handleEditSignerSubmit}
        initial={
          signerEditing
            ? {
                name: signerEditing.name,
                email: signerEditing.email,
                phone_number: signerEditing.phone_number,
                documentation: signerEditing.documentation,
                birthday: signerEditing.birthday,
              }
            : undefined
        }
      />
      <SignerFormModal
        mode="add"
        open={envelopeAddOpen}
        onClose={() => setEnvelopeAddOpen(false)}
        onSubmit={handleAddSignerToEnvelope}
      />
      {contract && (
        <SendForSignatureModal
          open={sendForSignatureOpen}
          onClose={() => setSendForSignatureOpen(false)}
          contract={contract}
          onSubmit={handleSendForSignature}
        />
      )}
      {showBillingDraftWizard && dealDetails?.type === "SALE" && dealDetails?.id && (
        <BillingPlanWizard
          mode="draft"
          dealId={dealDetails.id}
          contractId=""
          contractType="SALE"
          defaultTotalAmount={dealDetails.value}
          onClose={() => setShowBillingDraftWizard(false)}
          onSaved={() => {
            refreshBillingDraft();
            setShowBillingDraftWizard(false);
          }}
        />
      )}
    </div>
  );
}
