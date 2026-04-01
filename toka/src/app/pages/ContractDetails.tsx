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
} from "lucide-react";
import { useState, useEffect } from "react";
import { clsx } from "clsx";
import { contractService } from "../services/contract.service";
import { documentService, DocumentDTO, CreateDocumentDTO, DocumentCategory } from "../services/document.service";
import { unwrapApiData } from "../services/api";
import { Contract, ContractStatus } from "../types";
import { toast } from "sonner";

// Removed MOCK_INSTALLMENTS

// Removed MOCK_HISTORY

import { invoiceService } from "../services/invoice.service";
import { Invoice } from "../types";
import { EmptyState } from "../components/ui/EmptyState";
import { useFocusMode } from "../context/FocusModeContext";

export function ContractDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { focusMode } = useFocusMode();

  const [contract, setContract] = useState<Contract | null>(null);
  const [deal, setDeal] = useState<any>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [documents, setDocuments] = useState<DocumentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"geral" | "financeiro" | "documentos">("geral");
  const [signing, setSigning] = useState(false);
  const [showAddDoc, setShowAddDoc] = useState(false);
  const [addingDoc, setAddingDoc] = useState(false);
  const [newDoc, setNewDoc] = useState<CreateDocumentDTO>({ contract_id: '', name: '', category: 'outros', file_type: 'application/pdf' });

  useEffect(() => {
    if (id) {
      loadContract(id);
    }
  }, [id]);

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
    pendente: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
    assinado: { bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-200' },
    expirado: { bg: 'bg-slate-100', text: 'text-slate-600', border: 'border-slate-200' },
    cancelado: { bg: 'bg-red-50', text: 'text-red-600', border: 'border-red-200' },
  };

  const handleSign = async () => {
    if (!contract) return;

    // In a real app, we would identify the current user. 
    // Here we'll simulate signing as the first unsigned signatory.
    const signatory = contract.signatories.find(s => !s.signed_at);

    if (!signatory) {
      toast.info("Todos os signatários já assinaram este contrato.");
      return;
    }

    try {
      setSigning(true);
      await contractService.sign(contract.id, {
        signatory_id: signatory.id,
        signature: `Signed by ${signatory.name}` // Simulated signature
      });
      toast.success("Contrato assinado com sucesso!");
      loadContract(contract.id);
    } catch (error) {
      console.error("Failed to sign contract", error);
      toast.error("Erro ao assinar contrato");
    } finally {
      setSigning(false);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-slate-50">
        <div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin mb-4"></div>
        <p className="text-slate-500">Carregando contrato...</p>
      </div>
    );
  }

  if (!contract) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-slate-50 text-slate-500">
        <FileText className="w-16 h-16 mb-4 text-slate-300" />
        <h2 className="text-xl font-bold text-slate-900 mb-2">Contrato não encontrado</h2>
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
      colorClass = "bg-slate-100 text-slate-700 border-slate-200";
      dotClass = "bg-slate-400";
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
    <div className="flex-1 overflow-auto bg-slate-50 dark:bg-slate-900 font-sans">
      <div className="max-w-7xl mx-auto p-6 lg:p-8 space-y-6">

        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <button
              onClick={() => navigate(-1)}
              className="mt-1 p-2 bg-white border border-slate-200 rounded-lg text-slate-500 hover:text-primary-600 hover:border-primary-200 hover:bg-primary-50 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <div className="flex items-center gap-3 mb-1">
                <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900">
                  Contrato {contract.display_id || contract.id.substring(0, 8)}
                </h1>
                <StatusBadge status={contract.status} />
              </div>
              <p className="text-slate-500 text-sm flex items-center gap-2">
                <Calendar className="w-4 h-4" />
                Criado em {new Date(contract.created_at).toLocaleDateString('pt-BR')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button className="px-4 py-2 bg-white border border-slate-200 rounded-lg text-slate-700 font-medium hover:bg-slate-50 transition-colors flex items-center gap-2">
              <Download className="w-4 h-4" />
              Exportar PDF
            </button>
            {contract.status === ContractStatus.DRAFT && (
              <button
                onClick={async () => {
                  try {
                    await contractService.update(contract.id, { status: ContractStatus.PENDING_SIGNATURE } as any);
                    toast.success("Contrato enviado para assinatura!");
                    loadContract(contract.id);
                  } catch (e) {
                    toast.error("Erro ao enviar contrato.");
                  }
                }}
                className="px-4 py-2 bg-primary-600 text-white rounded-lg font-medium hover:bg-primary-700 transition-colors flex items-center gap-2"
              >
                <PenTool className="w-4 h-4" />
                Enviar para Assinatura
              </button>
            )}
            {contract.status === ContractStatus.PENDING_SIGNATURE && (
              <button
                onClick={handleSign}
                disabled={signing}
                className="px-4 py-2 bg-primary-600 text-white rounded-lg font-medium hover:bg-primary-700 transition-colors flex items-center gap-2 disabled:opacity-50"
              >
                <PenTool className="w-4 h-4" />
                {signing ? "Assinando..." : "Assinar Contrato"}
              </button>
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
                <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                  <div className="flex items-center gap-3 mb-2">
                    <div className="p-2 bg-primary-50 text-primary-600 rounded-lg">
                      <DollarSign className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm font-medium text-slate-500">Valor do Negócio</h3>
                  </div>
                  <p className="text-2xl font-bold text-slate-900">{formatCurrency(contractValue)}</p>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                  <div className="flex items-center gap-3 mb-2">
                    <div className="p-2 bg-emerald-50 text-emerald-600 rounded-lg">
                      <Percent className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm font-medium text-slate-500">Comissão ({commissionPct}%)</h3>
                  </div>
                  <p className="text-2xl font-bold text-slate-900">{formatCurrency(commissionValue)}</p>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                  <div className="flex items-center gap-3 mb-2">
                    <div className="p-2 bg-blue-50 text-blue-600 rounded-lg">
                      <User className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm font-medium text-slate-500">Cliente Principal</h3>
                  </div>
                  <p className="text-lg font-bold text-slate-900 truncate">{clientName}</p>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                  <div className="flex items-center gap-3 mb-2">
                    <div className="p-2 bg-purple-50 text-purple-600 rounded-lg">
                      <Briefcase className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm font-medium text-slate-500">Deal ID</h3>
                  </div>
                  <p className="text-lg font-bold text-slate-900 truncate" title={contract.deal_id}>{contract.deal_id ? contract.deal_id.substring(0, 8) + '...' : 'N/A'}</p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Tabs */}
        <div className="flex items-center gap-6 border-b border-slate-200 px-2">
          {[
            { id: "geral", label: "Visão Geral", icon: Eye },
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
                  : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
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
                <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
                  <h3 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
                    <FileText className="w-5 h-5 text-primary-600" />
                    Conteúdo do Contrato
                  </h3>
                  <div className="prose prose-sm max-w-none text-slate-600 bg-slate-50 p-4 rounded-lg border border-slate-200">
                    <pre className="whitespace-pre-wrap font-sans text-sm">{contract.content}</pre>
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
                  <h3 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
                    <User className="w-5 h-5 text-primary-600" />
                    Partes Envolvidas (Signatários)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {contract.signatories.map((sig) => (
                      <div key={sig.id} className="p-4 border border-slate-100 rounded-lg bg-slate-50">
                        <span className="text-xs font-semibold text-primary-600 bg-primary-50 px-2 py-1 rounded uppercase tracking-wider mb-2 inline-block">{sig.role}</span>
                        <p className="font-bold text-slate-900 text-lg">{sig.name}</p>
                        <p className="text-sm text-slate-500">Email: {sig.email}</p>
                        <div className="mt-3 pt-3 border-t border-slate-200">
                          {sig.signed_at ? (
                            <p className="text-xs text-green-600 flex items-center gap-1 font-medium">
                              <CheckCircle2 className="w-3 h-3" />
                              Assinado em {new Date(sig.signed_at).toLocaleString('pt-BR')}
                            </p>
                          ) : (
                            <p className="text-xs text-amber-600 flex items-center gap-1 font-medium">
                              <Clock className="w-3 h-3" />
                              Aguardando assinatura
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right Column: History Timeline */}
              <div className="lg:col-span-1">
                <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm sticky top-6">
                  <h3 className="text-lg font-bold text-slate-900 mb-6 flex items-center gap-2">
                    <History className="w-5 h-5 text-primary-600" />
                    Histórico do Contrato
                  </h3>
                  <div className="space-y-6">
                    {/* Real history would come from backend audit logs */}
                    <div className="relative pl-6 border-l-2 border-slate-100 last:border-transparent">
                      <div className="absolute -left-[9px] top-0 w-4 h-4 rounded-full border-2 border-white bg-primary-500" />
                      <div className="-mt-1.5">
                        <p className="text-sm font-medium text-slate-900">Contrato Criado</p>
                        <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(contract.created_at).toLocaleString('pt-BR')}
                        </p>
                      </div>
                    </div>
                    {contract.signatories.filter(s => s.signed_at).map(s => (
                      <div key={s.id} className="relative pl-6 border-l-2 border-slate-100 last:border-transparent">
                        <div className="absolute -left-[9px] top-0 w-4 h-4 rounded-full border-2 border-white bg-green-500" />
                        <div className="-mt-1.5">
                          <p className="text-sm font-medium text-slate-900">Assinado por {s.name}</p>
                          <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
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

          {activeTab === "financeiro" && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-6"
            >
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-6 border-b border-slate-200 bg-slate-50">
                  <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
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
                      <thead className="bg-white text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-6 py-4 font-medium">Parcela</th>
                          <th className="px-6 py-4 font-medium">Vencimento</th>
                          <th className="px-6 py-4 font-medium">Valor</th>
                          <th className="px-6 py-4 font-medium">Status</th>
                          <th className="px-6 py-4 font-medium text-right">Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {invoices.map((inv, index) => (
                          <tr key={inv.id} className="hover:bg-slate-50/50 transition-colors">
                            <td className="px-6 py-4 font-medium text-slate-900">{index + 1}/{invoices.length}</td>
                            <td className="px-6 py-4 text-slate-600">
                              {new Date(inv.due_date).toLocaleDateString('pt-BR')}
                            </td>
                            <td className="px-6 py-4 font-medium text-slate-900">{formatCurrency(inv.amount)}</td>
                            <td className="px-6 py-4">
                              <span className={clsx(
                                "inline-flex items-center gap-1.5 py-1 px-2.5 rounded-full text-xs font-medium border",
                                inv.status === 'PAID' ? "bg-green-50 text-green-700 border-green-200" :
                                  inv.status === 'OVERDUE' ? "bg-rose-50 text-rose-700 border-rose-200" :
                                    "bg-amber-50 text-amber-700 border-amber-200"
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
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <FileText className="w-5 h-5 text-primary-600" />
                    Documentação Anexada
                    <span className="text-sm font-normal text-slate-400">({documents.length})</span>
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
                        <div key={doc.id} className="flex items-center p-4 border border-slate-200 rounded-lg hover:border-primary-300 transition-colors group bg-slate-50 hover:bg-white">
                          <div className="w-10 h-10 rounded bg-primary-100 text-primary-600 flex items-center justify-center shrink-0">
                            <FileText className="w-5 h-5" />
                          </div>
                          <div className="ml-4 flex-1 min-w-0">
                            <p className="font-medium text-slate-900 text-sm truncate">{doc.name}</p>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-xs text-slate-500">
                                {doc.file_size ? formatFileSize(doc.file_size) : doc.file_type} • {new Date(doc.upload_date || doc.created_at).toLocaleDateString('pt-BR')}
                              </span>
                              <span className={clsx("text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border", sc.bg, sc.text, sc.border)}>
                                {doc.status}
                              </span>
                              <span className="text-[10px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                                {CATEGORY_LABELS[doc.category] || doc.category}
                              </span>
                            </div>
                          </div>
                          <div className="ml-4 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button className="p-2 text-slate-400 hover:text-primary-600 bg-white rounded-full shadow-sm border border-slate-200">
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteDocument(doc.id)}
                              className="p-2 text-slate-400 hover:text-rose-600 bg-white rounded-full shadow-sm border border-slate-200"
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
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm" onClick={() => setShowAddDoc(false)} />
                    <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="fixed inset-0 z-50 flex items-center justify-center p-4">
                      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
                          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                            <Upload className="w-5 h-5 text-primary-600" />
                            Novo Documento
                          </h3>
                          <button onClick={() => setShowAddDoc(false)} className="p-1 text-slate-400 hover:text-slate-600 rounded">
                            <X className="w-5 h-5" />
                          </button>
                        </div>
                        <div className="p-6 space-y-4">
                          <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Nome do Documento</label>
                            <input
                              type="text"
                              value={newDoc.name}
                              onChange={e => setNewDoc(prev => ({ ...prev, name: e.target.value }))}
                              placeholder="Ex: Contrato_Locacao.pdf"
                              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Categoria</label>
                              <select
                                value={newDoc.category}
                                onChange={e => setNewDoc(prev => ({ ...prev, category: e.target.value as DocumentCategory }))}
                                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none appearance-none"
                              >
                                <option value="contrato">Contrato</option>
                                <option value="vistoria">Vistoria</option>
                                <option value="financeiro">Financeiro</option>
                                <option value="juridico">Jurídico</option>
                                <option value="outros">Outros</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Tipo de Arquivo</label>
                              <select
                                value={newDoc.file_type}
                                onChange={e => setNewDoc(prev => ({ ...prev, file_type: e.target.value }))}
                                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none appearance-none"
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
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Observações</label>
                            <input
                              type="text"
                              value={newDoc.notes || ''}
                              onChange={e => setNewDoc(prev => ({ ...prev, notes: e.target.value }))}
                              placeholder="Opcional"
                              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none"
                            />
                          </div>
                        </div>
                        <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-3">
                          <button onClick={() => setShowAddDoc(false)} className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors">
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
    </div>
  );
}