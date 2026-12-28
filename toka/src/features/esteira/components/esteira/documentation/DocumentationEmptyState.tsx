import { Plus, Settings2, UploadCloud, UserPlus } from "lucide-react";
import { clsx } from "clsx";
import { Badge } from "../../../../../shared/ui/badge";
import { Button } from "../../../../../shared/ui/button";
import type { ChecklistTemplateId } from "../../../../../shared/data";
import { PARTY_ROLE_LABELS } from "../../../../../shared/deals/partyLabels";
import type { ChecklistTemplateDTO, DealType, PartyDTO } from "../../../../../shared/services/deal.service";
import { isTemplateRecommendedForDealType } from "./documentationUtils";

interface DocumentationEmptyStateProps {
  dealId: string;
  dealType?: DealType;
  parties: PartyDTO[];
  isMultiParty: boolean;
  templates: ChecklistTemplateDTO[];
  emptyTargetPartyId: string;
  onSelectTargetPartyId: (id: string) => void;
  onInitChecklist: (dealId: string, templateId: ChecklistTemplateId) => void;
  onApplyTemplate: (templateId: ChecklistTemplateId, partyId: string, mode: "append") => void;
  onOpenConfig: (partyId: string | null) => void;
  onCreateCustom: (partyId: string | null) => void;
  onGoToParties?: () => void;
}

export function DocumentationEmptyState({
  dealId,
  dealType,
  parties,
  isMultiParty,
  templates,
  emptyTargetPartyId,
  onSelectTargetPartyId,
  onInitChecklist,
  onApplyTemplate,
  onOpenConfig,
  onCreateCustom,
  onGoToParties,
}: DocumentationEmptyStateProps) {
  return (
    <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
      <div className="mx-auto max-w-xl text-center">
        <UploadCloud className="mx-auto mb-3 h-10 w-10 text-muted-foreground/60" />
        <h3 className="text-base font-bold text-foreground">Checklist de Documentos</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Escolha o destinatário e aplique um pacote inicial de documentos ou monte um checklist personalizado.
        </p>
      </div>

      {isMultiParty && (
        <div className="mx-auto mt-4 max-w-xl">
          <p className="mb-1.5 text-center text-micro font-bold uppercase tracking-wide text-muted-foreground">
            Aplicar pacote em
          </p>
          <div className="flex flex-wrap justify-center gap-1.5">
            <button
              type="button"
              onClick={() => onSelectTargetPartyId("")}
              className={clsx(
                "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                emptyTargetPartyId === ""
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-card text-muted-foreground hover:bg-muted",
              )}
            >
              Geral
            </button>
            {parties.map((party) => {
              const active = emptyTargetPartyId === party.id;
              return (
                <button
                  key={party.id}
                  type="button"
                  onClick={() => onSelectTargetPartyId(party.id)}
                  className={clsx(
                    "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                    active
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-card text-muted-foreground hover:bg-muted",
                  )}
                >
                  {PARTY_ROLE_LABELS[party.role] ?? party.role} — {party.name || party.email || party.id}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="mx-auto mt-4 grid max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2">
        {templates.map((tpl) => {
          const recommended = isTemplateRecommendedForDealType(tpl.id, dealType);
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                if (!dealId) return;
                if (!emptyTargetPartyId) {
                  onInitChecklist(dealId, tpl.id as ChecklistTemplateId);
                } else {
                  onApplyTemplate(tpl.id as ChecklistTemplateId, emptyTargetPartyId, "append");
                }
              }}
              className={clsx(
                "flex flex-col justify-between rounded-xl border px-4 py-3 text-left transition-colors hover:border-primary/40 hover:bg-primary/5",
                recommended ? "border-primary/30 bg-primary/5" : "border-border bg-muted/40",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm font-bold text-foreground">{tpl.label}</span>
                {recommended && <Badge variant="info">Recomendado</Badge>}
              </div>
              <span className="mt-1 text-xs text-muted-foreground">
                {tpl.items.length} documentos ({tpl.items.filter((item) => item.required).length} obrigatórios)
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <Button variant="outline" size="sm" onClick={() => onOpenConfig(emptyTargetPartyId || null)}>
          <Settings2 className="h-3.5 w-3.5" /> Configurar pacotes
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onCreateCustom(emptyTargetPartyId || null)}>
          <Plus className="h-3.5 w-3.5" /> Criar checklist personalizado
        </Button>
        {parties.length === 0 && onGoToParties && (
          <Button variant="ghost" size="sm" onClick={onGoToParties}>
            <UserPlus className="h-3.5 w-3.5" /> Cadastrar partes primeiro
          </Button>
        )}
      </div>
    </div>
  );
}
