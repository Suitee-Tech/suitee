import { useEffect, useState } from "react";
import { Send, Trash2 } from "lucide-react";
import { clsx } from "clsx";
import { Badge } from "../../../../../shared/ui/badge";
import { Button } from "../../../../../shared/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../../../../shared/ui/dialog";
import { NativeSelect } from "../../../../../shared/ui/native-select";
import { formatCpfCnpj, formatDateBR, formatPhoneBR } from "../../../../../shared/utils/masks";
import type { ChecklistRequestedFieldDTO, PartyDTO } from "../../../../../shared/services/deal.service";
import { PARTY_ROLE_LABELS } from "../../../../../shared/deals/partyLabels";
import type { BatchRequestState } from "./documentationUtils";

export interface RequestedBaseFields {
  full_name: { enabled: boolean; required: boolean };
  cpf: { enabled: boolean; required: boolean };
  birth_date: { enabled: boolean; required: boolean };
  phone: { enabled: boolean; required: boolean };
}

interface SolicitChecklistDialogProps {
  open: boolean;
  itemName?: string;
  sourceIsGeneral?: boolean;
  targetMode: "single" | "all";
  onTargetModeChange: (mode: "single" | "all") => void;
  selectedPartyIds: string[];
  onSelectedPartyIdsChange: (partyIds: string[]) => void;
  partyId?: string;
  parties: PartyDTO[];
  requestedMode: "upload" | "form";
  onRequestedModeChange: (mode: "upload" | "form") => void;
  onPartyChange: (partyId: string | undefined) => void;
  requestedBase: RequestedBaseFields;
  onRequestedBaseChange: (updater: (prev: RequestedBaseFields) => RequestedBaseFields) => void;
  requestedCustom: ChecklistRequestedFieldDTO[];
  onRequestedCustomChange: (updater: (prev: ChecklistRequestedFieldDTO[]) => ChecklistRequestedFieldDTO[]) => void;
  showAdvancedKey: boolean;
  onShowAdvancedKeyChange: (show: boolean) => void;
  submitting?: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  onGoToParties?: () => void;
}

/** Modal de solicitação individual (ou simultânea para todas as partes) de documento e dados ao cliente. */
export function SolicitChecklistDialog({
  open,
  itemName,
  sourceIsGeneral = false,
  targetMode,
  onTargetModeChange,
  selectedPartyIds,
  onSelectedPartyIdsChange,
  partyId,
  parties,
  requestedMode,
  onRequestedModeChange,
  onPartyChange,
  requestedBase,
  onRequestedBaseChange,
  requestedCustom,
  onRequestedCustomChange,
  showAdvancedKey,
  onShowAdvancedKeyChange,
  submitting = false,
  onClose,
  onConfirm,
  onGoToParties,
}: SolicitChecklistDialogProps) {
  const solicitParty = parties.find((p) => p.id === partyId);
  const selectedParties = parties.filter((p) => selectedPartyIds.includes(p.id));
  const isAllMode = sourceIsGeneral && targetMode === "all" && parties.length > 0;
  const hasRecipientTarget = isAllMode ? selectedPartyIds.length > 0 : Boolean(partyId);

  const previewValue = (value?: string, formatter?: (raw: string) => string) => {
    const trimmed = (value ?? "").trim();
    if (!trimmed) return "";
    return formatter ? formatter(trimmed) : trimmed;
  };

  const partyHasField = (party: PartyDTO, key: keyof RequestedBaseFields): boolean => {
    if (key === "full_name") return Boolean((party.name ?? "").trim());
    if (key === "cpf") return Boolean((party.document ?? "").trim());
    if (key === "birth_date") return Boolean((party.birth_date ?? "").trim());
    return Boolean((party.phone ?? "").trim());
  };

  const baseFieldRows: Array<{
    key: keyof RequestedBaseFields;
    label: string;
    filled: boolean;
    savedValue: string;
    missingInParties: number;
  }> = [
    {
      key: "full_name",
      label: "Nome completo",
      filled: Boolean((solicitParty?.name ?? "").trim()),
      savedValue: previewValue(solicitParty?.name),
      missingInParties: selectedParties.filter((p) => !partyHasField(p, "full_name")).length,
    },
    {
      key: "cpf",
      label: "CPF/CNPJ",
      filled: Boolean((solicitParty?.document ?? "").trim()),
      savedValue: previewValue(solicitParty?.document, formatCpfCnpj),
      missingInParties: selectedParties.filter((p) => !partyHasField(p, "cpf")).length,
    },
    {
      key: "birth_date",
      label: "Data de nascimento",
      filled: Boolean((solicitParty?.birth_date ?? "").trim()),
      savedValue: previewValue(solicitParty?.birth_date, formatDateBR),
      missingInParties: selectedParties.filter((p) => !partyHasField(p, "birth_date")).length,
    },
    {
      key: "phone",
      label: "Telefone/WhatsApp",
      filled: Boolean((solicitParty?.phone ?? "").trim()),
      savedValue: previewValue(solicitParty?.phone, formatPhoneBR),
      missingInParties: selectedParties.filter((p) => !partyHasField(p, "phone")).length,
    },
  ];

  const missingCount = isAllMode
    ? baseFieldRows.filter((row) => row.missingInParties > 0).length
    : baseFieldRows.filter((row) => !row.filled).length;

  const previewFields = [
    requestedBase.full_name.enabled ? { label: "Nome completo", required: requestedBase.full_name.required } : null,
    requestedBase.cpf.enabled ? { label: "CPF", required: requestedBase.cpf.required } : null,
    requestedBase.birth_date.enabled ? { label: "Data de nascimento", required: requestedBase.birth_date.required } : null,
    requestedBase.phone.enabled ? { label: "Telefone/WhatsApp", required: requestedBase.phone.required } : null,
    ...requestedCustom
      .filter((f) => (f.label ?? "").trim())
      .map((f) => ({ label: (f.label ?? "").trim(), required: !!f.required })),
  ].filter((f): f is { label: string; required: boolean } => f !== null);

  const toggleTargetParty = (id: string) => {
    if (selectedPartyIds.includes(id)) {
      onSelectedPartyIdsChange(selectedPartyIds.filter((item) => item !== id));
    } else {
      onSelectedPartyIdsChange([...selectedPartyIds, id]);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !submitting && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Solicitar documento ao cliente</DialogTitle>
          <p className="text-xs text-muted-foreground">
            {itemName ? <span className="font-semibold text-foreground">{itemName}</span> : null}
            {itemName && (isAllMode || solicitParty) ? " · " : null}
            {isAllMode ? (
              <>
                Para{" "}
                <span className="font-semibold text-foreground">
                  {selectedPartyIds.length} de {parties.length} parte(s) simultaneamente
                </span>
              </>
            ) : solicitParty ? (
              <>
                Para{" "}
                <span className="font-semibold text-foreground">
                  {solicitParty.name || solicitParty.email || "parte"}
                </span>{" "}
                ({PARTY_ROLE_LABELS[solicitParty.role] ?? solicitParty.role})
              </>
            ) : null}
          </p>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="solicit-party-select" className="text-xs font-bold text-foreground">
              {sourceIsGeneral && parties.length > 0 ? "Destinatários do item de Geral" : "Parte do negócio"}
            </label>
            {parties.length === 0 ? (
              <div className="flex flex-col gap-2 rounded-xl border border-status-warning/30 bg-status-warning-soft p-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs font-medium text-status-warning">
                  Este negócio ainda não tem partes cadastradas. Cadastre uma parte para enviar via Portal.
                </p>
                {onGoToParties && (
                  <Button type="button" size="sm" variant="outline" onClick={onGoToParties} className="shrink-0 bg-card">
                    Ir para Partes
                  </Button>
                )}
              </div>
            ) : (
              <>
                {sourceIsGeneral && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onTargetModeChange("all");
                        if (selectedPartyIds.length === 0) {
                          onSelectedPartyIdsChange(parties.map((p) => p.id));
                        }
                      }}
                      className={clsx(
                        "rounded-lg border px-3 py-2 text-xs font-bold transition-colors",
                        targetMode === "all"
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-muted-foreground hover:bg-muted",
                      )}
                    >
                      Todas as partes ({parties.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => onTargetModeChange("single")}
                      className={clsx(
                        "rounded-lg border px-3 py-2 text-xs font-bold transition-colors",
                        targetMode === "single"
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-muted-foreground hover:bg-muted",
                      )}
                    >
                      Parte específica
                    </button>
                  </div>
                )}

                {isAllMode ? (
                  <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-2.5">
                    <div className="flex items-center justify-between text-caption">
                      <span className="font-semibold text-foreground">
                        Cada parte receberá sua própria solicitação no Portal
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onSelectedPartyIdsChange(
                            selectedPartyIds.length === parties.length ? [] : parties.map((p) => p.id),
                          )
                        }
                        className="font-bold text-primary hover:underline"
                      >
                        {selectedPartyIds.length === parties.length ? "Desmarcar todas" : "Selecionar todas"}
                      </button>
                    </div>
                    <ul className="max-h-36 space-y-1 overflow-y-auto">
                      {parties.map((p) => {
                        const checked = selectedPartyIds.includes(p.id);
                        return (
                          <li key={p.id}>
                            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg bg-card px-2.5 py-1.5 text-xs">
                              <span className="flex min-w-0 items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={submitting}
                                  onChange={() => toggleTargetParty(p.id)}
                                  className="rounded border-border text-primary focus:ring-primary"
                                />
                                <span className="truncate font-semibold text-foreground">
                                  {p.name || p.email || p.id}
                                </span>
                              </span>
                              <Badge variant="neutral">{PARTY_ROLE_LABELS[p.role] ?? p.role}</Badge>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                    {selectedPartyIds.length === 0 && (
                      <p className="text-xs font-medium text-status-critical">
                        Selecione ao menos uma parte para enviar esta solicitação.
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    <NativeSelect
                      id="solicit-party-select"
                      value={partyId ?? ""}
                      onChange={(e) => onPartyChange(e.target.value || undefined)}
                    >
                      <option value="">Selecione a parte…</option>
                      {parties.map((p) => (
                        <option key={p.id} value={p.id}>
                          {(PARTY_ROLE_LABELS[p.role] ?? p.role)} — {p.name || p.email || p.id}
                        </option>
                      ))}
                    </NativeSelect>
                    {!partyId && (
                      <p className="text-xs font-medium text-status-warning">
                        Sem parte vinculada, a solicitação fica em Geral como envio único (sem formulário por parte).
                      </p>
                    )}
                  </>
                )}
              </>
            )}
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-bold text-foreground">Tipo de solicitação</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onRequestedModeChange("upload")}
                className={clsx(
                  "rounded-lg border px-3 py-2 text-xs font-bold transition-colors",
                  requestedMode === "upload"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-card text-muted-foreground hover:bg-muted",
                )}
              >
                Anexar documento
              </button>
              <button
                type="button"
                onClick={() => onRequestedModeChange("form")}
                className={clsx(
                  "rounded-lg border px-3 py-2 text-xs font-bold transition-colors",
                  requestedMode === "form"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-card text-muted-foreground hover:bg-muted",
                )}
              >
                Apenas preenchimento (formulário)
              </button>
            </div>
            {requestedMode === "form" && (
              <p className="text-xs font-medium text-status-info">
                O cliente não anexará arquivo — a solicitação é cumprida quando os campos abaixo forem preenchidos no Portal.
              </p>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-foreground/80">Dados solicitados no Portal</p>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={!hasRecipientTarget || requestedMode === "form"}
                  onClick={() =>
                    onRequestedBaseChange(() => ({
                      full_name: { enabled: false, required: true },
                      cpf: { enabled: false, required: true },
                      birth_date: { enabled: false, required: true },
                      phone: { enabled: false, required: true },
                    }))
                  }
                  className="h-7 px-2 text-micro font-bold"
                >
                  Apenas arquivo
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!hasRecipientTarget}
                  onClick={() =>
                    onRequestedBaseChange((prev) => ({
                      ...prev,
                      full_name: { enabled: true, required: true },
                      cpf: { enabled: true, required: true },
                    }))
                  }
                  className="h-7 px-2 text-micro font-bold"
                >
                  Nome + CPF
                </Button>
                {(isAllMode ? selectedParties.length > 0 : Boolean(solicitParty)) && missingCount > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!hasRecipientTarget}
                    onClick={() =>
                      onRequestedBaseChange(() =>
                        isAllMode
                          ? {
                              full_name: {
                                enabled: selectedParties.some((p) => !partyHasField(p, "full_name")),
                                required: true,
                              },
                              cpf: {
                                enabled: selectedParties.some((p) => !partyHasField(p, "cpf")),
                                required: true,
                              },
                              birth_date: {
                                enabled: selectedParties.some((p) => !partyHasField(p, "birth_date")),
                                required: true,
                              },
                              phone: {
                                enabled: selectedParties.some((p) => !partyHasField(p, "phone")),
                                required: true,
                              },
                            }
                          : {
                              full_name: { enabled: !(solicitParty?.name ?? "").trim(), required: true },
                              cpf: { enabled: !(solicitParty?.document ?? "").trim(), required: true },
                              birth_date: { enabled: !(solicitParty?.birth_date ?? "").trim(), required: true },
                              phone: { enabled: !(solicitParty?.phone ?? "").trim(), required: true },
                            },
                      )
                    }
                    className="h-7 border-primary/30 bg-primary/5 px-2 text-micro font-bold text-primary hover:bg-primary/10"
                  >
                    Completar faltantes ({missingCount})
                  </Button>
                )}
              </div>
            </div>

            {baseFieldRows.map((row) => {
              const state = requestedBase[row.key];
              return (
                <div key={row.key} className="flex items-start justify-between gap-3 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
                        <input
                          type="checkbox"
                          checked={state.enabled}
                          disabled={!hasRecipientTarget}
                          onChange={(e) =>
                            onRequestedBaseChange((prev) => ({
                              ...prev,
                              [row.key]: { ...prev[row.key], enabled: e.target.checked },
                            }))
                          }
                          className="rounded border-border text-primary focus:ring-primary"
                        />
                        {row.label}
                      </label>
                      {isAllMode && selectedParties.length > 0 ? (
                        <span
                          className={clsx(
                            "rounded-full border px-2 py-0.5 text-caption font-semibold",
                            row.missingInParties === 0
                              ? "border-status-ok/20 bg-status-ok-soft text-status-ok"
                              : "border-status-warning/20 bg-status-warning-soft text-status-warning",
                          )}
                        >
                          {row.missingInParties === 0
                            ? "preenchido em todas"
                            : `falta em ${row.missingInParties}/${selectedParties.length}`}
                        </span>
                      ) : solicitParty ? (
                        <span
                          className={clsx(
                            "rounded-full border px-2 py-0.5 text-caption font-semibold",
                            row.filled
                              ? "border-status-ok/20 bg-status-ok-soft text-status-ok"
                              : "border-status-warning/20 bg-status-warning-soft text-status-warning",
                          )}
                        >
                          {row.filled ? "já preenchido" : "faltando"}
                        </span>
                      ) : null}
                    </div>
                    {!isAllMode && row.filled && row.savedValue && (
                      <p className="mt-0.5 pl-6 text-micro text-muted-foreground truncate">
                        Atual na parte: {row.savedValue}
                      </p>
                    )}
                  </div>
                  <label
                    className={clsx(
                      "flex shrink-0 items-center gap-1.5 pt-0.5 text-xs font-bold",
                      state.enabled ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    <input
                      type="checkbox"
                      disabled={!hasRecipientTarget || !state.enabled}
                      checked={state.required}
                      onChange={(e) =>
                        onRequestedBaseChange((prev) => ({
                          ...prev,
                          [row.key]: { ...prev[row.key], required: e.target.checked },
                        }))
                      }
                      className="rounded border-border text-primary focus:ring-primary"
                    />
                    Obrigatório
                  </label>
                </div>
              );
            })}
          </div>

          <div className="border-t border-border pt-3">
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="text-xs font-bold text-foreground/80">Campos personalizados</p>
              <div className="flex items-center gap-3">
                <label className="flex cursor-pointer items-center gap-1.5 text-caption font-medium text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={showAdvancedKey}
                    onChange={(e) => onShowAdvancedKeyChange(e.target.checked)}
                    className="rounded border-border text-primary focus:ring-primary"
                  />
                  Chave técnica
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!hasRecipientTarget}
                  onClick={() =>
                    onRequestedCustomChange((prev) => [
                      ...prev,
                      { key: "", label: "", type: "text", required: true },
                    ])
                  }
                  className="text-xs font-bold"
                >
                  Adicionar campo
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              {requestedCustom.map((f, idx) => (
                <div key={`${f.key}-${idx}`} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                  <input
                    value={f.label}
                    onChange={(e) =>
                      onRequestedCustomChange((p) =>
                        p.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                      )
                    }
                    disabled={!hasRecipientTarget}
                    placeholder="Label (ex: Profissão)"
                    className={clsx(
                      showAdvancedKey ? "sm:col-span-5" : "sm:col-span-8",
                      "w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary",
                    )}
                  />
                  {showAdvancedKey && (
                    <input
                      value={f.key}
                      onChange={(e) =>
                        onRequestedCustomChange((p) =>
                          p.map((x, i) => (i === idx ? { ...x, key: e.target.value } : x)),
                        )
                      }
                      disabled={!hasRecipientTarget}
                      placeholder="Key (opcional)"
                      className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary sm:col-span-3"
                    />
                  )}
                  <NativeSelect
                    value={f.type}
                    onChange={(e) =>
                      onRequestedCustomChange((p) =>
                        p.map((x, i) => (i === idx ? { ...x, type: e.target.value } : x)),
                      )
                    }
                    disabled={!hasRecipientTarget}
                    className="sm:col-span-2"
                  >
                    <option value="text">Texto</option>
                    <option value="date">Data</option>
                    <option value="number">Número</option>
                  </NativeSelect>
                  <label className="flex items-center justify-start gap-2 text-xs font-bold text-foreground sm:col-span-1 sm:justify-center">
                    <input
                      type="checkbox"
                      checked={!!f.required}
                      onChange={(e) =>
                        onRequestedCustomChange((p) =>
                          p.map((x, i) => (i === idx ? { ...x, required: e.target.checked } : x)),
                        )
                      }
                      disabled={!hasRecipientTarget}
                      className="rounded border-border text-primary focus:ring-primary"
                    />
                    Req.
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => onRequestedCustomChange((p) => p.filter((_, i) => i !== idx))}
                    disabled={!hasRecipientTarget}
                    className="size-10 text-muted-foreground hover:bg-status-critical-soft hover:text-status-critical sm:col-span-1"
                    aria-label="Remover campo personalizado"
                    title="Remover campo"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-muted/40 p-3">
            <p className="mb-1 text-caption font-bold text-foreground/70">O cliente verá no Portal:</p>
            {previewFields.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {requestedMode === "form"
                  ? "Nenhum campo selecionado — selecione os dados que o cliente deve preencher."
                  : "Nenhum campo prévio selecionado — o cliente anexará o documento diretamente."}
              </p>
            ) : (
              <p className="text-xs text-foreground">
                {requestedMode === "form" && <span className="font-bold text-status-info">Sem anexo: </span>}
                {previewFields.map((f, i) => (
                  <span key={f.label}>
                    {i > 0 ? ", " : ""}
                    {f.label}
                    {f.required && <span className="text-status-critical">*</span>}
                  </span>
                ))}
              </p>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={submitting || (isAllMode && selectedPartyIds.length === 0)}
            onClick={() => void onConfirm()}
            className="gap-1.5"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting
              ? "Enviando…"
              : isAllMode
                ? `Solicitar para ${selectedPartyIds.length} ${selectedPartyIds.length === 1 ? "parte" : "partes"}`
                : "Solicitar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface BatchRequestDialogProps {
  batchRequest: BatchRequestState | null;
  parties?: PartyDTO[];
  partyNameById: Record<string, string>;
  onClose: () => void;
  onConfirm: (selectedItemIds: string[], distributeGeneralToPartyIds?: string[]) => void | Promise<void>;
}

/** Diálogo de envio em lote com seleção granular dos documentos a solicitar. */
export function BatchRequestDialog({
  batchRequest,
  parties = [],
  partyNameById,
  onClose,
  onConfirm,
}: BatchRequestDialogProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [distributeGeneralToAll, setDistributeGeneralToAll] = useState(false);
  const [selectedGeneralPartyIds, setSelectedGeneralPartyIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!batchRequest) {
      setSelectedIds(new Set());
      setDistributeGeneralToAll(false);
      setSelectedGeneralPartyIds([]);
      setSubmitting(false);
      return;
    }
    setSelectedIds(new Set(batchRequest.items.map((item) => item.id)));
    const hasGeneralItems = batchRequest.items.some((item) => !item.partyId);
    setDistributeGeneralToAll(hasGeneralItems && parties.length > 0);
    setSelectedGeneralPartyIds(parties.map((party) => party.id));
    setSubmitting(false);
  }, [batchRequest, parties]);

  const items = batchRequest?.items ?? [];
  const selectedItems = items.filter((item) => selectedIds.has(item.id));
  const selectedCount = selectedItems.length;
  const generalSelectedCount = selectedItems.filter((item) => !item.partyId).length;
  const requiredIds = items.filter((item) => item.required).map((item) => item.id);
  const canDistributeGeneral = generalSelectedCount > 0 && parties.length > 0;
  const needsGeneralDistribution = canDistributeGeneral && distributeGeneralToAll;

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleGeneralParty = (partyId: string) => {
    setSelectedGeneralPartyIds((prev) =>
      prev.includes(partyId) ? prev.filter((id) => id !== partyId) : [...prev, partyId],
    );
  };

  return (
    <Dialog open={!!batchRequest} onOpenChange={(open) => !open && !submitting && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Solicitar documentos em lote</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            As solicitações vão para <b className="text-foreground">{batchRequest?.label ?? "as partes"}</b>. O cliente
            recebe no Portal do Cliente e por e-mail; itens já solicitados não aparecem aqui.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-muted-foreground">
              {selectedCount} de {items.length} selecionado(s)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds(new Set(items.map((item) => item.id)))}
                className="font-semibold text-primary hover:underline"
              >
                Selecionar todos
              </button>
              {requiredIds.length > 0 && requiredIds.length < items.length && (
                <>
                  <span className="text-muted-foreground">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set(requiredIds))}
                    className="font-semibold text-primary hover:underline"
                  >
                    Somente obrigatórios ({requiredIds.length})
                  </button>
                </>
              )}
            </div>
          </div>

          <ul className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-border bg-muted/30 p-2.5">
            {items.map((item) => {
              const checked = selectedIds.has(item.id);
              return (
                <li key={item.id}>
                  <div
                    className={clsx(
                      "flex items-start justify-between gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors",
                      checked ? "bg-card shadow-xs" : "opacity-65 hover:bg-card/60",
                    )}
                  >
                    <label
                      htmlFor={`solicit-item-${item.id}`}
                      className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5"
                    >
                      <input
                        id={`solicit-item-${item.id}`}
                        type="checkbox"
                        checked={checked}
                        disabled={submitting}
                        onChange={() => toggleItem(item.id)}
                        className="mt-1 rounded border-border text-primary focus:ring-primary"
                      />
                      <span className="min-w-0">
                        {item.name}
                        <span className="flex flex-wrap items-center gap-1.5 text-micro text-muted-foreground">
                          <span>{item.partyId ? partyNameById[item.partyId] ?? "Parte" : "Geral"}</span>
                          {item.required && <Badge variant="warning">Obrigatório</Badge>}
                          {item.requestMode === "form" && <Badge variant="info">Formulário</Badge>}
                        </span>
                      </span>
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>

          {canDistributeGeneral && (
            <div className="space-y-2 rounded-xl border border-primary/25 bg-primary/5 p-3">
              <div className="flex items-start gap-2.5 text-xs">
                <input
                  id="solicit-distribute-general-all"
                  type="checkbox"
                  checked={distributeGeneralToAll}
                  disabled={submitting}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setDistributeGeneralToAll(next);
                    if (next && selectedGeneralPartyIds.length === 0) {
                      setSelectedGeneralPartyIds(parties.map((p) => p.id));
                    }
                  }}
                  className="mt-0.5 rounded border-border text-primary focus:ring-primary"
                />
                <label htmlFor="solicit-distribute-general-all" className="cursor-pointer">
                  <strong className="block font-bold text-foreground">
                    Solicitar itens de Geral para todas as partes simultaneamente ({parties.length})
                  </strong>
                  <span className="mt-0.5 block text-caption text-muted-foreground">
                    Cada parte selecionada recebe e envia sua própria cópia de forma independente.
                  </span>
                </label>
              </div>

              {distributeGeneralToAll && (
                <div className="flex flex-wrap gap-1.5 pl-6">
                  {parties.map((p) => {
                    const checked = selectedGeneralPartyIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={submitting}
                        onClick={() => toggleGeneralParty(p.id)}
                        className={clsx(
                          "rounded-full border px-3 py-1 text-caption font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          checked
                            ? "border-primary bg-primary text-primary-foreground shadow-token-xs"
                            : "border-border bg-card text-foreground/85 hover:bg-muted hover:text-foreground",
                        )}
                      >
                        {checked ? "✓ " : ""}
                        {PARTY_ROLE_LABELS[p.role] ?? p.role} — {p.name || p.email || p.id}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <p className="text-caption text-muted-foreground">
            Você pode ajustar campos e tipo de cada solicitação depois, no item individual.
          </p>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            disabled={
              selectedCount === 0 ||
              submitting ||
              (needsGeneralDistribution && selectedGeneralPartyIds.length === 0)
            }
            onClick={async () => {
              setSubmitting(true);
              try {
                await onConfirm(
                  Array.from(selectedIds),
                  needsGeneralDistribution ? selectedGeneralPartyIds : undefined,
                );
              } finally {
                setSubmitting(false);
              }
            }}
            className="gap-1.5"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting
              ? "Enviando…"
              : needsGeneralDistribution
                ? `Solicitar ${selectedCount} (${selectedGeneralPartyIds.length} partes)`
                : `Solicitar ${selectedCount}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
