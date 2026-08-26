import { useEffect, useRef, useState } from "react";
import { Briefcase, CheckCircle, CheckCircle2, Clock, FileText, Paperclip, Loader2, ShieldCheck, Trash2, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { flags } from "../../../../shared/config/flags";
import { PartyDueDiligenceCard } from "../../../../shared/components/PartyDueDiligenceCard";
import { DocumentViewerDialog } from "../../../../shared/components/DocumentViewerDialog";
import { useDealsContext } from "../../../../shared/context/DealsContext";
import { useRequestScopeGuard } from "../../../../shared/hooks/useRequestScopeGuard";
import { notifyApiError } from "../../../../shared/services/errorToast";
import { documentService, type DocumentDTO } from "../../../../shared/services/document.service";
import { getCategoryMeta, getStatusMeta, normalizeBackendStatus } from "../../../../shared/lib/documents";
import type { DealDTO } from "../../../../shared/services/deal.service";
import { Button } from "../../../../shared/ui/button";
import { StatusDot, StatusPill, type StatusTone } from "./PanelPrimitives";

export function AnalysisTab({ dealDetails }: { dealDetails: DealDTO | null }) {
  const { updateDueDiligence, updatePartyDueDiligence } = useDealsContext();
  const dd = dealDetails?.due_diligence;
  const parties = dealDetails?.parties ?? [];
  const [editing, setEditing] = useState(false);
  const [scoreSerasa, setScoreSerasa] = useState(dd?.score_serasa != null ? String(dd.score_serasa) : "");
  const [cndStatus, setCndStatus] = useState(dd?.cnd_status ?? "");
  const [legalOpinion, setLegalOpinion] = useState(dd?.legal_opinion ?? "");
  const [status, setStatus] = useState((dd?.status ?? "PENDING").toUpperCase());
  const [saving, setSaving] = useState(false);
  const saveRequestPending = useRef(false);
  const beginScopedRequest = useRequestScopeGuard(dealDetails?.id ?? "");

  useEffect(() => {
    saveRequestPending.current = false;
    setSaving(false);
    setEditing(false);
  }, [dealDetails?.id]);

  useEffect(() => {
    if (editing || saving) return;
    setScoreSerasa(dd?.score_serasa != null ? String(dd.score_serasa) : "");
    setCndStatus(dd?.cnd_status ?? "");
    setLegalOpinion(dd?.legal_opinion ?? "");
    setStatus((dd?.status ?? "PENDING").toUpperCase());
  }, [dd?.cnd_status, dd?.legal_opinion, dd?.score_serasa, dd?.status, editing, saving]);

  const handleSaveAggregate = async () => {
    if (!dealDetails || saveRequestPending.current) return;
    const isCurrent = beginScopedRequest();
    saveRequestPending.current = true;
    setSaving(true);
    try {
      const n = scoreSerasa.trim() ? Number(scoreSerasa.trim()) : undefined;
      await updateDueDiligence(dealDetails.id, {
        score_serasa: Number.isFinite(n as any) ? (n as number) : undefined,
        cnd_status: cndStatus.trim() || undefined,
        legal_opinion: legalOpinion.trim() || undefined,
        status,
      });
      if (!isCurrent()) return;
      toast.success("Análise atualizada!");
      setEditing(false);
    } catch (error) {
      if (!isCurrent()) return;
      notifyApiError(error, { context: "Atualizar análise" });
    } finally {
      if (isCurrent()) {
        saveRequestPending.current = false;
        setSaving(false);
      }
    }
  };

  if (dealDetails && flags.multiPartyUI && parties.length > 0) {
    const relevant = parties.filter((p) => p.role !== "witness");
    const roleOptionLabel: Record<string, string> = {
      tenant: "Inquilino",
      buyer: "Comprador",
      owner: "Proprietário",
      guarantor: "Fiador/Avalista",
      witness: "Testemunha",
      spouse: "Cônjuge",
      attorney: "Procurador",
      legal_representative: "Representante legal",
      guardian: "Tutor",
      curator: "Curador",
    };
    const order = (dealDetails.type === "SALE"
      ? (["buyer", "owner", "guarantor", "spouse", "attorney", "legal_representative", "guardian", "curator"] as const)
      : (["tenant", "owner", "guarantor", "spouse", "attorney", "legal_representative", "guardian", "curator"] as const)) as unknown as string[];
    const byRole: Record<string, typeof relevant> = {};
    for (const p of relevant) byRole[p.role] = [...(byRole[p.role] ?? []), p];
    const aggregateStatus = (dd?.status ?? "PENDING").toUpperCase();
    const aggregateTone: StatusTone =
      aggregateStatus === "APPROVED" ? "ok"
      : aggregateStatus === "REJECTED" ? "critical"
      : aggregateStatus === "PENDING" ? "pending"
      : "neutral";
    const aggregateLabel: Record<string, string> = {
      APPROVED: "Aprovado",
      REJECTED: "Reprovado",
      PENDING: "Pendente",
    };

    return (
      <div className="space-y-4">
        <section className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
          <header className="px-5 py-3 border-b border-border flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
              <h3 className="text-label font-bold text-foreground uppercase tracking-wide">Due Diligence agregada</h3>
            </div>
            <StatusPill tone={aggregateTone}>
              {aggregateLabel[aggregateStatus] ?? aggregateStatus}
            </StatusPill>
          </header>
          <p className="px-5 py-3 text-caption text-muted-foreground">Status derivado das análises individuais por parte.</p>
        </section>

        <AnalysisAttachments dealId={dealDetails.id} />

        <div className="space-y-3">
          {order.map((role) => {
            const items = byRole[role] ?? [];
            if (items.length === 0) return null;
            return (
              <section key={role} className="space-y-2">
                <header className="flex items-center gap-2.5 px-1">
                  <StatusDot tone="neutral" />
                  <h4 className="text-label font-bold text-foreground uppercase tracking-wide">{roleOptionLabel[role] ?? role}</h4>
                  <span className="text-caption text-muted-foreground tabular-nums">{items.length}</span>
                </header>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {items.map((p) => (
                    <PartyDueDiligenceCard
                      key={p.id}
                      dealId={dealDetails.id}
                      party={p}
                      onUpdatePartyDueDiligence={updatePartyDueDiligence}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
          <header className="px-5 py-3 border-b border-border flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <UserCheck className="w-4 h-4 text-primary" aria-hidden="true" />
              <h3 className="text-label font-bold text-foreground uppercase tracking-wide">Consulta CPF/CNPJ</h3>
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 -my-1 -mr-2 text-primary hover:bg-primary/10"
              onClick={() => setEditing((v) => !v)}
              disabled={saving}
            >
              {editing ? "Fechar" : "Editar"}
            </Button>
          </header>

          <div className="p-5">
          {dd?.score_serasa ? (
            <div className="p-4 bg-status-ok-soft border border-status-ok/20 rounded-xl">
              <div className="flex items-center gap-2 mb-1">
                <CheckCircle2 className="w-5 h-5 text-status-ok" />
                <span className="font-bold text-status-ok">Nada Consta (Serasa / SPC)</span>
              </div>
              <p className="text-caption text-status-ok">Score: {dd.score_serasa} (Excelente). Sem restrições financeiras.</p>
            </div>
          ) : (
            <div className="p-4 bg-muted border border-border rounded-xl text-center">
              <p className="text-sm text-muted-foreground">Nenhuma análise realizada.</p>
            </div>
          )}

          {editing && dealDetails && (
            <div className="space-y-3 mt-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-muted-foreground">Status</div>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="PENDING">Pendente</option>
                    <option value="APPROVED">Aprovado</option>
                    <option value="REJECTED">Reprovado</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-muted-foreground">Score Serasa</div>
                  <input
                    value={scoreSerasa}
                    onChange={(e) => setScoreSerasa(e.target.value)}
                    placeholder="Ex: 750"
                    className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-xs font-semibold text-muted-foreground">CND</div>
                <input
                  value={cndStatus}
                  onChange={(e) => setCndStatus(e.target.value)}
                  placeholder="Ex: OK / PENDENTE"
                  className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-semibold text-muted-foreground">Parecer jurídico</div>
                <textarea
                  value={legalOpinion}
                  onChange={(e) => setLegalOpinion(e.target.value)}
                  rows={3}
                  placeholder="Descreva o parecer..."
                  className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditing(false)}
                  disabled={saving}
                  className="text-xs font-bold"
                >
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  className="text-xs font-bold"
                  onClick={handleSaveAggregate}
                  loading={saving}
                  loadingText="Salvando…"
                >
                  Salvar
                </Button>
              </div>
            </div>
          )}
          </div>
        </section>

        <section className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
          <header className="px-5 py-3 border-b border-border flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Briefcase className="w-4 h-4 text-primary" aria-hidden="true" />
              <h3 className="text-label font-bold text-foreground uppercase tracking-wide">Certidões (Despachante)</h3>
            </div>
            <StatusPill tone={dd?.cnd_status === "OK" ? "ok" : "warning"}>
              {dd?.cnd_status === "OK" ? "Concluído" : "Pendente"}
            </StatusPill>
          </header>
          <div className="p-5">
            <div className="flex items-center justify-between text-sm py-1">
              <span className="text-muted-foreground">CND Federal</span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <StatusDot tone={dd?.cnd_status === "OK" ? "ok" : "neutral"} />
                {dd?.cnd_status === "OK" ? (
                  <>
                    <CheckCircle className="w-3 h-3 text-status-ok" /> <span className="text-status-ok">Emitida</span>
                  </>
                ) : (
                  <>
                    <Clock className="w-3 h-3 text-muted-foreground" /> <span className="text-muted-foreground">Aguardando</span>
                  </>
                )}
              </span>
            </div>
          </div>
        </section>
      </div>

      <section className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <header className="px-5 py-3 border-b border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
            <h3 className="text-label font-bold text-foreground uppercase tracking-wide">Parecer Jurídico</h3>
          </div>
          <StatusPill tone={dd?.status === "APPROVED" ? "ok" : "pending"}>
            {dd?.status === "APPROVED" ? "Viável" : "Pendente"}
          </StatusPill>
        </header>
        <p className="px-5 py-4 text-sm text-foreground/80 leading-relaxed">{dd?.legal_opinion || "Aguardando análise jurídica..."}</p>
      </section>
    </div>
  );
}

/**
 * AnalysisAttachments — comprovantes que validam a Due Diligence agregada.
 * O operador anexa o relatório que embasa a análise (Serasa/SPC, certidão
 * CND, parecer jurídico etc.) na Central de Documentos com entity_type
 * "analysis", vinculado ao negócio — evidência auditável do dia a dia.
 */
function AnalysisAttachments({ dealId }: { dealId: string }) {
  const [docs, setDocs] = useState<DocumentDTO[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [viewer, setViewer] = useState<{ url: string; title?: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const load = async () => {
    if (!dealId) return;
    setLoading(true);
    try {
      const res = await documentService.getByEntity(dealId, "analysis");
      setDocs(res?.data ?? []);
    } catch {
      setDocs([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealId]);

  const handleFile = async (file: File) => {
    setUploading(true);
    try {
      await documentService.upload(file, {
        name: file.name,
        category: "comprovante",
        entity_id: dealId,
        entity_type: "analysis",
        source: "toca-deal",
        notes: "Comprovante da análise de Due Diligence",
      });
      toast.success("Comprovante anexado à análise.");
      await load();
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível anexar o comprovante.");
    } finally {
      setUploading(false);
    }
  };

  const openDoc = async (doc: DocumentDTO) => {
    try {
      const url = await documentService.getPresignedDownloadUrl(doc.id);
      if (!url) {
        toast.error("Arquivo ainda não disponível.");
        return;
      }
      setViewer({ url, title: doc.name });
    } catch {
      toast.error("Não foi possível abrir o comprovante.");
    }
  };

  const removeDoc = async (doc: DocumentDTO) => {
    try {
      await documentService.delete(doc.id);
      toast.success("Comprovante removido.");
      await load();
    } catch {
      toast.error("Não foi possível remover o comprovante.");
    }
  };

  const list = docs ?? [];

  return (
    <section className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
      <header className="px-5 py-3 border-b border-border flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Paperclip className="w-4 h-4 text-primary" aria-hidden="true" />
          <h3 className="text-label font-bold text-foreground uppercase tracking-wide">Comprovantes da análise</h3>
          <span className="text-caption text-muted-foreground tabular-nums">{list.length}</span>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void handleFile(file);
          }}
        />
        <Button
          size="sm"
          variant="outline"
          className="h-8 -my-1 -mr-2 gap-1 text-primary hover:bg-primary/10"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
        >
          {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Paperclip className="w-3.5 h-3.5" />}
          Anexar comprovante
        </Button>
      </header>
      <p className="px-5 py-3 text-caption text-muted-foreground">
        Relatórios que embasam e validam a análise (Serasa/SPC, certidões CND, parecer jurídico assinado etc.).
      </p>
      <div className="px-5 pb-4">
        {loading && <p className="text-xs text-muted-foreground">Carregando…</p>}
        {!loading && list.length === 0 && (
          <p className="text-xs text-muted-foreground italic">
            Nenhum comprovante anexado. Clique em "Anexar comprovante" para registrar a evidência da análise.
          </p>
        )}
        {!loading && list.length > 0 && (
          <ul className="space-y-2">
            {list.map((d) => {
              const cat = getCategoryMeta(d.category);
              const status = getStatusMeta(normalizeBackendStatus(d.status));
              return (
                <li key={d.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-3 py-2.5">
                  <div className="min-w-0 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-foreground truncate">{d.name}</div>
                      <div className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5 flex-wrap">
                        <span className={`inline-flex items-center gap-1 py-0.5 px-1.5 rounded-full border text-micro font-bold ${cat.badgeClass}`}>
                          {cat.label}
                        </span>
                        <span className={`inline-flex items-center gap-1 py-0.5 px-1.5 rounded-full border text-micro font-bold ${status.badgeClass}`}>
                          {status.label}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button type="button" variant="link" size="sm" onClick={() => void openDoc(d)} className="h-auto p-0 text-xs font-bold text-primary-600 hover:text-primary-700">
                      Abrir
                    </Button>
                    <Button type="button" variant="ghost" size="icon" onClick={() => void removeDoc(d)} className="size-8 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft" title="Remover comprovante">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {viewer && (
        <DocumentViewerDialog
          open={!!viewer}
          onOpenChange={(o) => !o && setViewer(null)}
          url={viewer.url}
          title={viewer.title}
        />
      )}
    </section>
  );
}
