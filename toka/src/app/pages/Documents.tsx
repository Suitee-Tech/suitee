import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  Plus,
  Upload,
  FileText,
  File,
  Eye,
  Download,
  Trash2,
  X,
  Search,
  CheckCircle2,
  Clock,
  AlertCircle,
  Send,
  PenTool,
  Users,
  Calendar,
  ChevronDown,
  FolderOpen,
  ZoomIn,
  ZoomOut,
  History,
  Filter,
  Check,
  Eraser
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { EmptyState } from "../components/ui/EmptyState";
import {
  useCRM,
  ContractDocument,
  DocumentCategory,
  DocumentStatus,
  DocumentSigner,
} from "../context/CRMContext";
import { AuditTrailPanel } from "../components/AuditTrailPanel";
import { ExpandableSidePanel } from "../components/ExpandableSidePanel";
import { useFocusMode } from "../context/FocusModeContext";

// --- Constants ---
const CATEGORY_LABELS: Record<DocumentCategory, string> = {
  contrato: "Contrato",
  aditivo: "Aditivo",
  laudo: "Laudo",
  vistoria: "Vistoria",
  procuracao: "Procuracao",
  recibo: "Recibo",
  notificacao: "Notificacao",
  outros: "Outros",
};

const CATEGORY_COLORS: Record<DocumentCategory, string> = {
  contrato: "bg-primary-50 text-primary-700 border-primary-200",
  aditivo: "bg-purple-50 text-purple-700 border-purple-200",
  laudo: "bg-teal-50 text-teal-700 border-teal-200",
  vistoria: "bg-amber-50 text-amber-700 border-amber-200",
  procuracao: "bg-sky-50 text-sky-700 border-sky-200",
  recibo: "bg-emerald-50 text-emerald-700 border-emerald-200",
  notificacao: "bg-red-50 text-red-700 border-red-200",
  outros: "bg-slate-50 text-slate-700 border-slate-200",
};

const STATUS_CONFIG: Record<
  DocumentStatus,
  { label: string; color: string; icon: React.ReactNode }
> = {
  rascunho: {
    label: "Rascunho",
    color: "bg-slate-50 text-slate-600 border-slate-200",
    icon: <File className="w-3 h-3" />,
  },
  pendente_assinatura: {
    label: "Aguardando Assinatura",
    color: "bg-amber-50 text-amber-700 border-amber-200",
    icon: <Clock className="w-3 h-3" />,
  },
  parcialmente_assinado: {
    label: "Parcialmente Assinado",
    color: "bg-blue-50 text-blue-700 border-blue-200",
    icon: <PenTool className="w-3 h-3" />,
  },
  assinado: {
    label: "Assinado",
    color: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: <CheckCircle2 className="w-3 h-3" />,
  },
  expirado: {
    label: "Expirado",
    color: "bg-red-50 text-red-700 border-red-200",
    icon: <AlertCircle className="w-3 h-3" />,
  },
  cancelado: {
    label: "Cancelado",
    color: "bg-slate-50 text-slate-500 border-slate-200",
    icon: <X className="w-3 h-3" />,
  },
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

export function Documents() {
  const { documents, addDocument, updateDocument, deleteDocument, contracts } = useCRM();
  const { focusMode } = useFocusMode();
  const [filter, setFilter] = useState<string>("Todos");
  const [searchTerm, setSearchTerm] = useState("");
  const [showDocDetail, setShowDocDetail] = useState<ContractDocument | null>(null);
  const [auditDocId, setAuditDocId] = useState<string | null>(null);
  const [auditDocLabel, setAuditDocLabel] = useState("");

  // Stats
  const stats = useMemo(
    () => ({
      total: documents.length,
      signed: documents.filter((d) => d.status === "assinado").length,
      pending: documents.filter(
        (d) =>
          d.status === "pendente_assinatura" ||
          d.status === "parcialmente_assinado"
      ).length,
      contracts: documents.filter((d) => d.category === "contrato").length,
    }),
    [documents]
  );

  const filteredDocs = useMemo(() => {
    let docs = documents;
    if (filter !== "Todos") {
      docs = docs.filter(
        (d) =>
          CATEGORY_LABELS[d.category] === filter ||
          STATUS_CONFIG[d.status].label === filter
      );
    }
    if (searchTerm) {
      docs = docs.filter((d) => {
        const clientName = contracts.find(c => c.id === d.contractId)?.client || '';
        return d.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
          d.uploadedBy.toLowerCase().includes(searchTerm.toLowerCase()) ||
          clientName.toLowerCase().includes(searchTerm.toLowerCase());
      });
    }
    return docs.sort((a, b) => new Date(b.uploadDate).getTime() - new Date(a.uploadDate).getTime());
  }, [documents, filter, searchTerm, contracts]);

  const getContractInfo = (contractId: string) => {
    const contract = contracts.find(c => c.id === contractId);
    return contract ? `${contract.client} - ${contract.property_title}` : contractId;
  };

  // ======== DOCUMENT DETAIL MODAL ========
  const renderDocDetailModal = () => (
    <ExpandableSidePanel
      open={!!showDocDetail}
      onClose={() => setShowDocDetail(null)}
      defaultSize="lg"
      expandedSize="full"
      renderHeader={({ expandButton, closeButton }) => showDocDetail ? (
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-slate-100 rounded-lg">
              <FileText className="w-5 h-5 text-slate-600" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Detalhes do Documento
              </h3>
              <p className="text-xs text-slate-500">{showDocDetail.id}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {expandButton}
            {closeButton}
          </div>
        </div>
      ) : null}
    >
      {showDocDetail && (
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="space-y-4">
            <div>
              <h4 className="text-lg font-bold text-slate-900">
                {showDocDetail.name}
              </h4>
              <p className="text-sm text-slate-500 mt-1">Ref: {getContractInfo(showDocDetail.contractId)}</p>
              <div className="flex items-center gap-2 mt-2">
                <span className={clsx("inline-flex items-center gap-1 py-1 px-2.5 rounded-full text-[11px] font-bold border", CATEGORY_COLORS[showDocDetail.category])}>
                  {CATEGORY_LABELS[showDocDetail.category]}
                </span>
                <span className={clsx("inline-flex items-center gap-1 py-1 px-2.5 rounded-full text-[11px] font-bold border", STATUS_CONFIG[showDocDetail.status].color)}>
                  {STATUS_CONFIG[showDocDetail.status].icon}
                  {STATUS_CONFIG[showDocDetail.status].label}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl">
              <div>
                <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wider mb-1">Formato</p>
                <p className="text-sm font-bold text-slate-900">{showDocDetail.fileType}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wider mb-1">Tamanho</p>
                <p className="text-sm font-bold text-slate-900">{formatFileSize(showDocDetail.fileSize)}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wider mb-1">Upload em</p>
                <p className="text-sm font-bold text-slate-900">{showDocDetail.uploadDate}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wider mb-1">Enviado por</p>
                <p className="text-sm font-bold text-slate-900">{showDocDetail.uploadedBy}</p>
              </div>
            </div>
          </div>

          <div className="bg-white px-6 py-4 border-t border-slate-200 flex items-center gap-3 flex-wrap">
            <button
              onClick={() => { setAuditDocId(showDocDetail.id); setAuditDocLabel(showDocDetail.name); }}
              className="px-4 py-2.5 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors flex items-center gap-2"
            >
              <History className="w-4 h-4" /> Histórico
            </button>
            <button className="px-4 py-2.5 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors flex items-center gap-2">
              <Download className="w-4 h-4" /> Download
            </button>
            <button
              onClick={() => {
                deleteDocument(showDocDetail.id);
                setShowDocDetail(null);
              }}
              className="px-4 py-2.5 bg-white border border-red-200 text-red-600 text-sm font-bold rounded-xl hover:bg-red-50 transition-colors flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </ExpandableSidePanel>
  );

  return (
    <div className="flex-1 overflow-auto bg-slate-50 dark:bg-slate-900 font-sans">
      {renderDocDetailModal()}

      <div className="max-w-7xl mx-auto p-6 lg:p-8 space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Central de Documentos
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Repositório unificado de contratos, propostas e due diligence
            </p>
          </div>
        </div>

        {/* Stats */}
        <AnimatePresence>
          {!focusMode && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.3, ease: "easeInOut" }}
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                  <div className="flex items-center gap-2 mb-2">
                    <FolderOpen className="w-4 h-4 text-primary-600" />
                    <p className="text-xs font-bold text-slate-500 uppercase">Total</p>
                  </div>
                  <p className="text-2xl font-bold text-slate-900">{stats.total}</p>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                  <div className="flex items-center gap-2 mb-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <p className="text-xs font-bold text-slate-500 uppercase">Assinados</p>
                  </div>
                  <p className="text-2xl font-bold text-slate-900">{stats.signed}</p>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                  <div className="flex items-center gap-2 mb-2">
                    <Clock className="w-4 h-4 text-amber-600" />
                    <p className="text-xs font-bold text-slate-500 uppercase">Pendentes</p>
                  </div>
                  <p className="text-2xl font-bold text-slate-900">{stats.pending}</p>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                  <div className="flex items-center gap-2 mb-2">
                    <FileText className="w-4 h-4 text-blue-600" />
                    <p className="text-xs font-bold text-slate-500 uppercase">Contratos</p>
                  </div>
                  <p className="text-2xl font-bold text-slate-900">{stats.contracts}</p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-4 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por nome, responsável ou cliente..."
              className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary-500 outline-none"
            />
          </div>
          <div className="flex gap-2 overflow-x-auto pb-2 sm:pb-0">
            {["Todos", "Contrato", "Aditivo", "Vistoria", "Aguardando Assinatura", "Assinado"].map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={clsx(
                  "px-3 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-colors border",
                  filter === f
                    ? "bg-primary-600 text-white border-primary-600"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                )}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {/* List */}
        <div className="space-y-3">
          {filteredDocs.map((doc) => {
            const statusConf = STATUS_CONFIG[doc.status];
            return (
              <motion.div
                key={doc.id}
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-white rounded-xl border border-slate-200 shadow-sm hover:border-primary-300 transition-all p-4 flex items-center gap-4 group"
              >
                <div className={clsx("w-12 h-12 rounded-lg flex items-center justify-center border-2 shrink-0",
                  doc.status === "assinado" ? "bg-emerald-50 border-emerald-100" : "bg-slate-50 border-slate-100"
                )}>
                  <FileText className={clsx("w-6 h-6", doc.status === "assinado" ? "text-emerald-600" : "text-slate-400")} />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-start">
                    <div>
                      <h4 className="font-bold text-slate-900 truncate">{doc.name}</h4>
                      <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                        <span className="bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">{doc.uploadedBy}</span>
                        <span>•</span>
                        <span>{getContractInfo(doc.contractId)}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={clsx("text-[10px] font-bold px-2 py-1 rounded-full border", CATEGORY_COLORS[doc.category])}>
                        {CATEGORY_LABELS[doc.category]}
                      </span>
                      <span className={clsx("text-[10px] font-bold px-2 py-1 rounded-full border", statusConf.color)}>
                        {statusConf.label}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between mt-3">
                    <p className="text-xs text-slate-400">
                      Adicionado em {doc.uploadDate} • {formatFileSize(doc.fileSize)}
                    </p>
                    <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => setShowDocDetail(doc)}
                        className="p-1.5 text-slate-500 hover:text-primary-600 bg-slate-50 hover:bg-primary-50 rounded-lg transition-colors"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => deleteDocument(doc.id)}
                        className="p-1.5 text-slate-500 hover:text-red-600 bg-slate-50 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}

          {filteredDocs.length === 0 && (
            <EmptyState
              icon={FolderOpen}
              message="Nenhum documento encontrado"
              className="border-dashed"
            />
          )}
        </div>
      </div>

      {auditDocId && (
        <AuditTrailPanel
          entityId={auditDocId}
          entityLabel={auditDocLabel}
          onClose={() => { setAuditDocId(null); setAuditDocLabel(""); }}
        />
      )}
    </div>
  );
}
