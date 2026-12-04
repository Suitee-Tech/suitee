import { CheckCircle, Paperclip, Plus, Send, Trash2 } from "lucide-react";
import { clsx } from "clsx";
import { Badge } from "../../../../../shared/ui/badge";
import { Button } from "../../../../../shared/ui/button";
import { NativeSelect } from "../../../../../shared/ui/native-select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "../../../../../shared/ui/sheet";
import {
  CHECKLIST_CATEGORY_LABELS,
  type ChecklistItemCategory,
  type ChecklistTemplateId,
  type DocumentChecklistItem,
} from "../../../../../shared/data";
import type { ChecklistTemplateDTO, DealType } from "../../../../../shared/services/deal.service";
import {
  checklistStatusDot,
  checklistStatusLabel,
  isTemplateRecommendedForDealType,
  type ConfirmChecklistAction,
} from "./documentationUtils";

export interface ConfigScopeOption {
  key: string;
  partyId: string | null;
  initial: string;
  tabLabel: string;
  title: string;
  subtitle: string;
  items: DocumentChecklistItem[];
  templateId: ChecklistTemplateId | "";
  setTemplateId: (value: ChecklistTemplateId | "") => void;
}

interface ChecklistConfigSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dealType?: DealType;
  scopes: ConfigScopeOption[];
  activeScope: ConfigScopeOption;
  selectedPartyId: string;
  onSelectPartyId: (partyId: string) => void;
  templates: ChecklistTemplateDTO[];
  isAddingItem: boolean;
  onSetAddingItem: (open: boolean) => void;
  newItemName: string;
  onNewItemNameChange: (value: string) => void;
  newItemCategory: ChecklistItemCategory;
  onNewItemCategoryChange: (value: ChecklistItemCategory) => void;
  newItemRequired: boolean;
  onNewItemRequiredChange: (value: boolean) => void;
  newItemMode: "upload" | "form";
  onNewItemModeChange: (value: "upload" | "form") => void;
  addAndSolicitAllParties?: boolean;
  onAddAndSolicitAllPartiesChange?: (value: boolean) => void;
  partiesCount?: number;
  onAddItem: () => void;
  onOpenPicker: () => void;
  onApplyTemplate: (
    templateId: ChecklistTemplateId,
    partyId: string | null,
    mode: "append" | "replace",
    options?: { solicitAfter?: boolean },
  ) => void | Promise<void>;
  onConfirmAction: (action: ConfirmChecklistAction) => void;
}

/** Gaveta lateral de configuração de pacotes, itens manuais e biblioteca de documentos. */
export function ChecklistConfigSheet({
  open,
  onOpenChange,
  dealType,
  scopes,
  activeScope,
  selectedPartyId,
  onSelectPartyId,
  templates,
  isAddingItem,
  onSetAddingItem,
  newItemName,
  onNewItemNameChange,
  newItemCategory,
  onNewItemCategoryChange,
  newItemRequired,
  onNewItemRequiredChange,
  newItemMode,
  onNewItemModeChange,
  addAndSolicitAllParties = false,
  onAddAndSolicitAllPartiesChange,
  partiesCount = 0,
  onAddItem,
  onOpenPicker,
  onApplyTemplate,
  onConfirmAction,
}: ChecklistConfigSheetProps) {
  const activeTemplate = activeScope.templateId
    ? templates.find((template) => template.id === activeScope.templateId)
    : undefined;

  const existingNormalized = new Set(
    activeScope.items.map((item) => item.name.trim().toLowerCase()),
  );
  const newItemsFromTemplate = activeTemplate
    ? activeTemplate.items.filter((item) => !existingNormalized.has(item.name.trim().toLowerCase())).length
    : 0;

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) onSetAddingItem(false);
      }}
    >
      <SheetContent side="right" expandable className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[580px]">
        <SheetHeader className="space-y-0 border-b border-border px-6 py-4 pr-14">
          <SheetTitle className="text-lg font-semibold text-foreground">Configurar pacotes</SheetTitle>
          <SheetDescription className="mt-0.5 text-label text-muted-foreground">
            Escolha a parte, aplique um pacote pronto ou adicione documentos específicos.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 pb-6 sm:px-6">
          <div>
            <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground">Parte</p>
            <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Selecionar parte">
              {scopes.map((scope) => {
                const active = (scope.partyId ?? "") === selectedPartyId;
                return (
                  <button
                    key={scope.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      onSelectPartyId(scope.partyId ?? "");
                      onSetAddingItem(false);
                    }}
                    className={clsx(
                      "flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-caption font-semibold transition-colors",
                      active
                        ? "border-primary/40 bg-primary/10 text-primary"
                        : "border-border bg-card text-muted-foreground hover:bg-muted",
                    )}
                  >
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-card text-micro font-bold">
                      {scope.initial}
                    </span>
                    <span className="max-w-32 truncate">{scope.tabLabel}</span>
                    <span
                      className={clsx(
                        "rounded-full border px-1.5 text-micro tabular-nums",
                        active
                          ? "border-primary/20 bg-card text-primary"
                          : "border-border bg-muted text-muted-foreground",
                      )}
                    >
                      {scope.items.length}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/20 px-3 py-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/10 text-xs font-bold text-primary">
              {activeScope.initial}
            </span>
            <div className="min-w-0">
              <div className="break-words text-sm font-bold text-foreground">{activeScope.title}</div>
              {activeScope.subtitle && (
                <div className="break-words text-caption text-muted-foreground">{activeScope.subtitle}</div>
              )}
            </div>
            <Badge variant="neutral" className="ml-auto shrink-0">
              {activeScope.items.length} {activeScope.items.length === 1 ? "item" : "itens"}
            </Badge>
          </div>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-foreground">Checklist atual</h3>
              <span className="text-caption tabular-nums text-muted-foreground">
                {activeScope.items.length} {activeScope.items.length === 1 ? "documento" : "documentos"}
              </span>
            </div>
            {activeScope.items.length === 0 ? (
              <p className="mt-2 text-caption text-muted-foreground">
                Nenhum item neste escopo. Aplique um pacote abaixo ou adicione documentos manualmente.
              </p>
            ) : (
              <ul className="mt-2 max-h-56 divide-y divide-border/50 overflow-y-auto pr-1">
                {activeScope.items.map((item) => (
                  <li key={item.id} className="flex items-center gap-2 py-2 text-caption first:pt-1 last:pb-0">
                    <span
                      className={clsx("h-2 w-2 shrink-0 rounded-full", checklistStatusDot(item))}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-medium text-foreground">{item.name}</span>
                      <span className="text-micro text-muted-foreground">
                        {CHECKLIST_CATEGORY_LABELS[item.category]}
                        {item.required ? " · Obrigatório" : " · Opcional"}
                        {item.requestMode === "form" ? " · Apenas preenchimento" : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-micro font-medium text-muted-foreground">
                      {checklistStatusLabel(item)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onConfirmAction({ kind: "remove-item", itemId: item.id, itemName: item.name })
                      }
                      className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-status-critical-soft hover:text-status-critical"
                      aria-label={`Remover ${item.name} do checklist`}
                      title="Remover item"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-foreground">Aplicar um pacote</h3>
              <span className="text-micro text-muted-foreground">modelo</span>
            </div>
            <label
              htmlFor="config-template"
              className="mt-2 block text-micro font-bold uppercase tracking-wide text-muted-foreground"
            >
              {activeScope.templateId ? "Modelo selecionado (rascunho)" : "Modelo de documentos"}
            </label>
            <div className="mt-1.5 space-y-2">
              <NativeSelect
                id="config-template"
                value={activeScope.templateId}
                onChange={(e) => activeScope.setTemplateId(e.target.value as ChecklistTemplateId | "")}
                className="w-full"
              >
                <option value="">Selecione um modelo…</option>
                {templates.map((tpl) => {
                  const rec = isTemplateRecommendedForDealType(tpl.id, dealType);
                  return (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.label} ({tpl.items.length} docs){rec ? " · Recomendado" : ""}
                    </option>
                  );
                })}
              </NativeSelect>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-9 flex-1"
                  disabled={!activeScope.templateId}
                  onClick={() => {
                    if (activeScope.templateId) {
                      void onApplyTemplate(
                        activeScope.templateId as ChecklistTemplateId,
                        activeScope.partyId,
                        "append",
                      );
                    }
                  }}
                >
                  Aplicar pacote
                </Button>
                <Button
                  size="sm"
                  className="h-9 flex-1 gap-1.5"
                  disabled={!activeScope.templateId}
                  onClick={() => {
                    if (activeScope.templateId) {
                      void onApplyTemplate(
                        activeScope.templateId as ChecklistTemplateId,
                        activeScope.partyId,
                        "append",
                        { solicitAfter: true },
                      );
                    }
                  }}
                >
                  <Send className="h-3.5 w-3.5" />
                  Aplicar e solicitar
                </Button>
              </div>
            </div>

            {activeTemplate ? (
              <div className="mt-3 rounded-xl border border-border/60 bg-muted/30 px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-micro font-bold uppercase tracking-wide text-muted-foreground">
                    O pacote inclui
                  </span>
                  <div className="flex items-center gap-1.5">
                    {newItemsFromTemplate > 0 ? (
                      <Badge variant="info">+{newItemsFromTemplate} novos</Badge>
                    ) : (
                      <Badge variant="success">Todos já incluídos</Badge>
                    )}
                    <span className="text-micro tabular-nums text-muted-foreground">
                      {activeTemplate.items.length} documentos
                    </span>
                  </div>
                </div>
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto pr-1">
                  {activeTemplate.items.map((item, index) => {
                    const alreadyExists = existingNormalized.has(item.name.trim().toLowerCase());
                    return (
                      <li
                        key={`${item.name}-${index}`}
                        className={clsx(
                          "flex items-start justify-between gap-2 text-caption",
                          alreadyExists ? "text-muted-foreground" : "text-foreground",
                        )}
                      >
                        <span className="flex min-w-0 items-start gap-1.5">
                          <CheckCircle
                            className={clsx(
                              "mt-0.5 h-3 w-3 shrink-0",
                              alreadyExists ? "text-muted-foreground/60" : "text-status-ok",
                            )}
                          />
                          <span className="min-w-0 break-words">{item.name}</span>
                        </span>
                        {alreadyExists && (
                          <span className="shrink-0 text-micro text-muted-foreground">já no checklist</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <p className="mt-3 rounded-xl border border-dashed border-border px-3 py-2 text-caption text-muted-foreground">
                Selecione um modelo para ver os documentos do pacote.
              </p>
            )}
            <p className="mt-2 text-caption text-muted-foreground">
              Aplicar complementa o checklist; não remove os itens atuais.
            </p>

            <div className="mt-3 border-t border-border pt-2">
              <div className="text-micro font-bold uppercase tracking-wide text-muted-foreground">
                Ações avançadas
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={!activeScope.templateId}
                  className="text-caption font-semibold text-status-warning hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                  onClick={() => {
                    if (activeScope.templateId) {
                      onConfirmAction({
                        kind: "replace",
                        partyId: activeScope.partyId,
                        templateId: activeScope.templateId as ChecklistTemplateId,
                      });
                    }
                  }}
                >
                  Substituir pacote
                </button>
                <button
                  type="button"
                  disabled={activeScope.items.length === 0}
                  className="text-caption font-semibold text-status-critical hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                  onClick={() => onConfirmAction({ kind: "clear", partyId: activeScope.partyId })}
                >
                  Limpar checklist
                </button>
              </div>
            </div>
          </section>

          {isAddingItem && (
            <div className="rounded-xl border border-border bg-muted p-4 animate-in fade-in slide-in-from-top-2">
              <p className="mb-1 text-caption text-muted-foreground">
                Adicionando em <b className="text-foreground">{activeScope.title}</b>
              </p>
              <h4 className="mb-3 text-sm font-bold text-foreground">Novo Documento</h4>
              <div className="space-y-3">
                <input
                  value={newItemName}
                  onChange={(e) => onNewItemNameChange(e.target.value)}
                  placeholder="Nome do documento"
                  className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <NativeSelect
                    value={newItemCategory}
                    onChange={(e) => onNewItemCategoryChange(e.target.value as ChecklistItemCategory)}
                    className="min-w-[140px] flex-1"
                  >
                    {(Object.entries(CHECKLIST_CATEGORY_LABELS) as [ChecklistItemCategory, string][]).map(
                      ([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ),
                    )}
                  </NativeSelect>
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                    <input
                      type="checkbox"
                      checked={newItemRequired}
                      onChange={(e) => onNewItemRequiredChange(e.target.checked)}
                      className="rounded border-border text-primary focus:ring-primary"
                    />
                    Obrigatório
                  </label>
                  <label
                    className="flex cursor-pointer items-center gap-2 text-sm text-foreground"
                    title="O cliente preenche os dados no Portal sem anexar arquivo (ex.: CPF, telefone)."
                  >
                    <input
                      type="checkbox"
                      checked={newItemMode === "form"}
                      onChange={(e) => onNewItemModeChange(e.target.checked ? "form" : "upload")}
                      className="rounded border-border text-primary focus:ring-primary"
                    />
                    Apenas preenchimento (sem anexo)
                  </label>
                </div>
                {activeScope.partyId === null && partiesCount > 0 && onAddAndSolicitAllPartiesChange && (
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs font-semibold text-foreground">
                    <input
                      type="checkbox"
                      checked={addAndSolicitAllParties}
                      onChange={(e) => onAddAndSolicitAllPartiesChange(e.target.checked)}
                      className="rounded border-border text-primary focus:ring-primary"
                    />
                    Já solicitar simultaneamente para todas as {partiesCount} partes ao adicionar
                  </label>
                )}
                <div className="flex gap-2 pt-1">
                  <Button variant="ghost" size="sm" onClick={() => onSetAddingItem(false)} className="flex-1 text-xs font-bold">
                    Cancelar
                  </Button>
                  <Button size="sm" onClick={onAddItem} className="flex-1 text-xs font-bold" disabled={!newItemName.trim()}>
                    Adicionar
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>

        <SheetFooter className="flex-row justify-end gap-2 border-t border-border bg-background px-6 py-4">
          <div className="w-full">
            <p className="mb-2 text-caption text-muted-foreground">
              Adicionar em <b className="text-foreground">{activeScope.title}</b>
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
              <Button variant="outline" size="sm" className="gap-1.5" onClick={onOpenPicker}>
                <Paperclip className="h-3.5 w-3.5" /> Selecionar da biblioteca
              </Button>
              <Button size="sm" className="gap-1.5" onClick={() => onSetAddingItem(true)}>
                <Plus className="h-3.5 w-3.5" /> Adicionar documento
              </Button>
            </div>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
