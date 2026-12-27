import { ShieldCheck } from "lucide-react";
import { clsx } from "clsx";
import { GUARANTEE_CATALOG } from "../../lib/guaranteePricing";
import type { GuaranteePolicy, GuaranteeType } from "../../services/guarantee.service";
import { FieldRow, SectionCard, Toggle } from "./_shared";

interface GuaranteePolicySectionProps {
  policy: GuaranteePolicy;
  onChange: (next: GuaranteePolicy) => void;
}

export function GuaranteePolicySection({ policy, onChange }: GuaranteePolicySectionProps) {
  const enabledSet = new Set<GuaranteeType>(policy.enabled_types ?? []);

  const toggleType = (type: GuaranteeType) => {
    const next = new Set(enabledSet);
    if (next.has(type)) {
      if (next.size === 1) return; // mantém pelo menos 1 modalidade habilitada
      next.delete(type);
    } else {
      next.add(type);
    }
    onChange({
      ...policy,
      enabled_types: Array.from(next),
    });
  };

  return (
    <SectionCard
      title="Garantias Locatícias — Política da Imobiliária"
      subtitle="Define as modalidades permitidas e as travas operacionais padrão. Cada imóvel pode restringir ainda mais essa lista (interseção imobiliária ∩ imóvel)."
      delay={0.05}
    >
      <div className="divide-y divide-border">
        <div className="space-y-3 pb-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <h4 className="text-sm font-bold text-foreground">Modalidades habilitadas</h4>
              <p className="text-caption text-muted-foreground">
                Apenas modalidades ativas ficam disponíveis na esteira de locação e nos anúncios.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {GUARANTEE_CATALOG.map((item) => {
              const active = enabledSet.has(item.type);
              return (
                <button
                  key={item.type}
                  type="button"
                  aria-pressed={active}
                  title={`${item.label} — ${item.summary}`}
                  onClick={() => toggleType(item.type)}
                  className={clsx(
                    "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary/45 bg-primary/12 text-primary hover:bg-primary/20"
                      : "border-border bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </div>
          <p className="text-caption text-muted-foreground">
            Cada contrato exige apenas uma garantia ativa (Art. 37). Seguro-incêndio é encargo legal separado (Art. 22, VIII).
          </p>
        </div>

        <FieldRow
          label="Múltiplo de renda mínimo padrão"
          description="Usado como referência na simulação de pacote (Aluguel + Condomínio + IPTU)."
        >
          <input
            type="number"
            min={1}
            max={10}
            step={0.5}
            aria-label="Múltiplo de renda mínimo padrão"
            value={policy.default_income_multiple}
            onChange={(e) => {
              const parsed = Number(e.target.value);
              onChange({
                ...policy,
                default_income_multiple: Number.isFinite(parsed) && parsed >= 1 ? Math.min(10, parsed) : 3,
              });
            }}
            className="w-24 rounded-xl border border-border bg-card px-3 py-2 text-right text-sm font-semibold text-foreground outline-none focus:ring-2 focus:ring-primary/25"
          />
        </FieldRow>

        <FieldRow
          label="Bloquear envio para assinatura sem garantia pronta"
          description="Impede enviar a minuta de locação para assinatura antes da aprovação ou ativação da garantia."
        >
          <Toggle
            checked={Boolean(policy.block_signature_without_guarantee)}
            onChange={(checked) =>
              onChange({ ...policy, block_signature_without_guarantee: checked })
            }
          />
        </FieldRow>

        <FieldRow
          label="Exigir garantia ativa para entrega de chaves"
          description="Bloqueia a retirada de chaves no operacional até confirmação de efetivação/pagamento da garantia."
        >
          <Toggle
            checked={Boolean(policy.require_active_for_keys)}
            onChange={(checked) =>
              onChange({ ...policy, require_active_for_keys: checked })
            }
          />
        </FieldRow>

        <FieldRow
          label="Gatilho de repasse garantido (dias de atraso)"
          description="Define após quantos dias de atraso o fluxo de inadimplência aciona a seguradora/garantidora em garantias com repasse garantido (1 a 90 dias)."
        >
          <input
            type="number"
            min={1}
            max={90}
            step={1}
            aria-label="Gatilho de repasse garantido (dias de atraso)"
            value={policy.guaranteed_payout_trigger_days ?? 15}
            onChange={(e) => {
              const parsed = Math.round(Number(e.target.value));
              onChange({
                ...policy,
                guaranteed_payout_trigger_days:
                  Number.isFinite(parsed) && parsed >= 1 ? Math.min(90, parsed) : 15,
              });
            }}
            className="w-24 rounded-xl border border-border bg-card px-3 py-2 text-right text-sm font-semibold text-foreground outline-none focus:ring-2 focus:ring-primary/25"
          />
        </FieldRow>
      </div>
    </SectionCard>
  );
}
