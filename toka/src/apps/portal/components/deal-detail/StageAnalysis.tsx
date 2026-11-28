import { AlertTriangle } from "lucide-react";
import { Button } from "../../../../shared/ui/button";
import type { DealDTO, ChecklistItemDTO } from "../../../../shared/services/deal.service";
import type { PortalPartyFieldsUpdateRequest } from "../../services/portal.service";
import { ChecklistRow } from "./ChecklistRow";

export function StageAnalysis({
  deal,
  checklist,
  checklistError,
  onRetry,
  onUpload,
  onUpdatePartyFields,
}: {
  deal: DealDTO;
  checklist: ChecklistItemDTO[];
  checklistError: boolean;
  onRetry: () => void;
  onUpload: (id: string, file: File) => void;
  onUpdatePartyFields: (id: string, req: PortalPartyFieldsUpdateRequest) => Promise<void>;
}) {
  if (checklistError) {
    return (
      <div className="mt-3 flex items-start justify-between gap-3 rounded-2xl border border-status-warning/25 bg-status-warning-soft/60 p-4">
        <div className="flex min-w-0 items-start gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold text-foreground">Documentos indisponíveis</p>
            <p className="mt-0.5 text-label text-muted-foreground">
              Não foi possível carregar as pendências desta análise.
            </p>
          </div>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onRetry} className="shrink-0 bg-card">
          Tentar novamente
        </Button>
      </div>
    );
  }

  const myPartyId = deal.my_party_id;
  const relevantItems = checklist
    .filter(
      (c) =>
        c.category === "financeiro" ||
        c.category === "pessoal" ||
        c.category === "imovel" ||
        c.category === "juridico" ||
        c.category === "outros",
    )
    .filter((c) => !c.party_id || !myPartyId || c.party_id === myPartyId);

  if (relevantItems.length === 0) {
    return (
      <div className="mt-3 p-3 bg-muted/50 rounded-2xl">
        <p className="text-label text-muted-foreground">
          {deal.due_diligence?.status === "APPROVED"
            ? "Análise aprovada com sucesso."
            : deal.due_diligence?.score_serasa
              ? "Score Serasa: " + String(deal.due_diligence.score_serasa)
              : "Aguardando documentos para iniciar a análise."}
        </p>
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-2">
      {relevantItems.map((item) => (
        <ChecklistRow
          key={item.id}
          item={item}
          onUpload={onUpload}
          onUpdatePartyFields={onUpdatePartyFields}
          dealParties={deal.parties}
        />
      ))}
    </div>
  );
}
