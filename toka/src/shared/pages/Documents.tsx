import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  FileText,
  FileCheck,
  Eye,
  Download,
  Trash2,
  Search,
  CheckCircle2,
  Clock,
  FolderOpen,
  History,
  List as ListIcon,
  LayoutGrid,
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EmptyState } from "../ui/EmptyState";
import { Button } from "../ui/button";
import type { ContractDocument, DocumentCategory, DocumentStatus } from "../types/contractDocument";
import { useContractsContext } from "../context/ContractsContext";
import { useDocumentsContext } from "../context/DocumentsContext";
import { useAuth } from "../context/AuthContext";
import { AuditTrailPanel } from "../components/AuditTrailPanel";
import { ExpandableSidePanel } from "../components/ExpandableSidePanel";
import { useFocusMode } from "../context/FocusModeContext";
import { documentService, type DocumentDTO } from "../services/document.service";
import { useViewPreferences } from "../context/ViewPreferencesContext";
import { MultiSelectTagPicker } from "../components/MultiSelectTagPicker";
import { DocumentViewerDialog } from "../components/DocumentViewerDialog";
import { DocumentGridCard } from "../components/documents/DocumentGridCard";
import { DocumentFolderTree, type FolderKey, folderKeyToString } from "../components/documents/DocumentFolderTree";
import { useDocumentAutoSave, type AutoSaveStatus } from "../hooks/useDocumentAutoSave";
import {
  getCategoryMeta,
  getSafeDocumentFallbackUrl,
  getStatusMeta,
  normalizeBackendStatus,
} from "../lib/documents";
import { toGatewayUrl } from "../services/api";

function formatFileSize(bytes: number, status?: DocumentStatus): string {
  if (!bytes || bytes <= 0) {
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

function serializeDocumentFields(fields: { name: string; notes: string; tags: string[] }): string {
  return JSON.stringify({
    name: fields.name,
    notes: fields.notes,
    tags: fields.tags,
  });
}

interface DocumentsViewPreferences extends Record<string, unknown> {
  viewMode: "list" | "grid";
  pinnedFolders: string[];
}

const DEFAULT_VIEW_PREFS: DocumentsViewPreferences = {
  viewMode: "list",
  pinnedFolders: [],
};

export function Documents() {
  const { deleteDocument: deleteDocFromCrm } = useDocumentsContext();
  const { contracts } = useContractsContext();
  const { user } = useAuth();
  const tenantId = user?.current_company_id;
  const { focusMode } = useFocusMode();
  const queryClient = useQueryClient();

  const [viewPrefs, setViewPrefs] = useViewPreferences<DocumentsViewPreferences>("documents", DEFAULT_VIEW_PREFS);

  const [activeFolder, setActiveFolder] = useState<FolderKey>({ kind: "all" });
  const [searchTerm, setSearchTerm] = useState("");
  const deferredSearch = useDeferredValue(searchTerm);

  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null);
  const [deletingDocumentId, setDeletingDocumentId] = useState<string | null>(null);
  const [auditDocId, setAuditDocId] = useState<string | null>(null);
  const [auditDocLabel, setAuditDocLabel] = useState("");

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
        break;
      case "all":
      default:
        break;
    }
    return params;
  }, [activeFolder, deferredSearch]);

  const documentsQuery = useQuery({
    queryKey: ["documents", tenantId ?? "no-tenant", "list", queryParams],
    queryFn: async () => {
      const res = await documentService.getAll(queryParams);
      const raw = (res?.data ?? []) as DocumentDTO[];
      return raw.map(mapDtoToDocument);
    },
    enabled: Boolean(tenantId),
    staleTime: 30_000,
  });

  const knownTagsQuery = useQuery({
    queryKey: ["documents", tenantId ?? "no-tenant", "known-tags"],
    queryFn: () => documentService.listKnownTags(),
    enabled: Boolean(tenantId),
    staleTime: 60_000,
  });

  const documents = documentsQuery.data ?? [];
  const knownTags = knownTagsQuery.data ?? [];
  const selectedDocumentFromList = useMemo(
    () => documents.find((doc) => doc.id === selectedDocumentId) ?? null,
    [documents, selectedDocumentId],
  );
  const selectedDocumentQuery = useQuery({
    queryKey: ["documents", tenantId ?? "no-tenant", "detail", selectedDocumentId],
    queryFn: async () => {
      if (!selectedDocumentId) return null;
      const response = await documentService.getById(selectedDocumentId);
      const dto = response?.data as DocumentDTO | undefined;
      return dto ? mapDtoToDocument(dto) : null;
    },
    enabled: Boolean(selectedDocumentId && tenantId),
    placeholderData: selectedDocumentFromList,
    staleTime: 0,
  });
  const showDocDetail = selectedDocumentQuery.data ?? selectedDocumentFromList;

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
      pending: documents.filter((d) => d.status === "pendente_assinatura" || d.status === "parcialmente_assinado").length,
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
    queryClient.invalidateQueries({ queryKey: ["documents", tenantId ?? "no-tenant"] });
  }, [queryClient, tenantId]);

  const handleDelete = useCallback(
    async (id: string) => {
      if (deletingDocumentId) return;
      setDeletingDocumentId(id);
      try {
        const applied = await deleteDocFromCrm(id);
        if (!applied) return;
        invalidateDocuments();
        if (selectedDocumentId === id) setSelectedDocumentId(null);
      } catch (err) {
        console.warn("Failed to delete document", err);
      } finally {
        setDeletingDocumentId((current) => (current === id ? null : current));
      }
    },
    [deleteDocFromCrm, deletingDocumentId, invalidateDocuments, selectedDocumentId],
  );

  const renderListItem = (doc: ContractDocument) => {
    const categoryMeta = getCategoryMeta(doc.category);
    const statusMeta = getStatusMeta(doc.status);
    return (
      <motion.div
        key={doc.id}
        layout
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        onClick={() => setSelectedDocumentId(doc.id)}
        className="bg-card rounded-xl border border-border shadow-sm hover:border-primary-300 transition-all p-4 flex items-center gap-4 group cursor-pointer"
      >
        <div
          className={clsx(
            "w-12 h-12 rounded-lg flex items-center justify-center border-2 shrink-0",
            doc.status === "assinado" ? "bg-status-ok-soft border-status-ok/20" : "bg-muted border-border",
          )}
        >
          <FileText className={clsx("w-6 h-6", doc.status === "assinado" ? "text-status-ok" : "text-muted-foreground")} />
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
              <span className={clsx("text-micro font-bold px-2 py-1 rounded-full border", categoryMeta.badgeClass)}>
                {categoryMeta.label}
              </span>
              <span className={clsx("text-micro font-bold px-2 py-1 rounded-full border", statusMeta.badgeClass)}>
                {statusMeta.label}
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
              {(doc.tags ?? []).length > 3 && <span className="text-caption">+{(doc.tags ?? []).length - 3}</span>}
            </div>
            <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setSelectedDocumentId(doc.id)}
                className="size-8 bg-muted text-muted-foreground hover:text-primary-600 hover:bg-primary-50"
                title="Visualizar"
              >
                <Eye className="w-4 h-4" />
              </Button>
              {doc.fileUrl && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={async () => {
                    try {
                      await documentService.download(doc.id);
                    } catch (err) {
                      console.warn("download failed", err);
                      toast.error("Não foi possível baixar este documento.");
                    }
                  }}
                  className="size-8 bg-muted text-muted-foreground hover:text-primary-600 hover:bg-primary-50"
                  title="Baixar"
                >
                  <Download className="w-4 h-4" />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                onClick={(event) => {
                  event.stopPropagation();
                  void handleDelete(doc.id);
                }}
                disabled={deletingDocumentId !== null}
                className="size-8 bg-muted text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft"
                title="Excluir"
              >
                {deletingDocumentId === doc.id ? (
                  <Clock className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
              </Button>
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
          onClose={() => setSelectedDocumentId(null)}
          onSaved={invalidateDocuments}
          onDelete={() => handleDelete(showDocDetail.id)}
          deletePending={deletingDocumentId === showDocDetail.id}
          onAudit={() => {
            setAuditDocId(showDocDetail.id);
            setAuditDocLabel(showDocDetail.name);
          }}
          contractRef={getContractInfo(showDocDetail.contractId)}
        />
      )}

      <div className="h-full flex flex-col overflow-hidden">
        <div className="max-w-7xl w-full mx-auto p-6 lg:p-8 space-y-6 flex-1 overflow-y-auto">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">Central de Documentos</h1>
              <p className="text-sm text-muted-foreground mt-1">
                Repositório unificado de contratos, propostas e due diligence
              </p>
            </div>
            <div className="flex items-center gap-2">
              <ViewModeToggle value={viewPrefs.viewMode} onChange={(mode) => setViewPrefs({ viewMode: mode })} />
            </div>
          </div>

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
                <EmptyState icon={FolderOpen} message="Nenhum documento encontrado" className="border-dashed" />
              ) : viewPrefs.viewMode === "grid" ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {visibleDocuments.map((doc) => (
                    <DocumentGridCard
                      key={doc.id}
                      doc={doc}
                      reference={getContractInfo(doc.contractId)}
                      onClick={() => setSelectedDocumentId(doc.id)}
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
  deletePending,
  onAudit,
  contractRef,
}: {
  doc: ContractDocument;
  knownTags: string[];
  onClose: () => void;
  onSaved: () => void;
  onDelete: () => void;
  deletePending: boolean;
  onAudit: () => void;
  contractRef: string;
}) {
  const [name, setName] = useState(doc.name);
  const [notes, setNotes] = useState(doc.notes ?? "");
  const [tags, setTags] = useState<string[]>(doc.tags ?? []);
  const [presignedUrl, setPresignedUrl] = useState<string | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const fallbackUrl = getSafeDocumentFallbackUrl(doc.fileUrl);
  const acceptedServerRef = useRef({
    docId: doc.id,
    snapshot: serializeDocumentFields({
      name: doc.name,
      notes: doc.notes ?? "",
      tags: doc.tags ?? [],
    }),
  });

  useEffect(() => {
    let cancelled = false;
    setPresignedUrl(null);
    if (doc.status === "rascunho" && !doc.fileUrl) return;
    (async () => {
      try {
        const url = await documentService.getPresignedDownloadUrl(doc.id);
        const safeUrl = getSafeDocumentFallbackUrl(toGatewayUrl(url));
        if (!cancelled) setPresignedUrl(safeUrl || fallbackUrl);
      } catch {
        if (!cancelled) setPresignedUrl(fallbackUrl);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.fileUrl, doc.status, fallbackUrl]);

  const previewUrl = presignedUrl ?? fallbackUrl ?? "";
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

  const navigate = useNavigate();

  const { status, savedAt, error } = useDocumentAutoSave({
    docId: doc.id,
    baseline,
    draft,
    onSaved,
  });

  const serverSnapshot = serializeDocumentFields(baseline);
  const localSnapshot = serializeDocumentFields({
    name: draft.name ?? doc.name,
    notes: draft.notes ?? "",
    tags: draft.tags ?? [],
  });
  useEffect(() => {
    const documentChanged = acceptedServerRef.current.docId !== doc.id;
    const localMatchesAcceptedServer = localSnapshot === acceptedServerRef.current.snapshot;
    const serverAcknowledgedLocalDraft = serverSnapshot === localSnapshot;

    if (documentChanged || localMatchesAcceptedServer || serverAcknowledgedLocalDraft) {
      setName(doc.name);
      setNotes(doc.notes ?? "");
      setTags(doc.tags ?? []);
      if (documentChanged) setViewerOpen(false);
      acceptedServerRef.current = { docId: doc.id, snapshot: serverSnapshot };
    }
  }, [doc.id, doc.name, doc.notes, doc.tags, localSnapshot, serverSnapshot]);

  const categoryMeta = getCategoryMeta(doc.category);
  const statusMeta = getStatusMeta(doc.status);
  const StatusIcon = statusMeta.icon;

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
            <span className={clsx("inline-flex items-center gap-1 py-1 px-2.5 rounded-full text-caption font-bold border", categoryMeta.badgeClass)}>
              {categoryMeta.label}
            </span>
            <span className={clsx("inline-flex items-center gap-1 py-1 px-2.5 rounded-full text-caption font-bold border", statusMeta.badgeClass)}>
              <StatusIcon className="w-3 h-3" />
              {statusMeta.label}
            </span>
          </div>
        </div>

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
            <p className="text-sm font-bold text-foreground">{canPreview ? "Visualizar arquivo" : "Arquivo ainda não disponível"}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {doc.fileType || "—"} · {formatFileSize(doc.fileSize, doc.status)}
            </p>
          </div>
        </button>

        <div className="grid grid-cols-2 gap-4 bg-muted p-4 rounded-xl">
          <Field label="Formato" value={doc.fileType || "—"} />
          <Field label="Tamanho" value={formatFileSize(doc.fileSize, doc.status)} />
          <Field label="Upload em" value={formatUploadDate(doc.uploadDate)} />
          <Field label="Enviado por" value={doc.uploadedBy || "—"} />
        </div>

        <div>
          <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Tags</p>
          <MultiSelectTagPicker value={tags} options={knownTags} allowCreate onChange={setTags} placeholder="Adicione tags para organizar o documento" />
        </div>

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
        <Button variant="outline" onClick={onAudit}>
          <History className="w-4 h-4" /> Histórico
        </Button>
        {doc.contractId && (
          <Button variant="outline" onClick={() => navigate(`/contratos/${doc.contractId}`)}>
            <FileCheck className="w-4 h-4" /> Ver contrato
          </Button>
        )}
        <Button
          variant="outline"
          onClick={async () => {
            try {
              await documentService.download(doc.id);
            } catch (err) {
              console.warn("download failed", err);
              toast.error("Não foi possível baixar este documento.");
            }
          }}
          disabled={!doc.fileUrl}
        >
          <Download className="w-4 h-4" /> Download
        </Button>
        <Button
          variant="outline"
          size="icon"
          onClick={onDelete}
          disabled={deletePending}
          className="ml-auto border-status-critical/30 text-status-critical hover:bg-status-critical-soft hover:text-status-critical"
        >
          {deletePending ? <Clock className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
        </Button>
      </div>

      <DocumentViewerDialog open={viewerOpen} onOpenChange={setViewerOpen} url={previewUrl} title={doc.name} contentType={doc.fileType} />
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
    status: normalizeBackendStatus(d.status),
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
    tenantId: d.tenant_id,
    entityId: d.entity_id,
    entityType: d.entity_type,
    storageKey: d.storage_key,
    fileHash: d.file_hash,
    source: d.source,
    version: d.version,
    parentId: d.parent_id,
    persistenceStatus: d.persistence_status,
    lastPersistError: d.last_persist_error,
    persistAttemptedAt: d.persist_attempted_at,
  };
}
