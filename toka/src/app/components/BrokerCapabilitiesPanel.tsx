import { useEffect, useState } from "react";
import { Settings, User } from "lucide-react";
import { toast } from "sonner";
import { clsx } from "clsx";
import { ExpandableSidePanel } from "./ExpandableSidePanel";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
import { Button } from "./ui/button";
import { WeeklyHoursGrid, type BusinessHoursValue } from "./WeeklyHoursGrid";
import { MultiSelectTagPicker } from "./MultiSelectTagPicker";
import { brokerService, type BrokerDTO, type BusinessHoursDTO } from "../services/broker.service";

export function BrokerCapabilitiesPanel(props: {
  open: boolean;
  onClose: () => void;
  broker: BrokerDTO | null;
  onSaved?: () => void;
  tenantTimezone?: string;
  specialtyOptions?: string[];
  regionOptions?: string[];
}) {
  const b = props.broker;
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [regions, setRegions] = useState<string[]>([]);
  const [weight, setWeight] = useState<number>(1);
  const [isPriority, setIsPriority] = useState<boolean>(false);
  const [maxActiveLeads, setMaxActiveLeads] = useState<number>(0);
  const [paused, setPaused] = useState<boolean>(false);
  const [businessHours, setBusinessHours] = useState<BusinessHoursValue>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!b) return;
    setSpecialties(b.specialties ?? []);
    setRegions(b.regions ?? []);
    setWeight(typeof b.weight === "number" ? b.weight : 1);
    setIsPriority(!!b.is_priority);
    setMaxActiveLeads(typeof b.max_active_leads === "number" ? b.max_active_leads : 0);
    setPaused(!!b.paused);
    setBusinessHours((b.business_hours as BusinessHoursDTO) ?? null);
  }, [b?.id]);

  const save = async () => {
    if (!b) return;
    setSaving(true);
    try {
      await brokerService.update(b.id, {
        specialties,
        regions,
        weight,
        is_priority: isPriority,
        max_active_leads: maxActiveLeads,
        paused,
        business_hours: businessHours ?? undefined,
      });
      toast.success("Corretor atualizado");
      props.onSaved?.();
      props.onClose();
    } catch {
      toast.error("Erro ao atualizar corretor");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ExpandableSidePanel
      open={props.open}
      onClose={props.onClose}
      defaultSize="2xl"
      expandedSize="full"
      zIndex={200}
      renderHeader={({ expandButton, closeButton }) => (
        <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-card flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-primary-50">
              <Settings className="w-5 h-5 text-primary-600" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-foreground">Capacidade do corretor</h2>
              <p className="text-xs text-muted-foreground flex items-center gap-2">
                <User className="w-3.5 h-3.5" />
                {b?.name || "Selecione um corretor"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {expandButton}
            {closeButton}
          </div>
        </div>
      )}
    >
      <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6 bg-muted/20">
        {!b ? (
          <div className="text-sm text-muted-foreground">Selecione um corretor</div>
        ) : (
          <>
            <div className="grid gap-5">
              <MultiSelectTagPicker
                label="Especialidades"
                value={specialties}
                options={props.specialtyOptions ?? []}
                onChange={setSpecialties}
                placeholder="Selecionar especialidades..."
              />
              <MultiSelectTagPicker
                label="Regiões"
                value={regions}
                options={props.regionOptions ?? []}
                onChange={setRegions}
                placeholder="Selecionar regiões..."
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="text-xs font-bold text-muted-foreground">Peso</div>
                  <Input
                    type="number"
                    min={0}
                    step={0.1}
                    value={Number.isFinite(weight) ? String(weight) : "1"}
                    onChange={(e) => setWeight(Number(e.target.value))}
                  />
                </div>
                <div className="space-y-2">
                  <div className="text-xs font-bold text-muted-foreground">Máx. leads ativos (0 = ilimitado)</div>
                  <Input
                    type="number"
                    min={0}
                    step={1}
                    value={String(maxActiveLeads)}
                    onChange={(e) => setMaxActiveLeads(Number(e.target.value))}
                  />
                </div>
              </div>

              <div
                className="flex items-center justify-between rounded-xl border border-border bg-muted/30 p-4 cursor-pointer select-none"
                role="button"
                tabIndex={0}
                onClick={() => setIsPriority((p) => !p)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setIsPriority((p) => !p);
                  }
                }}
              >
                <div>
                  <div className="text-sm font-bold text-foreground">Prioridade</div>
                  <div className="text-xs text-muted-foreground">Recebe leads primeiro quando o método é prioridade</div>
                </div>
                <div onClick={(e) => e.stopPropagation()}>
                  <Switch
                    checked={isPriority}
                    onCheckedChange={setIsPriority}
                    className="border border-border data-[state=unchecked]:bg-muted data-[state=checked]:bg-primary"
                  />
                </div>
              </div>

              <div
                className="flex items-center justify-between rounded-xl border border-border bg-muted/30 p-4 cursor-pointer select-none"
                role="button"
                tabIndex={0}
                onClick={() => setPaused((p) => !p)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setPaused((p) => !p);
                  }
                }}
              >
                <div>
                  <div className="text-sm font-bold text-foreground">Pausado</div>
                  <div className="text-xs text-muted-foreground">Pausa recebimento até retomar manualmente</div>
                </div>
                <div onClick={(e) => e.stopPropagation()}>
                  <Switch
                    checked={paused}
                    onCheckedChange={setPaused}
                    className="border border-border data-[state=unchecked]:bg-muted data-[state=checked]:bg-primary"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card p-4">
                <div className="text-sm font-bold text-foreground">Horário comercial</div>
                <div className="mt-3">
                  <WeeklyHoursGrid value={businessHours} onChange={setBusinessHours} timezone={props.tenantTimezone} />
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="p-4 border-t border-border bg-card flex items-center justify-end gap-2 flex-shrink-0">
        <Button type="button" variant="outline" onClick={props.onClose} disabled={saving}>
          Cancelar
        </Button>
        <Button type="button" onClick={save} disabled={saving || !b} className={clsx(saving && "opacity-80")}>
          {saving ? "Salvando..." : "Salvar"}
        </Button>
      </div>
    </ExpandableSidePanel>
  );
}
