import { motion } from "motion/react";
import { Activity, Users } from "lucide-react";
import { Button } from "../../../ui/button";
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
};

interface SimulationTabProps {
  simCount: number;
  setSimCount: (v: number) => void;
  simStage: string;
  setSimStage: (v: string) => void;
  simPersist: boolean;
  setSimPersist: (v: boolean) => void;
  simSeed: number;
  setSimSeed: (v: number) => void;
  simResult: any | null;
  eligibleBrokers: BrokerRow[];
  onRunSimulation: () => Promise<void>;
}

export function SimulationTab({
  simCount,
  setSimCount,
  simStage,
  setSimStage,
  simPersist,
  setSimPersist,
  simSeed,
  setSimSeed,
  simResult,
  eligibleBrokers,
  onRunSimulation,
}: SimulationTabProps) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6 max-w-5xl">
      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="p-4 border-b border-border bg-muted/50">
          <h3 className="text-base font-bold text-foreground">Simular distribuição (N leads)</h3>
          <p className="text-xs text-muted-foreground mt-1">
            Útil para validar pools e regras. Com <span className="font-mono">persist=true</span>, o ponteiro avança como se leads reais tivessem entrado.
          </p>
        </div>
        <div className="p-4 space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <label htmlFor="roulette-sim-stage" className="block text-xs font-bold text-muted-foreground mb-1">Stage</label>
              <NativeSelect
                id="roulette-sim-stage"
                value={simStage}
                onChange={(e) => setSimStage(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-border text-sm bg-card outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
              >
                {LEAD_STAGES.map((stage) => (
                  <option key={stage.value} value={stage.value}>
                    {stage.label} ({stage.value})
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="w-full sm:w-40">
              <label htmlFor="roulette-sim-count" className="block text-xs font-bold text-muted-foreground mb-1">Quantidade</label>
              <input
                id="roulette-sim-count"
                type="number"
                min={1}
                value={simCount}
                onChange={(e) => setSimCount(parseInt(e.target.value || "1", 10))}
                className="w-full px-3 py-2 rounded-xl border border-border text-sm"
              />
            </div>
            <div className="w-full sm:w-40">
              <label htmlFor="roulette-sim-seed" className="block text-xs font-bold text-muted-foreground mb-1">Seed (0 = aleatório)</label>
              <input
                id="roulette-sim-seed"
                type="number"
                min={0}
                value={simSeed}
                onChange={(e) => setSimSeed(parseInt(e.target.value || "0", 10))}
                className="w-full px-3 py-2 rounded-xl border border-border text-sm"
              />
            </div>
            <div className="w-full sm:w-40 flex items-end">
              <label className="flex items-center gap-2 text-sm font-bold text-foreground">
                <input type="checkbox" checked={simPersist} onChange={(e) => setSimPersist(e.target.checked)} />
                persist
              </label>
            </div>
          </div>
          <Button variant="secondary" onClick={onRunSimulation}>
            Rodar simulação
          </Button>
          {simResult && (
            <div className="mt-4 p-5 border border-primary-200 bg-primary-50/30 rounded-2xl">
              <h4 className="text-sm font-bold text-primary-900 mb-4 flex items-center gap-2">
                <Activity className="w-4 h-4" /> Resultado da Simulação ({simResult.count} leads)
              </h4>
              <div className="space-y-4">
                {simResult.assignments?.map((item: any, idx: number) => {
                  const brokerName = eligibleBrokers.find((b) => b.id === item.broker_id)?.name || item.broker_id;
                  return (
                    <motion.div initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: idx * 0.1 }} key={idx} className="flex items-start gap-4">
                      <div className="flex flex-col items-center mt-1">
                        <div className="w-6 h-6 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center text-xs font-bold border border-primary-200">
                          {item.n}
                        </div>
                        {idx < simResult.assignments.length - 1 && <div className="w-px h-10 bg-primary-200 my-1"></div>}
                      </div>
                      <div className="flex-1 bg-card border border-border p-3 rounded-xl shadow-sm">
                        <div className="flex items-center justify-between">
                          <div>
                            <span className="text-xs text-muted-foreground font-medium block">Atribuído para</span>
                            <span className="text-sm font-bold text-foreground flex items-center gap-2 mt-0.5">
                              <Users className="w-4 h-4 text-primary-600" /> {brokerName}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="text-micro uppercase tracking-wider font-bold text-status-ok bg-status-ok-soft px-2 py-1 rounded-full border border-status-ok/30">
                              {simResult.stage || "GERAL"}
                            </span>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
                {(!simResult.assignments || simResult.assignments.length === 0) && (
                  <div className="text-sm text-muted-foreground p-4 bg-card rounded-xl border border-border text-center">
                    Nenhum corretor elegível encontrado para esta configuração.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
