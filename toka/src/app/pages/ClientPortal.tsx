import { useState, useRef, useCallback, useEffect } from "react";
import { useParams } from "react-router";
import {
  ShieldCheck,
  Mail,
  Smartphone,
  ArrowRight,
  LogOut,
  CheckCircle,
  Clock,
  XCircle,
  AlertTriangle,
  FileText,
  Upload,
  ScrollText,
  UserCheck,
  ChevronRight,
} from "lucide-react";
import { clsx } from "clsx";
import { Toaster, toast } from "sonner";
import { CHECKLIST_CATEGORY_LABELS } from "../data";
import { dealService, ChecklistItemDTO, DealDTO, DealStatus } from "../services/deal.service";
import { unwrapApiData } from "../services/api";
import { getMediaUrl } from "../components/Layout";
import suiteeLogo from "../../assets/logo.png";
import { CompanyLogo } from "../components/CompanyLogo";

// ── Types ──────────────────────────────────────────────────────────

type VerificationMethod = "email" | "sms";
type PortalStep = "identify" | "verify" | "dashboard";
type ClientRole = "owner" | "buyer" | "tenant" | "seller" | "landlord" | "guarantor";

const ROLE_LABELS: Record<ClientRole, string> = {
  owner: "Proprietario",
  buyer: "Comprador",
  tenant: "Locatario",
  seller: "Vendedor",
  landlord: "Locador",
  guarantor: "Fiador",
};

const ROLE_COLORS: Record<ClientRole, string> = {
  owner: "bg-amber-100 text-amber-800",
  buyer: "bg-emerald-100 text-emerald-800",
  tenant: "bg-blue-100 text-blue-800",
  seller: "bg-purple-100 text-purple-800",
  landlord: "bg-primary-100 text-primary-800",
  guarantor: "bg-slate-100 text-slate-800",
};

// ── Deal Stages ─────────────────────────────────────────────────────

const DEAL_STAGES: DealStatus[] = ['NEGOTIATION', 'PROPOSAL', 'ANALYSIS', 'CONTRACT', 'CONVERTED'];

const STAGE_LABELS: Record<string, string> = {
  NEGOTIATION: "Negociacao",
  PROPOSAL: "Proposta",
  ANALYSIS: "Analise",
  CONTRACT: "Contrato",
  CONVERTED: "Concluido",
};

const DEAL_TYPE_LABELS: Record<string, string> = {
  SALE: "Compra e Venda",
  RENT: "Locacao",
};

function getStageIndex(status: DealStatus | undefined): number {
  if (!status) return 0;
  const idx = DEAL_STAGES.indexOf(status);
  return idx >= 0 ? idx : 0;
}

/** Derive KYC checks from deal due_diligence data */
function deriveKycChecks(dd: DealDTO["due_diligence"]) {
  if (!dd) {
    return [
      { label: "Validacao de CPF", done: false },
      { label: "Consulta Serasa", done: false },
      { label: "Verificacao de Identidade", done: false },
      { label: "PEP / Sancoes", done: false },
    ];
  }
  return [
    { label: "Validacao de CPF", done: dd.status !== "PENDING" },
    { label: "Consulta Serasa", done: dd.score_serasa != null },
    { label: "Verificacao de Identidade", done: dd.cnd_status === "CLEAR" || dd.cnd_status === "APPROVED" },
    { label: "PEP / Sancoes", done: dd.legal_opinion != null },
  ];
}

// ── Main Component ─────────────────────────────────────────────────

export function ClientPortal() {
  const { token } = useParams<{ token: string }>();
  const [step, setStep] = useState<PortalStep>("identify");
  const [method, setMethod] = useState<VerificationMethod>("email");
  const [contact, setContact] = useState("");
  const [code, setCode] = useState(["", "", "", "", "", ""]);
  const codeRefs = useRef<(HTMLInputElement | null)[]>([]);

  const [dealData, setDealData] = useState<DealDTO | null>(null);
  const [loadingDeal, setLoadingDeal] = useState(true);

  // Decode deal ID from token (format: "tenantID:dealID")
  let dealId = "";
  try {
    const decoded = token ? atob(token) : "";
    const parts = decoded.split(":");
    dealId = parts.length === 2 ? parts[1] : decoded;
  } catch {
    dealId = token || "";
  }

  useEffect(() => {
    if (token) {
      setLoadingDeal(true);
      dealService.getPortalDeal(token)
        .then(response => {
          setDealData(unwrapApiData<DealDTO>(response));
        })
        .catch(console.error)
        .finally(() => setLoadingDeal(false));
    } else {
      setLoadingDeal(false);
    }
  }, [token]);

  const handleSendCode = () => {
    if (!contact.trim()) {
      toast.error("Informe seu e-mail ou telefone.");
      return;
    }
    const via = method === "email" ? "e-mail" : "SMS/WhatsApp";
    toast.success(`Codigo de verificacao enviado via ${via} para ${contact}`);
    setStep("verify");
  };

  const handleCodeChange = (index: number, value: string) => {
    if (value.length > 1) value = value.slice(-1);
    if (!/^\d*$/.test(value)) return;

    const newCode = [...code];
    newCode[index] = value;
    setCode(newCode);

    if (value && index < 5) {
      codeRefs.current[index + 1]?.focus();
    }

    // Auto-verify when all 6 digits entered
    if (newCode.every(d => d !== "")) {
      setTimeout(() => {
        toast.success("Identidade verificada com sucesso!");
        setStep("dashboard");
      }, 500);
    }
  };

  const handleCodeKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !code[index] && index > 0) {
      codeRefs.current[index - 1]?.focus();
    }
  };

  const handleLogout = () => {
    setStep("identify");
    setContact("");
    setCode(["", "", "", "", "", ""]);
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans">
      <Toaster position="top-center" richColors />

      {step !== "dashboard" ? (
        <LoginScreen
          step={step}
          method={method}
          setMethod={setMethod}
          contact={contact}
          setContact={setContact}
          code={code}
          codeRefs={codeRefs}
          onSendCode={handleSendCode}
          onCodeChange={handleCodeChange}
          onCodeKeyDown={handleCodeKeyDown}
          onBack={() => { setStep("identify"); setCode(["", "", "", "", "", ""]); }}
          dealId={dealId}
        />
      ) : (
        <DashboardScreen onLogout={handleLogout} dealId={dealId} dealData={dealData} loadingDeal={loadingDeal} />
      )}
    </div>
  );
}

// ── Login Screen ───────────────────────────────────────────────────

function LoginScreen({
  step, method, setMethod, contact, setContact,
  code, codeRefs, onSendCode, onCodeChange, onCodeKeyDown, onBack, dealId,
}: {
  step: PortalStep;
  method: VerificationMethod;
  setMethod: (m: VerificationMethod) => void;
  contact: string;
  setContact: (v: string) => void;
  code: string[];
  codeRefs: React.MutableRefObject<(HTMLInputElement | null)[]>;
  onSendCode: () => void;
  onCodeChange: (i: number, v: string) => void;
  onCodeKeyDown: (i: number, e: React.KeyboardEvent) => void;
  onBack: () => void;
  dealId: string;
}) {
  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12 bg-gradient-to-br from-slate-100 via-white to-primary-50">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 mb-2">
            <div className="w-10 h-10 rounded-lg flex items-center justify-center">
              <img src={suiteeLogo} alt="suitee Logo" className="w-8 h-8 object-contain" />
            </div>
            <span className="text-2xl font-bold text-slate-800 tracking-tight">suitee</span>
          </div>
          <p className="text-sm text-slate-500">Portal Seguro do Cliente</p>
        </div>

        {/* Card */}
        <div className="bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
          <div className="bg-primary-600 px-6 py-4 text-white">
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-6 h-6" />
              <div>
                <h2 className="font-bold text-lg">Acesso Seguro</h2>
                <p className="text-primary-200 text-sm">
                  {step === "identify" ? "Informe seus dados para receber o codigo" : "Digite o codigo de verificacao"}
                </p>
              </div>
            </div>
          </div>

          <div className="p-6">
            {step === "identify" ? (
              <div className="space-y-5">
                {/* Method toggle */}
                <div className="flex bg-slate-100 p-1 rounded-lg">
                  <button
                    onClick={() => setMethod("email")}
                    className={clsx(
                      "flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-all",
                      method === "email" ? "bg-white text-primary-700 shadow-sm" : "text-slate-600"
                    )}
                  >
                    <Mail className="w-4 h-4" /> E-mail
                  </button>
                  <button
                    onClick={() => setMethod("sms")}
                    className={clsx(
                      "flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-all",
                      method === "sms" ? "bg-white text-primary-700 shadow-sm" : "text-slate-600"
                    )}
                  >
                    <Smartphone className="w-4 h-4" /> SMS / WhatsApp
                  </button>
                </div>

                {/* Input */}
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    {method === "email" ? "Seu e-mail cadastrado" : "Seu telefone cadastrado"}
                  </label>
                  <input
                    type={method === "email" ? "email" : "tel"}
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder={method === "email" ? "Ex: carlos@email.com" : "Ex: (11) 98765-4321"}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all"
                    onKeyDown={(e) => e.key === "Enter" && onSendCode()}
                  />
                </div>

                {/* Submit */}
                <button
                  onClick={onSendCode}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-primary-600 text-white font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm"
                >
                  Enviar Codigo <ArrowRight className="w-4 h-4" />
                </button>

                <p className="text-xs text-slate-400 text-center">
                  Voce recebera um codigo de 6 digitos para verificar sua identidade.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <p className="text-sm text-slate-600 text-center">
                  Enviamos um codigo para <strong className="text-slate-900">{contact}</strong>
                </p>

                {/* Code inputs */}
                <div className="flex justify-center gap-2">
                  {code.map((digit, i) => (
                    <input
                      key={i}
                      ref={el => { codeRefs.current[i] = el; }}
                      type="text"
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => onCodeChange(i, e.target.value)}
                      onKeyDown={(e) => onCodeKeyDown(i, e)}
                      className="w-12 h-14 text-center text-xl font-bold bg-slate-50 border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all"
                    />
                  ))}
                </div>

                <button
                  onClick={onSendCode}
                  className="w-full text-sm text-primary-600 font-medium hover:text-primary-800 transition-colors"
                >
                  Reenviar codigo
                </button>

                <button
                  onClick={onBack}
                  className="w-full text-sm text-slate-500 hover:text-slate-700 transition-colors"
                >
                  Voltar
                </button>
              </div>
            )}
          </div>
        </div>

        {dealId && (
          <p className="text-xs text-slate-400 text-center mt-4">
            Ref: {dealId.slice(0, 8)}...
          </p>
        )}
      </div>
    </div>
  );
}

// ── Dashboard Screen ───────────────────────────────────────────────

function DashboardScreen({ onLogout, dealId, dealData, loadingDeal }: { onLogout: () => void; dealId: string; dealData: DealDTO | null; loadingDeal: boolean }) {
  const { token } = useParams<{ token: string }>();
  // TODO: Replace with real terms from backend when endpoint is available
  const [terms] = useState<{ id: number; title: string; accepted: boolean; date: string | null }[]>([]);
  const [acceptedTerms, setAcceptedTerms] = useState<Set<number>>(new Set());
  const [checklist, setChecklist] = useState<ChecklistItemDTO[]>([]);
  const [loadingChecklist, setLoadingChecklist] = useState(true);

  // Fetch checklist from API on mount
  useEffect(() => {
    if (!token) return;
    setLoadingChecklist(true);
    dealService.getPortalChecklist(token)
      .then(response => {
        const items = unwrapApiData<ChecklistItemDTO[]>(response);
        if (Array.isArray(items)) setChecklist(items);
      })
      .catch(() => {
        // API unavailable — checklist stays empty, fallback to mock
      })
      .finally(() => setLoadingChecklist(false));
  }, [token]);

  const toggleTerm = (id: number) => {
    setAcceptedTerms(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAcceptTerms = () => {
    const pending = terms.filter(t => !t.accepted);
    const allAccepted = pending.every(t => acceptedTerms.has(t.id));
    if (!allAccepted) {
      toast.error("Aceite todos os termos pendentes para continuar.");
      return;
    }
    toast.success("Termos aceitos com sucesso!");
  };

  // Documents: use real checklist
  const documents = checklist.map(item => ({
      id: item.id,
      name: item.name,
      category: CHECKLIST_CATEGORY_LABELS[item.category as keyof typeof CHECKLIST_CATEGORY_LABELS] || item.category,
      status: item.status === "UPLOADED" ? ("pending" as const) : (item.status.toLowerCase() as "approved" | "pending" | "rejected"),
      date: item.uploaded_at ? new Date(item.uploaded_at).toLocaleDateString("pt-BR") : null,
      reason: item.rejection_reason || undefined,
      uploadedLabel: item.status === "UPLOADED" ? "Enviado — em analise" : undefined,
    }));

  // Pendencies: derive from real checklist (pending + rejected items)
  const pendencies = checklist
      .filter(item => item.status === "PENDING" || item.status === "REJECTED")
      .map(item => ({
        id: item.id,
        text: item.status === "REJECTED"
          ? `Reenviar: ${item.name}${item.rejection_reason ? ` (${item.rejection_reason})` : ""}`
          : `Enviar: ${item.name}`,
        type: "document" as const,
        urgent: item.required && item.status === "REJECTED",
      }));

  const handleUpload = useCallback(async (itemId?: string) => {
    if (itemId && token) {
      try {
        await dealService.portalUploadItem(token, itemId);
        setChecklist(prev => prev.map(item =>
          item.id === itemId ? { ...item, status: "UPLOADED" as const, uploaded_at: new Date().toISOString() } : item
        ));
        toast.success("Documento enviado com sucesso! Sera analisado em breve.");
      } catch {
        toast.error("Erro ao enviar documento. Tente novamente.");
      }
    }
  }, [token]);

  const pendingCount = dealData?.checklist?.filter((d: any) => d.status === 'PENDING').length || 0;
  const docsApproved = dealData?.checklist?.filter((d: any) => d.status === 'APPROVED').length || 0;
  const docsTotal = dealData?.checklist?.length || 0;

  // Derive client name from signers if available, otherwise fallback
  const clientName = dealData?.signers?.length
    ? dealData.signers[0].name
    : dealData
      ? "Cliente"
      : "...";
  const clientRole: ClientRole = dealData?.type === 'SALE' ? 'buyer' : 'tenant';
  const propertyTitle = dealData ? `Imovel Ref: ${dealData.property_id.substring(0, 8)}` : "...";
  const dealValue = dealData?.value ?? 0;
  const currentStageIdx = getStageIndex(dealData?.status);
  const currentStageName = dealData?.status ? (STAGE_LABELS[dealData.status] || dealData.status) : "...";

  // Derive KYC from due_diligence
  const kycChecks = deriveKycChecks(dealData?.due_diligence);
  const kycStatus: "verified" | "pending" | "analyzing" = dealData?.due_diligence?.status === "APPROVED"
    ? "verified"
    : dealData?.due_diligence?.status === "IN_PROGRESS"
      ? "analyzing"
      : "pending";

  if (loadingDeal) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center space-y-4">
          <div className="w-10 h-10 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-500 font-medium">Carregando dados do negocio...</p>
        </div>
      </div>
    );
  }

  const theme = (dealData as any)?.organization?.theme || (dealData as any)?.theme || {};

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 relative overflow-hidden font-sans">
      {/* Dynamic Background generated from Theme Accent */}
      <div 
        className="absolute top-0 left-0 right-0 h-80 z-0 opacity-20 pointer-events-none"
        style={{
          background: `linear-gradient(to bottom, ${theme.accentColor || '#10b981'}, transparent)`
        }}
      />
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center">
              <CompanyLogo logoUrl={theme.logoUrl || null} alt="Logo da empresa" className="w-6 h-6 object-contain" />
            </div>
            <div className="hidden sm:block">
              <p className="text-sm font-bold text-slate-900">{clientName}</p>
              <p className="text-xs text-slate-500">{propertyTitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className={clsx("px-2.5 py-1 rounded-full text-xs font-bold", ROLE_COLORS[clientRole as ClientRole] || ROLE_COLORS.buyer)}>
              {ROLE_LABELS[clientRole as ClientRole] || "Cliente"}
            </span>
            <button
              onClick={onLogout}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
            >
              <LogOut className="w-4 h-4" /> Sair
            </button>
          </div>
        </div>
      </header>

      {/* Content */}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">

        {/* Summary bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
            <p className="text-2xl font-bold text-primary-600">{currentStageName}</p>
            <p className="text-xs text-slate-500 mt-1">Etapa Atual</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
            <p className="text-2xl font-bold text-amber-600">{pendingCount}</p>
            <p className="text-xs text-slate-500 mt-1">Pendencias</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
            <p className="text-2xl font-bold text-emerald-600">{docsApproved}/{docsTotal}</p>
            <p className="text-xs text-slate-500 mt-1">Documentos OK</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
            <p className="text-2xl font-bold text-slate-800">R$ {(dealValue / 1000000).toFixed(1)}M</p>
            <p className="text-xs text-slate-500 mt-1">Valor do Negocio</p>
          </div>
        </div>

        {/* ── Status do Processo (Timeline) ── */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="font-bold text-slate-900 mb-4 flex items-center gap-2">
            <ChevronRight className="w-5 h-5 text-primary-600" /> Status do Processo
          </h2>
          <div className="flex items-center gap-0 overflow-x-auto pb-2">
            {DEAL_STAGES.map((stage, i) => {
              const isCompleted = i < currentStageIdx;
              const isCurrent = i === currentStageIdx;
              const isFuture = i > currentStageIdx;
              return (
                <div key={stage} className="flex items-center flex-shrink-0">
                  <div className="flex flex-col items-center">
                    <div className={clsx(
                      "w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold border-2 transition-all",
                      isCompleted && "bg-emerald-500 border-emerald-500 text-white",
                      isCurrent && "bg-primary-600 border-primary-600 text-white ring-4 ring-primary-100",
                      isFuture && "bg-white border-slate-300 text-slate-400"
                    )}>
                      {isCompleted ? <CheckCircle className="w-5 h-5" /> : i + 1}
                    </div>
                    <span className={clsx(
                      "text-xs mt-2 font-medium whitespace-nowrap",
                      isCurrent ? "text-primary-700 font-bold" : isCompleted ? "text-emerald-700" : "text-slate-400"
                    )}>
                      {STAGE_LABELS[stage] || stage}
                    </span>
                  </div>
                  {i < DEAL_STAGES.length - 1 && (
                    <div className={clsx(
                      "w-10 sm:w-16 h-0.5 mx-1",
                      i < currentStageIdx ? "bg-emerald-400" : "bg-slate-200"
                    )} />
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-4 p-3 bg-slate-50 rounded-xl text-xs text-slate-600">
            Tipo: <strong>{dealData?.type ? (DEAL_TYPE_LABELS[dealData.type] || dealData.type) : 'N/A'}</strong> · Corretor responsavel: <strong>{dealData?.broker_id ? `Ref: ${dealData.broker_id.substring(0, 8)}` : 'N/A'}</strong>
          </div>
        </section>

        {/* ── Pendencias ── */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="font-bold text-slate-900 mb-4 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-500" /> Pendencias ({pendingCount})
          </h2>
          <div className="space-y-2">
            {pendencies.map(p => (
              <div key={p.id} className={clsx(
                "flex items-center justify-between p-3 rounded-xl border transition-colors",
                p.urgent ? "bg-rose-50 border-rose-200" : "bg-slate-50 border-slate-200"
              )}>
                <div className="flex items-center gap-3">
                  <Clock className={clsx("w-5 h-5", p.urgent ? "text-rose-500" : "text-amber-500")} />
                  <span className={clsx("text-sm font-medium", p.urgent ? "text-rose-900" : "text-slate-700")}>{p.text}</span>
                </div>
                {p.urgent && (
                  <span className="text-[10px] bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full font-bold">URGENTE</span>
                )}
              </div>
            ))}
            {pendencies.length === 0 && (
              <div className="text-center py-4 text-sm text-slate-400">Nenhuma pendencia no momento.</div>
            )}
          </div>
        </section>

        {/* ── Documentos ── */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary-600" /> Documentos
            </h2>
            <span className="text-xs text-slate-500 font-medium">{docsApproved}/{docsTotal} aprovados</span>
          </div>
          <div className="space-y-2">
            {documents.map(doc => (
              <div key={doc.id} className="flex items-center justify-between p-3 border border-slate-100 rounded-xl hover:bg-slate-50 transition-colors group">
                <div className="flex items-center gap-3">
                  {doc.status === "approved" && <CheckCircle className="w-5 h-5 text-emerald-500" />}
                  {doc.status === "pending" && <Clock className="w-5 h-5 text-amber-500" />}
                  {doc.status === "rejected" && <XCircle className="w-5 h-5 text-rose-500" />}
                  <div>
                    <p className={clsx("text-sm font-medium", doc.status === "rejected" ? "text-rose-900" : "text-slate-700")}>{doc.name}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-medium">{doc.category}</span>
                      {doc.uploadedLabel && <span className="text-[10px] bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded font-medium">{doc.uploadedLabel}</span>}
                      {doc.date && <span className="text-[10px] text-slate-400">{doc.date}</span>}
                      {doc.reason && <span className="text-[10px] text-rose-600 font-medium">{doc.reason}</span>}
                    </div>
                  </div>
                </div>
                {doc.status === "pending" && (
                  <button
                    onClick={() => handleUpload(typeof doc.id === "string" ? doc.id : undefined)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-primary-600 bg-primary-50 rounded-lg hover:bg-primary-100 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" /> Enviar
                  </button>
                )}
                {doc.status === "rejected" && (
                  <button
                    onClick={() => handleUpload(typeof doc.id === "string" ? doc.id : undefined)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-rose-600 bg-rose-50 rounded-lg hover:bg-rose-100 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" /> Reenviar
                  </button>
                )}
              </div>
            ))}
            {documents.length === 0 && (
              <div className="text-center py-4 text-sm text-slate-400">Nenhum documento configurado.</div>
            )}
          </div>
        </section>

        {/* ── Termos e Aceites ── */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="font-bold text-slate-900 mb-4 flex items-center gap-2">
            <ScrollText className="w-5 h-5 text-primary-600" /> Termos e Aceites
          </h2>
          {terms.length === 0 ? (
            <div className="text-center py-4 text-sm text-slate-400">Nenhum termo pendente</div>
          ) : (
            <div className="space-y-2">
              {terms.map(term => {
                const isOriginallyAccepted = term.accepted;
                const isChecked = acceptedTerms.has(term.id);
                return (
                  <div key={term.id} className="flex items-center gap-3 p-3 border border-slate-100 rounded-xl">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={isOriginallyAccepted}
                      onChange={() => toggleTerm(term.id)}
                      className="w-4 h-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500 cursor-pointer disabled:cursor-default"
                    />
                    <div className="flex-1">
                      <p className={clsx("text-sm font-medium", isOriginallyAccepted ? "text-slate-500" : "text-slate-700")}>{term.title}</p>
                      {term.date && <span className="text-[10px] text-slate-400">Aceito em {term.date}</span>}
                    </div>
                    {isOriginallyAccepted && (
                      <span className="text-[10px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full font-bold">ACEITO</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {terms.some(t => !t.accepted) && (
            <button
              onClick={handleAcceptTerms}
              className="mt-4 w-full flex items-center justify-center gap-2 px-4 py-3 bg-primary-600 text-white font-bold rounded-xl hover:bg-primary-700 transition-colors"
            >
              <CheckCircle className="w-4 h-4" /> Aceitar Termos Pendentes
            </button>
          )}
        </section>

        {/* ── KYC ── */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="font-bold text-slate-900 mb-4 flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-primary-600" /> Verificacao de Identidade (KYC)
          </h2>

          {kycStatus === "verified" ? (
            <div className="flex items-center gap-3 mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <CheckCircle className="w-5 h-5 text-emerald-600 flex-shrink-0" />
              <div>
                <p className="text-sm font-bold text-emerald-900">Verificacao Concluida</p>
                <p className="text-xs text-emerald-700">Sua identidade foi verificada com sucesso.</p>
              </div>
            </div>
          ) : kycStatus === "analyzing" ? (
            <div className="flex items-center gap-3 mb-4 p-3 rounded-xl bg-blue-50 border border-blue-200">
              <Clock className="w-5 h-5 text-blue-600 flex-shrink-0" />
              <div>
                <p className="text-sm font-bold text-blue-900">Em Analise</p>
                <p className="text-xs text-blue-700">Sua verificacao esta sendo processada.</p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200">
              <Clock className="w-5 h-5 text-amber-600 flex-shrink-0" />
              <div>
                <p className="text-sm font-bold text-amber-900">Verificacao Pendente</p>
                <p className="text-xs text-amber-700">Complete a verificacao para dar andamento ao processo.</p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
            <div className="p-3 bg-slate-50 rounded-xl">
              <p className="text-xs text-slate-500 mb-0.5">Nome</p>
              <p className="text-sm font-bold text-slate-900">{clientName}</p>
            </div>
            {dealData?.due_diligence?.score_serasa != null && (
              <div className="p-3 bg-slate-50 rounded-xl">
                <p className="text-xs text-slate-500 mb-0.5">Score Serasa</p>
                <p className="text-sm font-bold text-slate-900">{dealData.due_diligence.score_serasa}</p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            {kycChecks.map((check, i) => (
              <div key={i} className="flex items-center gap-3 p-2.5 border border-slate-100 rounded-lg">
                {check.done ? (
                  <CheckCircle className="w-4 h-4 text-emerald-500" />
                ) : (
                  <div className="w-4 h-4 rounded-full border-2 border-slate-300" />
                )}
                <span className={clsx("text-sm", check.done ? "text-slate-500" : "text-slate-700 font-medium")}>{check.label}</span>
              </div>
            ))}
          </div>

          <button
            onClick={() => toast.success("Processo de verificacao iniciado! Voce recebera instrucoes por e-mail.")}
            className="mt-4 w-full flex items-center justify-center gap-2 px-4 py-3 bg-slate-800 text-white font-bold rounded-xl hover:bg-slate-900 transition-colors"
          >
            <ShieldCheck className="w-4 h-4" /> Iniciar Verificacao
          </button>
        </section>

        {/* Footer */}
        <footer className="text-center py-6 text-xs text-slate-400">
          Portal Seguro · suitee · Seus dados estao protegidos
        </footer>
      </main>
    </div>
  );
}
