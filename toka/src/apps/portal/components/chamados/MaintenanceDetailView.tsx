import { Badge } from "../../../../shared/ui/badge";
import { Button } from "../../../../shared/ui/button";
import { Card, CardContent } from "../../../../shared/ui/card";
import { formatDateBR, maintenanceStatusLabel, maintenanceTimelineIndex } from "../../hooks/usePortalChamados";
import { AttachmentGrid } from "./TicketCard";

interface MaintenanceDetailViewProps {
  maintenance: {
    id: string;
    category?: string;
    type?: string;
    priority?: string;
    created_at: string;
    description?: string;
    status?: string;
    attachments?: string[];
  };
  onClose: () => void;
}

export function MaintenanceDetailView({ maintenance, onClose }: MaintenanceDetailViewProps) {
  const current = maintenanceTimelineIndex(maintenance.status);
  const statusLbl = maintenanceStatusLabel(maintenance.status);
  const cancelled = statusLbl === "Cancelado";
  const pct = cancelled ? 0 : (current / 3) * 100;
  const steps = ["Abertura", "Análise", "Agendamento", "Conclusão"] as const;

  return (
    <section className="px-5 mt-6">
      <Card>
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-base font-bold text-foreground">{maintenance.category || "Manutenção"}</div>
              <div className="text-xs text-muted-foreground mt-1">
                {maintenance.type} · {maintenance.priority}
              </div>
              <div className="text-xs text-muted-foreground mt-1">Aberto em {formatDateBR(maintenance.created_at)}</div>
            </div>
            <div className="flex flex-col items-end gap-2">
              <Badge variant="outline">{statusLbl}</Badge>
              <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                Fechar
              </Button>
            </div>
          </div>

          <div className="mt-4">
            <div className="relative flex items-start justify-between">
              {/* Background connector */}
              <div className="absolute top-[11px] left-0 right-0 h-px bg-border" aria-hidden="true" />
              {/* Filled connector */}
              <div
                className="absolute top-[11px] left-0 h-px bg-primary transition-all duration-500"
                style={{ width: pct + "%" }}
                aria-hidden="true"
              />
              {steps.map((label, idx) => {
                const done = !cancelled && idx < current;
                const active = !cancelled && idx === current;
                const dotClass = done
                  ? "border-primary bg-primary text-primary-foreground"
                  : active
                    ? "border-primary bg-background"
                    : "border-border bg-background";
                const textClass = active || done ? "text-primary" : "text-muted-foreground/50";
                return (
                  <div key={label} className="flex flex-1 flex-col items-center gap-1.5">
                    <div
                      className={"relative z-10 flex h-6 w-6 items-center justify-center rounded-full border-2 transition-all shrink-0 " + dotClass}
                    >
                      {done ? (
                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      ) : (
                        <span className={"text-caption font-bold " + (active ? "text-primary" : "text-muted-foreground/50")}>
                          {idx + 1}
                        </span>
                      )}
                    </div>
                    <div className={"text-caption font-semibold leading-tight text-center " + textClass}>{label}</div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-4 text-sm text-foreground whitespace-pre-wrap">{maintenance.description}</div>

          {maintenance.attachments && maintenance.attachments.length > 0 && (
            <div className="mt-4 border-t pt-4">
              <div className="text-label font-bold text-foreground">Fotos</div>
              <AttachmentGrid attachments={maintenance.attachments} heightClass="h-24" />
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
