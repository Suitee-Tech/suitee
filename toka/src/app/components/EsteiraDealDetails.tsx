import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  X,
  FileText,
  UploadCloud,
  ShieldCheck,
  PenTool,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileCheck,
  Send,
  MessageSquare,
  History,
  Lock,
  Download,
  Eye,
  CheckCircle,
  XCircle,
  UserCheck,
  Building,
  Briefcase,
  FileSignature,
  Link as LinkIcon,
  Plus,
  Loader2
} from "lucide-react";
import { clsx } from "clsx";
import { EsteiraDeal } from "../context/CRMContext";
import { ExpandableSidePanel } from "./ExpandableSidePanel";
import { dealService, DealDTO, Proposal } from "../services/deal.service";
import { documentService, DocumentDTO } from "../services/document.service";
import { unwrapApiData } from "../services/api";
import { toast } from "sonner";

interface EsteiraDealDetailsProps {
  contract: EsteiraDeal;
  onClose: () => void;
}

type TabType = 'proposta' | 'documentacao' | 'analise' | 'contrato';

export function EsteiraDealDetails({ contract, onClose }: EsteiraDealDetailsProps) {
  const [activeTab, setActiveTab] = useState<TabType>('proposta');
  const [dealDetails, setDealDetails] = useState<DealDTO | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fetchDetails = async () => {
      // Skip fetching for mock IDs if they don't look like MongoDB ObjectIDs (24 hex chars)
      // or just try and fail gracefully.
      if (!contract.id) return;

      setLoading(true);
      try {
        const response = await dealService.getById(contract.id);
        const data = unwrapApiData<DealDTO>(response);
        setDealDetails(data);
      } catch (error) {
        console.error("Erro ao buscar detalhes do negócio:", error);
        // Don't show error toast for mock data to avoid annoyance
        if (!contract.id.startsWith('NEG-')) {
          toast.error("Não foi possível carregar os detalhes completos.");
        }
      } finally {
        setLoading(false);
      }
    };

    fetchDetails();
  }, [contract.id]);

  const refreshDetails = async () => {
    if (!contract.id) return;
    try {
      const response = await dealService.getById(contract.id);
      const data = unwrapApiData<DealDTO>(response);
      setDealDetails(data);
    } catch (error) {
      console.error("Erro ao atualizar detalhes:", error);
    }
  };

  const formatCurrency = (val: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(val);

  return (
    <ExpandableSidePanel
      open={true}
      onClose={onClose}
      defaultSize="4xl"
      expandedSize="full"
      renderHeader={({ expandButton, closeButton }) => (
        <div className="flex-none px-6 py-5 border-b border-slate-200 bg-white">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <img src={contract.avatarUrl} alt={contract.client} className="w-12 h-12 rounded-full object-cover border-2 border-white shadow-sm" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold text-slate-900">{contract.client}</h2>
                  <span className="text-[10px] font-mono font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                    {contract.id}
                  </span>
                  <span className={clsx(
                    "text-[10px] font-bold px-2 py-0.5 rounded",
                    contract.type === 'Venda' ? "bg-emerald-100 text-emerald-700" : "bg-indigo-100 text-indigo-700"
                  )}>
                    {contract.type}
                  </span>
                </div>
                <p className="text-sm text-slate-500 mt-0.5 flex items-center gap-2">
                  <Building className="w-3.5 h-3.5" /> {contract.property} • <span className="font-bold text-slate-700">{formatCurrency(contract.value)}</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {loading && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
              {expandButton}
              {closeButton}
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex gap-1 mt-6 bg-slate-100/50 p-1 rounded-xl">
            {[
              { id: 'proposta', label: 'Gestao de Propostas', icon: FileCheck },
              { id: 'documentacao', label: 'Checklist / Docs', icon: UploadCloud },
              { id: 'analise', label: 'Due Diligence', icon: ShieldCheck },
              { id: 'contrato', label: 'Assinatura', icon: PenTool }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as TabType)}
                className={clsx(
                  "flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-medium rounded-lg transition-all",
                  activeTab === tab.id
                    ? "bg-white text-indigo-600 shadow-sm border border-slate-200"
                    : "text-slate-500 hover:text-slate-700 hover:bg-slate-50"
                )}
              >
                <tab.icon className="w-4 h-4" />
                <span className="hidden sm:inline">{tab.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    >
      {/* Content Area */}
      <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
            className="h-full"
          >
            {activeTab === 'proposta' && <TabProposta contract={contract} dealDetails={dealDetails} onRefresh={refreshDetails} />}
            {activeTab === 'documentacao' && <TabDocumentacao dealDetails={dealDetails} />}
            {activeTab === 'analise' && <TabAnalise dealDetails={dealDetails} onRefresh={refreshDetails} />}
            {activeTab === 'contrato' && <TabContrato dealDetails={dealDetails} onRefresh={refreshDetails} />}
          </motion.div>
        </AnimatePresence>
      </div>
    </ExpandableSidePanel>
  );
}

function TabProposta({ contract, dealDetails, onRefresh }: { contract: EsteiraDeal, dealDetails: DealDTO | null, onRefresh: () => void }) {
  const [isAdding, setIsAdding] = useState(false);
  const [newValue, setNewValue] = useState(contract.value);
  const [paymentMethod, setPaymentMethod] = useState('À Vista');
  const [notes, setNotes] = useState('');

  const handleAddProposal = async () => {
    try {
      await dealService.addProposal(contract.id, {
        value: Number(newValue),
        payment_method: paymentMethod,
        notes,
        installments: 1,
        down_payment: 0
      });
      toast.success("Proposta adicionada com sucesso!");
      setIsAdding(false);
      onRefresh();
    } catch (error) {
      console.error(error);
      toast.error("Erro ao adicionar proposta.");
    }
  };

  const proposals = dealDetails?.proposals || [];
  const latestProposal = proposals.length > 0 ? proposals[proposals.length - 1] : null;

  return (
    <div className="space-y-6">
      {/* Resumo e Ações Rápidas */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="col-span-2 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-bold text-slate-900 flex items-center gap-2">
              <FileCheck className="w-5 h-5 text-indigo-600" />
              Proposta Atual
            </h3>
            {latestProposal && (
              <span className="bg-amber-100 text-amber-700 text-xs font-bold px-2 py-1 rounded-lg flex items-center gap-1">
                <Clock className="w-3 h-3" /> {new Date(latestProposal.created_at).toLocaleDateString()}
              </span>
            )}
          </div>

          {latestProposal ? (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-slate-500">Valor Ofertado</p>
                <p className="text-lg font-bold text-slate-900">{new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(latestProposal.value)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Forma de Pagamento</p>
                <p className="text-sm font-medium text-slate-700">{latestProposal.payment_method}</p>
                {latestProposal.notes && <p className="text-xs text-slate-500 mt-1 italic">"{latestProposal.notes}"</p>}
              </div>
            </div>
          ) : (
            <div className="text-center py-4 text-slate-500 text-sm">
              Nenhuma proposta registrada.
            </div>
          )}

          <div className="mt-4 flex gap-2">
            <button
              onClick={() => setIsAdding(!isAdding)}
              className="flex-1 bg-indigo-600 text-white text-sm font-bold py-2 rounded-lg hover:bg-indigo-700 transition-colors flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" /> Nova Proposta
            </button>
            <button className="flex-1 bg-white border border-slate-200 text-slate-700 text-sm font-bold py-2 rounded-lg hover:bg-slate-50 transition-colors flex items-center justify-center gap-2">
              <History className="w-4 h-4" /> Histórico ({proposals.length})
            </button>
          </div>

          {isAdding && (
            <div className="mt-4 p-4 bg-slate-50 rounded-xl border border-slate-200 animate-in fade-in slide-in-from-top-2">
              <h4 className="font-bold text-sm text-slate-900 mb-3">Nova Proposta</h4>
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-medium text-slate-700">Valor</label>
                  <input
                    type="number"
                    value={newValue}
                    onChange={e => setNewValue(Number(e.target.value))}
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-700">Forma de Pagamento</label>
                  <select
                    value={paymentMethod}
                    onChange={e => setPaymentMethod(e.target.value)}
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="À Vista">À Vista</option>
                    <option value="Financiamento">Financiamento</option>
                    <option value="Permuta">Permuta</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-700">Observações</label>
                  <textarea
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    rows={2}
                  />
                </div>
                <div className="flex gap-2 pt-2">
                  <button onClick={() => setIsAdding(false)} className="flex-1 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-lg">Cancelar</button>
                  <button onClick={handleAddProposal} className="flex-1 px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg">Salvar Proposta</button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Status de Bloqueio do Imóvel */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-center items-center text-center relative overflow-hidden">
          <div className="absolute -right-4 -top-4 w-20 h-20 bg-emerald-50 rounded-full blur-xl"></div>
          <Lock className="w-8 h-8 text-emerald-500 mb-2 relative z-10" />
          <h4 className="font-bold text-slate-900 relative z-10">Imóvel Bloqueado</h4>
          <p className="text-xs text-slate-500 mt-1 relative z-10">Não visível no site durante a negociação.</p>
          <button className="mt-3 text-xs font-bold text-indigo-600 hover:text-indigo-700">Configurar Duração</button>
        </div>
      </div>

      {/* Fluxo de Aprovação (Mock Visual for now as backend doesn't have detailed approval flow yet) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <h3 className="font-bold text-slate-900 mb-4">Fluxo de Aprovação</h3>
        <div className="relative">
          <div className="absolute left-6 top-4 bottom-4 w-0.5 bg-slate-100"></div>
          <div className="space-y-4">
            {/* Simple visualization of proposals */}
            {proposals.map((p, i) => (
              <div key={i} className="flex items-center gap-4 relative z-10">
                <div className="w-12 h-12 rounded-full bg-indigo-100 border-4 border-white shadow-sm flex items-center justify-center flex-shrink-0">
                  <FileText className="w-6 h-6 text-indigo-600" />
                </div>
                <div className="flex-1 bg-slate-50 border border-slate-100 rounded-xl p-3">
                  <div className="flex justify-between items-center">
                    <p className="text-sm font-bold text-slate-900">Proposta #{i + 1}</p>
                    <span className="text-[10px] text-slate-400">{new Date(p.created_at).toLocaleDateString()}</span>
                  </div>
                  <p className="text-xs text-slate-500">Valor: {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(p.value)} ({p.payment_method})</p>
                  {p.notes && <p className="text-xs text-slate-400 mt-1">"{p.notes}"</p>}
                </div>
              </div>
            ))}
            {proposals.length === 0 && <p className="text-sm text-slate-500 italic pl-14">Aguardando propostas...</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function TabDocumentacao({ dealDetails }: { dealDetails: DealDTO | null }) {
  const [realDocs, setRealDocs] = useState<DocumentDTO[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);

  useEffect(() => {
    if (dealDetails?.id) {
      loadDocuments();
    }
  }, [dealDetails?.id]);

  const loadDocuments = async () => {
    if (!dealDetails) return;
    setLoadingDocs(true);
    try {
      // Try to load documents by contract_id (deals may have linked contracts)
      const res = await documentService.getAll({ limit: 50 });
      const docs = unwrapApiData<DocumentDTO[]>(res) ?? [];
      setRealDocs(Array.isArray(docs) ? docs : []);
    } catch {
      setRealDocs([]);
    } finally {
      setLoadingDocs(false);
    }
  };

  const CATEGORY_LABELS: Record<string, string> = {
    contrato: 'Contrato', vistoria: 'Vistoria', financeiro: 'Financeiro', juridico: 'Jurídico', outros: 'Outros',
  };

  const STATUS_ICON: Record<string, typeof CheckCircle> = {
    assinado: CheckCircle,
    pendente: Clock,
    expirado: XCircle,
    cancelado: XCircle,
  };

  return (
    <div className="space-y-6">
      {/* Portal Cliente */}
      <div className="bg-indigo-600 rounded-2xl p-5 text-white flex flex-col sm:flex-row items-center justify-between gap-4 shadow-md">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 bg-white/20 rounded-xl flex items-center justify-center backdrop-blur-sm">
            <UploadCloud className="w-6 h-6 text-white" />
          </div>
          <div>
            <h3 className="font-bold text-lg">Portal Seguro do Cliente</h3>
            <p className="text-indigo-100 text-sm">Link individual para upload de documentos.</p>
          </div>
        </div>
        <button className="bg-white text-indigo-600 px-4 py-2 rounded-lg font-bold text-sm hover:bg-indigo-50 transition-colors flex items-center gap-2 whitespace-nowrap">
          <LinkIcon className="w-4 h-4" /> Copiar Link de Acesso
        </button>
      </div>

      {/* Checklist Dinâmico */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-bold text-slate-900">Checklist Dinâmico (Comprador PF + Financiamento)</h3>
            <p className="text-xs text-slate-500">Status OCR: Extração automática ativa.</p>
          </div>
          <div className="flex items-center gap-2 text-sm font-bold text-slate-700">
            <span className="text-emerald-500 text-lg">3</span>/5 Concluídos
          </div>
        </div>

        <div className="space-y-3">
          {[
            { name: 'Documento de Identidade (RG/CNH)', status: 'approved', ocr: true, time: 'Hoje, 09:41' },
            { name: 'Comprovante de Residência', status: 'approved', ocr: false, time: 'Hoje, 09:42' },
            { name: 'Comprovante de Renda (3 meses)', status: 'approved', ocr: false, time: 'Hoje, 09:45' },
            { name: 'Declaração de IR Completa', status: 'pending', ocr: false, alert: 'Cliente visualizou há 2h' },
            { name: 'Certidão de Nascimento/Casamento', status: 'rejected', ocr: false, alert: 'Documento ilegível / Desfocado' },
          ].map((doc, i) => (
            <div key={i} className="flex items-center justify-between p-3 border border-slate-100 rounded-xl hover:bg-slate-50 transition-colors group">
              <div className="flex items-center gap-3">
                {doc.status === 'approved' && <CheckCircle className="w-5 h-5 text-emerald-500" />}
                {doc.status === 'pending' && <Clock className="w-5 h-5 text-amber-500" />}
                {doc.status === 'rejected' && <XCircle className="w-5 h-5 text-rose-500" />}

                <div>
                  <p className={clsx("text-sm font-bold", doc.status === 'rejected' ? "text-rose-900" : "text-slate-700")}>{doc.name}</p>
                  {doc.ocr && <span className="text-[10px] bg-indigo-50 text-indigo-600 px-1.5 py-0.5 rounded font-bold border border-indigo-100 mt-0.5 inline-block">OCR Validado</span>}
                  {doc.alert && <span className={clsx("text-[10px] block mt-0.5 font-medium", doc.status === 'rejected' ? "text-rose-600" : "text-amber-600")}>{doc.alert}</span>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded transition-colors opacity-0 group-hover:opacity-100">
                  <Eye className="w-4 h-4" />
                </button>
                {doc.status === 'rejected' && (
                  <button className="text-xs bg-rose-50 text-rose-700 px-2 py-1 rounded font-bold border border-rose-100 hover:bg-rose-100">
                    Notificar Cliente
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Documentos Enviados (Real Backend) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-5 h-5 text-indigo-600" />
            Documentos Enviados
          </h3>
          <span className="text-xs text-slate-500 font-medium">{realDocs.length} documento(s)</span>
        </div>

        {loadingDocs ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="w-5 h-5 animate-spin text-indigo-500" />
          </div>
        ) : realDocs.length === 0 ? (
          <div className="text-center py-6 text-slate-400">
            <UploadCloud className="w-8 h-8 mx-auto mb-2 text-slate-300" />
            <p className="text-sm">Nenhum documento enviado ainda.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {realDocs.map(doc => {
              const IconComp = STATUS_ICON[doc.status] || Clock;
              const iconColor = doc.status === 'assinado' ? 'text-emerald-500' : doc.status === 'pendente' ? 'text-amber-500' : 'text-slate-400';
              return (
                <div key={doc.id} className="flex items-center justify-between p-3 border border-slate-100 rounded-xl hover:bg-slate-50 transition-colors group">
                  <div className="flex items-center gap-3">
                    <IconComp className={clsx("w-5 h-5", iconColor)} />
                    <div>
                      <p className="text-sm font-bold text-slate-700">{doc.name}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-medium">
                          {CATEGORY_LABELS[doc.category] || doc.category}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(doc.upload_date || doc.created_at).toLocaleDateString('pt-BR')}
                        </span>
                      </div>
                    </div>
                  </div>
                  <button className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded transition-colors opacity-0 group-hover:opacity-100">
                    <Eye className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function TabAnalise({ dealDetails, onRefresh }: { dealDetails: DealDTO | null, onRefresh: () => void }) {
  const dd = dealDetails?.due_diligence;

  const handleUpdateDD = async () => {
    if (!dealDetails) return;
    try {
      // Simulate an update/check
      await dealService.updateDueDiligence(dealDetails.id, {
        score_serasa: 850,
        cnd_status: 'OK',
        legal_opinion: 'Documentação OK. Aprovado.',
        status: 'APPROVED'
      });
      toast.success("Análise atualizada!");
      onRefresh();
    } catch (error) {
      console.error(error);
      toast.error("Erro ao atualizar análise.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Bureaus de Crédito */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-bold text-slate-900 flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-indigo-600" />
              Consulta CPF/CNPJ
            </h3>
            <button
              onClick={handleUpdateDD}
              className="text-xs text-indigo-600 font-bold bg-indigo-50 px-2 py-1 rounded hover:bg-indigo-100"
            >
              {dd ? 'Revalidar' : 'Executar Análise'}
            </button>
          </div>

          {dd?.score_serasa ? (
            <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-xl mb-3">
              <div className="flex items-center gap-2 mb-1">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span className="font-bold text-emerald-900">Nada Consta (Serasa / SPC)</span>
              </div>
              <p className="text-xs text-emerald-700">Score: {dd.score_serasa} (Excelente). Sem restrições financeiras.</p>
            </div>
          ) : (
            <div className="p-4 bg-slate-50 border border-slate-100 rounded-xl mb-3 text-center">
              <p className="text-sm text-slate-500">Nenhuma análise realizada.</p>
            </div>
          )}
        </div>

        {/* Emissão de Certidões */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-bold text-slate-900 flex items-center gap-2">
              <Briefcase className="w-5 h-5 text-indigo-600" />
              Certidões (Despachante)
            </h3>
            <span className={clsx("text-xs px-2 py-1 rounded font-bold", dd?.cnd_status === 'OK' ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700")}>
              {dd?.cnd_status === 'OK' ? 'Concluído' : 'Pendente'}
            </span>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between items-center text-sm border-b border-slate-100 pb-1">
              <span className="text-slate-600">CND Federal</span>
              <span className={clsx("font-bold text-xs flex items-center gap-1", dd?.cnd_status === 'OK' ? "text-emerald-600" : "text-slate-400")}>
                {dd?.cnd_status === 'OK' ? <><CheckCircle className="w-3 h-3" /> Emitida</> : <><Clock className="w-3 h-3" /> Aguardando</>}
              </span>
            </div>
            {/* ... other CNDs hardcoded for now or derived from status */}
          </div>
        </div>
      </div>

      {/* Parecer Jurídico */}
      <div className="bg-slate-900 p-5 rounded-2xl shadow-sm text-white">
        <div className="flex justify-between items-center mb-3">
          <h3 className="font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-400" />
            Parecer Jurídico
          </h3>
          <span className={clsx("text-xs px-2 py-1 rounded font-bold border", dd?.status === 'APPROVED' ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/30" : "bg-slate-700 text-slate-400 border-slate-600")}>
            {dd?.status === 'APPROVED' ? 'Viável' : 'Pendente'}
          </span>
        </div>
        <p className="text-sm text-slate-300">
          {dd?.legal_opinion || "Aguardando análise jurídica..."}
        </p>
      </div>
    </div>
  );
}

function TabContrato({ dealDetails, onRefresh }: { dealDetails: DealDTO | null, onRefresh: () => void }) {
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('Comprador');

  const signers = dealDetails?.signers || [];

  const handleAddSigner = async () => {
    if (!dealDetails) return;
    try {
      await dealService.addSigner(dealDetails.id, {
        name,
        email,
        role
      });
      toast.success("Assinante adicionado com sucesso!");
      setIsAdding(false);
      setName('');
      setEmail('');
      onRefresh();
    } catch (error) {
      console.error(error);
      toast.error("Erro ao adicionar assinante.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Gerador de Minuta */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row gap-6 items-start sm:items-center">
        <div className="w-16 h-16 bg-indigo-50 rounded-2xl flex items-center justify-center flex-shrink-0">
          <FileText className="w-8 h-8 text-indigo-600" />
        </div>
        <div className="flex-1">
          <h3 className="font-bold text-slate-900">Autopreenchimento de Minuta</h3>
          <p className="text-sm text-slate-500 mt-1">O contrato foi gerado usando o template "Compra e Venda Padrão" com os dados validados na esteira.</p>
          <div className="mt-3 flex gap-2">
            <button className="text-xs font-bold text-indigo-600 bg-indigo-50 px-3 py-1.5 rounded-lg hover:bg-indigo-100 flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5" /> Revisar Documento
            </button>
            <button className="text-xs font-bold text-slate-600 bg-slate-100 px-3 py-1.5 rounded-lg hover:bg-slate-200 flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5" /> Baixar DOCX
            </button>
          </div>
        </div>
      </div>

      {/* Assinatura Eletrônica */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="bg-slate-50 border-b border-slate-200 p-4 flex justify-between items-center">
          <h3 className="font-bold text-slate-900 flex items-center gap-2">
            <FileSignature className="w-5 h-5 text-indigo-600" />
            Assinatura Eletrônica (Integração)
          </h3>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsAdding(!isAdding)}
              className="text-xs font-bold bg-white border border-slate-300 px-2 py-1 rounded hover:bg-slate-100 flex items-center gap-1"
            >
              <Plus className="w-3 h-3" /> Adicionar Assinante
            </button>
            <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/1/15/DocuSign_logo.svg/1024px-DocuSign_logo.svg.png" className="h-4 opacity-50 grayscale" alt="DocuSign" />
          </div>
        </div>

        {isAdding && (
          <div className="p-4 bg-slate-100 border-b border-slate-200 animate-in fade-in slide-in-from-top-2">
            <h4 className="font-bold text-sm text-slate-900 mb-3">Novo Assinante</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                placeholder="Nome"
                value={name}
                onChange={e => setName(e.target.value)}
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <input
                type="email"
                placeholder="Email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <select
                value={role}
                onChange={e => setRole(e.target.value)}
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Comprador">Comprador</option>
                <option value="Vendedor">Vendedor</option>
                <option value="Testemunha">Testemunha</option>
              </select>
            </div>
            <div className="flex gap-2 pt-3 justify-end">
              <button onClick={() => setIsAdding(false)} className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-lg">Cancelar</button>
              <button onClick={handleAddSigner} className="px-3 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg">Adicionar</button>
            </div>
          </div>
        )}

        <div className="p-5">
          <div className="space-y-4 relative before:absolute before:inset-0 before:ml-5 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-gradient-to-b before:from-transparent before:via-slate-200 before:to-transparent">
            {signers.map((signer, i) => (
              <div key={i} className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group is-active">
                <div className={clsx(
                  "flex items-center justify-center w-10 h-10 rounded-full border-4 border-white shadow shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2 z-10",
                  signer.status === 'SIGNED' ? "bg-emerald-100 text-emerald-600" : "bg-amber-100 text-amber-600"
                )}>
                  {signer.status === 'SIGNED' ? <CheckCircle2 className="w-5 h-5" /> : <Clock className="w-5 h-5" />}
                </div>
                <div className="w-[calc(100%-4rem)] md:w-[calc(50%-2.5rem)] p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex items-center justify-between space-x-2 mb-1">
                    <div className="font-bold text-slate-900">{signer.role}</div>
                    <time className={clsx("text-xs font-bold px-2 py-0.5 rounded", signer.status === 'SIGNED' ? "text-emerald-600 bg-emerald-50" : "text-amber-600 bg-amber-50")}>
                      {signer.status === 'SIGNED' ? 'Assinado' : 'Pendente'}
                    </time>
                  </div>
                  <div className="text-sm text-slate-500">{signer.name} ({signer.email})</div>
                  {signer.status === 'PENDING' && (
                    <div className="mt-2">
                      <button className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2 py-1 rounded hover:bg-indigo-100">Reenviar link</button>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {signers.length === 0 && (
              <div className="text-center py-4 text-slate-500 text-sm">Nenhum assinante adicionado.</div>
            )}
          </div>
        </div>
      </div>

      {/* ... Cofre and Gatilhos section kept as is ... */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-slate-900 rounded-2xl p-5 text-white flex items-center gap-4">
          <div className="w-12 h-12 bg-white/10 rounded-full flex items-center justify-center">
            <Lock className="w-6 h-6 text-indigo-300" />
          </div>
          <div>
            <h4 className="font-bold">Cofre Digital</h4>
            <p className="text-xs text-slate-400 mt-0.5">Criptografia AES-256 ativa.</p>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-5 border border-slate-200 flex items-center gap-4 shadow-sm">
          <div className="w-12 h-12 bg-emerald-50 rounded-full flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6 text-emerald-600" />
          </div>
          <div>
            <h4 className="font-bold text-slate-900">Gatilhos Pós-Assinatura</h4>
            <p className="text-xs text-slate-500 mt-0.5">Financeiro e chaves configurados.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
