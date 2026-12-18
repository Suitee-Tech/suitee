import { clsx } from "clsx";
import { motion } from "motion/react";
import { Users, Clock, RefreshCw, Search, Settings, Building2, UserCheck, Activity, Loader2 } from "lucide-react";
import { Button } from "../../../ui/button";
import { MediaImage } from "../../../components/MediaImage";
import { NativeSelect } from "../../../ui/native-select";
import { MetricValue } from "../../../ui/metric-value";

type BrokerRow = {
  id: string;
  name: string;
  avatar: string;
  status: "online" | "paused";
  slaPaused: boolean;
  load: number;
  maxLoad: number;
  specialty: string[];
  region: string;
  lastAssigned: string;
  lastAssignedAt: number | null;
  role: string;
};

interface BrokersQueueTabProps {
  filteredBrokers: BrokerRow[];
  brokers: BrokerRow[];
  brokersQuery: string;
  setBrokersQuery: (v: string) => void;
  brokersStatusFilter: "all" | "online" | "paused" | "slaPaused";
  setBrokersStatusFilter: (v: "all" | "online" | "paused" | "slaPaused") => void;
  brokersRoleFilter: string;
  setBrokersRoleFilter: (v: string) => void;
  brokersSort: "queue" | "name" | "load" | "last";
  setBrokersSort: (v: "queue" | "name" | "load" | "last") => void;
  brokerRoleOptions: { role: string; count: number }[];
  roleLabel: (role: string) => string;
  getStatusColor: (status: string) => string;
  focusMode: boolean;
  togglingAgents: Set<string>;
  onlineBrokersCount: number;
  activeBrokersCount: number;
  leadsHojeReal: number;
  slaMedioHoje: string;
  redirecionadosHojeCount: number;
  pctRedirecionados: number;
  onToggleBrokerStatus: (brokerId: string, currentStatus: string) => void;
  onOpenCapabilities: (brokerId: string) => void;
  onAddBrokerToRoulette: () => void;
}

export function BrokersQueueTab({
  filteredBrokers,
  brokers,
  brokersQuery,
  setBrokersQuery,
  brokersStatusFilter,
  setBrokersStatusFilter,
  brokersRoleFilter,
  setBrokersRoleFilter,
  brokersSort,
  setBrokersSort,
  brokerRoleOptions,
  roleLabel,
  getStatusColor,
  focusMode,
  togglingAgents,
  onlineBrokersCount,
  activeBrokersCount,
  leadsHojeReal,
  slaMedioHoje,
  redirecionadosHojeCount,
  pctRedirecionados,
  onToggleBrokerStatus,
  onOpenCapabilities,
  onAddBrokerToRoulette,
}: BrokersQueueTabProps) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
      {!focusMode && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-6">
          <div className="min-w-0 bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-full bg-status-ok-soft flex items-center justify-center shrink-0">
                <UserCheck className="w-4 h-4 text-status-ok" />
              </div>
              <span className="text-sm font-medium text-muted-foreground truncate">Corretores Online</span>
            </div>
            <MetricValue as="h2" size="xl" className="text-foreground">
              {onlineBrokersCount} <span className="text-sm font-medium text-muted-foreground">/ {activeBrokersCount} ativos</span>
            </MetricValue>
          </div>

          <div className="min-w-0 bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-full bg-primary-50 flex items-center justify-center shrink-0">
                <Activity className="w-4 h-4 text-primary-600" />
              </div>
              <span className="text-sm font-medium text-muted-foreground truncate">Leads Hoje</span>
            </div>
            <MetricValue as="h2" value={leadsHojeReal} size="xl" className="text-foreground" />
          </div>

          <div className="min-w-0 bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-full bg-status-warning-soft flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4 text-status-warning" />
              </div>
              <span className="text-sm font-medium text-muted-foreground truncate">Tempo Médio (SLA)</span>
            </div>
            <MetricValue as="h2" value={slaMedioHoje} size="xl" className="text-foreground" />
          </div>

          <div className="min-w-0 bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-full bg-status-critical-soft flex items-center justify-center shrink-0">
                <RefreshCw className="w-4 h-4 text-status-critical" />
              </div>
              <span className="text-sm font-medium text-muted-foreground truncate">Redirecionados (Hoje)</span>
            </div>
            <MetricValue as="h2" size="xl" className="text-foreground">
              {redirecionadosHojeCount} <span className="text-sm font-medium text-muted-foreground">({pctRedirecionados}%)</span>
            </MetricValue>
          </div>
        </div>
      )}

      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="p-5 border-b border-border bg-muted/50 flex items-center justify-between">
          <h3 className="text-base font-bold text-foreground flex items-center gap-2">
            <Users className="w-5 h-5 text-primary-600" /> Fila e Balanceamento de Carga
          </h3>
          <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={onAddBrokerToRoulette}>
            Adicionar Corretor à Roleta
          </Button>
        </div>
        <div className="p-4 border-b border-border bg-card">
          <div className="flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                value={brokersQuery}
                onChange={(e) => setBrokersQuery(e.target.value)}
                placeholder="Buscar por nome, região, especialidade ou ID..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-border text-sm bg-card outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
              />
            </div>
            <div className="flex gap-2">
              <NativeSelect
                aria-label="Filtrar corretores por status"
                value={brokersStatusFilter}
                onChange={(e) => setBrokersStatusFilter(e.target.value as "all" | "online" | "paused" | "slaPaused")}
                className="px-3 py-2 rounded-xl border border-border text-sm bg-card outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
              >
                <option value="all">Todos</option>
                <option value="online">Online</option>
                <option value="paused">Em pausa</option>
                <option value="slaPaused">Pausado (SLA)</option>
              </NativeSelect>
              <NativeSelect
                aria-label="Filtrar corretores por papel"
                value={brokersRoleFilter}
                onChange={(e) => setBrokersRoleFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-border text-sm bg-card outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
              >
                <option value="all">Papel: Todos</option>
                {brokerRoleOptions.map((o) => (
                  <option key={o.role} value={o.role}>
                    {roleLabel(o.role)} ({o.count})
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label="Ordenar fila de corretores"
                value={brokersSort}
                onChange={(e) => setBrokersSort(e.target.value as "queue" | "name" | "load" | "last")}
                className="px-3 py-2 rounded-xl border border-border text-sm bg-card outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
              >
                <option value="queue">Ordenar: Fila</option>
                <option value="name">Ordenar: Nome</option>
                <option value="load">Ordenar: Carga</option>
                <option value="last">Ordenar: Último lead</option>
              </NativeSelect>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setBrokersQuery("");
                  setBrokersStatusFilter("all");
                  setBrokersRoleFilter("all");
                  setBrokersSort("queue");
                }}
              >
                Limpar
              </Button>
            </div>
          </div>
          <div className="mt-3 text-xs text-muted-foreground">
            Mostrando <span className="font-bold text-foreground">{filteredBrokers.length}</span> de{" "}
            <span className="font-bold text-foreground">{brokers.length}</span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border text-muted-foreground text-xs font-medium tracking-wide">
                <th className="px-6 py-4">Corretor</th>
                <th className="px-6 py-4">Especialidade / Região</th>
                <th className="px-6 py-4">Carga de Atendimento</th>
                <th className="px-6 py-4">Último Lead</th>
                <th className="px-6 py-4 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredBrokers.map((broker) => (
                <tr key={broker.id} className="hover:bg-muted/80 transition-colors">
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="relative">
                        {broker.avatar ? (
                          <div className="w-10 h-10 rounded-full overflow-hidden border border-border shadow-sm">
                            <MediaImage src={broker.avatar} alt={broker.name} className="w-full h-full object-cover" />
                          </div>
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-primary-100 flex items-center justify-center text-primary-700 font-bold text-sm">
                            {broker.name
                              .split(" ")
                              .map((n) => n[0])
                              .join("")}
                          </div>
                        )}
                        <span className={clsx("absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-card", getStatusColor(broker.status))}></span>
                      </div>
                      <div>
                        <div className="text-sm font-bold text-foreground">{broker.name}</div>
                        <div className="text-xs text-muted-foreground capitalize">
                          {broker.slaPaused ? "Pausado (SLA)" : broker.status === "paused" ? "Em Pausa" : broker.status}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap gap-1 mb-1">
                      {broker.specialty.map((spec, i) => (
                        <span key={i} className="px-2 py-0.5 bg-muted text-muted-foreground text-micro font-bold rounded">
                          {spec}
                        </span>
                      ))}
                    </div>
                    <div className="text-micro text-muted-foreground font-medium flex items-center gap-1">
                      <Building2 className="w-3 h-3" /> {broker.region}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    {(() => {
                      const max = broker.maxLoad > 0 ? broker.maxLoad : 0;
                      const pct = max > 0 ? Math.min(100, (broker.load / max) * 100) : 0;
                      return (
                        <>
                          <div className="flex items-center justify-between text-xs mb-1">
                            {!focusMode ? (
                              <span className="font-bold text-foreground">{broker.load} leads ativos</span>
                            ) : (
                              <span className="font-bold text-muted-foreground select-none">Oculto</span>
                            )}
                            <span className="text-muted-foreground">Máx {max > 0 ? max : "∞"}</span>
                          </div>
                          <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                            <div
                              className={clsx("h-full rounded-full transition-all", max > 0 && broker.load / max > 0.8 ? "bg-status-warning" : "bg-primary-500")}
                              style={{ width: `${pct}%` }}
                            ></div>
                          </div>
                        </>
                      );
                    })()}
                  </td>
                  <td className="px-6 py-4 text-sm text-muted-foreground">{broker.lastAssigned}</td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-9"
                        onClick={() => onOpenCapabilities(broker.id)}
                        aria-label="Editar capacidade"
                      >
                        <Settings className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={togglingAgents.has(broker.id)}
                        onClick={() => onToggleBrokerStatus(broker.id, broker.status)}
                        className={clsx(
                          broker.status === "paused" &&
                            "bg-primary-50 border-primary-200 text-primary-700 hover:bg-primary-100 hover:text-primary-700",
                        )}
                      >
                        {togglingAgents.has(broker.id) ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : broker.status === "paused" ? (
                          "Retomar"
                        ) : (
                          "Pausar"
                        )}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredBrokers.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-sm text-muted-foreground text-center">
                    Nenhum corretor encontrado com os filtros atuais.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </motion.div>
  );
}
