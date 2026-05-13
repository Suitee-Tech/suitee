import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import {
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
 PenTool,
 FolderOpen,
 History,
 List as ListIcon,
 LayoutGrid,
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EmptyState } from "../components/ui/EmptyState";
import {
 useCRM,
 ContractDocument,
 DocumentCategory,
 DocumentStatus,
} from "../context/CRMContext";
import { AuditTrailPanel } from "../components/AuditTrailPanel";
import { ExpandableSidePanel } from "../components/ExpandableSidePanel";
import { useFocusMode } from "../context/FocusModeContext";
import { documentService, DocumentDTO } from "../services/document.service";
import { useViewPreferences } from "../context/ViewPreferencesContext";
import { MultiSelectTagPicker } from "../components/MultiSelectTagPicker";
import { DocumentViewerDialog } from "../components/DocumentViewerDialog";
import { DocumentGridCard } from "../components/documents/DocumentGridCard";
import {
 DocumentFolderTree,
 FolderKey,
 folderKeyToString,
} from "../components/documents/DocumentFolderTree";
import { useDocumentAutoSave, AutoSaveStatus } from "../hooks/useDocumentAutoSave";

// ── Constants ──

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
 aditivo: "bg-stage-contract/10 text-stage-contract border-stage-contract/30",
 laudo: "bg-teal-50 text-teal-700 border-teal-200",
 vistoria: "bg-status-warning-soft text-status-warning border-status-warning/30",
 procuracao: "bg-sky-50 text-sky-700 border-sky-200",
 recibo: "bg-status-ok-soft text-status-ok border-status-ok/30",
 notificacao: "bg-status-critical-soft text-status-critical border-status-critical/30",
 outros: "bg-muted text-foreground border-border",
};

const STATUS_CONFIG: Record<
 DocumentStatus,
 { label: string; color: string; icon: React.ReactNode }
> = {
 rascunho: {
 label: "Rascunho",
 color: "bg-muted text-muted-foreground border-border",
 icon: <File className="w-3 h-3" />,
 },
 pendente_assinatura: {
 label: "Aguardando Assinatura",
 color: "bg-status-warning-soft text-status-warning border-status-warning/30",
 icon: <Clock className="w-3 h-3" />,
 },
 parcialmente_assinado: {
 label: "Parcialmente Assinado",
 color: "bg-status-info-soft text-status-info border-status-info/30",
 icon: <PenTool className="w-3 h-3" />,
 },
 assinado: {
 label: "Assinado",
 color: "bg-status-ok-soft text-status-ok border-status-ok/30",
 icon: <CheckCircle2 className="w-3 h-3" />,
 },
 expirado: {
 label: "Expirado",
 color: "bg-status-critical-soft text-status-critical border-status-critical/30",
 icon: <AlertCircle className="w-3 h-3" />,
 },
 cancelado: {
 label: "Cancelado",
 color: "bg-muted text-muted-foreground border-border",
 icon: <X className="w-3 h-3" />,
 },
};

function formatFileSize(bytes: number, status?: DocumentStatus): string {
 if (!bytes || bytes <= 0) {
 // Placeholder rows show "—" instead of "0 B" so operators don't read
 // a zero-byte draft as a corrupted upload.
 return status === "rascunho" ? "—" : "0 B";
 }
 if (bytes < 1024) return `${bytes} B`;
 if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
 return `${(bytes / 1048576).toFixed(1)} MB`;
}

function formatUploadDate(iso: string): string {
 if (!iso) return "—";
 const d = new Date(iso);
 if (Number.isNaN(d.getTime()) || d.getFullYear() < 1970) return "—";
 return d.toLocaleString("pt-BR", {
 day: "2-digit",
 month: "2-digit",
 year: "numeric",
 hour: "2-digit",
 minute: "2-digit",
 });
}

function statusLabel(status: AutoSaveStatus, savedAt: number | null, error: string | null): string {
 if (status === "saving") return "Salvando…";
 if (status === "error") return `Erro: ${error ?? "tente novamente"}`;
 if (status === "saved" && savedAt) {
 const d = new Date(savedAt);
 return `Salvo às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
 }
 return "Edições são salvas automaticamente";
}

// ── Hooks helpers ──

interface DocumentsViewPreferences extends Record<string, unknown> {
 viewMode: "list" | "grid";
 pinnedFolders: string[];
}

const DEFAULT_VIEW_PREFS: DocumentsViewPreferences = {
 viewMode: "list",
 pinnedFolders: [],
};

// ── Component ──

export function Documents() {
 const { contracts, deleteDocument: deleteDocFromCrm } = useCRM();
 const { focusMode } = useFocusMode();
 const queryClient = useQueryClient();

 const [viewPrefs, setViewPrefs] = useViewPreferences<DocumentsViewPreferences>(
 "documents",
 DEFAULT_VIEW_PREFS,
 );

 const [activeFolder, setActiveFolder] = useState<FolderKey>({ kind: "all" });
 const [searchTerm, setSearchTerm] = useState("");
 const deferredSearch = useDeferredValue(searchTerm);

 const [showDocDetail, setShowDocDetail] = useState<ContractDocument | null>(null);
 const [auditDocId, setAuditDocId] = useState<string | null>(null);
 const [auditDocLabel, setAuditDocLabel] = useState("");

 // Translate the active folder into query params for the server-side list.
 const queryParams = useMemo(() => {
 const params: {
 category?: DocumentCategory;
 status?: DocumentStatus;
 q?: string;
 tags?: string[];
 limit?: number;
 } = { limit: 200 };
 if (deferredSearch.trim()) params.q = deferredSearch.trim();
 switch (activeFolder.kind) {
 case "category":
 params.category = activeFolder.category;
 break;
 case "tag":
 params.tags = [activeFolder.tag];
 break;
 case "smart":
 if (activeFolder.id === "rascunho") params.status = "rascunho";
 if (activeFolder.id === "waiting") params.status = "pendente_assinatura";
 // "recent" filter is applied client-side below — the server has no
 // built-in "last 7 days" filter and adding one isn't worth a round-trip.
 break;
 case "all":
 default:
 break;
 }
 return params;
 }, [activeFolder, deferredSearch]);

 const documentsQuery = useQuery({
 queryKey: ["documents", "list", queryParams],
 queryFn: async () => {
 const res = await documentService.getAll(queryParams);
 const raw = (res?.data ?? []) as DocumentDTO[];
 return raw.map(mapDtoToDocument);
 },
 staleTime: 30_000,
 });

 const knownTagsQuery = useQuery({
 queryKey: ["documents", "known-tags"],
 queryFn: () => documentService.listKnownTags(),
 staleTime: 60_000,
 });

 const documents = documentsQuery.data ?? [];
 const knownTags = knownTagsQuery.data ?? [];

 // Apply the "recent" smart filter client-side (the server doesn't model it).
 const visibleDocuments = useMemo(() => {
 if (activeFolder.kind === "smart" && activeFolder.id === "recent") {
 const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
 return documents.filter((d) => {
 const ts = Date.parse(d.uploadDate);
 return !Number.isNaN(ts) && ts >= cutoff;
 });
 }
 return documents;
 }, [documents, activeFolder]);

 const stats = useMemo(
 () => ({
 total: documents.length,
 signed: documents.filter((d) => d.status === "assinado").length,
 pending: documents.filter(
 (d) =>
 d.status === "pendente_assinatura" ||
 d.status === "parcialmente_assinado",
 ).length,
 contracts: documents.filter((d) => d.category === "contrato").length,
 }),
 [documents],
 );

 const getContractInfo = useCallback(
 (contractId: string) => {
 const contract = contracts.find((c) => c.id === contractId);
 if (!contract) return contractId || "—";
 return `${contract.client} - ${contract.property_title}`;
 },
 [contracts],
 );

 const togglePinFolder = useCallback(
 (key: FolderKey) => {
 const keyStr = folderKeyToString(key);
 const next = viewPrefs.pinnedFolders.includes(keyStr)
 ? viewPrefs.pinnedFolders.filter((k) => k !== keyStr)
 : [...viewPrefs.pinnedFolders, keyStr];
 setViewPrefs({ pinnedFolders: next });
 },
 [viewPrefs.pinnedFolders, setViewPrefs],
 );

 const invalidateDocuments = useCallback(() => {
 queryClient.invalidateQueries({ queryKey: ["documents"] });
 }, [queryClient]);

 const handleDelete = useCallback(
 async (id: string) => {
 try {
 await deleteDocFromCrm(id);
 invalidateDocuments();
 if (showDocDetail?.id === id) setShowDocDetail(null);
 } catch (err) {
 console.warn("Failed to delete document", err);
 toast.error("Não foi possível excluir este documento.");
 }
 },
 [deleteDocFromCrm, invalidateDocuments, showDocDetail],
 );

 const renderListItem = (doc: ContractDocument) => {
 const statusConf = STATUS_CONFIG[doc.status] ?? STATUS_CONFIG.rascunho;
 return (
 <motion.div
 key={doc.id}
 layout
 initial={{ opacity: 0, y: 8 }}
 animate={{ opacity: 1, y: 0 }}
 onClick={() => setShowDocDetail(doc)}
 className="bg-card rounded-xl border border-border shadow-sm hover:border-primary-300 transition-all p-4 flex items-center gap-4 group cursor-pointer"
 >
 <div
 className={clsx(
 "w-12 h-12 rounded-lg flex items-center justify-center border-2 shrink-0",
 doc.status === "assinado"
 ? "bg-status-ok-soft border-status-ok/20"
 : "bg-muted border-border",
 )}
 >
 <FileText
 className={clsx(
 "w-6 h-6",
 doc.status === "assinado" ? "text-status-ok" : "text-muted-foreground",
 )}
 />
 </div>
 <div className="flex-1 min-w-0">
 <div className="flex justify-between items-start gap-2">
 <div className="min-w-0">
 <h4 className="font-bold text-foreground truncate">{doc.name}</h4>
 <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-2">
 <span className="bg-muted px-1.5 py-0.5 rounded">{doc.uploadedBy || "—"}</span>
 <span>•</span>
 <span className="truncate">{getContractInfo(doc.contractId)}</span>
 </p>
 </div>
 <div className="flex items-center gap-2 shrink-0">
 <span
 className={clsx(
 "text-micro font-bold px-2 py-1 rounded-full border",
 CATEGORY_COLORS[doc.category],
 )}
 >
 {CATEGORY_LABELS[doc.category]}
 </span>
 <span
 className={clsx(
 "text-micro font-bold px-2 py-1 rounded-full border",
 statusConf.color,
 )}
 >
 {statusConf.label}
 </span>
 </div>
 </div>
 <div className="flex items-center justify-between mt-2 gap-3 flex-wrap">
 <div className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
 <span>{formatUploadDate(doc.uploadDate)}</span>
 <span>•</span>
 <span>{formatFileSize(doc.fileSize, doc.status)}</span>
 {(doc.tags ?? []).slice(0, 3).map((t) => (
 <span
 key={t}
 className="inline-flex items-center py-0.5 px-2 rounded-full text-caption font-medium bg-muted border border-border"
 >
 {t}
 </span>
 ))}
 {(doc.tags ?? []).length > 3 && (
 <span className="text-caption">+{(doc.tags ?? []).length - 3}</span>
 )}
 </div>
 <div
 className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity"
 onClick={(e) => e.stopPropagation()}
 >
 <button
 onClick={() => setShowDocDetail(doc)}
 className="p-1.5 text-muted-foreground hover:text-primary-600 bg-muted hover:bg-primary-50 rounded-lg"
 title="Visualizar"
 >
 <Eye className="w-4 h-4" />
 </button>
 {doc.fileUrl && (
 <button
 onClick={async () => {
 try {
 await documentService.download(doc.id);
 } catch (err) {
 console.warn("download failed", err);
 toast.error("Não foi possível baixar este documento.");
 }
 }}
 className="p-1.5 text-muted-foreground hover:text-primary-600 bg-muted hover:bg-primary-50 rounded-lg"
 title="Baixar"
 >
 <Download className="w-4 h-4" />
 </button>
 )}
 <button
 onClick={() => handleDelete(doc.id)}
 className="p-1.5 text-muted-foreground hover:text-status-critical bg-muted hover:bg-status-critical-soft rounded-lg"
 title="Excluir"
 >
 <Trash2 className="w-4 h-4" />
 </button>
 </div>
 </div>
 </div>
 </motion.div>
 );
 };

 return (
 <div className="flex-1 overflow-hidden bg-muted font-sans">
 {showDocDetail && (
 <DocumentDetailDrawer
 doc={showDocDetail}
 knownTags={knownTags}
 onClose={() => setShowDocDetail(null)}
 onSaved={invalidateDocuments}
 onDelete={() => handleDelete(showDocDetail.id)}
 onAudit={() => {
 setAuditDocId(showDocDetail.id);
 setAuditDocLabel(showDocDetail.name);
 }}
 contractRef={getContractInfo(showDocDetail.contractId)}
 />
 )}

 <div className="h-full flex flex-col overflow-hidden">
 <div className="max-w-7xl w-full mx-auto p-6 lg:p-8 space-y-6 flex-1 overflow-y-auto">
 {/* Header */}
 <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
 <div>
 <h1 className="text-2xl font-bold tracking-tight text-foreground">Central de Documentos</h1>
 <p className="text-sm text-muted-foreground mt-1">
 Repositório unificado de contratos, propostas e due diligence
 </p>
 </div>
 <div className="flex items-center gap-2">
 <ViewModeToggle
 value={viewPrefs.viewMode}
 onChange={(mode) => setViewPrefs({ viewMode: mode })}
 />
 </div>
 </div>

 {/* Stats */}
 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0 }}
 transition={{ duration: 0.25 }}
 >
 <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
 <StatCard icon={<FolderOpen className="w-4 h-4 text-primary-600" />} label="Total" value={stats.total} />
 <StatCard icon={<CheckCircle2 className="w-4 h-4 text-status-ok" />} label="Assinados" value={stats.signed} />
 <StatCard icon={<Clock className="w-4 h-4 text-status-warning" />} label="Pendentes" value={stats.pending} />
 <StatCard icon={<FileText className="w-4 h-4 text-status-info" />} label="Contratos" value={stats.contracts} />
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 {/* Search */}
 <div className="bg-card p-4 rounded-xl border border-border shadow-sm">
 <div className="relative">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={searchTerm}
 onChange={(e) => setSearchTerm(e.target.value)}
 placeholder="Buscar por nome, responsável ou cliente..."
 className="w-full pl-9 pr-4 py-2 bg-muted border border-border rounded-lg text-sm focus:ring-2 focus:ring-primary-500 outline-none"
 />
 </div>
 </div>

 {/* Body: sidebar + list/grid */}
 <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-4">
 <aside className="bg-card rounded-xl border border-border shadow-sm">
 <DocumentFolderTree
 documents={documents}
 knownTags={knownTags}
 activeKey={activeFolder}
 onSelect={setActiveFolder}
 pinnedKeys={viewPrefs.pinnedFolders}
 onTogglePin={togglePinFolder}
 />
 </aside>

 <section className="space-y-3">
 {documentsQuery.isLoading ? (
 <ListSkeleton />
 ) : visibleDocuments.length === 0 ? (
 <EmptyState
 icon={FolderOpen}
 message="Nenhum documento encontrado"
 className="border-dashed"
 />
 ) : viewPrefs.viewMode === "grid" ? (
 <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
 {visibleDocuments.map((doc) => (
 <DocumentGridCard
 key={doc.id}
 doc={doc}
 reference={getContractInfo(doc.contractId)}
 onClick={() => setShowDocDetail(doc)}
 />
 ))}
 </div>
 ) : (
 <div className="space-y-3">{visibleDocuments.map(renderListItem)}</div>
 )}
 </section>
 </div>
 </div>
 </div>

 {auditDocId && (
 <AuditTrailPanel
 entityId={auditDocId}
 entityLabel={auditDocLabel}
 onClose={() => {
 setAuditDocId(null);
 setAuditDocLabel("");
 }}
 />
 )}
 </div>
 );
}

// ── Sub-components ──

function ViewModeToggle({ value, onChange }: { value: "list" | "grid"; onChange: (v: "list" | "grid") => void }) {
 return (
 <div className="inline-flex rounded-lg border border-border bg-card p-0.5">
 <button
 type="button"
 onClick={() => onChange("list")}
 className={clsx(
 "p-1.5 rounded-md transition-colors flex items-center gap-1",
 value === "list" ? "bg-primary-50 text-primary-700" : "text-muted-foreground hover:bg-muted",
 )}
 title="Modo lista"
 >
 <ListIcon className="w-4 h-4" />
 </button>
 <button
 type="button"
 onClick={() => onChange("grid")}
 className={clsx(
 "p-1.5 rounded-md transition-colors flex items-center gap-1",
 value === "grid" ? "bg-primary-50 text-primary-700" : "text-muted-foreground hover:bg-muted",
 )}
 title="Modo grade"
 >
 <LayoutGrid className="w-4 h-4" />
 </button>
 </div>
 );
}

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
 return (
 <div className="bg-card p-4 rounded-xl border border-border shadow-sm">
 <div className="flex items-center gap-2 mb-2">
 {icon}
 <p className="text-xs font-bold text-muted-foreground uppercase">{label}</p>
 </div>
 <p className="text-2xl font-bold text-foreground">{value}</p>
 </div>
 );
}

function ListSkeleton() {
 return (
 <div className="space-y-3">
 {Array.from({ length: 4 }).map((_, i) => (
 <div key={i} className="bg-card rounded-xl border border-border shadow-sm p-4 animate-pulse">
 <div className="flex items-center gap-4">
 <div className="w-12 h-12 rounded-lg bg-muted" />
 <div className="flex-1 space-y-2">
 <div className="h-4 w-1/3 bg-muted rounded" />
 <div className="h-3 w-2/3 bg-muted rounded" />
 </div>
 </div>
 </div>
 ))}
 </div>
 );
}

function DocumentDetailDrawer({
 doc,
 knownTags,
 onClose,
 onSaved,
 onDelete,
 onAudit,
 contractRef,
}: {
 doc: ContractDocument;
 knownTags: string[];
 onClose: () => void;
 onSaved: () => void;
 onDelete: () => void;
 onAudit: () => void;
 contractRef: string;
}) {
 const [name, setName] = useState(doc.name);
 const [notes, setNotes] = useState(doc.notes ?? "");
 const [tags, setTags] = useState<string[]>(doc.tags ?? []);
 const [presignedUrl, setPresignedUrl] = useState<string | null>(null);
 const [viewerOpen, setViewerOpen] = useState(false);

 useEffect(() => {
 setName(doc.name);
 setNotes(doc.notes ?? "");
 setTags(doc.tags ?? []);
 setViewerOpen(false);
 }, [doc.id, doc.name, doc.notes, doc.tags]);

 // Resolve a short-lived presigned URL so the standard DocumentViewerDialog
 // can render the file. Always attempt the lookup even when `doc.fileUrl`
 // is empty — the backend can recover the Clicksign signed-PDF URL on
 // contract-linked documents during the race between envelope_finished and
 // the persist subscriber finishing.
 useEffect(() => {
 let cancelled = false;
 setPresignedUrl(null);
 // Skip pure rascunhos that never had any file attached — the backend
 // has nothing to return and the empty state is the right UX.
 if (doc.status === "rascunho" && !doc.fileUrl) return;
 (async () => {
 try {
 const url = await documentService.getPresignedDownloadUrl(doc.id);
 if (!cancelled) setPresignedUrl(url || doc.fileUrl || null);
 } catch {
 if (!cancelled) setPresignedUrl(doc.fileUrl || null);
 }
 })();
 return () => {
 cancelled = true;
 };
 }, [doc.id, doc.fileUrl, doc.status]);

 const previewUrl = presignedUrl ?? doc.fileUrl ?? "";
 const canPreview = !!previewUrl;

 const baseline = useMemo(
 () => ({
 name: doc.name,
 notes: doc.notes ?? "",
 tags: doc.tags ?? [],
 }),
 [doc.id, doc.name, doc.notes, doc.tags],
 );

 const draft = useMemo(
 () => ({
 name: name.trim() || doc.name,
 notes,
 tags,
 }),
 [name, notes, tags, doc.name],
 );

 const { status, savedAt, error } = useDocumentAutoSave({
 docId: doc.id,
 baseline,
 draft,
 onSaved,
 });

 const statusConf = STATUS_CONFIG[doc.status] ?? STATUS_CONFIG.rascunho;

 return (
 <ExpandableSidePanel
 open={true}
 onClose={onClose}
 defaultSize="2xl"
 expandedSize="full"
 renderHeader={({ expandButton, closeButton }) => (
 <div className="px-6 py-4 border-b border-border flex items-center justify-between shrink-0">
 <div className="flex items-center gap-3 min-w-0">
 <div className="p-2.5 bg-muted rounded-lg shrink-0">
 <FileText className="w-5 h-5 text-muted-foreground" />
 </div>
 <div className="min-w-0">
 <h3 className="text-base font-bold text-foreground">Detalhes do Documento</h3>
 <p className="text-xs text-muted-foreground truncate">{statusLabel(status, savedAt, error)}</p>
 </div>
 </div>
 <div className="flex items-center gap-2">
 {expandButton}
 {closeButton}
 </div>
 </div>
 )}
 >
 <div className="flex-1 overflow-y-auto p-6 space-y-6 flex flex-col">
 <div className="space-y-3">
 <input
 type="text"
 value={name}
 onChange={(e) => setName(e.target.value)}
 className="w-full text-lg font-bold text-foreground bg-transparent border-b border-transparent hover:border-border focus:border-primary-500 outline-none transition-colors py-1"
 placeholder="Nome do documento"
 />
 <p className="text-sm text-muted-foreground">Ref: {contractRef}</p>
 <div className="flex items-center gap-2 flex-wrap">
 <span
 className={clsx(
 "inline-flex items-center gap-1 py-1 px-2.5 rounded-full text-caption font-bold border",
 CATEGORY_COLORS[doc.category],
 )}
 >
 {CATEGORY_LABELS[doc.category]}
 </span>
 <span
 className={clsx(
 "inline-flex items-center gap-1 py-1 px-2.5 rounded-full text-caption font-bold border",
 statusConf.color,
 )}
 >
 {statusConf.icon}
 {statusConf.label}
 </span>
 </div>
 </div>

 {/* Preview placeholder + CTA — opens the standard DocumentViewerDialog
 used elsewhere (DocumentationTab, Messages, PortalDealDetail). Keeps the
 file rendering logic centralized in one component instead of duplicating
 a viewer per page. */}
 <button
 type="button"
 onClick={() => canPreview && setViewerOpen(true)}
 disabled={!canPreview}
 className={clsx(
 "w-full border border-border rounded-xl p-6 flex flex-col items-center justify-center gap-3 transition-colors",
 canPreview ? "bg-muted hover:bg-card cursor-pointer" : "bg-muted opacity-60 cursor-not-allowed",
 )}
 >
 <FileText className="w-10 h-10 text-muted-foreground" />
 <div className="text-center">
 <p className="text-sm font-bold text-foreground">
 {canPreview ? "Visualizar arquivo" : "Arquivo ainda não disponível"}
 </p>
 <p className="text-xs text-muted-foreground mt-0.5">
 {doc.fileType || "—"} · {formatFileSize(doc.fileSize, doc.status)}
 </p>
 </div>
 </button>

 {/* Metadata */}
 <div className="grid grid-cols-2 gap-4 bg-muted p-4 rounded-xl">
 <Field label="Formato" value={doc.fileType || "—"} />
 <Field label="Tamanho" value={formatFileSize(doc.fileSize, doc.status)} />
 <Field label="Upload em" value={formatUploadDate(doc.uploadDate)} />
 <Field label="Enviado por" value={doc.uploadedBy || "—"} />
 </div>

 {/* Tags */}
 <div>
 <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Tags</p>
 <MultiSelectTagPicker
 value={tags}
 options={knownTags}
 allowCreate
 onChange={setTags}
 placeholder="Adicione tags para organizar o documento"
 />
 </div>

 {/* Notes */}
 <div>
 <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Notas</p>
 <textarea
 value={notes}
 onChange={(e) => setNotes(e.target.value)}
 placeholder="Anotações internas sobre este documento"
 className="w-full min-h-[80px] bg-card border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary-500 outline-none"
 />
 </div>
 </div>

 <div className="bg-card px-6 py-4 border-t border-border flex items-center gap-3 flex-wrap shrink-0">
 <button
 onClick={onAudit}
 className="px-4 py-2.5 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors flex items-center gap-2"
 >
 <History className="w-4 h-4" /> Histórico
 </button>
 <button
 onClick={async () => {
 try {
 await documentService.download(doc.id);
 } catch (err) {
 console.warn("download failed", err);
 toast.error("Não foi possível baixar este documento.");
 }
 }}
 disabled={!doc.fileUrl}
 className="px-4 py-2.5 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
 >
 <Download className="w-4 h-4" /> Download
 </button>
 <button
 onClick={onDelete}
 className="ml-auto px-4 py-2.5 bg-card border border-status-critical/30 text-status-critical text-sm font-bold rounded-xl hover:bg-status-critical-soft transition-colors flex items-center gap-2"
 >
 <Trash2 className="w-4 h-4" />
 </button>
 </div>

 {/* Canonical document viewer (PDF / image / DOCX) — same component used
 by the Esteira Digital and the portal so behavior stays consistent. */}
 <DocumentViewerDialog
 open={viewerOpen}
 onOpenChange={setViewerOpen}
 url={previewUrl}
 title={doc.name}
 contentType={doc.fileType}
 />
 </ExpandableSidePanel>
 );
}

function Field({ label, value }: { label: string; value: string }) {
 return (
 <div>
 <p className="text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">{label}</p>
 <p className="text-sm font-bold text-foreground break-words">{value}</p>
 </div>
 );
}

// ── DTO mapping ──

function mapDtoToDocument(d: DocumentDTO): ContractDocument {
 return {
 id: d.id,
 contractId: d.contract_id || "",
 name: d.name,
 category: d.category as DocumentCategory,
 fileType: d.file_type,
 fileSize: d.file_size,
 uploadDate: d.upload_date,
 uploadedBy: d.uploaded_by,
 status: (d.status === "pendente" ? "pendente_assinatura" : d.status) as DocumentStatus,
 signers: (d.signers ?? []).map((s) => ({
 id: s.id,
 name: s.name,
 email: s.email,
 role: s.role,
 status: s.status,
 signedAt: s.signed_at,
 })),
 expiresAt: d.expires_at,
 notes: d.notes,
 tags: d.tags ?? [],
 fileUrl: d.file_url,
 createdAt: d.created_at,
 updatedAt: d.updated_at,
 };
}
