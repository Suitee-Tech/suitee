import React from "react";
import { FileText, Clock, AlertCircle, CheckCircle2 } from "lucide-react";
import { motion } from "motion/react";
import type { MaintenanceTicket } from "../../../services/maintenance.service";

interface MaintenanceKpisProps {
  tickets: MaintenanceTicket[];
}

export function MaintenanceKpis({ tickets }: MaintenanceKpisProps) {
  const kpis = {
    total: tickets.length,
    emAnalise: tickets.filter(t => t.status === 'Em Análise').length,
    emAndamento: tickets.filter(t => t.status === 'Em Andamento').length,
    concluidas: tickets.filter(t => t.status === 'Concluído').length,
  };

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.3, ease: "easeInOut" }}
    >
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div className="bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center">
              <FileText className="w-4 h-4 text-muted-foreground" />
            </div>
            <span className="text-sm font-medium text-muted-foreground">Total de Solicitações</span>
          </div>
          <h2 className="text-3xl font-bold text-foreground">{kpis.total}</h2>
        </div>

        <div className="bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-status-warning-soft flex items-center justify-center">
              <Clock className="w-4 h-4 text-status-warning" />
            </div>
            <span className="text-sm font-medium text-muted-foreground">Em Análise</span>
          </div>
          <h2 className="text-3xl font-bold text-foreground">{kpis.emAnalise}</h2>
        </div>

        <div className="bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-primary-50 flex items-center justify-center">
              <AlertCircle className="w-4 h-4 text-primary-600" />
            </div>
            <span className="text-sm font-medium text-muted-foreground">Em Andamento</span>
          </div>
          <h2 className="text-3xl font-bold text-foreground">{kpis.emAndamento}</h2>
        </div>

        <div className="bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-status-ok-soft flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4 text-status-ok" />
            </div>
            <span className="text-sm font-medium text-muted-foreground">Concluídas</span>
          </div>
          <h2 className="text-3xl font-bold text-foreground">{kpis.concluidas}</h2>
        </div>
      </div>
    </motion.div>
  );
}
