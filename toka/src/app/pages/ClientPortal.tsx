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
  Building2,
  ChevronRight,
} from "lucide-react";
import { clsx } from "clsx";
import { Toaster, toast } from "sonner";
import { CHECKLIST_CATEGORY_LABELS } from "../data";
import { dealService, ChecklistItemDTO } from "../services/deal.service";
import { unwrapApiData } from "../services/api";
import tokaIcon from "../../../public/icon.png";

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
  landlord: "bg-indigo-100 text-indigo-800",
  guarantor: "bg-slate-100 text-slate-800",
};

// ── Mock Data ──────────────────────────────────────────────────────

const MOCK_CLIENT = {
  name: "Carlos Silva",
  email: "carlos.silva@email.com",
  phone: "(11) 98765-4321",
  role: "buyer" as ClientRole,
  cpf: "***.***.789-00",
};

const MOCK_DEAL = {
  id: "DEAL-001",
  type: "Compra e Venda" as const,
  property: "Cobertura Duplex com Vista — Jardins, Sao Paulo",
  value: 2500000,
  currentStage: 2, // 0-indexed: Analise
  stages: ["Negociacao", "Proposta", "Analise", "Contrato", "Concluido"],
  broker: "Joao Corretor",
};

const MOCK_PENDENCIES = [
  { id: 1, text: "Enviar Comprovante de Renda (3 meses)", type: "document" as const, urgent: true },
  { id: 2, text: "Assinar Termo de Visita", type: "signature" as const, urgent: false },
  { id: 3, text: "Completar verificacao de identidade (KYC)", type: "kyc" as const, urgent: true },
  { id: 4, text: "Enviar Certidao de Nascimento/Casamento", type: "document" as const, urgent: false },
];

const MOCK_DOCUMENTS = [
  { id: 1, name: "Documento de Identidade (RG/CNH)", category: "pessoal", status: "approved" as const, date: "15/03/2026" },
  { id: 2, name: "Comprovante de Residencia", category: "pessoal", status: "approved" as const, date: "15/03/2026" },
  { id: 3, name: "Comprovante de Renda (3 meses)", category: "financeiro", status: "pending" as const, date: null },
  { id: 4, name: "Declaracao de IR Completa", category: "financeiro", status: "pending" as const, date: null },
  { id: 5, name: "Certidao de Nascimento/Casamento", category: "pessoal", status: "rejected" as const, date: "14/03/2026", reason: "Documento ilegivel" },
];

const MOCK_TERMS = [
  { id: 1, title: "Termo de Autorizacao de Consulta ao SPC/Serasa", accepted: true, date: "10/03/2026" },
  { id: 2, title: "Politica de Privacidade e LGPD", accepted: true, date: "10/03/2026" },
  { id: 3, title: "Termo de Visita ao Imovel", accepted: false, date: null },
  { id: 4, title: "Condicoes Gerais da Proposta de Compra", accepted: false, date: null },
];

const MOCK_KYC = {
  status: "pending" as "verified" | "pending" | "analyzing",
  name: MOCK_CLIENT.name,
  cpf: MOCK_CLIENT.cpf,
  score: null as number | null,
  checks: [
    { label: "Validacao de CPF", done: true },
    { label: "Consulta Serasa", done: false },
    { label: "Verificacao de Identidade", done: false },
    { label: "PEP / Sancoes", done: false },
  ],
};

// ── Main Component ─────────────────────────────────────────────────

export function ClientPortal() {
  const { token } = useParams<{ token: string }>();
  const [step, setStep] = useState<PortalStep>("identify");
  const [method, setMethod] = useState<VerificationMethod>("email");
  const [contact, setContact] = useState("");
  const [code, setCode] = useState(["", "", "", "", "", ""]);
  const codeRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Decode deal ID from token
  let dealId = "";
  try {
    dealId = token ? atob(token) : "";
  } catch {
    dealId = token || "";
  }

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
        <DashboardScreen onLogout={handleLogout} dealId={dealId} />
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
    <div className="min-h-screen flex items-center justify-center px-4 py-12 bg-gradient-to-br from-slate-100 via-white to-indigo-50">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 mb-2">
            <div className="w-10 h-10 rounded-lg flex items-center justify-center">
              <img src={tokaIcon} alt="Toka Logo" className="w-8 h-8 object-contain" />
            </div>
            <span className="text-2xl font-bold text-slate-800 tracking-tight">Toka</span>
          </div>
          <p className="text-sm text-slate-500">Portal Seguro do Cliente</p>
        </div>

        {/* Card */}
        <div className="bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
          <div className="bg-indigo-600 px-6 py-4 text-white">
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-6 h-6" />
              <div>
                <h2 className="font-bold text-lg">Acesso Seguro</h2>
                <p className="text-indigo-200 text-sm">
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
                      method === "email" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-600"
                    )}
                  >
                    <Mail className="w-4 h-4" /> E-mail
                  </button>
                  <button
                    onClick={() => setMethod("sms")}
                    className={clsx(
                      "flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-all",
                      method === "sms" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-600"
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
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition-all"
                    onKeyDown={(e) => e.key === "Enter" && onSendCode()}
                  />
                </div>

                {/* Submit */}
                <button
                  onClick={onSendCode}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition-colors shadow-sm"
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
                      className="w-12 h-14 text-center text-xl font-bold bg-slate-50 border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition-all"
                    />
                  ))}
                </div>

                <button
                  onClick={onSendCode}
                  className="w-full text-sm text-indigo-600 font-medium hover:text-indigo-800 transition-colors"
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

function DashboardScreen({ onLogout, dealId }: { onLogout: () => void; dealId: string }) {
  const { token } = useParams<{ token: string }>();
  const [acceptedTerms, setAcceptedTerms] = useState<Set<number>>(
    new Set(MOCK_TERMS.filter(t => t.accepted).map(t => t.id))
  );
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
    const pending = MOCK_TERMS.filter(t => !t.accepted);
    const allAccepted = pending.every(t => acceptedTerms.has(t.id));
    if (!allAccepted) {
      toast.error("Aceite todos os termos pendentes para continuar.");
      return;
    }
    toast.success("Termos aceitos com sucesso!");
  };

  // Read real checklist data from API
  const hasRealChecklist = checklist.length > 0;

  // Documents: use real checklist if available, otherwise fallback to mock
  const documents = hasRealChecklist
    ? checklist.map(item => ({
      id: item.id,
      name: item.name,
      category: CHECKLIST_CATEGORY_LABELS[item.category as keyof typeof CHECKLIST_CATEGORY_LABELS] || item.category,
      status: item.status === "UPLOADED" ? ("pending" as const) : (item.status.toLowerCase() as "approved" | "pending" | "rejected"),
      date: item.uploaded_at ? new Date(item.uploaded_at).toLocaleDateString("pt-BR") : null,
      reason: item.rejection_reason || undefined,
      uploadedLabel: item.status === "UPLOADED" ? "Enviado — em analise" : undefined,
    }))
    : MOCK_DOCUMENTS.map(d => ({ ...d, uploadedLabel: undefined }));

  // Pendencies: derive from real checklist (pending + rejected items)
  const pendencies = hasRealChecklist
    ? checklist
      .filter(item => item.status === "PENDING" || item.status === "REJECTED")
      .map(item => ({
        id: item.id,
        text: item.status === "REJECTED"
          ? `Reenviar: ${item.name}${item.rejection_reason ? ` (${item.rejection_reason})` : ""}`
          : `Enviar: ${item.name}`,
        type: "document" as const,
        urgent: item.required && item.status === "REJECTED",
      }))
    : MOCK_PENDENCIES;

  const handleUpload = useCallback(async (itemId?: string) => {
    if (hasRealChecklist && itemId && token) {
      try {
        await dealService.portalUploadItem(token, itemId);
        // Update local state
        setChecklist(prev => prev.map(item =>
          item.id === itemId ? { ...item, status: "UPLOADED" as const, uploaded_at: new Date().toISOString() } : item
        ));
        toast.success("Documento enviado com sucesso! Sera analisado em breve.");
      } catch {
        toast.error("Erro ao enviar documento. Tente novamente.");
      }
    } else {
      toast.success("Upload simulado com sucesso! O documento sera analisado em breve.");
    }
  }, [hasRealChecklist, token]);

  const pendingCount = pendencies.length;
  const docsApproved = documents.filter(d => d.status === "approved").length;
  const docsTotal = documents.length;

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center">
              <img src={tokaIcon} alt="Toka Logo" className="w-6 h-6 object-contain" />
            </div>
            <div className="hidden sm:block">
              <p className="text-sm font-bold text-slate-900">{MOCK_CLIENT.name}</p>
              <p className="text-xs text-slate-500">{MOCK_DEAL.property}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className={clsx("px-2.5 py-1 rounded-full text-xs font-bold", ROLE_COLORS[MOCK_CLIENT.role])}>
              {ROLE_LABELS[MOCK_CLIENT.role]}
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
            <p className="text-2xl font-bold text-indigo-600">{MOCK_DEAL.stages[MOCK_DEAL.currentStage]}</p>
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
            <p className="text-2xl font-bold text-slate-800">R$ {(MOCK_DEAL.value / 1000000).toFixed(1)}M</p>
            <p className="text-xs text-slate-500 mt-1">Valor do Negocio</p>
          </div>
        </div>

        {/* ── Status do Processo (Timeline) ── */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="font-bold text-slate-900 mb-4 flex items-center gap-2">
            <ChevronRight className="w-5 h-5 text-indigo-600" /> Status do Processo
          </h2>
          <div className="flex items-center gap-0 overflow-x-auto pb-2">
            {MOCK_DEAL.stages.map((stage, i) => {
              const isCompleted = i < MOCK_DEAL.currentStage;
              const isCurrent = i === MOCK_DEAL.currentStage;
              const isFuture = i > MOCK_DEAL.currentStage;
              return (
                <div key={stage} className="flex items-center flex-shrink-0">
                  <div className="flex flex-col items-center">
                    <div className={clsx(
                      "w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold border-2 transition-all",
                      isCompleted && "bg-emerald-500 border-emerald-500 text-white",
                      isCurrent && "bg-indigo-600 border-indigo-600 text-white ring-4 ring-indigo-100",
                      isFuture && "bg-white border-slate-300 text-slate-400"
                    )}>
                      {isCompleted ? <CheckCircle className="w-5 h-5" /> : i + 1}
                    </div>
                    <span className={clsx(
                      "text-xs mt-2 font-medium whitespace-nowrap",
                      isCurrent ? "text-indigo-700 font-bold" : isCompleted ? "text-emerald-700" : "text-slate-400"
                    )}>
                      {stage}
                    </span>
                  </div>
                  {i < MOCK_DEAL.stages.length - 1 && (
                    <div className={clsx(
                      "w-10 sm:w-16 h-0.5 mx-1",
                      i < MOCK_DEAL.currentStage ? "bg-emerald-400" : "bg-slate-200"
                    )} />
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-4 p-3 bg-slate-50 rounded-xl text-xs text-slate-600">
            Tipo: <strong>{MOCK_DEAL.type}</strong> · Corretor responsavel: <strong>{MOCK_DEAL.broker}</strong>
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
              <FileText className="w-5 h-5 text-indigo-600" /> Documentos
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
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-indigo-600 bg-indigo-50 rounded-lg hover:bg-indigo-100 transition-colors"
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
            <ScrollText className="w-5 h-5 text-indigo-600" /> Termos e Aceites
          </h2>
          <div className="space-y-2">
            {MOCK_TERMS.map(term => {
              const isOriginallyAccepted = term.accepted;
              const isChecked = acceptedTerms.has(term.id);
              return (
                <div key={term.id} className="flex items-center gap-3 p-3 border border-slate-100 rounded-xl">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    disabled={isOriginallyAccepted}
                    onChange={() => toggleTerm(term.id)}
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer disabled:cursor-default"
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
          {MOCK_TERMS.some(t => !t.accepted) && (
            <button
              onClick={handleAcceptTerms}
              className="mt-4 w-full flex items-center justify-center gap-2 px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition-colors"
            >
              <CheckCircle className="w-4 h-4" /> Aceitar Termos Pendentes
            </button>
          )}
        </section>

        {/* ── KYC ── */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="font-bold text-slate-900 mb-4 flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-indigo-600" /> Verificacao de Identidade (KYC)
          </h2>

          <div className="flex items-center gap-3 mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200">
            <Clock className="w-5 h-5 text-amber-600 flex-shrink-0" />
            <div>
              <p className="text-sm font-bold text-amber-900">Verificacao Pendente</p>
              <p className="text-xs text-amber-700">Complete a verificacao para dar andamento ao processo.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
            <div className="p-3 bg-slate-50 rounded-xl">
              <p className="text-xs text-slate-500 mb-0.5">Nome</p>
              <p className="text-sm font-bold text-slate-900">{MOCK_KYC.name}</p>
            </div>
            <div className="p-3 bg-slate-50 rounded-xl">
              <p className="text-xs text-slate-500 mb-0.5">CPF</p>
              <p className="text-sm font-bold text-slate-900">{MOCK_KYC.cpf}</p>
            </div>
          </div>

          <div className="space-y-2">
            {MOCK_KYC.checks.map((check, i) => (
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
          Portal Seguro · Toka · Seus dados estao protegidos
        </footer>
      </main>
    </div>
  );
}
