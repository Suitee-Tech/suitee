import { useParams, useNavigate } from "react-router";
import { motion } from "motion/react";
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
  PenTool
} from "lucide-react";
import { useState, useEffect } from "react";
import { clsx } from "clsx";
import { contractService } from "../services/contract.service";
import { Contract, ContractStatus } from "../types";
import { toast } from "sonner";

const MOCK_DOCUMENTS = [
  { id: 1, name: "Minuta_Contrato_Venda.pdf", date: "2023-10-02", size: "1.2 MB", type: "PDF", status: "Assinado" },
  { id: 2, name: "Matricula_Imovel_Atualizada.pdf", date: "2023-10-01", size: "850 KB", type: "PDF", status: "Aprovado" },
  { id: 3, name: "Comprovante_Renda_Comprador.pdf", date: "2023-09-28", size: "2.1 MB", type: "PDF", status: "Aprovado" },
  { id: 4, name: "Certidoes_Negativas.zip", date: "2023-09-29", size: "5.4 MB", type: "ZIP", status: "Aprovado" }
];

const MOCK_INSTALLMENTS = [
  { id: 1, description: "Sinal", dueDate: "2023-10-05", amount: 250000, status: "Pago" },
  { id: 2, description: "Parcela Intermediária", dueDate: "2023-11-05", amount: 250000, status: "A Vencer" },
  { id: 3, description: "Financiamento Bancário", dueDate: "2023-12-05", amount: 2000000, status: "Pendente" },
];

/*
const MOCK_HISTORY = [
  { id: 1, action: "Contrato Assinado Digitalmente", user: "João Silva", date: "02/10/2023 14:30", type: "success" },
  { id: 2, action: "Minuta Enviada para Assinatura", user: "Corretor Atendente", date: "01/10/2023 10:15", type: "info" },
  { id: 3, action: "Documentação Aprovada (Jurídico)", user: "Dep. Jurídico", date: "30/09/2023 16:45", type: "success" },
  { id: 4, action: "Proposta Aceita pelo Vendedor", user: "Corretor Parceiro", date: "28/09/2023 09:20", type: "info" },
];
*/

export function ContractDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  
  const [contract, setContract] = useState<Contract | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"geral" | "financeiro" | "documentos">("geral");
  const [signing, setSigning] = useState(false);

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
    } catch (error) {
      console.error("Failed to load contract", error);
      toast.error("Erro ao carregar contrato");
    } finally {
      setLoading(false);
    }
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
        <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mb-4"></div>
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
          className="flex items-center gap-2 bg-indigo-600 text-white px-4 py-2 rounded-lg hover:bg-indigo-700 transition-colors"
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
  
  // Mock values for fields not yet in backend Contract model
  const contractValue = 0; // Backend needs to expose this from Deal
  const commissionPct = 0; // Backend needs to expose this from Deal
  const commissionValue = 0;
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
              className="mt-1 p-2 bg-white border border-slate-200 rounded-lg text-slate-500 hover:text-indigo-600 hover:border-indigo-200 hover:bg-indigo-50 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <div className="flex items-center gap-3 mb-1">
                <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900">
                  Contrato {contract.id.substring(0, 8)}...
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
            {contract.status === ContractStatus.PENDING_SIGNATURE && (
              <button 
                onClick={handleSign}
                disabled={signing}
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg font-medium hover:bg-indigo-700 transition-colors flex items-center gap-2 disabled:opacity-50"
              >
                <PenTool className="w-4 h-4" />
                {signing ? "Assinando..." : "Assinar Contrato"}
              </button>
            )}
          </div>
        </div>

        {/* Quick Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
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
            <p className="text-lg font-bold text-slate-900 truncate" title={contract.deal_id}>{contract.deal_id.substring(0, 8)}...</p>
          </div>
        </div>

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
                  ? "border-indigo-600 text-indigo-600" 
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
                    <FileText className="w-5 h-5 text-indigo-600" />
                    Conteúdo do Contrato
                  </h3>
                  <div className="prose prose-sm max-w-none text-slate-600 bg-slate-50 p-4 rounded-lg border border-slate-200">
                    <pre className="whitespace-pre-wrap font-sans text-sm">{contract.content}</pre>
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
                  <h3 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
                    <User className="w-5 h-5 text-indigo-600" />
                    Partes Envolvidas (Signatários)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {contract.signatories.map((sig) => (
                      <div key={sig.id} className="p-4 border border-slate-100 rounded-lg bg-slate-50">
                        <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2 py-1 rounded uppercase tracking-wider mb-2 inline-block">{sig.role}</span>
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
                    <History className="w-5 h-5 text-indigo-600" />
                    Histórico do Contrato
                  </h3>
                  <div className="space-y-6">
                    {/* Real history would come from backend audit logs */}
                    <div className="relative pl-6 border-l-2 border-slate-100 last:border-transparent">
                      <div className="absolute -left-[9px] top-0 w-4 h-4 rounded-full border-2 border-white bg-indigo-500" />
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
                    <DollarSign className="w-5 h-5 text-indigo-600" />
                    Condições de Pagamento
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm whitespace-nowrap">
                    <thead className="bg-white text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-6 py-4 font-medium">Parcela</th>
                        <th className="px-6 py-4 font-medium">Descrição</th>
                        <th className="px-6 py-4 font-medium">Vencimento</th>
                        <th className="px-6 py-4 font-medium">Valor</th>
                        <th className="px-6 py-4 font-medium">Status</th>
                        <th className="px-6 py-4 font-medium text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {MOCK_INSTALLMENTS.map((inst) => (
                        <tr key={inst.id} className="hover:bg-slate-50/50 transition-colors">
                          <td className="px-6 py-4 font-medium text-slate-900">{inst.id}/3</td>
                          <td className="px-6 py-4 text-slate-600">{inst.description}</td>
                          <td className="px-6 py-4 text-slate-600">
                            {inst.dueDate.split('-').reverse().join('/')}
                          </td>
                          <td className="px-6 py-4 font-medium text-slate-900">{formatCurrency(inst.amount)}</td>
                          <td className="px-6 py-4">
                            <span className={clsx(
                              "inline-flex items-center gap-1.5 py-1 px-2.5 rounded-full text-xs font-medium border",
                              inst.status === 'Pago' ? "bg-green-50 text-green-700 border-green-200" :
                              inst.status === 'A Vencer' ? "bg-blue-50 text-blue-700 border-blue-200" :
                              "bg-slate-100 text-slate-700 border-slate-200"
                            )}>
                              {inst.status === 'Pago' && <CheckCircle2 className="w-3 h-3" />}
                              {inst.status === 'A Vencer' && <Clock className="w-3 h-3" />}
                              {inst.status}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-right">
                            {inst.status === 'Pago' ? (
                              <button className="text-indigo-600 hover:text-indigo-800 font-medium text-xs">Ver Recibo</button>
                            ) : (
                              <button className="text-indigo-600 hover:text-indigo-800 font-medium text-xs">Gerar Boleto</button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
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
                    <FileText className="w-5 h-5 text-indigo-600" />
                    Documentação Anexada
                  </h3>
                  <button className="bg-indigo-50 text-indigo-600 px-4 py-2 rounded-lg font-medium hover:bg-indigo-100 transition-colors text-sm flex items-center gap-2 justify-center">
                    <Download className="w-4 h-4" />
                    Adicionar Documento
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-6">
                  {MOCK_DOCUMENTS.map((doc) => (
                    <div key={doc.id} className="flex items-center p-4 border border-slate-200 rounded-lg hover:border-indigo-300 transition-colors group bg-slate-50 hover:bg-white">
                      <div className="w-10 h-10 rounded bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div className="ml-4 flex-1 min-w-0">
                        <p className="font-medium text-slate-900 text-sm truncate">{doc.name}</p>
                        <p className="text-xs text-slate-500 mt-0.5">{doc.size} • Anexado em {doc.date.split('-').reverse().join('/')}</p>
                      </div>
                      <div className="ml-4 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button className="p-2 text-slate-400 hover:text-indigo-600 bg-white rounded-full shadow-sm border border-slate-200">
                          <Eye className="w-4 h-4" />
                        </button>
                        <button className="p-2 text-slate-400 hover:text-indigo-600 bg-white rounded-full shadow-sm border border-slate-200">
                          <Download className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          )}

        </div>
      </div>
    </div>
  );
}