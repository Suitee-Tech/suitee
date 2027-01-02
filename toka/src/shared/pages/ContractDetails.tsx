import { useParams, useNavigate, useSearchParams, Link } from "react-router";
import { openSafeExternalUrl } from "../utils/sanitizeHtmlUrl";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "../ui/breadcrumb";
import { MetricValue } from "../ui/metric-value";
import { motion, AnimatePresence } from "motion/react";
import {
  AlertCircle,
  ArrowLeft,
  ChevronRight,
  FileText,
  User,
  Calendar,
  DollarSign,
  Download,
  Eye,
  CheckCircle2,
  Clock,
  Briefcase,
  Percent,
  History,
  PenTool,
  X,
  ShieldAlert,
  TrendingUp,
  Building2,
  FileSignature,
  Crown,
  RefreshCw,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { contractService } from "../services/contract.service";
import { propertyService, type PropertyDTO } from "../services/property.service";
import { signatureService } from "../services/signature.service";
import { documentService, DocumentDTO } from "../services/document.service";
import api, { unwrapApiData } from "../services/api";
import { financialPreviewService, type FinancialPreview } from "../services/financialPreview.service";
import { tenantFinancialSettingsService, type TenantFinancialSettings } from "../services/tenantFinancialSettings.service";
import { SuperDocSurface } from "../components/contract-editor/SuperDocSurface";
import {
  formatContractRoleLabel,
  formatEnvelopeStatusLabel,
} from "../contracts/contractSemantics";
import { notifyApiError } from "../services/errorToast";
import { CONTRACT_DOCUMENT_CATEGORIES } from "../documents/upload";
import { EntityDocumentsSection } from "../components/documents/EntityDocumentsSection";
import { ContractStatus, type Contract, type SignatureEnvelope, type SignatureSignerStatus } from "../contracts/types";
import { SendForSignatureModal } from "../components/signature/SendForSignatureModal";
import { ContractSignaturePanel } from "../components/signature/ContractSignaturePanel";
import {
  isEnvelopeTerminal,
  isSignatureInFlight,
  signatureProgress,
  signatureProgressLabel,
} from "../components/signature/signingProgress";
import { SuperDocEditor } from "@superdoc-dev/react";
import "@superdoc-dev/react/style.css";
import {
  SUPERDOC_VIEWING_UI_CONFIG,
} from "../components/contract-editor/superdocConfig";
import { base64ToFile } from "../utils/docx";
import { toast } from "sonner";
import { invoiceService } from "../services/invoice.service";
import { fetchContractCharges } from "../contracts/queries";
import { chargeService, type Charge } from "../services/charge.service";
import type { Invoice } from "../finance/types";
import { formatISODateBR, formatTimestampBR } from "../utils/format";
import { normalizeChargeStatus } from "../utils/charge";
import { buildContractPlanRows, summarizeContractPlan, type ContractPlanRow } from "../lib/finance/contractPlan";
import { EmptyState } from "../ui/EmptyState";
import { Button } from "../ui/button";
import {
  signedContractFilename,
  useSignedContractDocument,
} from "../components/signature/useSignedContractDocument";
import { Spinner } from "../ui/spinner";
import { useAuth } from "../context/AuthContext";
import { useFocusMode } from "../context/FocusModeContext";
import { usePermissionsContext } from "../context/PermissionsContext";
import { useSubscriptionAccess } from "../context/SubscriptionAccessContext";
import { TerminateContractModal } from "../components/ContractLifecycleModals";
import { ReadjustContractPanel } from "../components/ReadjustContractPanel";
import { AmendDocumentPanel } from "../components/AmendDocumentPanel";
import { ContractRentalTab } from "../components/ContractRentalTab";
import { BillingPlanWizard } from "../components/BillingPlanWizard";
import { RentalFiscalClassificationCard } from "../components/RentalFiscalClassificationCard";
import { ContractGuaranteeCard } from "../components/contracts/ContractGuaranteeCard";
import { ResponsiveTable } from "../ui/responsive-table";

import { canAmendContractStatus, canHaveSignedDocument, isRentalContractType } from "../contracts/contractSelection";

function canHaveSignedFile(contract: Pick<Contract, "status" | "signed_document_url">): boolean {
  return canHaveSignedDocument(contract.status, contract.signed_document_url);
}

export function ContractDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.current_company_id;
  const { focusMode } = useFocusMode();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();
  const { hasFeature } = useSubscriptionAccess();
  const canUseSignature = hasFeature("electronic_signature");
  const canReadDocs = !permissionsLoading && can("documents:read");
  const canWriteDocs = !permissionsLoading && can("documents:write");
  const canDeleteDocs = !permissionsLoading && can("documents:delete");

  const [contract, setContract] = useState<Contract | null>(null);
  // O PDF assinado é sempre pedido na hora do clique: o campo
  // `signed_document_url` guarda um link pré-assinado que expira em minutos.
  const signedDocument = useSignedContractDocument(contract?.id);
  const [deal, setDeal] = useState<any>(null);
  const [financialPreview, setFinancialPreview] = useState<FinancialPreview | null>(null);
  const [financialSettings, setFinancialSettings] = useState<TenantFinancialSettings | null>(null);
  const [fallbackDocxFile, setFallbackDocxFile] = useState<File | null>(null);
  const [fallbackDocxLoading, setFallbackDocxLoading] = useState(false);
  const [fallbackDocxUrl, setFallbackDocxUrl] = useState<string | undefined>(undefined);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [charges, setCharges] = useState<Charge[]>([]);
  const [planLoading, setPlanLoading] = useState(false);
  const [documents, setDocuments] = useState<DocumentDTO[]>([]);
  const [docsError, setDocsError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<"geral" | "locacao" | "financeiro" | "assinatura" | "documentos">(() => {
    const aba = searchParams.get("aba");
    if (aba === "locacao" || aba === "financeiro" || aba === "assinatura" || aba === "documentos") return aba;
    return "geral";
  });
  const [showBillingPlanWizard, setShowBillingPlanWizard] = useState(false);
  const [property, setProperty] = useState<PropertyDTO | null>(null);
  const [showSendModal, setShowSendModal] = useState(false);
  const [envelope, setEnvelope] = useState<SignatureEnvelope | null>(null);
  const [signedFileUrl, setSignedFileUrl] = useState<string | null>(null);
  const [signedFileLoading, setSignedFileLoading] = useState(false);
  const [showTerminate, setShowTerminate] = useState(false);
  const [showReadjust, setShowReadjust] = useState(false);
  const [showEditDocument, setShowEditDocument] = useState(false);
  const [showAmend, setShowAmend] = useState(false);
  const [defaultAmendPreset, setDefaultAmendPreset] = useState<"amend" | "renew">("amend");
  const [sendingDistrato, setSendingDistrato] = useState(false);
  const [downloadingDistrato, setDownloadingDistrato] = useState(false);

  useEffect(() => {
    if (
      contract &&
      searchParams.get("aditivo") === "1" &&
      canAmendContractStatus(contract.status, contract.type)
    ) {
      setDefaultAmendPreset(searchParams.get("renovar") === "1" ? "renew" : "amend");
      setShowAmend(true);
    }
  }, [contract, searchParams]);

  const inlineContractFile = useMemo(() => {
    if (!contract?.content) return null;
    const file = base64ToFile(contract.content, "contrato.docx");
    return file.size > 0 ? file : null;
  }, [contract?.content]);

  const contractPreviewFile = inlineContractFile ?? fallbackDocxFile;

  const primaryDocxDocument = useMemo(() => {
    const isDocx = (d: DocumentDTO) =>
      d.name?.toLowerCase().endsWith(".docx") ||
      (d.file_type || "").toLowerCase().includes("wordprocessingml");
    return (
      documents.find((d) => d.category === "contrato" && isDocx(d)) ??
      documents.find(isDocx) ??
      null
    );
  }, [documents]);

  useEffect(() => {
    if (inlineContractFile || signedFileUrl || !primaryDocxDocument) {
      setFallbackDocxFile(null);
      setFallbackDocxUrl(undefined);
      setFallbackDocxLoading(false);
      return;
    }

    let cancelled = false;
    setFallbackDocxLoading(true);
    setFallbackDocxUrl(primaryDocxDocument.file_url);
    api
      .get<Blob>(documentService.getDownloadUrl(primaryDocxDocument.id), { responseType: "blob" })
      .then((res) => {
        if (cancelled) return;
        const blob = res.data;
        if (blob && blob.size > 0) {
          setFallbackDocxFile(
            new File([blob], primaryDocxDocument.name || "contrato.docx", {
              type:
                primaryDocxDocument.file_type ||
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            }),
          );
        } else {
          setFallbackDocxFile(null);
        }
      })
      .catch(() => {
        if (!cancelled) setFallbackDocxFile(null);
      })
      .finally(() => {
        if (!cancelled) setFallbackDocxLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [inlineContractFile, signedFileUrl, primaryDocxDocument]);

  const openSignatureFlow = () => {
    if (canUseSignature) setShowSendModal(true);
    else navigate("/assinatura");
  };

  const refreshContractDocuments = useCallback(async (contractId: string) => {
    if (!canReadDocs) {
      setDocuments([]);
      setDocsError(false);
      return;
    }
    try {
      const docRes = await documentService.getByContract(contractId);
      const docs = unwrapApiData<DocumentDTO[]>(docRes) ?? [];
      setDocuments(Array.isArray(docs) ? docs : []);
      setDocsError(false);
    } catch {
      setDocsError(true);
    }
  }, [canReadDocs]);

  const contractRef = useRef<Contract | null>(null);
  contractRef.current = contract;
  const contractLoadSeqRef = useRef(0);

  const loadContract = useCallback(async (contractId: string) => {
    const seq = ++contractLoadSeqRef.current;
    try {
      if (!contractRef.current || contractRef.current.id !== contractId) setLoading(true);
      const data = await contractService.getById(contractId);
      if (seq !== contractLoadSeqRef.current) return;
      setContract(data);

      if (canHaveSignedFile(data)) {
        // Resolve the signed PDF before revealing the contract viewer so
        // SuperDocEditor never mounts and unmounts mid-initialization.
        setSignedFileLoading(true);
        try {
          const res = await contractService.getSignedFileUrl(contractId);
          if (seq === contractLoadSeqRef.current) setSignedFileUrl(res?.url ?? null);
        } catch {
          if (seq === contractLoadSeqRef.current) setSignedFileUrl(null);
        } finally {
          if (seq === contractLoadSeqRef.current) setSignedFileLoading(false);
        }
      } else {
        setSignedFileUrl(null);
        setSignedFileLoading(false);
      }

      if (data.deal_id) {
        import("../services/deal.service").then(({ dealService }) => {
          dealService
            .getById(data.deal_id as string)
            .then((res) => {
              if (seq === contractLoadSeqRef.current) setDeal(res.data.data);
            })
            .catch(console.error);
        });

        invoiceService
          .list(undefined, data.deal_id as string)
          .then((list) => {
            if (seq === contractLoadSeqRef.current) setInvoices(list);
          })
          .catch(console.error);
      }

      financialPreviewService
        .getByContract(contractId)
        .then((preview) => {
          if (seq === contractLoadSeqRef.current) setFinancialPreview(preview);
        })
        .catch(() => {
          if (seq === contractLoadSeqRef.current) setFinancialPreview(null);
        });
      tenantFinancialSettingsService
        .get()
        .then((settings) => {
          if (seq === contractLoadSeqRef.current) setFinancialSettings(settings);
        })
        .catch(() => {
          if (seq === contractLoadSeqRef.current) setFinancialSettings(null);
        });

      // Locação é cobrada por `charges` vinculadas ao contrato — usa o mesmo
      // helper da aba Locação para evitar divergência quando `deal_id` não está
      // preenchido nas cobranças.
      setPlanLoading(true);
      fetchContractCharges(contractId, data.deal_id)
        .then((list) => {
          if (seq === contractLoadSeqRef.current) setCharges(list);
        })
        .catch((error) => {
          console.error("Falha ao carregar as cobranças do contrato", error);
          if (seq === contractLoadSeqRef.current) setCharges([]);
        })
        .finally(() => {
          if (seq === contractLoadSeqRef.current) setPlanLoading(false);
        });

      if (seq === contractLoadSeqRef.current) await refreshContractDocuments(contractId);
    } catch (error) {
      if (seq !== contractLoadSeqRef.current) return;
      console.error("Failed to load contract", error);
      toast.error("Erro ao carregar contrato");
    } finally {
      if (seq === contractLoadSeqRef.current) setLoading(false);
    }
  }, [refreshContractDocuments]);

  useEffect(() => {
    if (id) {
      loadContract(id);
    }
  }, [id, loadContract]);

  // Progresso do envelope (quem já assinou, de quantos). O contrato só diz
  // "parcial"; o número por signatário está no envelope, que é o que a página
  // passa a acompanhar durante todo o estado parcial.
  const progresso = useMemo(() => signatureProgress(envelope), [envelope]);

  const reconciledTerminalRef = useRef<{ key: string; attempts: number }>({ key: "", attempts: 0 });
  const contractId = contract?.id;
  const contractStatus = contract?.status;

  useEffect(() => {
    // A assinatura em andamento inclui o estado PARCIAL: o contrato vira
    // PARTIALLY_SIGNED no primeiro signatário e continua assim até o último.
    if (!contractId || !contractStatus || !isSignatureInFlight(contractStatus)) return;
    const stateKey = `${contractId}:${contractStatus}`;
    if (reconciledTerminalRef.current.key !== stateKey) {
      reconciledTerminalRef.current = { key: stateKey, attempts: 0 };
    }

    let cancelled = false;
    let timer: number | undefined;
    let rapidAttempts = 0;

    const tick = async () => {
      try {
        const env = await signatureService.getByContract(contractId);
        if (cancelled) return;
        setEnvelope(env);
        if (isEnvelopeTerminal(env?.status)) {
          if (reconciledTerminalRef.current.attempts < 3) {
            reconciledTerminalRef.current = {
              key: stateKey,
              attempts: reconciledTerminalRef.current.attempts + 1,
            };
            loadContract(contractId);
          }
          return;
        }
        if (!env && contractStatus !== ContractStatus.DRAFT && rapidAttempts < 10) {
          rapidAttempts += 1;
          timer = window.setTimeout(() => void tick(), 1500);
        }
      } catch (err) {
        console.warn("envelope poll failed", err);
      }
    };
    void tick();
    const interval = window.setInterval(() => void tick(), 15000);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, [contractId, contractStatus, loadContract]);

  const distratoStatus = contract?.termination?.distrato_status;
  useEffect(() => {
    if (!contractId || contractStatus !== ContractStatus.TERMINATED || distratoStatus !== "PENDING") {
      return;
    }
    const interval = window.setInterval(() => {
      void loadContract(contractId);
    }, 15000);
    return () => window.clearInterval(interval);
  }, [contractId, contractStatus, distratoStatus, loadContract]);

  const invalidateDocumentsQueries = async () => {
    await queryClient.invalidateQueries({ queryKey: ["documents", tenantId ?? "no-tenant"] });
  };

  const handleUploadNewDocument = async (payload: {
    file: File;
    name: string;
    category: DocumentDTO["category"];
    notes?: string;
  }) => {
    if (!contract) return;
    try {
      const created = await documentService.upload(payload.file, {
        name: payload.name,
        category: payload.category,
        contract_id: contract.id,
        entity_id: contract.id,
        entity_type: "contract",
        source: "manual",
        notes: payload.notes,
      });
      if (created?.id) {
        setDocuments((prev) => [created, ...prev.filter((d) => d.id !== created.id)]);
      } else {
        await refreshContractDocuments(contract.id);
      }
      await invalidateDocumentsQueries();
      toast.success("Documento enviado e vinculado ao contrato!");
    } catch (err) {
      notifyApiError(err, { context: "Enviar documento do contrato" });
      throw err;
    }
  };

  const handleUploadExistingDocument = async (doc: DocumentDTO, file: File) => {
    if (!contract) return;
    try {
      const updated = await documentService.uploadToExisting(doc.id, file);
      if (updated?.id) {
        setDocuments((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      } else {
        await refreshContractDocuments(contract.id);
      }
      await invalidateDocumentsQueries();
      toast.success("Arquivo anexado ao documento!");
    } catch (err) {
      notifyApiError(err, { context: "Enviar arquivo do documento" });
      throw err;
    }
  };

  const handleDeleteDocument = async (doc: DocumentDTO) => {
    try {
      await documentService.delete(doc.id);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      await invalidateDocumentsQueries();
      toast.success("Documento removido.");
    } catch (err) {
      notifyApiError(err, { context: "Remover documento" });
      throw err;
    }
  };

  const handleSendForSignature = async (
    req: { signer_auth: Record<string, any[]>; locale?: string },
    patches: Record<string, { documentation?: string; birthday?: string; phone_number?: string }>,
  ) => {
    if (!contract) return;
    if (Object.keys(patches).length > 0) {
      const updatedSignatories = contract.signatories.map((s) => {
        const p = patches[s.id];
        if (!p) return s;
        return {
          ...s,
          documentation: p.documentation ?? s.documentation,
          birthday: p.birthday ?? s.birthday,
          phone_number: p.phone_number ?? s.phone_number,
        };
      });
      await contractService.update(contract.id, { signatories: updatedSignatories } as any);
    }
    try {
      await contractService.sendForSignature(contract.id, req as any);
      const activeProvider = (envelope?.provider || contract.signature_provider || "").toLowerCase();
      const providerLabel =
        activeProvider === "documenso"
          ? "Documenso"
          : activeProvider === "clicksign"
            ? "Clicksign"
            : "assinatura eletrônica";
      toast.success(`Envio solicitado para ${providerLabel}. Acompanhe o status do envelope abaixo.`);
      loadContract(contract.id);
    } catch (err: unknown) {
      // O envio é recusado com 409 quando o contrato já foi enviado
      // (`signature_locked_at` preenchido) ou saiu de rascunho. Antes a promise
      // rejeitava sem tratamento e o operador só via "409 (Conflict)" no
      // console, sem saber que o contrato já estava em assinatura.
      const status = (err as { response?: { status?: number } })?.response?.status;
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      if (status === 409) {
        toast.error(
          message || "Este contrato já foi enviado para assinatura. Cancele o envelope antes de enviar novamente.",
        );
        // Recarrega para a tela refletir o estado real (envelope em andamento).
        loadContract(contract.id);
      } else {
        toast.error(message || "Não foi possível enviar para assinatura.");
      }
    }
  };

  // Derivados do contrato precisam ficar antes dos returns condicionais:
  // um hook depois de um `return` muda a ordem das chamadas entre renders.
  const isRentalContract = isRentalContractType(contract?.type);

  useEffect(() => {
    if (!showBillingPlanWizard || !isRentalContract || !contract?.property_id) return;
    let cancelled = false;
    propertyService
      .getById(contract.property_id)
      .then((res) => {
        if (!cancelled) setProperty(unwrapApiData(res));
      })
      .catch(() => {
        // Mantém fallback nos valores já registrados na garantia do contrato.
      });
    return () => {
      cancelled = true;
    };
  }, [contract?.property_id, isRentalContract, showBillingPlanWizard]);
  // Locação lê `charges` do contrato; venda lê `invoices` do negócio.
  const planRows = useMemo<ContractPlanRow[]>(
    () =>
      buildContractPlanRows({
        source: isRentalContract ? "rent" : "sale",
        charges,
        invoices,
      }),
    [isRentalContract, charges, invoices],
  );

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-muted">
        <Spinner className="size-8 text-primary mb-4" />
        <p className="text-muted-foreground">Carregando contrato...</p>
      </div>
    );
  }

  if (!contract) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-muted text-muted-foreground">
        <FileText className="w-16 h-16 mb-4 text-muted-foreground/60" />
        <h2 className="text-xl font-bold text-foreground mb-2">Contrato não encontrado</h2>
        <p className="mb-6">O contrato que você está procurando não existe ou foi removido.</p>
        <Button onClick={() => navigate(-1)}>
          <ArrowLeft className="w-4 h-4" />
          Voltar
        </Button>
      </div>
    );
  }

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val);
  };

  const contractValue = deal?.value || contract.value || 0;
  const explicitCommissionPct =
    (deal?.commission && deal.commission > 0 ? deal.commission : 0) ||
    (deal?.commission_pct && deal.commission_pct > 0 ? deal.commission_pct : 0) ||
    (contract.commission_pct && contract.commission_pct > 0 ? contract.commission_pct : 0);
  const previewPoolCents =
    financialPreview?.composition?.commission_pool_cents ??
    financialPreview?.total_commission_cents ??
    0;
  const commissionPct =
    explicitCommissionPct > 0
      ? explicitCommissionPct
      : previewPoolCents > 0 && contractValue > 0
        ? Math.round((previewPoolCents / (contractValue * 100)) * 10000) / 100
        : isRentalContract
          ? (financialSettings?.default_commission_pct_rent ?? 100)
          : (financialSettings?.default_commission_pct_sale ?? 6);
  const commissionValue =
    explicitCommissionPct === 0 && previewPoolCents > 0
      ? previewPoolCents / 100
      : (contractValue * commissionPct) / 100;
  const clientName =
    contract.signatories.find((s) =>
      ["comprador", "inquilino", "locatario", "cliente", "client"].includes((s.role || "").toLowerCase()),
    )?.name || "Cliente";

  const handleExportPdf = async () => {
    if (!canHaveSignedFile(contract)) {
      toast.error("O PDF assinado fica disponível após a conclusão da assinatura.");
      return;
    }
    try {
      const signed = await contractService.getSignedFileUrl(contract.id);
      if (!signed?.url) {
        toast.error("O PDF assinado fica disponível após a conclusão da assinatura.");
        return;
      }
      openSafeExternalUrl(signed.url, { allowBlob: true });
    } catch {
      toast.error("Não foi possível exportar o PDF do contrato.");
    }
  };

  const handleSendDistratoForSignature = async () => {
    setSendingDistrato(true);
    try {
      const updated = await contractService.sendDistratoForSignature(contract.id, { locale: "pt-BR" });
      setContract(updated);
      toast.success("Termo de Distrato enviado para assinatura das partes.");
    } catch (err) {
      notifyApiError(err, { context: "Enviar Termo de Distrato para assinatura" });
    } finally {
      setSendingDistrato(false);
    }
  };

  const handleDownloadDistratoSignedPdf = async () => {
    setDownloadingDistrato(true);
    try {
      const signed = await contractService.getDistratoSignedFileUrl(contract.id);
      if (!signed?.url) {
        toast.error("O PDF assinado do distrato ainda está sendo processado. Tente novamente em instantes.");
        return;
      }
      openSafeExternalUrl(signed.url, { allowBlob: true });
    } catch {
      toast.error("Não foi possível baixar o Termo de Distrato assinado.");
    } finally {
      setDownloadingDistrato(false);
    }
  };

  const renderTerminationCard = () => {
    if (!contract.termination) return null;
    const dStatus = contract.termination.distrato_status;
    const distratoLabel =
      dStatus === "SIGNED"
        ? "Distrato assinado"
        : dStatus === "PENDING"
          ? "Distrato em assinatura"
          : dStatus === "REFUSED"
            ? "Distrato recusado"
            : dStatus === "EXPIRED"
              ? "Distrato expirado"
              : "Distrato não enviado";
    const distratoTone =
      dStatus === "SIGNED"
        ? "bg-status-success-soft text-status-success border-status-success/30"
        : dStatus === "PENDING"
          ? "bg-status-warning-soft text-status-warning border-status-warning/30"
          : dStatus === "REFUSED" || dStatus === "EXPIRED"
            ? "bg-status-critical-soft text-status-critical border-status-critical/30"
            : "bg-muted text-muted-foreground border-border";
    const canSendDistrato =
      contract.status === ContractStatus.TERMINATED &&
      dStatus !== "PENDING" &&
      dStatus !== "SIGNED" &&
      (contract.signatories?.length ?? 0) > 0;

    return (
      <div className="rounded-xl border border-status-critical/30 bg-status-critical-soft p-5">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-status-critical mt-0.5 flex-shrink-0" />
          <div className="flex-1 min-w-0 space-y-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-status-critical">
                Contrato encerrado em {formatISODateBR(contract.termination.terminated_at)}
              </p>
              <span className={clsx("inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border", distratoTone)}>
                {distratoLabel}
              </span>
            </div>
            {contract.termination.reason && <p className="text-foreground">Motivo: {contract.termination.reason}</p>}
            {contract.termination.distrato_failure_reason && (dStatus === "REFUSED" || dStatus === "EXPIRED") && (
              <p className="text-xs text-status-critical">
                Motivo do retorno do distrato: {contract.termination.distrato_failure_reason}
              </p>
            )}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-2">
              {(contract.termination.early_termination_fee || 0) > 0 && (
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">Multa</p>
                  <p className="font-bold text-foreground">{formatCurrency(contract.termination.early_termination_fee || 0)}</p>
                </div>
              )}
              {(contract.termination.security_deposit_held || 0) > 0 && (
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">Caução retida</p>
                  <p className="font-bold text-foreground">{formatCurrency(contract.termination.security_deposit_held || 0)}</p>
                </div>
              )}
              {(contract.termination.security_deposit_return || 0) > 0 && (
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">Caução devolvida</p>
                  <p className="font-bold text-foreground">{formatCurrency(contract.termination.security_deposit_return || 0)}</p>
                </div>
              )}
              {(contract.termination.security_deposit_deductions || 0) > 0 && (
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">Descontos</p>
                  <p className="font-bold text-foreground">{formatCurrency(contract.termination.security_deposit_deductions || 0)}</p>
                </div>
              )}
            </div>
            {contract.termination.guarantee_closure_checklist && contract.termination.guarantee_closure_checklist.length > 0 && (
              <div className="rounded-lg border border-border bg-card/70 p-3 mt-2">
                <p className="text-xs font-bold uppercase tracking-wider text-foreground mb-1.5">
                  Pendências de encerramento da garantia
                </p>
                <ul className="list-disc pl-4 space-y-1 text-xs text-muted-foreground">
                  {contract.termination.guarantee_closure_checklist.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {canSendDistrato && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={sendingDistrato}
                  onClick={() => void handleSendDistratoForSignature()}
                >
                  {sendingDistrato ? <Spinner className="w-3.5 h-3.5" /> : <FileSignature className="w-3.5 h-3.5" />}
                  {dStatus === "REFUSED" || dStatus === "EXPIRED"
                    ? "Reenviar Termo de Distrato"
                    : "Enviar Termo de Distrato para Assinatura"}
                </Button>
              )}
              {dStatus === "SIGNED" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={downloadingDistrato}
                  onClick={() => void handleDownloadDistratoSignedPdf()}
                >
                  {downloadingDistrato ? <Spinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                  Baixar Distrato Assinado
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const StatusBadge = ({ status }: { status: string }) => {
    const isSendError =
      envelope?.status === "ERROR" &&
      (status === ContractStatus.PENDING_SIGNATURE || status === ContractStatus.PARTIALLY_SIGNED);
    const isAtivo = !isSendError && (status === ContractStatus.ACTIVE || status === ContractStatus.SIGNED);
    const isEncerrado =
      status === ContractStatus.TERMINATED ||
      status === ContractStatus.EXPIRED ||
      status === ContractStatus.SUPERSEDED;
    const isParcial = !isSendError && status === ContractStatus.PARTIALLY_SIGNED;

    let colorClass = "bg-status-warning-soft text-status-warning border-status-warning/30";
    let dotClass = "bg-status-warning";

    const STATUS_LABELS: Record<string, string> = {
      DRAFT: "Rascunho",
      PENDING_SIGNATURE: "Aguardando Assinatura",
      PARTIALLY_SIGNED: "Parcialmente assinado",
      SIGNED: "Assinado",
      ACTIVE: "Vigente",
      SUPERSEDED: "Substituído",
      EXPIRED: "Expirado",
      TERMINATED: "Encerrado",
      ERROR: "Erro no envio",
    };

    if (isSendError) {
      colorClass = "bg-status-critical-soft text-status-critical border-status-critical/30";
      dotClass = "bg-status-critical";
    } else if (isAtivo) {
      colorClass = "bg-status-ok-soft text-status-ok border-status-ok/30";
      dotClass = "bg-status-ok";
    } else if (isParcial) {
      colorClass = "bg-status-info-soft text-status-info border-status-info/30";
      dotClass = "bg-status-info";
    } else if (isEncerrado) {
      colorClass = "bg-muted text-foreground border-border";
      dotClass = "bg-muted-foreground/30";
    }

    const displayStatus = isSendError ? "ERROR" : status;

    return (
      <span
        className={clsx(
          "px-2.5 py-1 text-xs font-semibold rounded-full border flex items-center gap-1.5 w-fit",
          colorClass,
        )}
      >
        <span className={clsx("w-1.5 h-1.5 rounded-full", dotClass)}></span>
        {STATUS_LABELS[displayStatus] ?? displayStatus}
      </span>
    );
  };

  return (
    <div className="flex-1 overflow-auto bg-muted font-sans">
      <div className="max-w-7xl mx-auto p-6 lg:p-8 space-y-6">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="/contratos">Contratos</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{contract.display_id || contract.id.substring(0, 8)}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <Button variant="outline" size="icon" onClick={() => navigate(-1)} className="mt-1" aria-label="Voltar">
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div>
              <div className="flex items-center gap-3 mb-1 flex-wrap">
                <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-foreground">
                  Contrato {contract.display_id || contract.id.substring(0, 8)}
                </h1>
                <StatusBadge status={contract.status} />
                {contract.amends_contract_id && (
                  <span className="px-2.5 py-1 text-xs font-semibold rounded-full border bg-primary-50 text-primary-700 border-primary-200 flex items-center gap-1.5">
                    <FileSignature className="w-3 h-3" />
                    Aditivo
                  </span>
                )}
              </div>
              <p className="text-muted-foreground text-sm flex items-center gap-2 flex-wrap">
                <Calendar className="w-4 h-4" />
                Criado em {formatTimestampBR(contract.created_at) || formatISODateBR(contract.created_at)}
                {contract.amends_contract_id && (
                  <>
                    {" · "}
                    <Link
                      to={`/contratos/${contract.amends_contract_id}`}
                      className="text-primary-600 hover:text-primary-700 underline"
                    >
                      Ver contrato anterior
                    </Link>
                  </>
                )}
              </p>
              {contract.status === ContractStatus.SUPERSEDED && contract.amendments && contract.amendments.length > 0 && (
                <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1.5 flex-wrap">
                  <span>Substituído por aditivo:</span>
                  <Link
                    to={`/contratos/${contract.amendments[contract.amendments.length - 1].new_contract_id}`}
                    className="font-semibold text-primary-600 hover:text-primary-700 underline"
                  >
                    Abrir aditivo vigente
                  </Link>
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="outline" onClick={handleExportPdf}>
              <Download className="w-4 h-4" />
              Exportar PDF
            </Button>
            {contract.status === ContractStatus.DRAFT && (
              <Button onClick={openSignatureFlow} variant={canUseSignature ? "default" : "outline"}>
                {canUseSignature ? <PenTool className="w-4 h-4" /> : <Crown className="w-4 h-4" />}
                {canUseSignature ? "Enviar para Assinatura" : "Assinatura digital Pro"}
              </Button>
            )}
            {envelope?.status === "ERROR" && isSignatureInFlight(contract.status) && contract.status !== ContractStatus.DRAFT && (
              <Button onClick={openSignatureFlow} variant="outline" className="border-status-critical/40 text-status-critical hover:bg-status-critical-soft">
                <RefreshCw className="w-4 h-4" />
                Reenviar para Assinatura
              </Button>
            )}
            {envelope?.status !== "ERROR" && isSignatureInFlight(contract.status) && contract.status !== ContractStatus.DRAFT && (
              <span className="px-4 py-2 bg-status-warning-soft text-status-warning border border-status-warning/30 rounded-lg font-medium flex items-center gap-2">
                <Clock className="w-4 h-4" />
                Aguardando assinaturas
                {progresso.total > 0 && ` · ${signatureProgressLabel(progresso)}`}
              </span>
            )}
            {(contract.status === ContractStatus.SIGNED || contract.status === ContractStatus.ACTIVE) && (
              <>
                {isRentalContract && (
                  <Button variant="outline" onClick={() => setShowReadjust(true)} title="Aplicar reajuste no valor mensal">
                    <TrendingUp className="w-4 h-4 text-primary-600" />
                    Reajustar
                  </Button>
                )}
                {canAmendContractStatus(contract.status, contract.type) && (
                  <>
                    {isRentalContract && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setDefaultAmendPreset("renew");
                          setShowAmend(true);
                        }}
                        title="Renovar contrato de locação (novo prazo e reajuste via aditivo)"
                      >
                        <RefreshCw className="w-4 h-4 text-primary-600" />
                        Renovar
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      onClick={() => {
                        setDefaultAmendPreset("amend");
                        setShowAmend(true);
                      }}
                      title="Criar aditivo (novo contrato com termos atualizados)"
                    >
                      <FileSignature className="w-4 h-4 text-primary-600" />
                      Aditivo
                    </Button>
                  </>
                )}
                <Button
                  variant="outline"
                  onClick={() => setShowTerminate(true)}
                  className="border-status-critical/30 text-status-critical hover:bg-status-critical-soft hover:text-status-critical"
                  title="Encerrar contrato"
                >
                  <ShieldAlert className="w-4 h-4" />
                  Encerrar
                </Button>
              </>
            )}
            {contract.status === ContractStatus.TERMINATED && (
              <span className="px-4 py-2 bg-muted text-muted-foreground border border-border rounded-lg font-medium flex items-center gap-2">
                <ShieldAlert className="w-4 h-4" />
                Encerrado
              </span>
            )}
          </div>
        </div>

        <AnimatePresence>
          {!focusMode && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.3, ease: "easeInOut" }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="min-w-0 bg-card rounded-xl border border-border p-5 shadow-sm">
                  <div className="flex items-center gap-3 mb-2 min-w-0">
                    <div className="p-2 bg-primary-50 text-primary-600 rounded-lg shrink-0">
                      <DollarSign className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm font-medium text-muted-foreground truncate">Valor do Negócio</h3>
                  </div>
                  <MetricValue value={formatCurrency(contractValue)} size="lg" className="text-foreground" />
                </div>
                <div className="min-w-0 bg-card rounded-xl border border-border p-5 shadow-sm">
                  <div className="flex items-center gap-3 mb-2 min-w-0">
                    <div className="p-2 bg-status-ok-soft text-status-ok rounded-lg shrink-0">
                      <Percent className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm font-medium text-muted-foreground truncate">Comissão ({commissionPct}%)</h3>
                  </div>
                  <MetricValue value={formatCurrency(commissionValue)} size="lg" className="text-foreground" />
                </div>
                <div className="min-w-0 bg-card rounded-xl border border-border p-5 shadow-sm">
                  <div className="flex items-center gap-3 mb-2 min-w-0">
                    <div className="p-2 bg-status-info-soft text-status-info rounded-lg shrink-0">
                      <User className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm font-medium text-muted-foreground truncate">Cliente Principal</h3>
                  </div>
                  <p className="text-lg font-bold text-foreground truncate">{clientName}</p>
                </div>
                <div className="min-w-0 bg-card rounded-xl border border-border p-5 shadow-sm">
                  <div className="flex items-center gap-3 mb-2 min-w-0">
                    <div className="p-2 bg-stage-contract/10 text-stage-contract rounded-lg shrink-0">
                      <Briefcase className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm font-medium text-muted-foreground truncate">Negócio</h3>
                  </div>
                  <p
                    className="text-lg font-bold text-foreground truncate"
                    title={contract.deal_id}
                  >
                    {contract.deal_id ? contract.deal_id.substring(0, 8) + "..." : "N/A"}
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex items-center gap-6 border-b border-border px-2 overflow-x-auto">
          {[
            { id: "geral", label: "Visão Geral", icon: Eye },
            { id: "locacao", label: "Locação", icon: Building2 },
            { id: "financeiro", label: "Financeiro", icon: DollarSign },
            { id: "assinatura", label: "Assinatura", icon: FileSignature },
            { id: "documentos", label: documents.length > 0 ? `Documentos (${documents.length})` : "Documentos", icon: FileText },
          ]
            .filter((tab) => tab.id !== "locacao" || isRentalContract)
            .map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={clsx(
                  "py-3 font-medium text-sm flex items-center gap-2 border-b-2 transition-colors",
                  activeTab === tab.id
                    ? "border-primary-600 text-primary-600"
                    : "border-transparent text-muted-foreground hover:text-foreground hover:border-border",
                )}
              >
                <tab.icon className="w-4 h-4" />
                {tab.label}
              </button>
            ))}
        </div>

        <div className="pt-2">
          {activeTab === "geral" && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-6">
                {renderTerminationCard()}
                {isRentalContractType(contract.type) && !contract.termination && (
                  <ContractGuaranteeCard guarantee={contract.guarantee} legacyDeposit={contract.security_deposit} />
                )}
                <div className="bg-card rounded-xl border border-border p-6 shadow-sm">
                  <h3 className="text-lg font-bold text-foreground mb-4 flex items-center gap-2">
                    <FileText className="w-5 h-5 text-primary-600" />
                    Conteúdo do Contrato
                  </h3>
                  {contract.status === ContractStatus.DRAFT && !contract.signature_locked_at && (
                    <Button variant="outline" className="mb-4" onClick={() => setShowEditDocument(true)}>
                      <PenTool className="w-4 h-4" /> Editar documento
                    </Button>
                  )}
                  <div data-superdoc-host="contract-detail-viewer" className="border border-border rounded-lg overflow-hidden h-[520px]">
                    {signedFileLoading || fallbackDocxLoading ? (
                      <p className="p-4 text-sm text-muted-foreground">Carregando documento do contrato...</p>
                    ) : signedFileUrl ? (
                      <iframe
                        src={signedFileUrl}
                        title="Contrato assinado"
                        className={clsx(
                          "w-full h-full",
                          (showAmend || showEditDocument || showReadjust || showTerminate || showSendModal || showBillingPlanWizard) && "hidden",
                        )}
                      />
                    ) : contractPreviewFile ? (
                      <SuperDocSurface
                        editorComponent={SuperDocEditor}
                        hostId="contract-detail-viewer"
                        document={contractPreviewFile}
                        user={{ name: "Operador", email: "operador@suitee.com" }}
                        hideToolbar
                        documentMode="viewing"
                        allowSelectionInViewMode
                        ui={SUPERDOC_VIEWING_UI_CONFIG}
                        emptyMessage="Este contrato está com o corpo do documento em branco. Regere ou envie o arquivo em Documentos."
                        externalUrl={fallbackDocxUrl}
                        className="h-full w-full"
                        stageClassName="bg-card"
                      />
                    ) : (
                      <p className="p-4 text-sm text-muted-foreground">Conteúdo do contrato indisponível.</p>
                    )}
                  </div>
                </div>

                <div className="bg-card rounded-xl border border-border p-6 shadow-sm">
                  <h3 className="text-lg font-bold text-foreground mb-4 flex items-center gap-2">
                    <User className="w-5 h-5 text-primary-600" />
                    Partes Envolvidas (Signatários)
                  </h3>
                  {envelope && (
                    <div
                      className={clsx(
                        "mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm",
                        envelope.status === "ERROR"
                          ? "border-status-critical/30 bg-status-critical-soft text-status-critical"
                          : "border-primary-100 bg-primary-50",
                      )}
                    >
                      <div>
                        <span className={clsx("font-medium", envelope.status === "ERROR" ? "text-status-critical" : "text-primary-900")}>
                          {(envelope.provider || contract.signature_provider) === "documenso"
                            ? "Documenso"
                            : (envelope.provider || contract.signature_provider) === "clicksign"
                              ? "Clicksign"
                              : "Assinatura Eletrônica"}
                          {envelope.environment ? ` · ${envelope.environment}` : ""}
                        </span>
                        <span className={clsx("ml-2", envelope.status === "ERROR" ? "text-status-critical" : "text-primary-800")}>
                          Status do envelope: {formatEnvelopeStatusLabel(envelope.status)}
                        </span>
                        {envelope.last_error && <span className="ml-2 text-status-critical">· {envelope.last_error}</span>}
                      </div>
                      {/*
                        Só oferece o PDF assinado quando a assinatura terminou. O
                        campo do contrato pode estar preenchido por estado anterior
                        (regeneração, tentativa encerrada) e oferecer o download num
                        envelope em andamento contradiz o status exibido ao lado.
                      */}
                      {envelope.status === "FINISHED" ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-auto p-0 text-primary-700 underline hover:bg-transparent"
                          loading={signedDocument.busy === "download"}
                          onClick={() => void signedDocument.download(signedContractFilename(contract))}
                        >
                          Baixar PDF assinado
                        </Button>
                      ) : null}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {contract.signatories.map((sig) => {
                      const envSigner = envelope?.signers.find((s) => s.signer_id === sig.id);
                      const status: SignatureSignerStatus | undefined = envSigner?.status;
                      return (
                        <div key={sig.id} className="p-4 border border-border rounded-lg bg-muted">
                          <span className="text-xs font-semibold text-primary-600 bg-primary-50 px-2 py-1 rounded uppercase tracking-wider mb-2 inline-block">
                            {formatContractRoleLabel(sig.role)}
                          </span>
                          <p className="font-bold text-foreground text-lg">{sig.name}</p>
                          <p className="text-sm text-muted-foreground">Email: {sig.email}</p>
                          {sig.auth_methods && sig.auth_methods.length > 0 && (
                            <p className="mt-1 text-xs text-muted-foreground">Auth: {sig.auth_methods.join(", ")}</p>
                          )}
                          <div className="mt-3 pt-3 border-t border-border">
                            {sig.signed_at || status === "SIGNED" ? (
                              <p className="text-xs text-status-ok flex items-center gap-1 font-medium">
                                <CheckCircle2 className="w-3 h-3" />
                                Assinado{sig.signed_at ? ` em ${new Date(sig.signed_at).toLocaleString("pt-BR")}` : ""}
                              </p>
                            ) : status === "REFUSED" ? (
                              <p className="text-xs text-status-critical flex items-center gap-1 font-medium">
                                <X className="w-3 h-3" />
                                Recusou assinar
                              </p>
                            ) : envelope?.status === "ERROR" ? (
                              <p className="text-xs text-status-critical flex items-center gap-1 font-medium">
                                <AlertCircle className="w-3 h-3" />
                                Falha no envio para assinatura
                              </p>
                            ) : (
                              <p className="text-xs text-status-warning flex items-center gap-1 font-medium">
                                <Clock className="w-3 h-3" />
                                {status === "VIEWED" ? "Visualizou — aguardando assinatura" : "Aguardando assinatura"}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-1 space-y-6">
                {isRentalContract && (
                  <RentalFiscalClassificationCard
                    contract={contract}
                    onUpdated={(next) => setContract(next)}
                  />
                )}
                <div className="bg-card rounded-xl border border-border p-6 shadow-sm sticky top-6">
                  <h3 className="text-lg font-bold text-foreground mb-6 flex items-center gap-2">
                    <History className="w-5 h-5 text-primary-600" />
                    Histórico do Contrato
                  </h3>
                  <div className="space-y-6">
                    <div className="relative pl-6 border-l-2 border-border last:border-transparent">
                      <div className="absolute -left-[9px] top-0 w-4 h-4 rounded-full border-2 border-card bg-primary-500" />
                      <div className="-mt-1.5">
                        <p className="text-sm font-medium text-foreground">Contrato Criado</p>
                        <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(contract.created_at).toLocaleString("pt-BR")}
                        </p>
                      </div>
                    </div>
                    {contract.signatories
                      .filter((s) => s.signed_at)
                      .map((s) => (
                        <div key={s.id} className="relative pl-6 border-l-2 border-border last:border-transparent">
                          <div className="absolute -left-[9px] top-0 w-4 h-4 rounded-full border-2 border-card bg-status-ok" />
                          <div className="-mt-1.5">
                            <p className="text-sm font-medium text-foreground">Assinado por {s.name}</p>
                            <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {s.signed_at && new Date(s.signed_at).toLocaleString("pt-BR")}
                            </p>
                          </div>
                        </div>
                      ))}
                    {(contract.amendments ?? []).map((entry) => (
                      <div key={entry.new_contract_id} className="relative pl-6 border-l-2 border-border last:border-transparent">
                        <div className={clsx("absolute -left-[9px] top-0 w-4 h-4 rounded-full border-2 border-card", entry.superseded_at ? "bg-status-info" : "bg-status-warning")} />
                        <div className="-mt-1.5 space-y-1">
                          <p className="text-sm font-medium text-foreground">
                            {entry.superseded_at ? "Aditivo assinado (substituiu este contrato)" : "Aditivo criado"}
                          </p>
                          {entry.reason && <p className="text-xs text-muted-foreground">{entry.reason}</p>}
                          <p className="text-xs text-muted-foreground flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {new Date(entry.superseded_at ?? entry.created_at).toLocaleString("pt-BR")}
                          </p>
                          <Link
                            to={`/contratos/${entry.new_contract_id}`}
                            className="inline-block text-xs font-semibold text-primary-600 hover:text-primary-700 underline"
                          >
                            Ver aditivo
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === "locacao" && <ContractRentalTab contract={contract} />}

          {activeTab === "financeiro" && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
              {renderTerminationCard()}

              <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
                <div className="p-4 sm:p-6 border-b border-border bg-muted flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2 min-w-0">
                    <DollarSign className="w-5 h-5 shrink-0 text-primary-600" />
                    {isRentalContract ? "Plano financeiro da locação" : "Condições de Pagamento"}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                    {isRentalContract && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => navigate(`/locacao?contract=${contract.id}&tab=financeiro&setup=1`)}
                      >
                        Configurar plano-base
                      </Button>
                    )}
                    <Button variant="outline" size="sm" onClick={() => setShowBillingPlanWizard(true)}>
                      {isRentalContract ? "Composição mensal" : "Configurar plano"}
                    </Button>
                  </div>
                </div>
                {charges.length > 0 && <RentalPlanSummary charges={charges} />}

                {planRows.length === 0 ? (
                  planLoading ? (
                    <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                      <Spinner className="w-4 h-4" /> Carregando o plano financeiro…
                    </div>
                  ) : (
                    <EmptyState
                      icon={DollarSign}
                      title={isRentalContract ? "Nenhuma cobrança emitida" : "Nenhuma parcela gerada"}
                      message={isRentalContract
                        ? "Configure calendário, primeiro aluguel e composição antes de emitir as cobranças da locação."
                        : "Ainda não foram geradas parcelas para este contrato."}
                      className="border-none bg-transparent my-6"
                    />
                  )
                ) : (
                  <div className="overflow-x-auto">
                    <ResponsiveTable<ContractPlanRow>
                      data={planRows}
                      caption={isRentalContract ? "Plano financeiro da locação" : "Condições de Pagamento"}
                      getRowKey={(row) => row.id}
                      forceLayout="table"
                      onRowClick={() => navigate("/financeiro/cobrancas")}
                      columns={[
                        {
                          key: "label",
                          header: isRentalContract ? "Competência" : "Parcela",
                          cell: (row) => <span className="font-medium text-foreground whitespace-nowrap">{row.label}</span>,
                        },
                        {
                          key: "dueDate",
                          header: "Vencimento",
                          cell: (row) => <span className="text-muted-foreground whitespace-nowrap">{formatPlanDate(row.dueDate)}</span>,
                        },
                        {
                          key: "amount",
                          header: "Valor",
                          cell: (row) => <span className="font-medium text-foreground whitespace-nowrap">{formatCurrency(row.amount)}</span>,
                        },
                        {
                          key: "status",
                          header: "Status",
                          cell: (row) => {
                            const meta = planStatusMeta(row.status);
                            const StatusIcon = meta.icon;
                            return (
                              <span className={clsx("inline-flex items-center gap-1.5 py-1 px-2.5 rounded-full text-xs font-medium border", meta.className)}>
                                <StatusIcon className="w-3 h-3" />
                                {meta.label}
                              </span>
                            );
                          },
                        },
                        {
                          key: "action",
                          header: <span className="sr-only">Abrir</span>,
                          cell: () => <ChevronRight className="w-4 h-4 text-muted-foreground inline" aria-hidden="true" />,
                          className: "text-right",
                        },
                      ]}
                    />
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {activeTab === "assinatura" && contract && (
            <div className="space-y-6">
              {renderTerminationCard()}
              <ContractSignaturePanel
                contract={contract}
                envelope={envelope}
                onEnvelopeChange={setEnvelope}
                onContractChange={setContract}
                onRefresh={() => loadContract(contract.id)}
              />
            </div>
          )}

          {activeTab === "documentos" && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
              {!canReadDocs ? (
                <EmptyState
                  icon={FileText}
                  title="Acesso restrito a documentos"
                  message="Seu perfil atual não possui permissão para visualizar os documentos vinculados a contratos."
                />
              ) : (
                <EntityDocumentsSection
                  title="Documentação Anexada"
                  subtitle="Anexe aditivos, termos, vistorias, procurações ou comprovantes diretamente a este contrato."
                  emptyTitle="Nenhum documento anexado"
                  emptyMessage="Clique em 'Adicionar Documento' para enviar arquivos em PDF, JPG ou PNG."
                  uploadTitle="Adicionar documento ao contrato"
                  uploadDescription="Envie um arquivo em PDF, JPG ou PNG para anexar manualmente a este contrato."
                  namePlaceholder="Ex: Aditivo assinado ou laudo de vistoria"
                  documents={documents}
                  error={docsError}
                  errorDescription="Não foi possível carregar os documentos vinculados a este contrato."
                  onRetry={() => void refreshContractDocuments(contract.id)}
                  canWrite={canWriteDocs}
                  canDelete={canDeleteDocs}
                  categories={CONTRACT_DOCUMENT_CATEGORIES}
                  defaultCategory="outros"
                  onUploadNew={handleUploadNewDocument}
                  onUploadExisting={handleUploadExistingDocument}
                  onDelete={handleDeleteDocument}
                />
              )}
            </motion.div>
          )}
        </div>
      </div>

      {contract && (
        <SendForSignatureModal
          open={showSendModal}
          onClose={() => setShowSendModal(false)}
          contract={contract}
          onSubmit={handleSendForSignature}
        />
      )}
      {contract && (
        <TerminateContractModal open={showTerminate} onClose={() => setShowTerminate(false)} contract={contract} onCompleted={(updated) => setContract(updated)} />
      )}
      {contract && (
        <ReadjustContractPanel
          open={showReadjust}
          onClose={() => setShowReadjust(false)}
          contract={contract}
          onCompleted={(updated) => {
            setContract(updated);
            void loadContract(updated.id);
            void queryClient.invalidateQueries({ queryKey: ["contracts", tenantId ?? "no-tenant"] });
            void queryClient.invalidateQueries({ queryKey: ["rentals", tenantId ?? "no-tenant"] });
          }}
        />
      )}
      {contract && (
        <AmendDocumentPanel
          key={`${contract.id}-${showEditDocument ? "edit" : defaultAmendPreset}`}
          mode={showEditDocument ? "edit" : "create"}
          preset={defaultAmendPreset}
          open={showAmend || showEditDocument}
          onClose={() => { setShowAmend(false); setShowEditDocument(false); }}
          contract={contract}
          onCompleted={(updated, reviewSignature) => {
            setContract(updated);
            setEnvelope(null);
            setSignedFileUrl(null);
            if (reviewSignature) {
              setActiveTab("assinatura");
              openSignatureFlow();
            }
          }}
        />
      )}
      {contract && showBillingPlanWizard && (
        <BillingPlanWizard
          contractId={contract.id}
          contractType={isRentalContract ? "RENT" : "SALE"}
          mode={!isRentalContract && contract.status === ContractStatus.DRAFT && contract.deal_id ? "draft" : "commit"}
          // O negócio vinculado alimenta a composição econômica da venda
          // (repasse ao proprietário + comissões) nas cobranças geradas.
          dealId={contract.deal_id || undefined}
          defaultMonthlyAmount={isRentalContract ? contract.value : undefined}
          defaultTotalAmount={!isRentalContract ? contract.value : undefined}
          defaultCondominiumCents={
            isRentalContract
              ? (contract.guarantee?.condominium_cents && contract.guarantee.condominium_cents > 0
                  ? contract.guarantee.condominium_cents
                  : Math.round((property?.pricing?.condominium_fee?.current_amount ?? 0) * 100))
              : 0
          }
          defaultIptuMonthlyCents={
            isRentalContract
              ? (contract.guarantee?.iptu_monthly_cents && contract.guarantee.iptu_monthly_cents > 0
                  ? contract.guarantee.iptu_monthly_cents
                  : Math.round(((property?.pricing?.property_tax?.current_amount ?? 0) / 12) * 100))
              : 0
          }
          onClose={() => setShowBillingPlanWizard(false)}
          onSaved={() => {
            setShowBillingPlanWizard(false);
            void loadContract(contract.id);
          }}
        />
      )}
    </div>
  );
}

interface PlanStatusMeta {
  label: string;
  className: string;
  icon: typeof CheckCircle2;
}

/** Vocabulário de cobrança (charge) e de parcela (invoice) em um só lugar. */
function planStatusMeta(status: string): PlanStatusMeta {
  switch (normalizeChargeStatus(status)) {
    case "PAID":
      return { label: "Pago", className: "bg-status-ok-soft text-status-ok border-status-ok/30", icon: CheckCircle2 };
    case "PARTIALLY_PAID":
      return { label: "Parcial", className: "bg-status-info-soft text-status-info border-status-info/30", icon: Clock };
    case "OVERDUE":
      return { label: "Em atraso", className: "bg-status-critical-soft text-status-critical border-status-critical/30", icon: AlertCircle };
    case "CANCELLED":
      return { label: "Cancelada", className: "bg-muted text-muted-foreground border-border", icon: X };
    case "REVERSED":
      return { label: "Reversada", className: "bg-muted text-muted-foreground border-border", icon: X };
    default:
      return { label: "Pendente", className: "bg-status-warning-soft text-status-warning border-status-warning/30", icon: Clock };
  }
}

function formatPlanDate(iso?: string): string {
  if (!iso) return "—";
  return formatISODateBR(iso) || "—";
}

/**
 * Resumo do plano emitido. Existe para que o painel nunca pareça vazio
 * quando há cobranças: o número de emitidas e o que já entrou ficam visíveis
 * acima da tabela.
 */
function RentalPlanSummary({ charges }: { charges: Charge[] }) {
  const totals = useMemo(() => summarizeContractPlan(charges), [charges]);

  if (totals.count === 0) return null;

  const items = [
    { label: "Cobranças emitidas", value: String(totals.count), tone: "text-foreground" },
    { label: "Valor emitido", value: formatMoneyValue(totals.emitted), tone: "text-foreground" },
    { label: "Recebido", value: formatMoneyValue(totals.received), tone: "text-status-ok" },
    {
      label: "Em aberto",
      value: formatMoneyValue(totals.open),
      tone: totals.open > 0 ? "text-status-warning" : "text-foreground",
    },
  ];

  return (
    <div className="border-b border-border bg-muted px-6 py-3">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
        {items.map((item) => (
          <div key={item.label} className="min-w-0">
            <dt className="truncate text-micro font-bold uppercase tracking-wide text-muted-foreground">{item.label}</dt>
            <MetricValue as="dd" size="xs" value={item.value} className={item.tone} />
          </div>
        ))}
      </dl>
      {totals.overdue > 0 && (
        <p className="mt-2 text-caption font-bold text-status-critical">
          {formatMoneyValue(totals.overdue)} em atraso
        </p>
      )}
    </div>
  );
}

function formatMoneyValue(value: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}
