import { useParams, useNavigate } from "react-router";
import { motion, AnimatePresence } from "motion/react";
import {
 ArrowLeft,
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
 Plus,
 Upload,
 X,
 ShieldAlert,
 TrendingUp,
 Building2,
 FileSignature,
} from "lucide-react";
import { useState, useEffect } from "react";
import { clsx } from "clsx";
import { contractService } from "../services/contract.service";
import { signatureService } from "../services/signature.service";
import { documentService, DocumentDTO, CreateDocumentDTO, DocumentCategory } from "../services/document.service";
import { unwrapApiData } from "../services/api";
import { Contract, ContractStatus, SignatureEnvelope, SignatureSignerStatus } from "../types";
import { SendForSignatureModal } from "../components/signature/SendForSignatureModal";
import { toast } from "sonner";

// Removed MOCK_INSTALLMENTS

// Removed MOCK_HISTORY

import { invoiceService } from "../services/invoice.service";
import { Invoice } from "../types";
import { EmptyState } from "../components/ui/EmptyState";
import { useFocusMode } from "../context/FocusModeContext";
import {
 TerminateContractModal,
 ReadjustContractModal,
 AmendContractModal,
} from "../components/ContractLifecycleModals";
import { ContractRentalTab } from "../components/ContractRentalTab";

export function ContractDetails() {
 const { id } = useParams<{ id: string }>();
 const navigate = useNavigate();
 const { focusMode } = useFocusMode();

 const [contract, setContract] = useState<Contract | null>(null);
 const [deal, setDeal] = useState<any>(null);
 const [invoices, setInvoices] = useState<Invoice[]>([]);
 const [documents, setDocuments] = useState<DocumentDTO[]>([]);
 const [loading, setLoading] = useState(true);
 const [activeTab, setActiveTab] = useState<"geral" | "locacao" | "financeiro" | "documentos">("geral");
 const [showAddDoc, setShowAddDoc] = useState(false);
 const [addingDoc, setAddingDoc] = useState(false);
 const [newDoc, setNewDoc] = useState<CreateDocumentDTO>({ contract_id: '', name: '', category: 'outros', file_type: 'application/pdf' });
 // Signature integration (toca-signature / Clicksign).
 const [showSendModal, setShowSendModal] = useState(false);
 const [envelope, setEnvelope] = useState<SignatureEnvelope | null>(null);
 // Rental lifecycle modals (Phase 1 backend integration).
 const [showTerminate, setShowTerminate] = useState(false);
 const [showReadjust, setShowReadjust] = useState(false);
 const [showAmend, setShowAmend] = useState(false);

 useEffect(() => {
 if (id) {
 loadContract(id);
 }
 }, [id]);

 // Refresh envelope status while the contract is awaiting external signature.
 // Polls every 15s; backend cost is a single GET against toca-signature. We
 // bail out as soon as the envelope is in a terminal state (FINISHED/REFUSED/
 // CANCELED/EXPIRED/ERROR) — the UI re-render reflects the new contract status.
 useEffect(() => {
 if (!contract || contract.status !== ContractStatus.PENDING_SIGNATURE) return;
 let cancelled = false;
 const tick = async () => {
 try {
 const env = await signatureService.getByContract(contract.id);
 if (cancelled) return;
 setEnvelope(env);
 // If the envelope finished/refused, refetch the contract to pick up
 // the new Status from the backend (which updated via the webhook flow).
 if (env && ["FINISHED", "REFUSED", "CANCELED", "EXPIRED"].includes(env.status)) {
 loadContract(contract.id);
 }
 } catch (err) {
 // Silent — polling shouldn't spam toasts.
 console.warn("envelope poll failed", err);
 }
 };
 tick();
 const interval = window.setInterval(tick, 15000);
 return () => {
 cancelled = true;
 window.clearInterval(interval);
 };
 }, [contract?.id, contract?.status]);

 const loadContract = async (contractId: string) => {
 try {
 setLoading(true);
 const data = await contractService.getById(contractId);
 setContract(data);

 // Load Deal info
 if (data.deal_id) {
 import("../services/deal.service").then(({ dealService }) => {
 dealService.getById(data.deal_id as string).then(res => setDeal(res.data.data)).catch(console.error);
 });

 // Load invoices (installments) linked to this deal
 invoiceService.list(undefined, data.deal_id as string)
 .then(setInvoices)
 .catch(console.error);
 }

 // Load documents for this contract
 try {
 const docRes = await documentService.getByContract(contractId);
 const docs = unwrapApiData<DocumentDTO[]>(docRes) ?? [];
 setDocuments(Array.isArray(docs) ? docs : []);
 } catch {
 setDocuments([]);
 }
 } catch (error) {
 console.error("Failed to load contract", error);
 toast.error("Erro ao carregar contrato");
 } finally {
 setLoading(false);
 }
 };

 const handleAddDocument = async () => {
 if (!contract || !newDoc.name) return;
 setAddingDoc(true);
 try {
 const res = await documentService.create({ ...newDoc, contract_id: contract.id });
 const created = unwrapApiData<DocumentDTO>(res);
 if (created) {
 setDocuments(prev => [...prev, created]);
 toast.success("Documento adicionado!");
 }
 setShowAddDoc(false);
 setNewDoc({ contract_id: '', name: '', category: 'outros', file_type: 'application/pdf' });
 } catch {
 toast.error("Erro ao adicionar documento.");
 } finally {
 setAddingDoc(false);
 }
 };

 const handleDeleteDocument = async (docId: string) => {
 try {
 await documentService.delete(docId);
 setDocuments(prev => prev.filter(d => d.id !== docId));
 toast.success("Documento removido.");
 } catch {
 toast.error("Erro ao remover documento.");
 }
 };

 const formatFileSize = (bytes: number) => {
 if (bytes === 0) return '0 B';
 const k = 1024;
 const sizes = ['B', 'KB', 'MB', 'GB'];
 const i = Math.floor(Math.log(bytes) / Math.log(k));
 return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
 };

 const CATEGORY_LABELS: Record<string, string> = {
 contrato: 'Contrato', vistoria: 'Vistoria', financeiro: 'Financeiro', juridico: 'Jurídico', outros: 'Outros',
 };

 const STATUS_COLORS: Record<string, { bg: string; text: string; border: string }> = {
 pendente: { bg: 'bg-status-warning-soft', text: 'text-status-warning', border: 'border-status-warning/30' },
 assinado: { bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-200' },
 expirado: { bg: 'bg-muted', text: 'text-muted-foreground', border: 'border-border' },
 cancelado: { bg: 'bg-status-critical-soft', text: 'text-status-critical', border: 'border-status-critical/30' },
 };

 const handleSendForSignature = async (
 req: { signer_auth: Record<string, any[]>; locale?: string },
 patches: Record<string, { documentation?: string; birthday?: string; phone_number?: string }>,
 ) => {
 if (!contract) return;
 // If the operator filled missing CPF/birthday/phone in the modal (required
 // by selfie+document or whatsapp/sms), persist them on the contract first
 // so the signature service receives the up-to-date values via the existing
 // GetByIDInternal endpoint. We re-build the signatories array because the
 // backend Update endpoint replaces it wholesale.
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
 await contractService.update(contract.id, {
 signatories: updatedSignatories,
 } as any);
 }
 // Backend returns the updated contract immediately; the envelope is created
 // asynchronously via the signature.requested event and shows up on the
 // next poll tick.
 await contractService.sendForSignature(contract.id, req as any);
 toast.success("Contrato enviado para Clicksign — aguardando assinaturas.");
 loadContract(contract.id);
 };

 if (loading) {
 return (
 <div className="flex-1 flex flex-col items-center justify-center p-8 bg-muted">
 <div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin mb-4"></div>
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
 <button
 onClick={() => navigate(-1)}
 className="flex items-center gap-2 bg-primary-600 text-white px-4 py-2 rounded-lg hover:bg-primary-700 transition-colors"
 >
 <ArrowLeft className="w-4 h-4" />
 Voltar
 </button>
 </div>
 );
 }

 const formatCurrency = (val: number) => {
 return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val);
 };

 // Wait for deal to get value, otherwise fallback to 0
 const contractValue = deal?.value || 0;
 const commissionPct = deal?.commission_pct || 0;
 const commissionValue = (contractValue * commissionPct) / 100;
 const clientName = contract.signatories.find(s => s.role === 'CLIENT')?.name || "Cliente";

 const StatusBadge = ({ status }: { status: string }) => {
 const isAtivo = status === ContractStatus.ACTIVE || status === ContractStatus.SIGNED;
 const isEncerrado = status === ContractStatus.TERMINATED || status === ContractStatus.EXPIRED;
 // const isPendente = status === ContractStatus.PENDING_SIGNATURE || status === ContractStatus.DRAFT;

 let colorClass = "bg-yellow-50 text-yellow-700 border-yellow-200";
 let dotClass = "bg-yellow-500";

 if (isAtivo) {
 colorClass = "bg-green-50 text-green-700 border-green-200";
 dotClass = "bg-green-500";
 } else if (isEncerrado) {
 colorClass = "bg-muted text-foreground border-border";
 dotClass = "bg-muted-foreground/30";
 }

 return (
 <span className={clsx(
 "px-2.5 py-1 text-xs font-semibold rounded-full border flex items-center gap-1.5 w-fit",
 colorClass
 )}>
 <span className={clsx("w-1.5 h-1.5 rounded-full", dotClass)}></span>
 {status}
 </span>
 );
 };

 return (
 <div className="flex-1 overflow-auto bg-muted font-sans">
 <div className="max-w-7xl mx-auto p-6 lg:p-8 space-y-6">

 {/* Header */}
 <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
 <div className="flex items-start gap-4">
 <button
 onClick={() => navigate(-1)}
 className="mt-1 p-2 bg-card border border-border rounded-lg text-muted-foreground hover:text-primary-600 hover:border-primary-200 hover:bg-primary-50 transition-colors"
 >
 <ArrowLeft className="w-5 h-5" />
 </button>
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
 Criado em {new Date(contract.created_at).toLocaleDateString('pt-BR')}
 {contract.amends_contract_id && (
 <>
 {" · "}
 <a
 href={`/contratos/${contract.amends_contract_id}`}
 className="text-primary-600 hover:text-primary-700 underline"
 >
 Ver contrato original
 </a>
 </>
 )}
 </p>
 </div>
 </div>
 <div className="flex items-center gap-3">
 <button className="px-4 py-2 bg-card border border-border rounded-lg text-foreground font-medium hover:bg-muted transition-colors flex items-center gap-2">
 <Download className="w-4 h-4" />
 Exportar PDF
 </button>
 {contract.status === ContractStatus.DRAFT && (
 <button
 onClick={() => setShowSendModal(true)}
 className="px-4 py-2 bg-primary-600 text-white rounded-lg font-medium hover:bg-primary-700 transition-colors flex items-center gap-2"
 >
 <PenTool className="w-4 h-4" />
 Enviar para Assinatura
 </button>
 )}
 {contract.status === ContractStatus.PENDING_SIGNATURE && (
 <span className="px-4 py-2 bg-amber-50 text-amber-700 border border-amber-200 rounded-lg font-medium flex items-center gap-2">
 <Clock className="w-4 h-4" />
 Aguardando assinaturas
 </span>
 )}
 {(contract.status === ContractStatus.SIGNED || contract.status === ContractStatus.ACTIVE) && (
 <>
 <button
 onClick={() => setShowReadjust(true)}
 className="px-4 py-2 bg-card border border-border rounded-lg text-foreground font-medium hover:bg-muted transition-colors flex items-center gap-2"
 title="Aplicar reajuste no valor mensal"
 >
 <TrendingUp className="w-4 h-4 text-primary-600" />
 Reajustar
 </button>
 {!contract.amends_contract_id && (
 <button
 onClick={() => setShowAmend(true)}
 className="px-4 py-2 bg-card border border-border rounded-lg text-foreground font-medium hover:bg-muted transition-colors flex items-center gap-2"
 title="Criar aditivo (novo contrato com termos atualizados)"
 >
 <FileSignature className="w-4 h-4 text-primary-600" />
 Aditivo
 </button>
 )}
 <button
 onClick={() => setShowTerminate(true)}
 className="px-4 py-2 bg-card border border-status-critical/30 rounded-lg text-status-critical font-medium hover:bg-status-critical-soft transition-colors flex items-center gap-2"
 title="Encerrar contrato"
 >
 <ShieldAlert className="w-4 h-4" />
 Encerrar
 </button>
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

 {/* Quick Stats Grid */}
 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0 }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
 <div className="bg-card rounded-xl border border-border p-5 shadow-sm">
 <div className="flex items-center gap-3 mb-2">
 <div className="p-2 bg-primary-50 text-primary-600 rounded-lg">
 <DollarSign className="w-5 h-5" />
 </div>
 <h3 className="text-sm font-medium text-muted-foreground">Valor do Negócio</h3>
 </div>
 <p className="text-2xl font-bold text-foreground">{formatCurrency(contractValue)}</p>
 </div>
 <div className="bg-card rounded-xl border border-border p-5 shadow-sm">
 <div className="flex items-center gap-3 mb-2">
 <div className="p-2 bg-status-ok-soft text-status-ok rounded-lg">
 <Percent className="w-5 h-5" />
 </div>
 <h3 className="text-sm font-medium text-muted-foreground">Comissão ({commissionPct}%)</h3>
 </div>
 <p className="text-2xl font-bold text-foreground">{formatCurrency(commissionValue)}</p>
 </div>
 <div className="bg-card rounded-xl border border-border p-5 shadow-sm">
 <div className="flex items-center gap-3 mb-2">
 <div className="p-2 bg-status-info-soft text-status-info rounded-lg">
 <User className="w-5 h-5" />
 </div>
 <h3 className="text-sm font-medium text-muted-foreground">Cliente Principal</h3>
 </div>
 <p className="text-lg font-bold text-foreground truncate">{clientName}</p>
 </div>
 <div className="bg-card rounded-xl border border-border p-5 shadow-sm">
 <div className="flex items-center gap-3 mb-2">
 <div className="p-2 bg-stage-contract/10 text-stage-contract rounded-lg">
 <Briefcase className="w-5 h-5" />
 </div>
 <h3 className="text-sm font-medium text-muted-foreground">Deal ID</h3>
 </div>
 <p className="text-lg font-bold text-foreground truncate" title={contract.deal_id}>{contract.deal_id ? contract.deal_id.substring(0, 8) + '...' : 'N/A'}</p>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 {/* Tabs */}
 <div className="flex items-center gap-6 border-b border-border px-2 overflow-x-auto">
 {[
 { id: "geral", label: "Visão Geral", icon: Eye },
 { id: "locacao", label: "Locação", icon: Building2 },
 { id: "financeiro", label: "Financeiro", icon: DollarSign },
 { id: "documentos", label: "Documentos", icon: FileText }
 ].map(tab => (
 <button
 key={tab.id}
 onClick={() => setActiveTab(tab.id as any)}
 className={clsx(
 "py-3 font-medium text-sm flex items-center gap-2 border-b-2 transition-colors",
 activeTab === tab.id
 ? "border-primary-600 text-primary-600"
 : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
 )}
 >
 <tab.icon className="w-4 h-4" />
 {tab.label}
 </button>
 ))}
 </div>

 {/* Content Area */}
 <div className="pt-2">
 {activeTab === "geral" && (
 <motion.div
 initial={{ opacity: 0, y: 10 }}
 animate={{ opacity: 1, y: 0 }}
 className="grid grid-cols-1 lg:grid-cols-3 gap-6"
 >
 {/* Left Column: Details */}
 <div className="lg:col-span-2 space-y-6">
 <div className="bg-card rounded-xl border border-border p-6 shadow-sm">
 <h3 className="text-lg font-bold text-foreground mb-4 flex items-center gap-2">
 <FileText className="w-5 h-5 text-primary-600" />
 Conteúdo do Contrato
 </h3>
 <div className="prose prose-sm max-w-none text-muted-foreground bg-muted p-4 rounded-lg border border-border">
 <pre className="whitespace-pre-wrap font-sans text-sm">{contract.content}</pre>
 </div>
 </div>

 <div className="bg-card rounded-xl border border-border p-6 shadow-sm">
 <h3 className="text-lg font-bold text-foreground mb-4 flex items-center gap-2">
 <User className="w-5 h-5 text-primary-600" />
 Partes Envolvidas (Signatários)
 </h3>
 {envelope && (
 <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary-100 bg-primary-50 p-3 text-sm">
 <div>
 <span className="font-medium text-primary-900">Clicksign · {envelope.environment}</span>
 <span className="ml-2 text-primary-800">Status do envelope: {envelope.status}</span>
 {envelope.last_error && (
 <span className="ml-2 text-red-700">· {envelope.last_error}</span>
 )}
 </div>
 {envelope.signed_document_url || contract.signed_document_url ? (
 <a
 href={envelope.signed_document_url || contract.signed_document_url}
 target="_blank"
 rel="noreferrer"
 className="text-primary-700 underline"
 >
 Baixar PDF assinado
 </a>
 ) : null}
 </div>
 )}
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 {contract.signatories.map((sig) => {
 const envSigner = envelope?.signers.find((s) => s.signer_id === sig.id);
 const status: SignatureSignerStatus | undefined = envSigner?.status;
 return (
 <div key={sig.id} className="p-4 border border-border rounded-lg bg-muted">
 <span className="text-xs font-semibold text-primary-600 bg-primary-50 px-2 py-1 rounded uppercase tracking-wider mb-2 inline-block">{sig.role}</span>
 <p className="font-bold text-foreground text-lg">{sig.name}</p>
 <p className="text-sm text-muted-foreground">Email: {sig.email}</p>
 {sig.auth_methods && sig.auth_methods.length > 0 && (
 <p className="mt-1 text-xs text-muted-foreground">
 Auth: {sig.auth_methods.join(", ")}
 </p>
 )}
 <div className="mt-3 pt-3 border-t border-border">
 {sig.signed_at || status === "SIGNED" ? (
 <p className="text-xs text-green-600 flex items-center gap-1 font-medium">
 <CheckCircle2 className="w-3 h-3" />
 Assinado{sig.signed_at ? ` em ${new Date(sig.signed_at).toLocaleString('pt-BR')}` : ""}
 </p>
 ) : status === "REFUSED" ? (
 <p className="text-xs text-red-600 flex items-center gap-1 font-medium">
 <X className="w-3 h-3" />
 Recusou assinar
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

 {/* Right Column: History Timeline */}
 <div className="lg:col-span-1">
 <div className="bg-card rounded-xl border border-border p-6 shadow-sm sticky top-6">
 <h3 className="text-lg font-bold text-foreground mb-6 flex items-center gap-2">
 <History className="w-5 h-5 text-primary-600" />
 Histórico do Contrato
 </h3>
 <div className="space-y-6">
 {/* Real history would come from backend audit logs */}
 <div className="relative pl-6 border-l-2 border-border last:border-transparent">
 <div className="absolute -left-[9px] top-0 w-4 h-4 rounded-full border-2 border-white bg-primary-500" />
 <div className="-mt-1.5">
 <p className="text-sm font-medium text-foreground">Contrato Criado</p>
 <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
 <Clock className="w-3 h-3" />
 {new Date(contract.created_at).toLocaleString('pt-BR')}
 </p>
 </div>
 </div>
 {contract.signatories.filter(s => s.signed_at).map(s => (
 <div key={s.id} className="relative pl-6 border-l-2 border-border last:border-transparent">
 <div className="absolute -left-[9px] top-0 w-4 h-4 rounded-full border-2 border-white bg-green-500" />
 <div className="-mt-1.5">
 <p className="text-sm font-medium text-foreground">Assinado por {s.name}</p>
 <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
 <Clock className="w-3 h-3" />
 {s.signed_at && new Date(s.signed_at).toLocaleString('pt-BR')}
 </p>
 </div>
 </div>
 ))}
 </div>
 </div>
 </div>
 </motion.div>
 )}

 {activeTab === "locacao" && (
 <ContractRentalTab contract={contract} />
 )}

 {activeTab === "financeiro" && (
 <motion.div
 initial={{ opacity: 0, y: 10 }}
 animate={{ opacity: 1, y: 0 }}
 className="space-y-6"
 >
 {contract.termination && (
 <div className="rounded-xl border border-status-critical/30 bg-status-critical-soft p-5">
 <div className="flex items-start gap-3">
 <ShieldAlert className="w-5 h-5 text-status-critical mt-0.5 flex-shrink-0" />
 <div className="flex-1 min-w-0 space-y-1 text-sm">
 <p className="font-bold text-status-critical">
 Contrato encerrado em{" "}
 {new Date(contract.termination.terminated_at).toLocaleDateString("pt-BR")}
 </p>
 {contract.termination.reason && (
 <p className="text-foreground">
 Motivo: {contract.termination.reason}
 </p>
 )}
 <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-2">
 {(contract.termination.early_termination_fee || 0) > 0 && (
 <div>
 <p className="text-xs text-muted-foreground uppercase tracking-wider">Multa</p>
 <p className="font-bold text-foreground">{formatCurrency(contract.termination.early_termination_fee || 0)}</p>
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
 </div>
 </div>
 </div>
 )}

 <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
 <div className="p-6 border-b border-border bg-muted">
 <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
 <DollarSign className="w-5 h-5 text-primary-600" />
 Condições de Pagamento
 </h3>
 </div>
 {invoices.length === 0 ? (
 <EmptyState
 icon={DollarSign}
 title="Nenhuma parcela gerada"
 message="Ainda não foram geradas parcelas para este contrato."
 className="border-none bg-transparent my-6"
 />
 ) : (
 <div className="overflow-x-auto">
 <table className="w-full text-left text-sm whitespace-nowrap">
 <thead className="bg-card text-muted-foreground border-b border-border">
 <tr>
 <th className="px-6 py-4 font-medium">Parcela</th>
 <th className="px-6 py-4 font-medium">Vencimento</th>
 <th className="px-6 py-4 font-medium">Valor</th>
 <th className="px-6 py-4 font-medium">Status</th>
 <th className="px-6 py-4 font-medium text-right">Ação</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-slate-100 bg-card">
 {invoices.map((inv, index) => (
 <tr key={inv.id} className="hover:bg-muted/50 transition-colors">
 <td className="px-6 py-4 font-medium text-foreground">{index + 1}/{invoices.length}</td>
 <td className="px-6 py-4 text-muted-foreground">
 {new Date(inv.due_date).toLocaleDateString('pt-BR')}
 </td>
 <td className="px-6 py-4 font-medium text-foreground">{formatCurrency(inv.amount)}</td>
 <td className="px-6 py-4">
 <span className={clsx(
 "inline-flex items-center gap-1.5 py-1 px-2.5 rounded-full text-xs font-medium border",
 inv.status === 'PAID' ? "bg-green-50 text-green-700 border-green-200" :
 inv.status === 'OVERDUE' ? "bg-status-critical-soft text-status-critical border-status-critical/30" :
 "bg-status-warning-soft text-status-warning border-status-warning/30"
 )}>
 {inv.status === 'PAID' && <CheckCircle2 className="w-3 h-3" />}
 {inv.status === 'PENDING' as any && <Clock className="w-3 h-3" />}
 {inv.status === 'PAID' ? 'Pago' : inv.status === 'OVERDUE' ? 'Atrasado' : 'Pendente'}
 </span>
 </td>
 <td className="px-6 py-4 text-right">
 {inv.status === 'PAID' ? (
 <button className="text-primary-600 hover:text-primary-800 font-medium text-xs">Ver Recibo</button>
 ) : (
 <button className="text-primary-600 hover:text-primary-800 font-medium text-xs">Gerar Boleto</button>
 )}
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 </div>
 )}
 </div>
 </motion.div>
 )}

 {activeTab === "documentos" && (
 <motion.div
 initial={{ opacity: 0, y: 10 }}
 animate={{ opacity: 1, y: 0 }}
 className="space-y-6"
 >
 <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
 <div className="p-6 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
 <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
 <FileText className="w-5 h-5 text-primary-600" />
 Documentação Anexada
 <span className="text-sm font-normal text-muted-foreground">({documents.length})</span>
 </h3>
 <button
 onClick={() => setShowAddDoc(true)}
 className="bg-primary-50 text-primary-600 px-4 py-2 rounded-lg font-medium hover:bg-primary-100 transition-colors text-sm flex items-center gap-2 justify-center"
 >
 <Plus className="w-4 h-4" />
 Adicionar Documento
 </button>
 </div>

 {documents.length === 0 ? (
 <EmptyState
 icon={Upload}
 title="Nenhum documento anexado"
 message="Clique em 'Adicionar Documento' para enviar arquivos."
 className="border-none bg-transparent my-6"
 />
 ) : (
 <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-6">
 {documents.map((doc) => {
 const sc = STATUS_COLORS[doc.status] || STATUS_COLORS.pendente;
 return (
 <div key={doc.id} className="flex items-center p-4 border border-border rounded-lg hover:border-primary-300 transition-colors group bg-muted hover:bg-card">
 <div className="w-10 h-10 rounded bg-primary-100 text-primary-600 flex items-center justify-center shrink-0">
 <FileText className="w-5 h-5" />
 </div>
 <div className="ml-4 flex-1 min-w-0">
 <p className="font-medium text-foreground text-sm truncate">{doc.name}</p>
 <div className="flex items-center gap-2 mt-1">
 <span className="text-xs text-muted-foreground">
 {doc.file_size ? formatFileSize(doc.file_size) : doc.file_type} • {new Date(doc.upload_date || doc.created_at).toLocaleDateString('pt-BR')}
 </span>
 <span className={clsx("text-micro font-bold uppercase px-1.5 py-0.5 rounded border", sc.bg, sc.text, sc.border)}>
 {doc.status}
 </span>
 <span className="text-micro text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
 {CATEGORY_LABELS[doc.category] || doc.category}
 </span>
 </div>
 </div>
 <div className="ml-4 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
 <button className="p-2 text-muted-foreground hover:text-primary-600 bg-card rounded-full shadow-sm border border-border">
 <Eye className="w-4 h-4" />
 </button>
 <button
 onClick={() => handleDeleteDocument(doc.id)}
 className="p-2 text-muted-foreground hover:text-status-critical bg-card rounded-full shadow-sm border border-border"
 >
 <X className="w-4 h-4" />
 </button>
 </div>
 </div>
 );
 })}
 </div>
 )}
 </div>

 {/* Add Document Modal */}
 <AnimatePresence>
 {showAddDoc && (
 <>
 <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 bg-foreground/50 backdrop-blur-sm" onClick={() => setShowAddDoc(false)} />
 <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="fixed inset-0 z-50 flex items-center justify-center p-4">
 <div className="bg-card rounded-2xl border border-border shadow-2xl w-full max-w-md" onClick={e => e.stopPropagation()}>
 <div className="flex items-center justify-between px-6 py-4 border-b border-border">
 <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
 <Upload className="w-5 h-5 text-primary-600" />
 Novo Documento
 </h3>
 <button onClick={() => setShowAddDoc(false)} className="p-1 text-muted-foreground hover:text-muted-foreground rounded">
 <X className="w-5 h-5" />
 </button>
 </div>
 <div className="p-6 space-y-4">
 <div>
 <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">Nome do Documento</label>
 <input
 type="text"
 value={newDoc.name}
 onChange={e => setNewDoc(prev => ({ ...prev, name: e.target.value }))}
 placeholder="Ex: Contrato_Locacao.pdf"
 className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
 />
 </div>
 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">Categoria</label>
 <select
 value={newDoc.category}
 onChange={e => setNewDoc(prev => ({ ...prev, category: e.target.value as DocumentCategory }))}
 className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none appearance-none"
 >
 <option value="contrato">Contrato</option>
 <option value="vistoria">Vistoria</option>
 <option value="financeiro">Financeiro</option>
 <option value="juridico">Jurídico</option>
 <option value="outros">Outros</option>
 </select>
 </div>
 <div>
 <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">Tipo de Arquivo</label>
 <select
 value={newDoc.file_type}
 onChange={e => setNewDoc(prev => ({ ...prev, file_type: e.target.value }))}
 className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none appearance-none"
 >
 <option value="application/pdf">PDF</option>
 <option value="image/jpeg">JPEG</option>
 <option value="image/png">PNG</option>
 <option value="application/zip">ZIP</option>
 <option value="application/msword">DOC</option>
 </select>
 </div>
 </div>
 <div>
 <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1">Observações</label>
 <input
 type="text"
 value={newDoc.notes || ''}
 onChange={e => setNewDoc(prev => ({ ...prev, notes: e.target.value }))}
 placeholder="Opcional"
 className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none"
 />
 </div>
 </div>
 <div className="px-6 py-4 border-t border-border flex justify-end gap-3">
 <button onClick={() => setShowAddDoc(false)} className="px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-muted rounded-lg transition-colors">
 Cancelar
 </button>
 <button
 onClick={handleAddDocument}
 disabled={addingDoc || !newDoc.name}
 className="px-5 py-2 bg-primary-600 text-white text-sm font-bold rounded-lg hover:bg-primary-700 transition-colors disabled:opacity-50 flex items-center gap-2"
 >
 {addingDoc ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Plus className="w-4 h-4" />}
 Adicionar
 </button>
 </div>
 </div>
 </motion.div>
 </>
 )}
 </AnimatePresence>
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
 <TerminateContractModal
 open={showTerminate}
 onClose={() => setShowTerminate(false)}
 contract={contract}
 onCompleted={(updated) => setContract(updated)}
 />
 )}
 {contract && (
 <ReadjustContractModal
 open={showReadjust}
 onClose={() => setShowReadjust(false)}
 contract={contract}
 onCompleted={(updated) => setContract(updated)}
 />
 )}
 {contract && (
 <AmendContractModal
 open={showAmend}
 onClose={() => setShowAmend(false)}
 contract={contract}
 />
 )}
 </div>
 );
}