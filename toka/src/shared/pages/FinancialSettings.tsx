import { useEffect, useId, useState } from 'react';
import { useOptionalAuth } from '../context/AuthContext';
import { notifyApiError } from "../services/errorToast";
import { useSessionRecovery } from '../../shared/context/SessionRecoveryContext';
import { useSearchParams } from 'react-router';
import { Loader2, Save, Percent, Calendar, DollarSign, FileCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { ChartOfAccountsSection } from '../components/finance/ChartOfAccountsSection';
import { FinancialFlowSummary } from '../components/finance/FinancialFlowSummary';
import { tenantFinancialSettingsService, type TenantFinancialSettings } from '../services/tenantFinancialSettings.service';
import {
  commissionRulesService,
  type CommissionDealType,
  type CommissionRole,
  type CommissionRule,
} from '../services/commissionRules.service';
import {
  buildCommissionRulesPayload,
  calculateCommissionDistribution,
  commissionRulePercentage,
  COMMISSION_ROLES,
} from '../lib/commissionRules';
import { PaymentGatewayTab } from './FinancialSettings/PaymentGatewayTab';

const ROLE_LABELS: Record<CommissionRole, string> = {
  captador: 'Captador',
  co_captador: 'Co-captador',
  visitador: 'Visitador',
  atendente: 'Atendente',
  fechamento: 'Fechamento',
  imobiliaria: 'Imobiliária',
};

const TABS = [
  { id: 'defaults', label: 'Valores padrão' },
  { id: 'rules', label: 'Comissão por papel' },
  { id: 'payout', label: 'Repasse' },
  { id: 'accounts', label: 'Plano de contas' },
  { id: 'payment-gateway', label: 'Gateway de Pagamento' },
] as const;

type TabId = (typeof TABS)[number]['id'];

/**
 * As retenções sobre a comissão do corretor são alíquotas: 0 desliga a
 * retenção (a imobiliária não retém) e 100 é o teto — o backend recusa
 * qualquer valor fora de 0–100 (tenant_financial_settings/settings.go).
 */
type RetentionKey = 'default_inss_pct' | 'default_iss_pct';

const RETENTION_FIELDS = [
  {
    key: 'default_inss_pct',
    label: 'INSS retido do autônomo (%)',
    help: '0 = não retém. Corretor autônomo contribui tipicamente com 20%.',
  },
  {
    key: 'default_iss_pct',
    label: 'ISS retido (%)',
    help: 'ISS varia por município, tipicamente 2% a 5%. 0 = não retém.',
  },
] as const satisfies readonly { key: RetentionKey; label: string; help: string }[];

const isValidRetentionPct = (value: number) => Number.isFinite(value) && value >= 0 && value <= 100;

const RETENTION_ERROR = 'Informe uma alíquota entre 0 e 100.';

export default function FinancialSettings() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const tab: TabId = TABS.find((item) => item.id === requestedTab)?.id ?? 'defaults';
  const setTab = (nextTab: TabId) => setSearchParams((params) => {
    params.set('tab', nextTab);
    return params;
  });
  const [settings, setSettings] = useState<TenantFinancialSettings | null>(null);
  const [ruleDealType, setRuleDealType] = useState<CommissionDealType>('SALE');
  const [rulesByType, setRulesByType] = useState<Record<CommissionDealType, CommissionRule[]>>({ SALE: [], RENT: [] });
  const [dirtyRuleTypes, setDirtyRuleTypes] = useState<Record<CommissionDealType, boolean>>({ SALE: false, RENT: false });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const activeCompanyId = useOptionalAuth()?.user?.current_company_id ?? '';
  const { isRecovering: sessionRecovering } = useSessionRecovery();

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    (async () => {
      try {
        const [s, saleRules, rentRules] = await Promise.all([
          tenantFinancialSettingsService.get(),
          commissionRulesService.get('SALE'),
          commissionRulesService.get('RENT'),
        ]);
        if (!active) return;
        setSettings(s);
        setRulesByType({ SALE: saleRules, RENT: rentRules });
        setDirtyRuleTypes({ SALE: false, RENT: false });
      } catch (err) {
        if (!active) return;
        setLoadFailed(true);
        console.error(err);
        notifyApiError(err, { context: 'Carregar configurações financeiras' });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [activeCompanyId, loadAttempt]);

  const updateField = <K extends keyof TenantFinancialSettings>(key: K, value: TenantFinancialSettings[K]) => {
    setSettings((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  // Alíquota fora de 0–100 é recusada pelo backend: barrar aqui evita um PUT
  // perdido e diz no próprio campo o que corrigir.
  const invalidRetentions = settings
    ? RETENTION_FIELDS.filter((field) => !isValidRetentionPct(settings[field.key]))
    : [];

  const updateRule = (role: CommissionRole, pct: number) => {
    setRulesByType((prev) => {
      const current = prev[ruleDealType];
      const exists = current.find((r) => r.role === role);
      const updated = exists
        ? current.map((r) => (r.role === role ? { ...r, default_percentage: pct } : r))
        : [...current, { tenant_id: settings?.tenant_id || '', deal_type: ruleDealType, role, default_percentage: pct }];
      return { ...prev, [ruleDealType]: updated };
    });
    setDirtyRuleTypes((prev) => ({ ...prev, [ruleDealType]: true }));
  };

  const handleSave = async () => {
    if (!settings) return;
    if (invalidRetentions.length > 0) {
      toast.error(`Revise ${invalidRetentions.map((field) => field.label).join(' e ')}: ${RETENTION_ERROR}`);
      return;
    }
    setSaving(true);
    try {
      if (tab === 'rules') {
        const saleDist = calculateCommissionDistribution(rulesByType.SALE);
        const rentDist = calculateCommissionDistribution(rulesByType.RENT);
        if (saleDist.overallocated) {
          throw new Error('Venda: a soma dos papéis, sem a imobiliária, não pode passar de 100%.');
        }
        if (rentDist.overallocated) {
          throw new Error('Locação: a soma dos papéis, sem a imobiliária, não pode passar de 100%.');
        }
        const typesToSave: CommissionDealType[] = [];
        if (dirtyRuleTypes.SALE) typesToSave.push('SALE');
        if (dirtyRuleTypes.RENT) typesToSave.push('RENT');
        if (typesToSave.length === 0) typesToSave.push(ruleDealType);
        const results = await Promise.all(
          typesToSave.map(async (dealType) => {
            const updated = await commissionRulesService.update({
              deal_type: dealType,
              rules: buildCommissionRulesPayload(rulesByType[dealType]),
            });
            return [dealType, updated] as const;
          }),
        );
        setRulesByType((prev) => {
          const next = { ...prev };
          for (const [dealType, updated] of results) next[dealType] = updated;
          return next;
        });
        setDirtyRuleTypes({ SALE: false, RENT: false });
        toast.success('Regras de comissão atualizadas');
      } else {
        const updated = await tenantFinancialSettingsService.update({
          default_late_fee_pct: settings.default_late_fee_pct,
          default_monthly_interest_pct: settings.default_monthly_interest_pct,
          default_due_day: settings.default_due_day,
          default_commission_pct_rent: settings.default_commission_pct_rent,
          default_commission_pct_sale: settings.default_commission_pct_sale,
          default_currency: settings.default_currency,
          payout_proof_required: settings.payout_proof_required,
          admin_fee_pct: settings.admin_fee_pct,
          default_lease_term_months: settings.default_lease_term_months,
          default_inss_pct: settings.default_inss_pct,
          default_iss_pct: settings.default_iss_pct,
        });
        setSettings(updated);
        toast.success('Configurações salvas');
      }
    } catch (err) {
      console.error(err);
      notifyApiError(err, { context: "Salvar configurações financeiras" });
    } finally {
      setSaving(false);
    }
  };

  const rules = rulesByType[ruleDealType];
  const distribution = calculateCommissionDistribution(rules);
  const anyRuleOverallocated =
    calculateCommissionDistribution(rulesByType.SALE).overallocated ||
    calculateCommissionDistribution(rulesByType.RENT).overallocated;

  return (
    <div className={`p-4 sm:p-6 ${tab === 'payment-gateway' ? 'max-w-6xl' : 'max-w-4xl'} mx-auto space-y-6`}>
      <div>
        <h1 className="text-2xl font-bold text-foreground">Configurações financeiras</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Valores padrão, divisão de comissões e contas usadas nos contratos de venda e locação.
        </p>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-border" role="tablist" aria-label="Seções das configurações financeiras">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              tab === t.id
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'accounts' && <ChartOfAccountsSection />}

      {tab === 'payment-gateway' && <PaymentGatewayTab />}

      {tab !== 'accounts' && tab !== 'payment-gateway' && loading && (
        <div role="status" className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />Carregando configurações…
        </div>
      )}

      {/* Enquanto a sessão é restaurada, "não foi possível carregar" seria um
          erro falso: a requisição falhou com credencial vencida e será refeita. */}
      {tab !== 'accounts' && tab !== 'payment-gateway' && !loading && (loadFailed || !settings) && sessionRecovering && (
        <Card className="flex items-center gap-2 p-6 text-sm text-muted-foreground" role="status">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          Restaurando a sessão...
        </Card>
      )}

      {tab !== 'accounts' && tab !== 'payment-gateway' && !loading && (loadFailed || !settings) && !sessionRecovering && (
        <Card className="space-y-3 p-6" role="alert">
          <p className="text-sm">Não foi possível carregar as configurações financeiras.</p>
          <Button variant="outline" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Tentar novamente</Button>
        </Card>
      )}

      {tab === 'defaults' && !loading && settings && (
        <Card className="p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <NumberField
              label="Multa (%)"
              icon={<Percent className="w-4 h-4" />}
              value={settings.default_late_fee_pct}
              onChange={(v) => updateField('default_late_fee_pct', v)}
              help="Aplicada ao atraso (ex.: 2 = 2%)"
            />
            <NumberField
              label="Juros mensais (%)"
              icon={<Percent className="w-4 h-4" />}
              value={settings.default_monthly_interest_pct}
              onChange={(v) => updateField('default_monthly_interest_pct', v)}
              help="Pro-rata diário a partir do vencimento"
            />
            <NumberField
              label="Dia padrão de vencimento"
              icon={<Calendar className="w-4 h-4" />}
              value={settings.default_due_day}
              onChange={(v) => updateField('default_due_day', Math.round(v))}
              help="1 a 28 (dia do mês)"
              min={1}
              max={28}
              step={1}
            />
            <NumberField
              label="Comissão padrão de venda (%)"
              icon={<DollarSign className="w-4 h-4" />}
              value={settings.default_commission_pct_sale}
              onChange={(v) => updateField('default_commission_pct_sale', v)}
              help="Sobre o valor total da venda"
            />
            <NumberField
              label="Comissão padrão de locação (%)"
              icon={<DollarSign className="w-4 h-4" />}
              value={settings.default_commission_pct_rent}
              onChange={(v) => updateField('default_commission_pct_rent', v)}
              help="Sobre o primeiro aluguel (intermediação)"
            />
            <NumberField
              label="Taxa de administração (%)"
              icon={<Percent className="w-4 h-4" />}
              value={settings.admin_fee_pct}
              onChange={(v) => updateField('admin_fee_pct', v)}
              help="Retida mensalmente antes do repasse ao proprietário"
            />
            <NumberField
              label="Prazo padrão da locação (meses)"
              icon={<Calendar className="w-4 h-4" />}
              value={settings.default_lease_term_months}
              onChange={(v) => updateField('default_lease_term_months', v)}
              help="Sugerido no plano pré-contrato; calcula o término e o residual do último aluguel"
              max={120}
              min={1}
              step={1}
            />
            {/* Retenções sobre a comissão do corretor: as alíquotas padrão que o
                lançamento de desconto pré-preenche (INSS de autônomo / ISS). */}
            {RETENTION_FIELDS.map((field) => (
              <NumberField
                key={field.key}
                label={field.label}
                icon={<Percent className="w-4 h-4" />}
                value={settings[field.key]}
                onChange={(v) => updateField(field.key, v)}
                help={field.help}
                error={isValidRetentionPct(settings[field.key]) ? undefined : RETENTION_ERROR}
              />
            ))}
          </div>
        </Card>
      )}

      {tab === 'rules' && !loading && settings && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold mb-2">Divisão da comissão por papel do corretor</p>
              <p className="text-xs text-muted-foreground">
                {ruleDealType === 'RENT'
                  ? 'Sobre os 100% do primeiro aluguel (intermediação). Quando não configurado pela imobiliária, o padrão é 100% para Fechamento. O restante vai para a imobiliária.'
                  : 'O restante é atribuído à imobiliária. Papéis com 0% não participam. A assinatura provisiona a comissão, e sua liberação depende da cobertura pelos recebimentos.'}
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-border bg-muted p-1" role="group" aria-label="Tipo de negócio da distribuição">
              {([
                { id: 'SALE', label: 'Venda' },
                { id: 'RENT', label: 'Locação' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={ruleDealType === opt.id}
                  onClick={() => setRuleDealType(opt.id)}
                  className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors ${
                    ruleDealType === opt.id
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-3">
            {COMMISSION_ROLES.map((role) => {
              const isImobiliaria = role === 'imobiliaria';
              const pct = isImobiliaria
                ? distribution.agencyPercentage
                : commissionRulePercentage(rules, role);
              return (
                <div key={role} className="flex items-center gap-3">
                  <label htmlFor={`commission-rule-${role}`} className="w-40 text-sm font-medium flex items-center gap-1.5">
                    {ROLE_LABELS[role]}
                    {isImobiliaria && (
                      <span className="text-caption text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                        resto
                      </span>
                    )}
                  </label>
                  <input
                    id={`commission-rule-${role}`}
                    type="number"
                    min={0}
                    max={100}
                    step={0.1}
                    value={pct}
                    onChange={(e) => {
                      if (!isImobiliaria) {
                        const raw = parseFloat(e.target.value);
                        updateRule(role, Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0);
                      }
                    }}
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
            <div className="flex items-center justify-between pt-3 border-t border-border">
              <span className="text-sm font-bold">Soma</span>
              <span
                className={`text-sm font-bold ${
                  Math.abs(distribution.totalPercentage - 100) < 0.01
                    ? 'text-status-success'
                    : distribution.overallocated
                    ? 'text-status-critical'
                    : 'text-muted-foreground'
                }`}
              >
                {distribution.totalPercentage.toFixed(1)}%
              </span>
            </div>
            {distribution.overallocated && (
              <p role="alert" className="text-xs text-status-critical">
                A soma dos papéis, sem a imobiliária, não pode passar de 100%.
              </p>
            )}
            {distribution.nonAgencyPercentage > 0 && distribution.nonAgencyPercentage < 100 && (
              <p className="text-xs text-muted-foreground">
                Os papéis somam {distribution.nonAgencyPercentage.toFixed(1)}%. Os{' '}
                {distribution.agencyPercentage.toFixed(1)}% restantes serão atribuídos à imobiliária.
              </p>
            )}
            {distribution.nonAgencyPercentage === 0 && (
              <p className="text-xs text-muted-foreground">
                Nenhum papel configurado. A comissão será provisionada como valor total sem distribuição por corretor.
              </p>
            )}
          </div>
        </Card>
      )}

      {tab === 'payout' && !loading && settings && (
        <div className="space-y-5">
        <FinancialFlowSummary />
        <Card className="p-6 space-y-4">
          <div className="flex items-start gap-3">
            <input
              id="payout-proof-required"
              type="checkbox"
              className="mt-1"
              checked={settings.payout_proof_required}
              onChange={(e) => updateField('payout_proof_required', e.target.checked)}
              aria-describedby="payout-proof-required-desc"
            />
            <FileCheck className="w-4 h-4 mt-1 shrink-0" />
            <div>
              <label htmlFor="payout-proof-required" className="text-sm font-medium cursor-pointer">
                Exigir comprovante nas confirmações manuais
              </label>
              <p id="payout-proof-required-desc" className="text-xs text-muted-foreground">
                Quando ligado, confirmar um pagamento ou recebimento só finaliza após anexar o comprovante
                (PDF/imagem ou URL). Vale para ordens de pagamento, comissões, repasses e baixas de lançamentos —
                todos registram uma operação feita fora do sistema, e o comprovante é a evidência dela.
              </p>
            </div>
          </div>
        </Card>
        </div>
      )}

      {tab !== 'accounts' && tab !== 'payment-gateway' && !loading && settings && !loadFailed && <div className="flex justify-end">
        <Button
          onClick={handleSave}
          disabled={saving || invalidRetentions.length > 0 || (tab === 'rules' && anyRuleOverallocated)}
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
          Salvar alterações
        </Button>
      </div>}
    </div>
  );
}

function NumberField({
  label,
  icon,
  value,
  onChange,
  help,
  error,
  max = 100,
  min = 0,
  step = 0.1,
}: {
  label: string;
  icon?: React.ReactNode;
  value: number;
  onChange: (v: number) => void;
  help?: string;
  /** Mensagem de validação do próprio campo (pt-BR), exibida sob o input. */
  error?: string;
  max?: number;
  min?: number;
  step?: number;
}) {
  // htmlFor/id: sem a associação o leitor de tela lê o campo sem nome — e o
  // teste não consegue mirar o input pelo rótulo.
  const inputId = useId();
  return (
    <div>
      <label htmlFor={inputId} className="flex items-center gap-2 text-sm font-medium mb-1">
        {icon}
        {label}
      </label>
      <input
        id={inputId}
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
        aria-invalid={error ? true : undefined}
        className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm"
      />
      {error ? (
        <p role="alert" className="text-xs font-medium text-status-critical mt-1">
          {error}
        </p>
      ) : (
        help && <p className="text-xs text-muted-foreground mt-1">{help}</p>
      )}
    </div>
  );
}
