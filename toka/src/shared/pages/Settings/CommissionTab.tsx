import { forwardRef, useImperativeHandle, useState, useEffect, useCallback } from "react";
import { Loader2, Percent, DollarSign, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../../context/AuthContext";
import { tenantFinancialSettingsService, type TenantFinancialSettings } from "../../services/tenantFinancialSettings.service";
import { commissionRulesService, type CommissionRole, type CommissionRule } from "../../services/commissionRules.service";
import { SectionCard, FieldRow, type TabRef } from "./_shared";

const ROLE_LABELS: Record<CommissionRole, string> = {
  captador: "Captador",
  co_captador: "Co-captador",
  visitador: "Visitador",
  atendente: "Atendente",
  fechamento: "Fechamento",
  imobiliaria: "Imobiliária",
};

const ROLES: CommissionRole[] = [
  "captador",
  "co_captador",
  "visitador",
  "atendente",
  "fechamento",
  "imobiliaria",
];

const DEFAULT_SETTINGS: TenantFinancialSettings = {
  tenant_id: "",
  default_late_fee_pct: 2,
  default_monthly_interest_pct: 1,
  default_due_day: 10,
  default_commission_pct_rent: 100,
  default_commission_pct_sale: 6,
  default_currency: "BRL",
  payout_proof_required: true,
  admin_fee_pct: 10,
};

interface CommissionTabProps {
  onChange: () => void;
}

export const CommissionTab = forwardRef<TabRef, CommissionTabProps>(function CommissionTab({ onChange }, ref) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<TenantFinancialSettings>(DEFAULT_SETTINGS);
  const [rules, setRules] = useState<CommissionRule[]>([]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [s, r] = await Promise.all([
          tenantFinancialSettingsService.get().catch(() => null),
          commissionRulesService.get().catch(() => []),
        ]);
        if (!active) return;
        if (s) setSettings(s);
        setRules(r);
      } catch {
        // Silently degrade — form starts with defaults
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const updateRule = useCallback((role: CommissionRole, pct: number) => {
    setRules((prev) => {
      const exists = prev.find((r) => r.role === role);
      if (exists) {
        return prev.map((r) => (r.role === role ? { ...r, default_percentage: pct } : r));
      }
      return [...prev, { tenant_id: settings?.tenant_id || "", role, default_percentage: pct }];
    });
    onChange();
  }, [settings?.tenant_id, onChange]);

  const updateField = useCallback(<K extends keyof TenantFinancialSettings>(key: K, value: TenantFinancialSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    onChange();
  }, [onChange]);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      // Salva defaults de comissão (SALE/RENT)
      await tenantFinancialSettingsService.update({
        default_late_fee_pct: settings.default_late_fee_pct,
        default_monthly_interest_pct: settings.default_monthly_interest_pct,
        default_due_day: settings.default_due_day,
        default_commission_pct_rent: settings.default_commission_pct_rent,
        default_commission_pct_sale: settings.default_commission_pct_sale,
        default_currency: settings.default_currency,
        payout_proof_required: settings.payout_proof_required,
        admin_fee_pct: settings.admin_fee_pct,
      });

      // Salva regras de distribuição por papel
      const updatedRules = await commissionRulesService.update({
        rules: ROLES.map((role) => ({
          role,
          default_percentage: rules.find((r) => r.role === role)?.default_percentage ?? 0,
        })),
      });
      setRules(updatedRules);

      toast.success("Configurações de comissão salvas com sucesso");
    } catch (err: any) {
      console.error("Failed to save commission settings", err);
      const msg = err?.response?.data?.message || "Erro ao salvar configurações de comissão";
      toast.error(msg);
      throw err;
    } finally {
      setSaving(false);
    }
  }, [settings, rules]);

  useImperativeHandle(ref, () => ({ save }), [save]);

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const ruleSum = ROLES.reduce(
    (acc, role) => acc + (rules.find((r) => r.role === role)?.default_percentage ?? 0),
    0,
  );

  const sumValid = Math.abs(ruleSum - 100) < 0.01;

  return (
    <div className="space-y-6">
      {/* ── Comissão padrão (SALE / RENT) ── */}
      <SectionCard title="Percentual de comissão padrão" subtitle="Aplicado automaticamente quando um contrato ou negócio não define um percentual próprio.">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FieldRow label="Comissão padrão VENDA (%)" description="Sobre o valor total da venda">
            <div className="flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-muted-foreground" />
              <input
                type="number"
                min={0}
                max={100}
                step={0.1}
                value={settings.default_commission_pct_sale}
                onChange={(e) => updateField("default_commission_pct_sale", parseFloat(e.target.value) || 0)}
                className="w-28 px-3 py-2 bg-card border border-border rounded-xl text-sm text-right"
              />
              <span className="text-sm text-muted-foreground">%</span>
            </div>
          </FieldRow>
          <FieldRow label="Comissão padrão LOCAÇÃO (%)" description="Sobre o primeiro aluguel (intermediação)">
            <div className="flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-muted-foreground" />
              <input
                type="number"
                min={0}
                max={100}
                step={0.1}
                value={settings.default_commission_pct_rent}
                onChange={(e) => updateField("default_commission_pct_rent", parseFloat(e.target.value) || 0)}
                className="w-28 px-3 py-2 bg-card border border-border rounded-xl text-sm text-right"
              />
              <span className="text-sm text-muted-foreground">%</span>
            </div>
          </FieldRow>
        </div>
        <p className="text-xs text-muted-foreground mt-3">
          Ex: 6% de comissão sobre R$ 500.000 = R$ 30.000 a distribuir entre os corretores.
        </p>
      </SectionCard>

      {/* ── Distribuição por papel (regras de comissão) ── */}
      <SectionCard
        title="Distribuição por papel do corretor"
        subtitle="Define como a comissão total é dividida entre os papéis participantes. A soma dos papéis ativos deve ser 100%."
      >
        <div className="space-y-3">
          {ROLES.map((role) => {
            const pct = rules.find((r) => r.role === role)?.default_percentage ?? 0;
            const isImobiliaria = role === "imobiliaria";
            return (
              <div key={role} className="flex items-center gap-3">
                <label className="w-40 text-sm font-medium flex items-center gap-1.5">
                  {ROLE_LABELS[role]}
                  {isImobiliaria && (
                    <span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                      resto
                    </span>
                  )}
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.1}
                  value={pct}
                  onChange={(e) => updateRule(role, parseFloat(e.target.value) || 0)}
                  className="w-24 px-3 py-2 bg-card border border-border rounded-xl text-sm text-right"
                  disabled={isImobiliaria}
                />
                <span className="text-sm text-muted-foreground">%</span>
                {isImobiliaria && (
                  <span className="text-xs text-muted-foreground ml-1">
                    (calculado automaticamente)
                  </span>
                )}
              </div>
            );
          })}

          {/* Soma + validação */}
          <div className="flex items-center justify-between pt-3 border-t border-border">
            <span className="text-sm font-bold">Soma</span>
            <span
              className={`text-sm font-bold flex items-center gap-1.5 ${
                sumValid
                  ? "text-status-success"
                  : ruleSum > 100
                    ? "text-status-critical"
                    : "text-status-warning"
              }`}
            >
              {!sumValid && <AlertTriangle className="w-3.5 h-3.5" />}
              {ruleSum.toFixed(1)}%
            </span>
          </div>

          {ruleSum > 100 && (
            <p className="text-xs text-status-critical">
              A soma das porcentagens ativas não pode passar de 100%.
            </p>
          )}
          {ruleSum < 100 && ruleSum > 0 && (
            <p className="text-xs text-status-warning">
              A soma é {ruleSum.toFixed(1)}%. Os {((100 - ruleSum)).toFixed(1)}% restantes
              serão atribuídos à imobiliária como receita retida.
            </p>
          )}
          {ruleSum === 0 && (
            <p className="text-xs text-muted-foreground">
              Nenhum papel configurado. A comissão será provisionada como valor total
              sem distribuição por corretor.
            </p>
          )}
        </div>
      </SectionCard>

      {/* ── Nota de permissionamento ── */}
      {user?.permission !== "owner" && user?.permission !== "admin" && (
        <div className="px-4 py-3 bg-status-warning-soft rounded-xl border border-status-warning/20">
          <p className="text-sm text-status-warning flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            As alterações nas regras de comissão afetam todos os novos contratos.
            Revise com atenção antes de salvar.
          </p>
        </div>
      )}
    </div>
  );
});
