import React from "react";
import { FileText, Clock, AlertCircle, CheckCircle2 } from "lucide-react";
import { motion } from "motion/react";
import type { MaintenanceTicket } from "../../../services/maintenance.service";
import type { Inspection } from "../../../services/inspection.service";
import { MetricValue } from "../../../ui/metric-value";

interface MaintenanceKpisProps {
  tickets: MaintenanceTicket[];
  inspections?: Inspection[];
}

export function MaintenanceKpis({ tickets, inspections = [] }: MaintenanceKpisProps) {
  const kpis = {
    total: tickets.length,
    emAnalise: tickets.filter(t => t.status === 'Em Análise').length,
    emAndamento: tickets.filter(t => t.status === 'Em Andamento').length,
    concluidas: tickets.filter(t => t.status === 'Concluído').length,
  };
  const inspectionCounts = {
    total: inspections.length,
    abertas: inspections.filter(i => i.status !== 'Concluída' && i.status !== 'Cancelada').length,
    emAndamento: inspections.filter(i => i.status === 'Em andamento').length,
    concluidas: inspections.filter(i => i.status === 'Concluída').length,
  };

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.3, ease: "easeInOut" }}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-6">
        <div className="min-w-0 bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-muted-foreground" />
            </div>
            <span className="text-sm font-medium text-muted-foreground truncate">Total de Solicitações</span>
          </div>
          <div className="min-w-0">
            <MetricValue as="h2" value={kpis.total} size="xl" className="text-foreground" />
            {inspectionCounts.total > 0 && (
              <p className="text-xs text-muted-foreground mt-1">
                + {inspectionCounts.total} vistoria{inspectionCounts.total === 1 ? "" : "s"} de contrato
              </p>
            )}
          </div>
        </div>

        <div className="min-w-0 bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-full bg-status-warning-soft flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4 text-status-warning" />
            </div>
            <span className="text-sm font-medium text-muted-foreground truncate">Em Análise</span>
          </div>
          <div className="min-w-0">
            <MetricValue as="h2" value={kpis.emAnalise} size="xl" className="text-foreground" />
            {inspectionCounts.abertas > 0 && (
              <p className="text-xs text-muted-foreground mt-1">
                + {inspectionCounts.abertas} vistoria{inspectionCounts.abertas === 1 ? "" : "s"} em aberto
              </p>
            )}
          </div>
        </div>

        <div className="min-w-0 bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-full bg-primary-50 flex items-center justify-center shrink-0">
              <AlertCircle className="w-4 h-4 text-primary-600" />
            </div>
            <span className="text-sm font-medium text-muted-foreground truncate">Em Andamento</span>
          </div>
          <div className="min-w-0">
            <MetricValue as="h2" value={kpis.emAndamento} size="xl" className="text-foreground" />
            {inspectionCounts.emAndamento > 0 && (
              <p className="text-xs text-muted-foreground mt-1">
                + {inspectionCounts.emAndamento} vistoria{inspectionCounts.emAndamento === 1 ? "" : "s"} em campo
              </p>
            )}
          </div>
        </div>

        <div className="min-w-0 bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-full bg-status-ok-soft flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4 text-status-ok" />
            </div>
            <span className="text-sm font-medium text-muted-foreground truncate">Concluídas</span>
          </div>
          <div className="min-w-0">
            <MetricValue as="h2" value={kpis.concluidas} size="xl" className="text-foreground" />
            {inspectionCounts.concluidas > 0 && (
              <p className="text-xs text-muted-foreground mt-1">
                + {inspectionCounts.concluidas} vistoria{inspectionCounts.concluidas === 1 ? "" : "s"} concluída{inspectionCounts.concluidas === 1 ? "" : "s"}
              </p>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
