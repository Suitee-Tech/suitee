import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { RefreshCw, LayoutGrid, List, Activity, ArrowRight } from "lucide-react";
import { MediaImage } from "../../../components/MediaImage";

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

type LiveFeedItem = {
  id: string;
  uniqueKey: string;
  name: string;
  intent: string;
  broker: string;
  status: string;
  time: string;
};

interface LiveMonitorTabProps {
  brokers: BrokerRow[];
  liveFeed: LiveFeedItem[];
  isRouletteEnabled: boolean;
  isWsConnected: boolean;
  liveViewMode: "cards" | "list";
  setLiveViewMode: (mode: "cards" | "list") => void;
  queueStage: string;
  stageBrokerPoolsMap: Record<string, string[]>;
  activeRouletteAgents: string[];
  stageLastIndexMap: Record<string, number>;
  rouletteLastIndex: number;
}

export function LiveMonitorTab({
  brokers,
  liveFeed,
  isRouletteEnabled,
  isWsConnected,
  liveViewMode,
  setLiveViewMode,
  queueStage,
  stageBrokerPoolsMap,
  activeRouletteAgents,
  stageLastIndexMap,
  rouletteLastIndex,
}: LiveMonitorTabProps) {
  const orderedBrokers = (() => {
    const online = brokers.filter((b) => b.status === "online");
    const byId = new Map(online.map((b) => [b.id, b]));
    const stageKey = String(queueStage || "NEW").toUpperCase();
    const pool = (stageBrokerPoolsMap[stageKey]?.length ? stageBrokerPoolsMap[stageKey] : activeRouletteAgents) || [];
    const start = stageLastIndexMap[stageKey] ?? rouletteLastIndex;
    const len = pool.length;
    const offset = len > 0 ? (start >= 0 ? (start + 1) % len : 0) : 0;
    const rotated = len > 0 ? [...pool.slice(offset), ...pool.slice(0, offset)] : [];
    const ordered: BrokerRow[] = [];
    const used = new Set<string>();
    for (const id of rotated) {
      const b = byId.get(id);
      if (!b) continue;
      ordered.push(b);
      used.add(id);
    }
    for (const b of online) {
      if (!used.has(b.id)) ordered.push(b);
    }
    return ordered;
  })();

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="h-full flex flex-col flex-1 min-h-0">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 h-full min-h-0">
        <div className="lg:col-span-2 flex flex-col h-full bg-muted/50 overflow-hidden">
          <div className="flex items-center justify-between mb-4 flex-none">
            <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
              <RefreshCw className={clsx("w-5 h-5 text-primary-600", isRouletteEnabled && "animate-spin")} /> Roleta de Distribuição
            </h3>
            <div className="flex items-center gap-3">
              <div className="flex items-center bg-card border border-border rounded-lg p-0.5 shadow-sm">
                <button
                  type="button"
                  onClick={() => setLiveViewMode("cards")}
                  className={clsx(
                    "p-1.5 rounded-md transition-colors",
                    liveViewMode === "cards" ? "bg-muted text-primary-600" : "text-muted-foreground hover:text-muted-foreground",
                  )}
                  title="Visualização em Cards"
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLiveViewMode("list")}
                  className={clsx(
                    "p-1.5 rounded-md transition-colors",
                    liveViewMode === "list" ? "bg-muted text-primary-600" : "text-muted-foreground hover:text-muted-foreground",
                  )}
                  title="Visualização em Lista"
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
              <span className="hidden sm:inline-block text-xs font-medium text-muted-foreground bg-card px-3 py-1.5 border border-border rounded-lg shadow-sm">
                Apenas corretores online
              </span>
            </div>
          </div>

          <div className={clsx("flex flex-col relative w-full overflow-y-auto pr-2 flex-1 pb-4", liveViewMode === "cards" ? "gap-4" : "gap-2")}>
            {orderedBrokers.map((broker, index) => (
              <motion.div
                key={broker.id}
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: "spring", stiffness: 300, damping: 25, mass: 1 }}
                className={clsx(
                  "bg-card flex z-10",
                  liveViewMode === "cards"
                    ? "p-4 rounded-2xl flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                    : "p-3 rounded-xl items-center justify-between gap-3",
                  index === 0
                    ? liveViewMode === "cards"
                      ? "border-2 border-primary-500 shadow-md ring-4 ring-primary-500/10"
                      : "border-l-4 border-primary-500 shadow-sm border-t border-r border-b border-y-slate-200 border-r-slate-200"
                    : "border border-border shadow-sm opacity-90",
                )}
              >
                <div className="flex items-center gap-4 flex-1 w-full min-w-0">
                  <div
                    className={clsx(
                      "rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0",
                      liveViewMode === "cards" ? "w-10 h-10" : "w-8 h-8 text-xs",
                      index === 0 ? "bg-primary-600 text-white" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {index + 1}º
                  </div>

                  <div className="flex items-center gap-3 min-w-0">
                    {broker.avatar ? (
                      <div className={clsx("rounded-full overflow-hidden flex-shrink-0 border border-border shadow-sm", liveViewMode === "cards" ? "w-10 h-10" : "w-8 h-8")}>
                        <MediaImage src={broker.avatar} alt={broker.name} className="w-full h-full object-cover shrink-0" />
                      </div>
                    ) : (
                      <div
                        className={clsx(
                          "rounded-full bg-primary-100 flex items-center justify-center text-primary-700 font-bold flex-shrink-0",
                          liveViewMode === "cards" ? "w-10 h-10" : "w-8 h-8 text-xs",
                        )}
                      >
                        {broker.name
                          .split(" ")
                          .map((n: string) => n[0])
                          .join("")}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className={clsx("font-bold text-foreground flex items-center gap-2 truncate", liveViewMode === "list" && "text-sm")}>
                        {broker.name}
                        {index === 0 && (
                          <span
                            className={clsx(
                              "bg-primary-100 text-primary-700 rounded-full uppercase tracking-wider font-bold",
                              liveViewMode === "cards" ? "px-2 py-0.5 text-micro" : "px-1.5 py-0.5 text-caption",
                            )}
                          >
                            Próximo
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground mt-0.5 flex flex-wrap gap-1">
                        {broker.specialty
                          .slice(0, liveViewMode === "list" ? 1 : undefined)
                          .map((s: string) => (
                            <span key={s} className="bg-muted px-1.5 py-0.5 rounded text-micro truncate">
                              {s}
                            </span>
                          ))}
                        {liveViewMode === "list" && broker.specialty.length > 1 && <span className="text-micro text-muted-foreground">+{broker.specialty.length - 1}</span>}
                      </div>
                    </div>
                  </div>
                </div>

                <div className={clsx("bg-muted border border-border flex-shrink-0", liveViewMode === "cards" ? "w-full sm:w-48 p-3 rounded-xl" : "w-32 p-2 rounded-lg ml-auto")}>
                  <div className={clsx("flex items-center justify-between mb-1.5", liveViewMode === "cards" ? "text-xs" : "text-micro")}>
                    <span className="font-bold text-foreground">{liveViewMode === "cards" ? "Carga Atual" : "Carga"}</span>
                    <span className="text-muted-foreground font-medium">
                      {broker.load}/{broker.maxLoad}
                    </span>
                  </div>
                  <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                    <motion.div
                      className={clsx("h-full rounded-full", broker.maxLoad > 0 && broker.load / broker.maxLoad > 0.8 ? "bg-status-warning" : "bg-primary-500")}
                      initial={{ width: 0 }}
                      animate={{ width: `${broker.maxLoad > 0 ? (broker.load / broker.maxLoad) * 100 : 0}%` }}
                      transition={{ duration: 0.5 }}
                    />
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>

        <div className="flex flex-col h-full bg-card rounded-2xl border border-border shadow-sm p-5 relative overflow-hidden min-h-0">
          <h3 className="text-sm font-bold text-foreground mb-4 flex items-center gap-2 uppercase tracking-wider flex-none">
            <Activity className="w-4 h-4 text-status-ok" /> Últimos Leads
            <span
              className={clsx(
                "text-xs px-2 py-0.5 rounded-full ml-2 border",
                isWsConnected ? "bg-status-ok-soft text-status-ok border-status-ok/30" : "bg-muted text-muted-foreground border-border",
              )}
            >
              {isWsConnected ? "Ao vivo" : "Reconectando"}
            </span>
          </h3>

          <div className="flex flex-col gap-3 relative flex-1 overflow-y-auto pr-1 pb-4">
            <AnimatePresence>
              {liveFeed.length === 0 ? (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-col items-center justify-center h-40 text-center">
                  <div className="w-12 h-12 bg-muted rounded-full flex items-center justify-center mb-3">
                    <Activity className="w-6 h-6 text-muted-foreground animate-pulse" />
                  </div>
                  <p className="text-sm font-medium text-muted-foreground">Aguardando novos leads entrarem na roleta...</p>
                </motion.div>
              ) : (
                liveFeed.map((lead, i) => (
                  <motion.div
                    key={lead.uniqueKey}
                    layout
                    initial={{ opacity: 0, x: 20, y: -20, scale: 0.95 }}
                    animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.2 } }}
                    transition={{ type: "spring", stiffness: 400, damping: 25 }}
                    className={clsx("bg-card border shadow-sm relative overflow-hidden rounded-xl flex-shrink-0", i === 0 ? "border-status-ok/40 ring-1 ring-status-ok/20" : "border-border")}
                  >
                    {i === 0 && <div className="absolute top-0 left-0 w-1 h-full bg-status-ok rounded-l-xl" />}

                    <div className="p-4 pl-5">
                      <div className="flex justify-between items-center mb-2">
                        <span className="text-caption font-bold text-muted-foreground font-mono">{lead.id}</span>
                        <span className="text-caption font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded-md">{lead.time}</span>
                      </div>
                      <p className="text-sm font-bold text-foreground truncate">{lead.name}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{lead.intent}</p>
                      <div className="mt-3 pt-2.5 border-t border-border flex items-center gap-2">
                        <ArrowRight className="w-3.5 h-3.5 text-status-ok flex-shrink-0" />
                        <span className="text-caption font-bold text-status-ok truncate">Enviado p/ {lead.broker}</span>
                      </div>
                    </div>
                  </motion.div>
                ))
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
