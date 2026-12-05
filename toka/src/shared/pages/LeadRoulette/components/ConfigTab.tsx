import { clsx } from "clsx";
import { motion } from "motion/react";
import { Settings, X, Activity, Users } from "lucide-react";
import { Button } from "../../../ui/button";
import { SLARulesConfig } from "../../../components/SLARulesConfig";
import { NativeSelect } from "../../../ui/native-select";

const LEAD_STAGES = [
  { value: "NEW", label: "Novo" },
  { value: "PENDING_ACCEPTANCE", label: "Pendente Aceite" },
  { value: "CONTACTED", label: "Contatado" },
  { value: "QUALIFIED", label: "Qualificado" },
  { value: "VISIT_SCHEDULED", label: "Visita Agendada" },
  { value: "PROPOSAL", label: "Proposta" },
  { value: "NEGOTIATION", label: "Negociação" },
  { value: "CONVERTED", label: "Convertido" },
  { value: "LOST", label: "Perdido" },
];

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

interface ConfigTabProps {
  configTab: "regras" | "pools";
  setConfigTab: (v: "regras" | "pools") => void;
  stagePools: Array<{ stage: string; brokerIds: string[] }>;
  setStagePools: React.Dispatch<React.SetStateAction<Array<{ stage: string; brokerIds: string[] }>>>;
  newStage: string;
  setNewStage: (v: string) => void;
  openStage: string | null;
  setOpenStage: (v: string | null) => void;
  brokerSearch: string;
  setBrokerSearch: (v: string) => void;
  stagePoolsError: string;
  setStagePoolsError: (v: string) => void;
  eligibleBrokers: BrokerRow[];
  eligibleBrokersFiltered: BrokerRow[];
  setStageBrokerPoolsMap: React.Dispatch<React.SetStateAction<Record<string, string[]>>>;
  setRouletteLastIndex: React.Dispatch<React.SetStateAction<number>>;
  setStageLastIndexMap: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  onSavePools: () => Promise<void>;
  onReloadPools: () => Promise<void>;
  onRemoveStageRow: (stage: string) => void;
  onToggleBrokerInStage: (stage: string, brokerId: string) => void;
}

export function ConfigTab({
  configTab,
  setConfigTab,
  stagePools,
  newStage,
  setNewStage,
  openStage,
  setOpenStage,
  brokerSearch,
  setBrokerSearch,
  stagePoolsError,
  eligibleBrokers,
  eligibleBrokersFiltered,
  onSavePools,
  onReloadPools,
  onRemoveStageRow,
  onToggleBrokerInStage,
  setStagePools,
}: ConfigTabProps) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6 max-w-6xl">
      <div className="flex items-center gap-2 bg-card border border-border rounded-xl p-1 w-fit">
        <button
          type="button"
          onClick={() => setConfigTab("regras")}
          className={clsx(
            "px-4 py-2 rounded-lg text-sm font-bold transition-colors",
            configTab === "regras" ? "bg-primary-600 text-white" : "text-muted-foreground hover:text-foreground hover:bg-muted",
          )}
        >
          Regras &amp; SLA
        </button>
        <button
          type="button"
          onClick={() => setConfigTab("pools")}
          className={clsx(
            "px-4 py-2 rounded-lg text-sm font-bold transition-colors",
            configTab === "pools" ? "bg-primary-600 text-white" : "text-muted-foreground hover:text-foreground hover:bg-muted",
          )}
        >
          Pools por etapa
        </button>
      </div>

      {configTab === "regras" && <SLARulesConfig />}

      {configTab === "pools" && (
        <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="p-4 border-b border-border bg-muted/50">
            <h3 className="text-base font-bold text-foreground">Pools por etapa (esteira)</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Defina quais corretores concorrem em cada etapa (por status do lead). Se uma etapa não estiver configurada, cai no pool padrão (active_brokers).
            </p>
          </div>
          <div className="p-4 space-y-3">
            <div className="flex flex-col lg:flex-row gap-3 lg:items-end">
              <div className="flex-1">
                <label htmlFor="roulette-new-stage" className="block text-xs font-bold text-muted-foreground mb-1">Etapa (status do lead)</label>
                <NativeSelect
                  id="roulette-new-stage"
                  value={newStage}
                  onChange={(e) => setNewStage(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-border text-sm bg-card outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
                >
                  {LEAD_STAGES.map((stage) => (
                    <option key={stage.value} value={stage.value}>
                      {stage.label} ({stage.value})
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    const stage = newStage.trim().toUpperCase();
                    if (!stage) return;
                    if (stagePools.some((r) => r.stage === stage)) {
                      setOpenStage(stage);
                      return;
                    }
                    setStagePools((prev) => [...prev, { stage, brokerIds: [] }].sort((a, b) => a.stage.localeCompare(b.stage)));
                    setOpenStage(stage);
                  }}
                >
                  Adicionar etapa
                </Button>
                <Button onClick={onSavePools}>Salvar</Button>
                <Button variant="outline" onClick={onReloadPools}>
                  Recarregar
                </Button>
              </div>
            </div>

            {stagePoolsError && <div className="text-xs font-bold text-status-critical">{stagePoolsError}</div>}

            <div className="rounded-2xl border border-border overflow-hidden">
              <div className="px-4 py-3 bg-card border-b border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="text-xs font-bold text-muted-foreground">
                  Corretores disponíveis: <span className="text-foreground">{eligibleBrokers.length}</span>
                  <span className="text-muted-foreground font-medium"> (apenas os ativos na roleta)</span>
                </div>
              </div>

              {stagePools.length === 0 ? (
                <div className="p-6 text-sm text-muted-foreground">
                  Nenhuma etapa configurada. Adicione uma etapa acima para definir o pool específico.
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {stagePools.map((row) => {
                    const selected = row.brokerIds || [];
                    const selectedNames = selected
                      .map((id) => eligibleBrokers.find((b) => b.id === id)?.name || id)
                      .filter(Boolean);

                    return (
                      <div key={row.stage} className="p-4 flex flex-col lg:flex-row lg:items-center gap-3">
                        <div className="w-full lg:w-44">
                          <div className="text-xs font-bold text-muted-foreground">Etapa</div>
                          <div className="mt-1 inline-flex items-center gap-2">
                            <span className="px-2.5 py-1 rounded-lg bg-secondary text-secondary-foreground text-xs font-bold">{row.stage}</span>
                            <Button variant="outline" size="icon" className="size-8" onClick={() => onRemoveStageRow(row.stage)} title="Remover etapa">
                              <X className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>

                        <div className="flex-1">
                          <div className="text-xs font-bold text-muted-foreground">Corretores</div>
                          <div className="mt-1 flex flex-wrap gap-2">
                            {selectedNames.length === 0 ? (
                              <span className="text-sm text-muted-foreground">Nenhum (vai cair no pool padrão)</span>
                            ) : (
                              selectedNames.slice(0, 6).map((name, idx) => (
                                <span key={idx} className="px-2.5 py-1 rounded-full bg-primary-50 text-primary-700 text-xs font-bold border border-primary-100">
                                  {name}
                                </span>
                              ))
                            )}
                            {selectedNames.length > 6 && (
                              <span className="px-2.5 py-1 rounded-full bg-muted text-foreground text-xs font-bold border border-border">
                                +{selectedNames.length - 6}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="w-full lg:w-72">
                          <Button
                            variant="outline"
                            onClick={() => {
                              const isClosing = openStage === row.stage;
                              if (!isClosing) setBrokerSearch("");
                              setOpenStage(isClosing ? null : row.stage);
                            }}
                            className="w-full"
                          >
                            {openStage === row.stage ? "Fechar seleção" : "Selecionar corretores"}
                          </Button>

                          {openStage === row.stage && (
                            <div className="mt-2 rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
                              <div className="max-h-56 overflow-auto p-2">
                                <div className="px-2 pb-2 mb-2 border-b border-border sticky top-0 bg-card z-10">
                                  <input
                                    type="text"
                                    value={brokerSearch}
                                    onChange={(e) => setBrokerSearch(e.target.value)}
                                    placeholder="Buscar corretor para adicionar..."
                                    className="w-full px-3 py-1.5 rounded-lg border border-border text-xs focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                                    onClick={(e) => e.stopPropagation()}
                                  />
                                </div>
                                {(eligibleBrokersFiltered.length === 0 && brokerSearch === "" ? eligibleBrokers : eligibleBrokersFiltered).map((b) => (
                                  <label key={b.id} className="flex items-center gap-2 px-2 py-2 rounded-xl hover:bg-muted cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={selected.includes(b.id)}
                                      onChange={() => onToggleBrokerInStage(row.stage, b.id)}
                                      className="rounded border-border text-primary-600 focus:ring-primary-600"
                                    />
                                    <span className="text-sm font-bold text-foreground">{b.name}</span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
