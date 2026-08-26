import { useMemo, useEffect, useRef, useState, type FormEvent } from "react";
import { Briefcase, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { useAgentsContext } from "../../context/AgentsContext";
import { useContractsContext } from "../../context/ContractsContext";
import { useEsteiraDeals } from "../../hooks/useEsteiraDeals";
import { commissionService, type CommissionSplitInput } from "../../services/commission.service";
import { commissionRulesService } from "../../services/commissionRules.service";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "../../ui/dialog";
import { Button } from "../../ui/button";
import { MoneyInput } from "../../ui/money-input";

interface NovaComissaoModalProps {
  onClose: () => void;
  onCreated: () => void;
}

interface SplitRow {
  broker_id: string;
  role: string;
  percentage?: number;
  amount?: number;
}

const ROLE_OPTIONS: { value: string; label: string }[] = [
  { value: "captador", label: "Captador" },
  { value: "co_captador", label: "Co-captador" },
  { value: "visitador", label: "Visitador" },
  { value: "atendente", label: "Atendente" },
  { value: "fechamento", label: "Fechamento" },
  { value: "imobiliaria", label: "Imobiliária" },
];

const emptyRow = (): SplitRow => ({ broker_id: "", role: "fechamento", percentage: undefined, amount: undefined });

const newIdempotencyKey = () => {
  const suffix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `manual-commission-batch:${suffix}`;
};

export function NovaComissaoModal({ onClose, onCreated }: NovaComissaoModalProps) {
  const { deals } = useEsteiraDeals();
  const { contracts } = useContractsContext();
  const { agents } = useAgentsContext();
  const hasDeals = deals.length > 0;

  const [dealId, setDealId] = useState("");
  const [splits, setSplits] = useState<SplitRow[]>(() => [emptyRow()]);
  const [roleDefaults, setRoleDefaults] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const pendingAttemptRef = useRef<{ fingerprint: string; idempotencyKey: string } | null>(null);
  const requestInFlightRef = useRef(false);

  // Integra as regras configuradas (commissionRulesService) para pré-preencher
  // o % default por papel — mesma fonte da esteira (§14 do compêndio).
  useEffect(() => {
    let cancelled = false;
    commissionRulesService
      .get()
      .catch(() => [])
      .then((rules) => {
        if (cancelled) return;
        const map: Record<string, number> = {};
        (rules || []).forEach((r) => {
          map[r.role] = r.default_percentage;
        });
        setRoleDefaults(map);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const resolvedContractId = useMemo(() => {
    if (!dealId) return undefined;
    const found = contracts.find((c) => c.deal_id === dealId || (c as { dealId?: string }).dealId === dealId);
    return found?.id;
  }, [dealId, contracts]);

  const selectedDeal = useMemo(() => deals.find((d) => d.id === dealId), [deals, dealId]);

  const addRow = () => setSplits((prev) => [...prev, { ...emptyRow(), percentage: roleDefaults["fechamento"] ?? undefined }]);
  const removeRow = (idx: number) => setSplits((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== idx)));
  const updateRow = (idx: number, patch: Partial<SplitRow>) => setSplits((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  // Ao trocar o papel, pré-preenche o % default configurado se ainda vazio.
  const updateRowRole = (idx: number, role: string) =>
    setSplits((prev) =>
      prev.map((r, i) =>
        i === idx
          ? { ...r, role, percentage: typeof r.percentage === "number" ? r.percentage : roleDefaults[role] ?? undefined }
          : r,
      ),
    );

  // Residual explícito da imobiliária: quando a soma dos % dos corretores é
  // menor que 100, o restante fica retido pela imobiliária (sem beneficiário
  // sintético) — mesmo contrato do split editor (§13 do compêndio).
  const brokerSum = splits.reduce((acc, s) => acc + (typeof s.percentage === "number" ? s.percentage : 0), 0);
  const imobiliariaResidual = brokerSum > 0 && brokerSum < 100 ? 100 - brokerSum : 0;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (requestInFlightRef.current) return;
    if (!dealId.trim()) {
      toast.error("Informe o negócio (deal) da comissão.");
      return;
    }
    const validSplits = splits.filter((s) => s.broker_id.trim() && s.amount && s.amount > 0);
    if (validSplits.length === 0) {
      toast.error("Adicione ao menos um split com corretor e valor maior que zero.");
      return;
    }
    const payloadSplits: CommissionSplitInput[] = validSplits.map((s) => ({
      broker_id: s.broker_id.trim(),
      role: s.role || undefined,
      percentage: typeof s.percentage === "number" ? s.percentage : undefined,
      amount: s.amount as number,
    }));

    const payload = {
      deal_id: dealId.trim(),
      contract_id: resolvedContractId,
      splits: payloadSplits,
    };
    const fingerprint = JSON.stringify(payload);
    const pendingAttempt = pendingAttemptRef.current;
    const idempotencyKey =
      pendingAttempt?.fingerprint === fingerprint ? pendingAttempt.idempotencyKey : newIdempotencyKey();
    pendingAttemptRef.current = { fingerprint, idempotencyKey };

    requestInFlightRef.current = true;
    setSaving(true);
    try {
      const created = await commissionService.createBatch(payload, idempotencyKey);
      pendingAttemptRef.current = null;
      toast.success(created.length === 1 ? "Comissão criada." : `${created.length} comissões criadas.`);
      onCreated();
      onClose();
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível criar as comissões.");
    } finally {
      requestInFlightRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <div className="flex items-center gap-3 border-b border-border bg-muted/50 px-6 py-4 pr-12">
          <div className="p-2 bg-primary-100 rounded-xl">
            <Briefcase className="w-5 h-5 text-primary-600" />
          </div>
          <div>
            <DialogTitle className="text-lg font-bold text-foreground">Nova Comissão</DialogTitle>
            <DialogDescription className="text-xs">Crie um ou mais splits de comissão para um negócio.</DialogDescription>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          <div>
            <label className="block text-sm font-bold text-foreground mb-1">Negócio (Deal) *</label>
            {hasDeals ? (
              <select
                required
                value={dealId}
                onChange={(e) => setDealId(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
              >
                <option value="">Selecione um negócio...</option>
                {deals.map((d) => (
                  <option key={d.id} value={d.id}>
                    {(d.client || "Cliente")} — {(d.property || "Imóvel")} ({d.type})
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                required
                value={dealId}
                onChange={(e) => setDealId(e.target.value)}
                placeholder="ID do negócio (deal_id)"
                className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
              />
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              {resolvedContractId
                ? "Contrato vinculado detectado — será enviado junto."
                : selectedDeal
                  ? "Sem contrato vinculado a este negócio (opcional)."
                  : "Selecione o negócio que originou a comissão."}
            </p>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-foreground">Splits</p>
              <Button type="button" variant="outline" size="sm" onClick={addRow}>
                <Plus className="w-3.5 h-3.5" /> Split
              </Button>
            </div>

            {splits.map((row, idx) => (
              <div key={idx} className="rounded-xl border border-border bg-muted/30 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Split {idx + 1}</span>
                  {splits.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-status-critical"
                      onClick={() => removeRow(idx)}
                      title="Remover split"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">Corretor *</label>
                  {agents.length > 0 ? (
                    <select
                      value={row.broker_id}
                      onChange={(e) => updateRow(idx, { broker_id: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-border bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none text-sm"
                    >
                      <option value="">Selecione um corretor...</option>
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={row.broker_id}
                      onChange={(e) => updateRow(idx, { broker_id: e.target.value })}
                      placeholder="ID do corretor (broker_id)"
                      className="w-full px-3 py-2 rounded-lg border border-border bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none text-sm"
                    />
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-bold text-foreground mb-1">Papel</label>
                    <select
                      value={row.role}
                      onChange={(e) => updateRowRole(idx, e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-border bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none text-sm"
                    >
                      {ROLE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-foreground mb-1">% (opc.)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={typeof row.percentage === "number" ? String(row.percentage) : ""}
                      onChange={(e) => {
                        const raw = e.target.value.replace(",", ".").trim();
                        const num = raw === "" ? undefined : Number(raw);
                        updateRow(idx, { percentage: num !== undefined && Number.isFinite(num) ? num : undefined });
                      }}
                      placeholder="0"
                      className="w-full px-3 py-2 rounded-lg border border-border bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none text-sm text-right"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-foreground mb-1">Valor (R$) *</label>
                    <MoneyInput
                      value={row.amount}
                      onChange={(v) => updateRow(idx, { amount: v })}
                      placeholder="0,00"
                      className="w-full px-3 py-2 rounded-lg border border-border bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none text-sm text-right"
                    />
                  </div>
                </div>
              </div>
            ))}

            {imobiliariaResidual > 0 && (
              <p className="text-xs text-muted-foreground">
                A soma dos percentuais é {brokerSum.toFixed(1)}% — a imobiliária retém{' '}
                <strong className="text-foreground">{imobiliariaResidual.toFixed(1)}%</strong> como residual
                explícito (sem beneficiário sintético).
              </p>
            )}
          </div>

          <DialogFooter className="pt-4 border-t border-border">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={saving} loadingText="Criando...">
              Criar Comissão
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
