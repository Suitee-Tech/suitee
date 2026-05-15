import { useState } from "react";
import { CheckCircle, ChevronsUpDown, Clock, Plus, Send, Trash2, UploadCloud, XCircle } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { ExpandableSidePanel } from "../ExpandableSidePanel";
import { PartyChecklistSection } from "../PartyChecklistSection";
import { ConfirmDialog } from "../ConfirmDialog";
import { DocumentViewerDialog } from "../DocumentViewerDialog";
import { SignedDocumentsSection } from "../signature/SignedDocumentsSection";
import { useCRM } from "../../context/CRMContext";
import { DocumentChecklistItem, ChecklistTemplateId, ChecklistItemCategory, DEFAULT_CHECKLIST_TEMPLATES, CHECKLIST_CATEGORY_LABELS } from "../../data";
import { flags } from "../../config/flags";
import type { Contract } from "../../types";
import type { DealDTO } from "../../services/deal.service";
import { toGatewayUrl, getAccessToken, withGatewayToken } from "../../services/api";

export function DocumentationTab({ dealDetails, latestContract }: { dealDetails: DealDTO | null; latestContract?: Contract | null }) {
  const { dealChecklists, initDealChecklist, addChecklistItem, removeChecklistItem, updateChecklistItemStatus, solicitChecklistItem, solicitAllPending } = useCRM();
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemCategory, setNewItemCategory] = useState<ChecklistItemCategory>("pessoal");
  const [newItemRequired, setNewItemRequired] = useState(true);
  const [selectedPartyId, setSelectedPartyId] = useState<string>("");
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [viewer, setViewer] = useState<{ url: string; title?: string } | null>(null);
  const [openPicker, setOpenPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerSelected, setPickerSelected] = useState<Record<string, boolean>>({});
  const [selectedTemplateByParty, setSelectedTemplateByParty] = useState<Record<string, ChecklistTemplateId | "">>({});
  const [selectedTemplateGeneral, setSelectedTemplateGeneral] = useState<ChecklistTemplateId | "">("");
  const [confirmAction, setConfirmAction] = useState<
    | null
    | { kind: "replace"; partyId: string | null; templateId: ChecklistTemplateId }
    | { kind: "clear"; partyId: string | null }
  >(null);

  const dealId = dealDetails?.id || "";
  const parties = dealDetails?.parties ?? [];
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
  const partyNameById = parties.reduce<Record<string, string>>((acc, p) => {
    acc[p.id] = p.name || p.email || p.lead_id || p.id;
    return acc;
  }, {});
  const partyRoleById = parties.reduce<Record<string, string>>((acc, p) => {
    acc[p.id] = p.role;
    return acc;
  }, {});
  const checklist = dealChecklists[dealId] || [];
  const approvedCount = checklist.filter((i) => i.status === "approved").length;
  const isMultiParty = flags.multiPartyUI && parties.length > 0;

  const handleAddItem = () => {
    if (!newItemName.trim() || !dealId) return;
    addChecklistItem(dealId, { name: newItemName.trim(), category: newItemCategory, required: newItemRequired, partyId: selectedPartyId || undefined });
    setNewItemName("");
    setNewItemCategory("pessoal");
    setNewItemRequired(true);
    setIsAddingItem(false);
  };

  const handleReject = (itemId: string) => {
    if (!rejectReason.trim()) {
      toast.error("Informe o motivo da rejeição.");
      return;
    }
    updateChecklistItemStatus(dealId, itemId, "rejected", rejectReason.trim());
    setRejectingId(null);
    setRejectReason("");
    toast.success("Documento rejeitado.");
  };

  const applyTemplate = async (templateId: ChecklistTemplateId, partyId: string | null, mode: "append" | "replace") => {
    if (!dealId) return;
    const template = DEFAULT_CHECKLIST_TEMPLATES.find((t) => t.id === templateId);
    if (!template) {
      toast.error("Modelo de checklist não encontrado.");
      return;
    }

    const normalize = (s: string) => s.trim().toLowerCase();
    const partyKey = partyId ?? "";
    const current = checklist.filter((i) => (partyKey ? i.partyId === partyKey : !i.partyId));

    if (mode === "replace") {
      for (const item of current) {
        await removeChecklistItem(dealId, item.id);
      }
    }

    const existingNames = new Set(
      checklist
        .filter((i) => (partyKey ? i.partyId === partyKey : !i.partyId))
        .map((i) => normalize(i.name)),
    );

    let added = 0;
    for (const item of template.items) {
      const key = normalize(item.name);
      if (existingNames.has(key) && mode === "append") continue;
      await addChecklistItem(dealId, {
        name: item.name,
        category: item.category,
        required: item.required,
        description: item.description,
        partyId: partyKey || undefined,
      } as any);
      existingNames.add(key);
      added++;
    }

    toast.success(
      mode === "replace"
        ? `Checklist "${template.label}" aplicado (${added} itens).`
        : `Checklist "${template.label}" complementado (${added} itens).`,
    );
  };

  const applyPickerSelection = async () => {
    if (!dealId) return;
    const partyKey = selectedPartyId || "";
    const normalize = (s: string) => s.trim().toLowerCase();
    const existing = new Set(
      checklist
        .filter((i) => (partyKey ? i.partyId === partyKey : !i.partyId))
        .map((i) => normalize(i.name)),
    );

    const selectedKeys = Object.entries(pickerSelected)
      .filter(([, v]) => v)
      .map(([k]) => k);
    let added = 0;
    for (const key of selectedKeys) {
      const [tplId, name] = key.split("::");
      const tpl = DEFAULT_CHECKLIST_TEMPLATES.find((t) => t.id === (tplId as any));
      const item = tpl?.items.find((i) => i.name === name);
      if (!item) continue;
      if (existing.has(normalize(item.name))) continue;
      await addChecklistItem(dealId, {
        name: item.name,
        category: item.category,
        required: item.required,
        description: item.description,
        partyId: partyKey || undefined,
      } as any);
      existing.add(normalize(item.name));
      added++;
    }
    toast.success(`${added} documento(s) adicionado(s) ao checklist.`);
    setPickerSelected({});
    setPickerQuery("");
    setOpenPicker(false);
  };

  const clearPartyChecklist = async (partyId: string | null) => {
    if (!dealId) return;
    const partyKey = partyId ?? "";
    const current = checklist.filter((i) => (partyKey ? i.partyId === partyKey : !i.partyId));
    for (const item of current) {
      await removeChecklistItem(dealId, item.id);
    }
    toast.success("Checklist removido.");
  };

  const renderChecklistItem = (item: DocumentChecklistItem, keyPrefix: string) => (
    <div key={`${keyPrefix}${item.id}`} className="flex items-center justify-between p-3 border border-border rounded-xl hover:bg-muted transition-colors group">
      <div className="flex items-center gap-3">
        {item.status === "approved" && <CheckCircle className="w-5 h-5 text-status-ok flex-shrink-0" />}
        {item.status === "pending" && <Clock className="w-5 h-5 text-status-warning flex-shrink-0" />}
        {item.status === "rejected" && <XCircle className="w-5 h-5 text-status-critical flex-shrink-0" />}
        {item.status === "uploaded" && <UploadCloud className="w-5 h-5 text-status-info flex-shrink-0" />}
        <div>
          <p className={clsx("text-sm font-bold", item.status === "rejected" ? "text-status-critical" : "text-foreground")}>{item.name}</p>
          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
            <span className="text-micro bg-muted text-muted-foreground px-1.5 py-0.5 rounded font-medium">{CHECKLIST_CATEGORY_LABELS[item.category]}</span>
            {item.required && <span className="text-micro bg-status-warning-soft text-status-warning px-1.5 py-0.5 rounded font-bold border border-status-warning/20">Obrigatório</span>}
            {flags.multiPartyUI && item.partyId && (
              <span className="text-micro bg-primary/10 text-primary px-1.5 py-0.5 rounded font-bold border border-primary/20">
                {(partyRoleById[item.partyId] ? `${roleOptionLabel[partyRoleById[item.partyId]] ?? partyRoleById[item.partyId]} — ` : "") + (partyNameById[item.partyId] ?? item.partyId)}
              </span>
            )}
            {item.ocrValidated && <span className="text-micro bg-primary/10 text-primary px-1.5 py-0.5 rounded font-bold border border-primary/20">OCR</span>}
            {item.solicited && <span className="text-micro text-primary font-medium">Solicitado {item.solicitedAt ? new Date(item.solicitedAt).toLocaleDateString("pt-BR") : ""}</span>}
            {item.rejectionReason && <span className="text-micro text-status-critical font-medium">{item.rejectionReason}</span>}
            {item.status === "uploaded" && <span className="text-micro text-status-info font-medium">Enviado pelo cliente</span>}
            {item.fileUrl && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  const fileUrl = item.fileUrl || (dealId && item.id ? `/api/v1/deals/${dealId}/checklist/${item.id}/download` : "");
                  if (!fileUrl) return;
                  setViewer({
                    url: withGatewayToken(toGatewayUrl(fileUrl), getAccessToken()),
                    title: item.name,
                  });
                }}
                className="text-micro font-bold text-status-ok underline hover:text-status-ok ml-1"
              >
                Ver Arquivo
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1">
        {(item.status === "uploaded" || item.status === "pending") && (
          <button
            onClick={() => updateChecklistItemStatus(dealId, item.id, "approved")}
            className="p-1.5 text-muted-foreground hover:text-status-ok hover:bg-status-ok-soft rounded transition-colors opacity-0 group-hover:opacity-100"
            title="Aprovar"
          >
            <CheckCircle className="w-4 h-4" />
          </button>
        )}
        {(item.status === "uploaded" || item.status === "pending") && (
          <button
            onClick={() => {
              setRejectingId(item.id);
              setRejectReason("");
            }}
            className="p-1.5 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft rounded transition-colors opacity-0 group-hover:opacity-100"
            title="Rejeitar"
          >
            <XCircle className="w-4 h-4" />
          </button>
        )}
        {(item.status === "pending" || item.status === "rejected") && (
          <button
            onClick={() => solicitChecklistItem(dealId, item.id, item.partyId || undefined)}
            className="p-1.5 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded transition-colors opacity-0 group-hover:opacity-100"
            title="Solicitar ao cliente"
          >
            <Send className="w-4 h-4" />
          </button>
        )}
        <button
          onClick={() => removeChecklistItem(dealId, item.id)}
          className="p-1.5 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft rounded transition-colors opacity-0 group-hover:opacity-100"
          title="Remover"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <SignedDocumentsSection contract={latestContract ?? null} />

      {/* Checklist de Documentos */}
      <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
        {!isMultiParty && checklist.length === 0 ? (
          /* Template selector when empty */
          <div className="text-center py-8">
            <UploadCloud className="w-10 h-10 mx-auto mb-3 text-muted-foreground/60" />
            <h3 className="font-bold text-foreground mb-1">Checklist de Documentos</h3>
            <p className="text-sm text-muted-foreground mb-5">Selecione um modelo para iniciar o checklist deste negócio.</p>
            <div className="max-w-sm mx-auto space-y-2">
              {DEFAULT_CHECKLIST_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  onClick={() => dealId && initDealChecklist(dealId, tpl.id)}
                  className="w-full text-left px-4 py-3 bg-muted border border-border rounded-xl hover:bg-primary/10 hover:border-primary/30 transition-colors group"
                >
                  <span className="text-sm font-bold text-foreground group-hover:text-primary">{tpl.label}</span>
                  <span className="text-xs text-muted-foreground ml-2">({tpl.items.length} docs)</span>
                </button>
              ))}
            </div>
            <button onClick={() => setIsAddingItem(true)} className="mt-4 text-sm text-primary font-medium hover:text-primary">
              ou crie um checklist personalizado
            </button>
          </div>
        ) : (
          <>
            {isMultiParty && (
              <div className="mb-4 p-4 bg-muted rounded-xl border border-border">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-foreground">Pacotes de documentos por parte</h4>
                    <p className="text-xs text-muted-foreground">
                      Aplique um modelo para cada parte. Você pode complementar, substituir ou limpar se precisar corrigir.
                    </p>
                  </div>
                </div>

                <div className="mt-3 space-y-2">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-center p-3 bg-card rounded-xl border border-border">
                    <div className="lg:col-span-3">
                      <div className="text-xs font-bold text-foreground">Geral</div>
                      <div className="text-caption text-muted-foreground">Itens que não pertencem a uma parte específica.</div>
                    </div>
                    <div className="lg:col-span-5">
                      <select
                        value={selectedTemplateGeneral}
                        onChange={(e) => setSelectedTemplateGeneral(e.target.value as any)}
                        className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      >
                        <option value="">Selecione um modelo…</option>
                        {DEFAULT_CHECKLIST_TEMPLATES.map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>
                            {tpl.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="lg:col-span-4 flex flex-wrap gap-2 justify-end">
                      <button
                        type="button"
                        disabled={!selectedTemplateGeneral}
                        onClick={() => applyTemplate(selectedTemplateGeneral as any, null, "append")}
                        className="px-3 py-2 text-xs font-bold text-primary bg-primary/10 border border-primary/20 rounded-lg hover:bg-primary/15 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        Aplicar
                      </button>
                      <button
                        type="button"
                        disabled={!selectedTemplateGeneral}
                        onClick={() => setConfirmAction({ kind: "replace", partyId: null, templateId: selectedTemplateGeneral as any })}
                        className="px-3 py-2 text-xs font-bold text-status-warning bg-status-warning-soft border border-status-warning/20 rounded-lg hover:bg-status-warning-soft disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        Substituir
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ kind: "clear", partyId: null })}
                        className="px-3 py-2 text-xs font-bold text-status-critical bg-status-critical-soft border border-status-critical/20 rounded-lg hover:bg-status-critical-soft"
                      >
                        Limpar
                      </button>
                    </div>
                  </div>

                  {parties.map((p) => {
                    const value = selectedTemplateByParty[p.id] ?? "";
                    return (
                      <div key={p.id} className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-center p-3 bg-card rounded-xl border border-border">
                        <div className="lg:col-span-3 min-w-0">
                          <div className="text-xs font-bold text-foreground truncate">
                            {roleOptionLabel[p.role] ?? p.role} — {partyNameById[p.id] ?? p.id}
                          </div>
                          <div className="text-caption text-muted-foreground truncate">{p.email}</div>
                        </div>
                        <div className="lg:col-span-5">
                          <select
                            value={value}
                            onChange={(e) =>
                              setSelectedTemplateByParty((prev) => ({
                                ...prev,
                                [p.id]: e.target.value as any,
                              }))
                            }
                            className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                          >
                            <option value="">Selecione um modelo…</option>
                            {DEFAULT_CHECKLIST_TEMPLATES.map((tpl) => (
                              <option key={tpl.id} value={tpl.id}>
                                {tpl.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="lg:col-span-4 flex flex-wrap gap-2 justify-end">
                          <button
                            type="button"
                            disabled={!value}
                            onClick={() => applyTemplate(value as any, p.id, "append")}
                            className="px-3 py-2 text-xs font-bold text-primary bg-primary/10 border border-primary/20 rounded-lg hover:bg-primary/15 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            Aplicar
                          </button>
                          <button
                            type="button"
                            disabled={!value}
                            onClick={() => setConfirmAction({ kind: "replace", partyId: p.id, templateId: value as any })}
                            className="px-3 py-2 text-xs font-bold text-status-warning bg-status-warning-soft border border-status-warning/20 rounded-lg hover:bg-status-warning-soft disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            Substituir
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmAction({ kind: "clear", partyId: p.id })}
                            className="px-3 py-2 text-xs font-bold text-status-critical bg-status-critical-soft border border-status-critical/20 rounded-lg hover:bg-status-critical-soft"
                          >
                            Limpar
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Header */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between mb-4">
              <div className="min-w-0">
                <h3 className="font-bold text-foreground">Checklist de Documentos</h3>
                <p className="text-xs text-muted-foreground">Gerencie os documentos exigidos para este negócio.</p>
              </div>
              <div className="flex flex-col gap-2 sm:items-end">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {isMultiParty && (
                    <select
                      value={selectedPartyId}
                      onChange={(e) => setSelectedPartyId(e.target.value)}
                      className="h-9 w-full sm:w-auto max-w-full sm:max-w-[320px] min-w-0 text-xs bg-card text-foreground px-2 rounded-lg font-bold border border-border hover:bg-muted transition-colors truncate"
                    >
                      <option value="">Geral</option>
                      {parties.map((p) => (
                        <option key={p.id} value={p.id}>
                          {roleOptionLabel[p.role] ?? p.role} — {partyNameById[p.id] ?? p.id}
                        </option>
                      ))}
                    </select>
                  )}
                  <span className="text-sm font-bold text-foreground whitespace-nowrap">
                    <span className="text-status-ok text-lg">{approvedCount}</span>/{checklist.length}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 justify-start sm:justify-end">
                  <button
                    onClick={() => dealId && solicitAllPending(dealId, selectedPartyId)}
                    className="text-xs bg-primary/10 text-primary px-3 py-1.5 rounded-lg font-bold border border-primary/20 hover:bg-primary/15 transition-colors flex items-center gap-1 whitespace-nowrap"
                  >
                    <Send className="w-3 h-3" /> Solicitar Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenPicker(true)}
                    className="text-xs bg-status-info-soft text-status-info px-3 py-1.5 rounded-lg font-bold border border-status-info/20 hover:bg-status-info-soft transition-colors flex items-center gap-1 whitespace-nowrap"
                  >
                    <ChevronsUpDown className="w-3 h-3" /> Selecionar docs
                  </button>
                  <button
                    onClick={() => setIsAddingItem(true)}
                    className="text-xs bg-muted text-foreground px-3 py-1.5 rounded-lg font-bold border border-border hover:bg-muted transition-colors flex items-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3" /> Adicionar
                  </button>
                </div>
              </div>
            </div>

            <ExpandableSidePanel
              open={openPicker}
              onClose={() => setOpenPicker(false)}
              defaultSize="lg"
              expandedSize="2xl"
              zIndex={70}
              renderHeader={({ expandButton, closeButton }) => (
                <div className="flex-none px-6 py-5 border-b border-border bg-card">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-lg font-bold text-foreground">Selecionar documentos</h2>
                      <p className="text-sm text-muted-foreground mt-0.5">
                        Adicione documentos ao checklist de {selectedPartyId ? "uma parte" : "Geral"} sem aplicar um pacote completo.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {expandButton}
                      {closeButton}
                    </div>
                  </div>
                </div>
              )}
            >
              <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-muted-foreground">Buscar</div>
                  <input
                    value={pickerQuery}
                    onChange={(e) => setPickerQuery(e.target.value)}
                    placeholder="Ex: CPF, RG, certidão, procuração..."
                    className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="space-y-3">
                  {DEFAULT_CHECKLIST_TEMPLATES.map((tpl) => {
                    const items = tpl.items.filter((i) => {
                      if (!pickerQuery.trim()) return true;
                      const q = pickerQuery.trim().toLowerCase();
                      return i.name.toLowerCase().includes(q) || (i.description ?? "").toLowerCase().includes(q);
                    });
                    if (items.length === 0) return null;
                    return (
                      <div key={tpl.id} className="border border-border rounded-2xl bg-card overflow-hidden">
                        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
                          <div className="text-sm font-bold text-foreground">{tpl.label}</div>
                          <div className="text-xs text-muted-foreground">{items.length}</div>
                        </div>
                        <div className="divide-y divide-border">
                          {items.map((it) => {
                            const key = `${tpl.id}::${it.name}`;
                            const checked = !!pickerSelected[key];
                            return (
                              <label key={key} className="px-4 py-3 flex items-start gap-3 cursor-pointer hover:bg-muted">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setPickerSelected((prev) => ({
                                      ...prev,
                                      [key]: e.target.checked,
                                    }))
                                  }
                                  className="mt-1 rounded border-border text-primary focus:ring-primary"
                                />
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-foreground">{it.name}</div>
                                  <div className="mt-1 flex items-center gap-2 flex-wrap">
                                    <span className="text-micro bg-muted text-muted-foreground px-1.5 py-0.5 rounded font-medium">
                                      {CHECKLIST_CATEGORY_LABELS[it.category]}
                                    </span>
                                    {it.required && (
                                      <span className="text-micro bg-status-warning-soft text-status-warning px-1.5 py-0.5 rounded font-bold border border-status-warning/20">
                                        Obrigatório
                                      </span>
                                    )}
                                  </div>
                                  {it.description && <div className="text-xs text-muted-foreground mt-1">{it.description}</div>}
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex-none px-6 py-4 border-t border-border bg-card">
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPickerSelected({});
                      setPickerQuery("");
                      setOpenPicker(false);
                    }}
                    className="px-4 py-2 text-sm font-medium text-foreground bg-card border border-border rounded-lg hover:bg-muted transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={applyPickerSelection}
                    className="px-4 py-2 text-sm font-bold text-white bg-primary rounded-lg hover:bg-primary/90 transition-colors"
                  >
                    Adicionar selecionados
                  </button>
                </div>
              </div>
            </ExpandableSidePanel>

            {/* Add item form */}
            {isAddingItem && (
              <div className="mb-4 p-4 bg-muted rounded-xl border border-border animate-in fade-in slide-in-from-top-2">
                <h4 className="font-bold text-sm text-foreground mb-3">Novo Documento</h4>
                <div className="space-y-3">
                  <input
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    placeholder="Nome do documento"
                    className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <div className="flex gap-3">
                    <select
                      value={newItemCategory}
                      onChange={(e) => setNewItemCategory(e.target.value as ChecklistItemCategory)}
                      className="flex-1 px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                    >
                      {(Object.entries(CHECKLIST_CATEGORY_LABELS) as [ChecklistItemCategory, string][]).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newItemRequired}
                        onChange={(e) => setNewItemRequired(e.target.checked)}
                        className="rounded border-border text-primary focus:ring-primary"
                      />
                      Obrigatório
                    </label>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button onClick={() => setIsAddingItem(false)} className="flex-1 px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted rounded-lg">
                      Cancelar
                    </button>
                    <button onClick={handleAddItem} className="flex-1 px-3 py-2 text-xs font-bold text-white bg-primary hover:bg-primary/90 rounded-lg">
                      Adicionar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Checklist items */}
            {isMultiParty ? (
              <div className="space-y-3">
                <PartyChecklistSection title="Geral">{checklist.filter((i) => !i.partyId).map((i) => renderChecklistItem(i, "general-"))}</PartyChecklistSection>
                {parties.map((p) => (
                  <PartyChecklistSection key={p.id} title={`${roleOptionLabel[p.role] ?? p.role} — ${partyNameById[p.id] ?? p.id}`} defaultOpen={false}>
                    {checklist.filter((i) => i.partyId === p.id).map((i) => renderChecklistItem(i, `${p.id}-`))}
                  </PartyChecklistSection>
                ))}
              </div>
            ) : (
              <div className="space-y-2">{checklist.map((i) => renderChecklistItem(i, "all-"))}</div>
            )}

            {/* Reject reason modal inline */}
            {rejectingId && (
              <div className="mt-3 p-4 bg-status-critical-soft rounded-xl border border-status-critical/30 animate-in fade-in">
                <h4 className="text-sm font-bold text-status-critical mb-2">Motivo da Rejeição</h4>
                <input
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Ex: Documento ilegível, fora da validade..."
                  className="w-full px-3 py-2 bg-card border border-status-critical/30 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-status-critical mb-2"
                  onKeyDown={(e) => e.key === "Enter" && handleReject(rejectingId)}
                />
                <div className="flex gap-2">
                  <button onClick={() => setRejectingId(null)} className="flex-1 px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted rounded-lg">
                    Cancelar
                  </button>
                  <button onClick={() => handleReject(rejectingId)} className="flex-1 px-3 py-2 text-xs font-bold text-white bg-status-critical/90 hover:bg-status-critical/85 rounded-lg">
                    Rejeitar
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        <ConfirmDialog
          open={!!confirmAction}
          title={confirmAction?.kind === "replace" ? "Substituir checklist" : "Limpar checklist"}
          description={
            confirmAction?.kind === "replace"
              ? "Isso vai remover os documentos atuais desse escopo e aplicar o novo modelo."
              : "Isso vai remover os documentos atuais desse escopo."
          }
          confirmLabel={confirmAction?.kind === "replace" ? "Substituir" : "Limpar"}
          cancelLabel="Cancelar"
          variant={confirmAction?.kind === "replace" ? "warning" : "danger"}
          onCancel={() => setConfirmAction(null)}
          onConfirm={async () => {
            const action = confirmAction;
            setConfirmAction(null);
            if (!action) return;
            try {
              if (action.kind === "clear") {
                await clearPartyChecklist(action.partyId);
                return;
              }
              await applyTemplate(action.templateId, action.partyId, "replace");
            } catch (e) {
              toast.error("Não foi possível aplicar a alteração no checklist.");
            }
          }}
        />

        {viewer && (
          <DocumentViewerDialog open={!!viewer} onOpenChange={(o) => !o && setViewer(null)} url={viewer.url} title={viewer.title} />
        )}
      </div>
    </div>
  );
}
