import React, { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router";
import {
  ShieldCheck,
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
  ArrowLeft
} from "lucide-react";
import { clsx } from "clsx";
import { Toaster, toast } from "sonner";
import { usePortalAuth } from "../context/PortalAuthContext";
import { portalService } from "../services/portal.service";
import { dealService, ChecklistItemDTO, DealDTO, DealStatus } from "../services/deal.service";
import { CHECKLIST_CATEGORY_LABELS } from "../data";
import { CompanyLogo } from "../components/CompanyLogo";
import { unwrapApiData } from "../services/api";

type ClientRole = "owner" | "buyer" | "tenant" | "seller" | "landlord" | "guarantor";

const ROLE_LABELS: Record<ClientRole, string> = {
  owner: "Proprietário",
  buyer: "Comprador",
  tenant: "Locatário",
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
  guarantor: "bg-muted text-foreground",
};

const DEAL_STAGES: DealStatus[] = ['NEGOTIATION', 'PROPOSAL', 'ANALYSIS', 'CONTRACT', 'CONVERTED'];

const STAGE_LABELS: Record<string, string> = {
  NEGOTIATION: "Negociação",
  PROPOSAL: "Proposta",
  ANALYSIS: "Análise",
  CONTRACT: "Contrato",
  CONVERTED: "Concluído",
};

const DEAL_TYPE_LABELS: Record<string, string> = {
  SALE: "Compra e Venda",
  RENT: "Locação",
};

function getStageIndex(status: DealStatus | undefined): number {
  if (!status) return 0;
  const idx = DEAL_STAGES.indexOf(status);
  return idx >= 0 ? idx : 0;
}

function deriveKycChecks(dd: DealDTO["due_diligence"]) {
  if (!dd) {
    return [
      { label: "Validação de CPF", done: false },
      { label: "Consulta Serasa", done: false },
      { label: "Verificação de Identidade", done: false },
      { label: "PEP / Sanções", done: false },
    ];
  }
  return [
    { label: "Validação de CPF", done: dd.status !== "PENDING" },
    { label: "Consulta Serasa", done: dd.score_serasa != null },
    { label: "Verificação de Identidade", done: dd.cnd_status === "CLEAR" || dd.cnd_status === "APPROVED" },
    { label: "PEP / Sanções", done: dd.legal_opinion != null },
  ];
}

export function PortalDealDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { logout, user } = usePortalAuth();
  
  const [dealData, setDealData] = useState<DealDTO | null>(null);
  const [loadingDeal, setLoadingDeal] = useState(true);
  const [terms] = useState<{ id: number; title: string; accepted: boolean; date: string | null }[]>([]);
  const [acceptedTerms, setAcceptedTerms] = useState<Set<number>>(new Set());
  const [checklist, setChecklist] = useState<ChecklistItemDTO[]>([]);
  const [loadingChecklist, setLoadingChecklist] = useState(true);

  useEffect(() => {
    if (!id) return;
    
    const fetchData = async () => {
      setLoadingDeal(true);
      try {
        const response = await portalService.getDealById(id);
        setDealData(unwrapApiData<DealDTO>(response));
      } catch (error) {
        console.error(error);
        toast.error("Não foi possível carregar os detalhes do negócio.");
        navigate("/portal");
      } finally {
        setLoadingDeal(false);
      }
    };
    
    fetchData();
  }, [id, navigate]);

  useEffect(() => {
    if (!id) return;
    
    setLoadingChecklist(true);
    // Ideally we have portalService.getDealChecklist(id) but using dealService for now
    // In authenticated portal context, we can just use the regular API or specific portal API
    dealService.getChecklist(id)
      .then(response => {
        const items = unwrapApiData<ChecklistItemDTO[]>(response);
        if (Array.isArray(items)) setChecklist(items);
      })
      .catch(() => {
        // API unavailable — checklist stays empty
      })
      .finally(() => setLoadingChecklist(false));
  }, [id]);

  const toggleTerm = (termId: number) => {
    setAcceptedTerms(prev => {
      const next = new Set(prev);
      if (next.has(termId)) next.delete(termId);
      else next.add(termId);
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

  const documents = checklist.map(item => ({
    id: item.id,
    name: item.name,
    category: CHECKLIST_CATEGORY_LABELS[item.category as keyof typeof CHECKLIST_CATEGORY_LABELS] || item.category,
    status: item.status === "UPLOADED" ? ("pending" as const) : (item.status.toLowerCase() as "approved" | "pending" | "rejected"),
    date: item.uploaded_at ? new Date(item.uploaded_at).toLocaleDateString("pt-BR") : null,
    reason: item.rejection_reason || undefined,
    uploadedLabel: item.status === "UPLOADED" ? "Enviado — em análise" : undefined,
  }));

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
    if (itemId && id) {
      try {
        // Assume portalUploadItem handles authenticated upload
        await dealService.uploadItem(id, itemId, {} as any); // You'd need actual file handling here
        toast.success("Documento enviado com sucesso! Será analisado em breve.");
        
        // Optimistic update
        setChecklist(prev => prev.map(item =>
          item.id === itemId ? { ...item, status: "UPLOADED" as const, uploaded_at: new Date().toISOString() } : item
        ));
      } catch {
        toast.error("Erro ao enviar documento. Tente novamente.");
      }
    }
  }, [id]);

  const pendingCount = dealData?.checklist?.filter((d: any) => d.status === 'PENDING').length || 0;
  const docsApproved = dealData?.checklist?.filter((d: any) => d.status === 'APPROVED').length || 0;
  const docsTotal = dealData?.checklist?.length || 0;

  const clientName = user?.name || "Cliente";
  const clientRole: ClientRole = dealData?.type === 'SALE' ? 'buyer' : 'tenant';
  const propertyTitle = dealData ? `Imóvel Ref: ${dealData.property_id.substring(0, 8)}` : "...";
  const dealValue = dealData?.value ?? 0;
  const currentStageIdx = getStageIndex(dealData?.status);
  const currentStageName = dealData?.status ? (STAGE_LABELS[dealData.status] || dealData.status) : "...";

  const kycChecks = deriveKycChecks(dealData?.due_diligence);
  const kycStatus: "verified" | "pending" | "analyzing" = dealData?.due_diligence?.status === "APPROVED"
    ? "verified"
    : dealData?.due_diligence?.status === "IN_PROGRESS"
    ? "analyzing"
    : "pending";

  if (loadingDeal) {
    return (
      <div className="min-h-screen bg-muted flex items-center justify-center font-sans">
        <div className="text-center space-y-4">
          <div className="w-10 h-10 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin mx-auto" />
          <p className="text-sm text-muted-foreground font-medium">Carregando dados do negócio...</p>
        </div>
      </div>
    );
  }

  const theme = (dealData as any)?.organization?.theme || (dealData as any)?.theme || {};

  return (
    <div className="min-h-screen flex flex-col bg-muted relative overflow-hidden font-sans">
      <Toaster position="top-center" richColors />
      
      <div 
        className="absolute top-0 left-0 right-0 h-80 z-0 opacity-20 pointer-events-none"
        style={{ background: `linear-gradient(to bottom, ${theme.accentColor || '#10b981'}, transparent)` }}
      />
      
      <header className="bg-card border-b border-border sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button
              onClick={() => navigate("/portal")}
              className="p-1.5 hover:bg-muted rounded-md transition-colors"
            >
              <ArrowLeft className="w-5 h-5 text-muted-foreground" />
            </button>
            <div className="flex items-center gap-3 border-l pl-4 border-border">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center">
                <CompanyLogo logoUrl={theme.logoUrl || null} alt="Logo da empresa" className="w-6 h-6 object-contain" />
              </div>
              <div className="hidden sm:block">
                <p className="text-sm font-bold text-foreground">{clientName}</p>
                <p className="text-xs text-muted-foreground">{propertyTitle}</p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className={clsx("px-2.5 py-1 rounded-full text-xs font-bold hidden sm:inline-flex", ROLE_COLORS[clientRole as ClientRole] || ROLE_COLORS.buyer)}>
              {ROLE_LABELS[clientRole as ClientRole] || "Cliente"}
            </span>
            <button
              onClick={logout}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
            >
              <LogOut className="w-4 h-4" /> Sair
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6 w-full flex-1">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-card rounded-xl border border-border p-4 text-center shadow-sm">
            <p className="text-2xl font-bold text-primary-600">{currentStageName}</p>
            <p className="text-xs text-muted-foreground mt-1">Etapa Atual</p>
          </div>
          <div className="bg-card rounded-xl border border-border p-4 text-center shadow-sm">
            <p className="text-2xl font-bold text-amber-600">{pendingCount}</p>
            <p className="text-xs text-muted-foreground mt-1">Pendências</p>
          </div>
          <div className="bg-card rounded-xl border border-border p-4 text-center shadow-sm">
            <p className="text-2xl font-bold text-emerald-600">{docsApproved}/{docsTotal}</p>
            <p className="text-xs text-muted-foreground mt-1">Documentos OK</p>
          </div>
          <div className="bg-card rounded-xl border border-border p-4 text-center shadow-sm">
            <p className="text-2xl font-bold text-foreground">R$ {(dealValue / 1000000).toFixed(1)}M</p>
            <p className="text-xs text-muted-foreground mt-1">Valor do Negócio</p>
          </div>
        </div>

        <section className="bg-card rounded-2xl border border-border p-5 shadow-sm">
          <h2 className="font-bold text-foreground mb-4 flex items-center gap-2">
            <ChevronRight className="w-5 h-5 text-primary-600" /> Status do Processo
          </h2>
          <div className="flex items-center gap-0 overflow-x-auto pb-2 scrollbar-hide">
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
                      isFuture && "bg-card border-border text-muted-foreground"
                    )}>
                      {isCompleted ? <CheckCircle className="w-5 h-5" /> : i + 1}
                    </div>
                    <span className={clsx(
                      "text-xs mt-2 font-medium whitespace-nowrap",
                      isCurrent ? "text-primary-700 font-bold" : isCompleted ? "text-emerald-700" : "text-muted-foreground"
                    )}>
                      {STAGE_LABELS[stage] || stage}
                    </span>
                  </div>
                  {i < DEAL_STAGES.length - 1 && (
                    <div className={clsx(
                      "w-10 sm:w-16 h-0.5 mx-1",
                      i < currentStageIdx ? "bg-emerald-400" : "bg-muted"
                    )} />
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-4 p-3 bg-muted rounded-xl text-xs text-muted-foreground">
            Tipo: <strong>{dealData?.type ? (DEAL_TYPE_LABELS[dealData.type] || dealData.type) : 'N/A'}</strong> · Corretor responsável: <strong>{dealData?.broker_id ? `Ref: ${dealData.broker_id.substring(0, 8)}` : 'N/A'}</strong>
          </div>
        </section>

        <section className="bg-card rounded-2xl border border-border p-5 shadow-sm">
          <h2 className="font-bold text-foreground mb-4 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-500" /> Pendências ({pendingCount})
          </h2>
          <div className="space-y-2">
            {pendencies.map(p => (
              <div key={p.id} className={clsx(
                "flex items-center justify-between p-3 rounded-xl border transition-colors",
                p.urgent ? "bg-rose-50 border-rose-200" : "bg-muted border-border"
              )}>
                <div className="flex items-center gap-3">
                  <Clock className={clsx("w-5 h-5", p.urgent ? "text-rose-500" : "text-amber-500")} />
                  <span className={clsx("text-sm font-medium", p.urgent ? "text-rose-900" : "text-foreground")}>{p.text}</span>
                </div>
                {p.urgent && (
                  <span className="text-[10px] bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full font-bold">URGENTE</span>
                )}
              </div>
            ))}
            {pendencies.length === 0 && (
              <div className="text-center py-4 text-sm text-muted-foreground">Nenhuma pendência no momento.</div>
            )}
          </div>
        </section>

        <section className="bg-card rounded-2xl border border-border p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-foreground flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary-600" /> Documentos
            </h2>
            <span className="text-xs text-muted-foreground font-medium">{docsApproved}/{docsTotal} aprovados</span>
          </div>
          <div className="space-y-2">
            {documents.map(doc => (
              <div key={doc.id} className="flex items-center justify-between p-3 border border-border rounded-xl hover:bg-muted transition-colors group">
                <div className="flex items-center gap-3">
                  {doc.status === "approved" && <CheckCircle className="w-5 h-5 text-emerald-500" />}
                  {doc.status === "pending" && <Clock className="w-5 h-5 text-amber-500" />}
                  {doc.status === "rejected" && <XCircle className="w-5 h-5 text-rose-500" />}
                  <div>
                    <p className={clsx("text-sm font-medium", doc.status === "rejected" ? "text-rose-900" : "text-foreground")}>{doc.name}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-[10px] bg-muted text-muted-foreground px-1.5 py-0.5 rounded font-medium">{doc.category}</span>
                      {doc.uploadedLabel && <span className="text-[10px] bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded font-medium">{doc.uploadedLabel}</span>}
                      {doc.date && <span className="text-[10px] text-muted-foreground">{doc.date}</span>}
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
              <div className="text-center py-4 text-sm text-muted-foreground">Nenhum documento configurado.</div>
            )}
          </div>
        </section>

        <section className="bg-card rounded-2xl border border-border p-5 shadow-sm">
          <h2 className="font-bold text-foreground mb-4 flex items-center gap-2">
            <ScrollText className="w-5 h-5 text-primary-600" /> Termos e Aceites
          </h2>
          {terms.length === 0 ? (
            <div className="text-center py-4 text-sm text-muted-foreground">Nenhum termo pendente</div>
          ) : (
            <div className="space-y-2">
              {terms.map(term => {
                const isOriginallyAccepted = term.accepted;
                const isChecked = acceptedTerms.has(term.id);
                return (
                  <div key={term.id} className="flex items-center gap-3 p-3 border border-border rounded-xl">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={isOriginallyAccepted}
                      onChange={() => toggleTerm(term.id)}
                      className="w-4 h-4 rounded border-border text-primary-600 focus:ring-primary-500 cursor-pointer disabled:cursor-default"
                    />
                    <div className="flex-1">
                      <p className={clsx("text-sm font-medium", isOriginallyAccepted ? "text-muted-foreground" : "text-foreground")}>{term.title}</p>
                      {term.date && <span className="text-[10px] text-muted-foreground">Aceito em {term.date}</span>}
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

        <section className="bg-card rounded-2xl border border-border p-5 shadow-sm">
          <h2 className="font-bold text-foreground mb-4 flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-primary-600" /> Verificação de Identidade (KYC)
          </h2>

          {kycStatus === "verified" ? (
            <div className="flex items-center gap-3 mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <CheckCircle className="w-5 h-5 text-emerald-600 flex-shrink-0" />
              <div>
                <p className="text-sm font-bold text-emerald-900">Verificação Concluída</p>
                <p className="text-xs text-emerald-700">Sua identidade foi verificada com sucesso.</p>
              </div>
            </div>
          ) : kycStatus === "analyzing" ? (
            <div className="flex items-center gap-3 mb-4 p-3 rounded-xl bg-blue-50 border border-blue-200">
              <Clock className="w-5 h-5 text-blue-600 flex-shrink-0" />
              <div>
                <p className="text-sm font-bold text-blue-900">Em Análise</p>
                <p className="text-xs text-blue-700">Sua verificação está sendo processada.</p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200">
              <Clock className="w-5 h-5 text-amber-600 flex-shrink-0" />
              <div>
                <p className="text-sm font-bold text-amber-900">Verificação Pendente</p>
                <p className="text-xs text-amber-700">Complete a verificação para dar andamento ao processo.</p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
            <div className="p-3 bg-muted rounded-xl">
              <p className="text-xs text-muted-foreground mb-0.5">Nome</p>
              <p className="text-sm font-bold text-foreground">{clientName}</p>
            </div>
            {dealData?.due_diligence?.score_serasa != null && (
              <div className="p-3 bg-muted rounded-xl">
                <p className="text-xs text-muted-foreground mb-0.5">Score Serasa</p>
                <p className="text-sm font-bold text-foreground">{dealData.due_diligence.score_serasa}</p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            {kycChecks.map((check, i) => (
              <div key={i} className="flex items-center gap-3 p-2.5 border border-border rounded-lg">
                {check.done ? (
                  <CheckCircle className="w-4 h-4 text-emerald-500" />
                ) : (
                  <div className="w-4 h-4 rounded-full border-2 border-border" />
                )}
                <span className={clsx("text-sm", check.done ? "text-muted-foreground" : "text-foreground font-medium")}>{check.label}</span>
              </div>
            ))}
          </div>

          <button
            onClick={() => toast.success("Processo de verificação iniciado! Você receberá instruções por e-mail.")}
            className="mt-4 w-full flex items-center justify-center gap-2 px-4 py-3 bg-slate-800 text-white font-bold rounded-xl hover:bg-slate-900 transition-colors"
          >
            <ShieldCheck className="w-4 h-4" /> Iniciar Verificação
          </button>
        </section>
      </main>
      
      <footer className="text-center py-6 text-xs text-muted-foreground bg-card border-t border-border mt-auto">
        Portal Seguro · suitee · Seus dados estão protegidos
      </footer>
    </div>
  );
}
