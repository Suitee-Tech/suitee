import { clsx } from "clsx";
import { motion } from "motion/react";
import { History, Shield, ArrowRight } from "lucide-react";
import { Button } from "../../../ui/button";
import { DatePicker } from "../../../ui/date-picker";
import { ResponsiveTable } from "../../../ui/responsive-table";
import React from "react";
import { NativeSelect } from "../../../ui/native-select";

type RouletteHistory = {
  id: string;
  lead: string;
  intent: string;
  broker: string;
  status: string;
  time: string;
  sla: string;
};

type AuditItem = {
  id: string;
  created_at: string;
  action: string;
  actor_id: string;
  actor_email?: string | null;
  target_id?: string | null;
  diff?: Record<string, unknown> | null;
};

interface HistoryTabProps {
  historyData: RouletteHistory[];
  canViewAudit: boolean;
  auditQuery: {
    isLoading: boolean;
    data?: { items: AuditItem[]; total: number } | undefined;
    refetch: () => void;
  };
  auditAction: string;
  setAuditAction: (v: string) => void;
  auditTargetID: string;
  setAuditTargetID: (v: string) => void;
  auditFrom: string;
  setAuditFrom: (v: string) => void;
  auditTo: string;
  setAuditTo: (v: string) => void;
  auditOffset: number;
  setAuditOffset: React.Dispatch<React.SetStateAction<number>>;
  auditLimit: number;
  auditExpanded: Record<string, boolean>;
  auditToggleExpand: (id: string) => void;
  auditDownloadCSV: () => void;
  getHistoryStatusStyle: (status: string) => string;
}

export function HistoryTab({
  historyData,
  canViewAudit,
  auditQuery,
  auditAction,
  setAuditAction,
  auditTargetID,
  setAuditTargetID,
  auditFrom,
  setAuditFrom,
  auditTo,
  setAuditTo,
  auditOffset,
  setAuditOffset,
  auditLimit,
  auditExpanded,
  auditToggleExpand,
  auditDownloadCSV,
  getHistoryStatusStyle,
}: HistoryTabProps) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col">
        <div className="p-4 border-b border-border bg-muted/50 flex items-center justify-between">
          <h3 className="text-base font-bold text-foreground flex items-center gap-2">
            <History className="w-5 h-5 text-primary-600" /> Log de Distribuições Recentes
          </h3>
          <Button variant="outline" size="sm">
            Filtrar
          </Button>
        </div>

        <ResponsiveTable<RouletteHistory>
          data={historyData}
          getRowKey={(row) => row.id}
          caption="Log de distribuições recentes"
          empty={<span className="text-sm text-muted-foreground">Nenhuma distribuição encontrada.</span>}
          columns={[
            {
              key: "lead",
              header: "ID Lead",
              cell: (item) => (
                <>
                  <span className="text-sm font-bold text-foreground">{item.lead}</span>
                  <div className="text-xs text-muted-foreground font-mono mt-0.5">{item.id}</div>
                </>
              ),
            },
            {
              key: "intent",
              header: "Intenção / Qualificação",
              cell: (item) => <span className="text-sm text-foreground">{item.intent}</span>,
            },
            {
              key: "broker",
              header: "Corretor Atribuído",
              cell: (item) => (
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-foreground">{item.broker}</span>
                  {item.status === "redirecionado" && (
                    <span title="Foi redirecionado para outro corretor">
                      <ArrowRight className="w-4 h-4 text-status-critical" />
                    </span>
                  )}
                </div>
              ),
            },
            {
              key: "time",
              header: "Horário / SLA",
              cell: (item) => (
                <>
                  <span className="block text-sm font-medium text-foreground">{item.time}</span>
                  <span className={clsx("block text-micro font-bold mt-0.5", item.sla.includes("Expirado") ? "text-status-critical" : "text-muted-foreground")}>
                    SLA: {item.sla}
                  </span>
                </>
              ),
            },
            {
              key: "status",
              header: "Status",
              cell: (item) => (
                <span className={clsx("px-2.5 py-1 text-caption font-bold rounded-full uppercase tracking-wider", getHistoryStatusStyle(item.status))}>
                  {item.status}
                </span>
              ),
            },
          ]}
        />
      </div>

      {canViewAudit && (
        <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col">
          <div className="p-4 border-b border-border bg-muted/50 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                  <Shield className="w-5 h-5 text-primary-600" aria-hidden="true" /> Auditoria
                </h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Mudanças de configuração e eventos relevantes (atribuições, pausas e escalonamentos).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => auditQuery.refetch()} aria-label="Recarregar auditoria">
                  Recarregar
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={auditDownloadCSV}
                  disabled={(auditQuery.data?.items ?? []).length === 0}
                  aria-label="Exportar auditoria para CSV"
                  className="border-primary-200 bg-primary-50 text-primary-700 hover:bg-primary-100 hover:text-primary-700"
                >
                  Exportar CSV
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              <label htmlFor="roulette-audit-action" className="text-xs font-bold text-muted-foreground flex flex-col gap-1">
                Ação
                <NativeSelect
                  id="roulette-audit-action"
                  value={auditAction}
                  onChange={(e) => setAuditAction(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-border bg-card text-xs font-medium text-foreground hover:bg-muted transition-colors"
                >
                  <option value="">Todas</option>
                  <option value="config.update">config.update</option>
                  <option value="lead.assigned">lead.assigned</option>
                  <option value="lead.unassigned">lead.unassigned</option>
                  <option value="broker.paused">broker.paused</option>
                  <option value="lead.escalated">lead.escalated</option>
                  <option value="lead.escalation_capped">lead.escalation_capped</option>
                </NativeSelect>
              </label>
              <label className="text-xs font-bold text-muted-foreground flex flex-col gap-1">
                Alvo (broker/lead ID)
                <input
                  type="text"
                  value={auditTargetID}
                  onChange={(e) => setAuditTargetID(e.target.value)}
                  placeholder="UUID exato"
                  className="px-3 py-2 rounded-lg border border-border bg-card text-xs font-medium text-foreground placeholder:text-muted-foreground"
                />
              </label>
              <div className="text-xs font-bold text-muted-foreground flex flex-col gap-1">
                <span>De</span>
                <DatePicker
                  aria-label="De"
                  compact
                  clearable
                  value={auditFrom}
                  onChange={setAuditFrom}
                  className="w-[148px]"
                />
              </div>
              <div className="text-xs font-bold text-muted-foreground flex flex-col gap-1">
                <span>Até</span>
                <DatePicker
                  aria-label="Até"
                  compact
                  clearable
                  value={auditTo}
                  onChange={setAuditTo}
                  className="w-[148px]"
                />
              </div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[900px]">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-xs font-medium tracking-wide">
                  <th className="px-6 py-4">Quando</th>
                  <th className="px-6 py-4">Ação</th>
                  <th className="px-6 py-4">Ator</th>
                  <th className="px-6 py-4">Alvo</th>
                  <th className="px-6 py-4">Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {auditQuery.isLoading && (
                  <tr>
                    <td className="px-6 py-6 text-sm text-muted-foreground" colSpan={5}>
                      Carregando...
                    </td>
                  </tr>
                )}
                {!auditQuery.isLoading && (auditQuery.data?.items ?? []).length === 0 && (
                  <tr>
                    <td className="px-6 py-6 text-sm text-muted-foreground" colSpan={5}>
                      Nenhum evento encontrado.
                    </td>
                  </tr>
                )}
                {(auditQuery.data?.items ?? []).map((e) => {
                  const keys = e.diff ? Object.keys(e.diff) : [];
                  const actor = e.actor_email || e.actor_id || "—";
                  const target = e.target_id || "—";
                  const isExpanded = !!auditExpanded[e.id];
                  return (
                    <React.Fragment key={e.id}>
                      <tr className="hover:bg-muted/80 transition-colors">
                        <td className="px-6 py-4">
                          <div className="text-sm font-medium text-foreground">{new Date(e.created_at).toLocaleString()}</div>
                        </td>
                        <td className="px-6 py-4">
                          <span className="px-2.5 py-1 text-caption font-bold rounded-full bg-primary-50 text-primary-700 border border-primary-200">
                            {e.action}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-sm font-bold text-foreground">{actor}</span>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-sm text-muted-foreground font-mono break-all">{target}</span>
                        </td>
                        <td className="px-6 py-4">
                          {keys.length > 0 ? (
                            <Button
                              type="button"
                              variant="link"
                              size="sm"
                              onClick={() => auditToggleExpand(e.id)}
                              aria-expanded={isExpanded}
                              aria-label={isExpanded ? `Ocultar detalhes do evento ${e.action}` : `Ver detalhes do evento ${e.action}`}
                              className="h-auto p-0"
                            >
                              {isExpanded ? "Ocultar" : `Ver ${keys.length} ${keys.length === 1 ? "campo" : "campos"}`}
                            </Button>
                          ) : (
                            <span className="text-sm text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                      {isExpanded && keys.length > 0 && (
                        <tr className="bg-muted/40">
                          <td colSpan={5} className="px-6 py-3">
                            <pre className="text-xs bg-card border border-border rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-all max-h-96 overflow-y-auto">
                              {JSON.stringify(e.diff, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="p-4 border-t border-border bg-muted/30 flex items-center justify-between">
            <div className="text-xs text-muted-foreground">
              Mostrando <span className="font-bold text-foreground">{(auditQuery.data?.items ?? []).length}</span> de{" "}
              <span className="font-bold text-foreground">{auditQuery.data?.total ?? 0}</span>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setAuditOffset((p) => Math.max(0, p - auditLimit))} disabled={auditOffset === 0}>
                Anterior
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAuditOffset((p) => p + auditLimit)}
                disabled={auditOffset + auditLimit >= (auditQuery.data?.total ?? 0)}
              >
                Próxima
              </Button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
