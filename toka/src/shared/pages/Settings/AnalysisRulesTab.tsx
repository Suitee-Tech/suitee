import { useState, useCallback, useContext, useMemo, forwardRef, useImperativeHandle } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { clsx } from "clsx";
import { Info, ShieldCheck } from "lucide-react";
import { useOptionalAuth } from "../../context/AuthContext";
import { analysisPolicyQueryKey } from "../../hooks/useAnalysisPolicy";
import { getActiveCompanyId } from "../../utils/tenant";
import { settingsService } from "../../services/settings.service";
import {
  ANALYSIS_POLICY_CORE_ROLES,
  DEFAULT_ANALYSIS_POLICY,
  spouseInheritsForDealType,
  type AnalysisPolicyDTO,
  type AnalysisRequirement,
  type AnalysisRoleRules,
} from "../../documents/analysisPolicy";
import {
  ANALYSIS_CRITERIA,
  ANALYSIS_CRITERION_LABELS,
  type AnalysisCriterion,
} from "../../documents/types";
import { partyRoleLabel } from "../../deals/partyLabels";
import type { DealType, PartyRole } from "../../services/deal.service";
import { SectionCard, FieldRow, Toggle, type TabRef } from "./_shared";
import { useSettingsLoad, SettingsLoadState } from "./useSettingsLoad";
import { GuaranteePolicySection } from "./GuaranteePolicySection";
import type { GuaranteePolicy } from "../../services/guarantee.service";

interface AnalysisRulesTabProps {
  dealType: DealType;
  onChange: () => void;
}

const CONTEXT_COPY: Record<
  DealType,
  {
    cardTitle: string;
    cardSubtitle: string;
    spouseLabel: string;
    spouseDescription: string;
    matrixSubtitle: string;
    permissionName: string;
    roleLabels: Partial<Record<PartyRole, string>>;
    footnote: string;
  }
> = {
  SALE: {
    cardTitle: "Regras de Análise — Compra e Venda",
    cardSubtitle:
      "Defina quais critérios são exigidos nas negociações de compra e venda. Critérios opcionais ficam recolhidos e não geram pendência quando vazios.",
    spouseLabel: "Cônjuge herda critérios do titular na venda",
    spouseDescription:
      "Por conta da confusão patrimonial e da outorga conjugal na venda, cada cônjuge mantém análise independente por CPF seguindo exatamente a obrigatoriedade do titular vinculado.",
    matrixSubtitle:
      "Ex.: CND costuma ser obrigatória para o vendedor e opcional para o comprador.",
    permissionName: "Regras de Análise — Compra e Venda",
    roleLabels: {
      buyer: "Comprador",
      owner: "Proprietário (Vendedor)",
      guarantor: "Fiador / Avalista",
    },
    footnote:
      "Compradores ou vendedores PJ mantêm Score e Renda como opcionais por padrão; qualquer critério reprovado continua reprovando a análise mesmo se opcional.",
  },
  RENT: {
    cardTitle: "Regras de Análise — Locação",
    cardSubtitle:
      "Defina quais critérios são exigidos nos processos de locação. Critérios opcionais ficam recolhidos e não geram pendência quando vazios.",
    spouseLabel: "Cônjuge herda critérios do titular na locação",
    spouseDescription:
      "Na locação, cônjuges de inquilino ou fiador mantêm análise independente por CPF, mas compõem renda e score em conjunto no núcleo familiar.",
    matrixSubtitle:
      "Ex.: Score e Renda costumam ser obrigatórios para inquilino e fiador, e opcionais para o locador.",
    permissionName: "Regras de Análise — Locação",
    roleLabels: {
      tenant: "Inquilino",
      guarantor: "Fiador / Avalista",
      owner: "Proprietário (Locador)",
    },
    footnote:
      "Partes PJ mantêm Score e Renda como opcionais por padrão; qualquer critério reprovado continua reprovando a análise mesmo se opcional.",
  },
};

function cloneRoleRules(src: AnalysisRoleRules | undefined, fallback: AnalysisRoleRules): AnalysisRoleRules {
  const out: AnalysisRoleRules = {};
  for (const role of Object.keys(fallback) as PartyRole[]) {
    out[role] = { ...(fallback[role] ?? {}), ...(src?.[role] ?? {}) };
  }
  return out;
}

export const AnalysisRulesTab = forwardRef<TabRef, AnalysisRulesTabProps>(
  ({ dealType, onChange }, ref) => {
    const queryClient = useContext(QueryClientContext);
    const tenantId = getActiveCompanyId(useOptionalAuth()?.user) ?? null;
    const copy = CONTEXT_COPY[dealType];
    const defaultRoleRules = useMemo(() => DEFAULT_ANALYSIS_POLICY.rules[dealType] ?? {}, [dealType]);

    const [spouseInherits, setSpouseInherits] = useState<boolean>(true);
    const [roleRules, setRoleRules] = useState<AnalysisRoleRules>(() =>
      cloneRoleRules(defaultRoleRules, defaultRoleRules),
    );
    const [loadedSnapshot, setLoadedSnapshot] = useState<{
      spouseInherits: boolean;
      roleRules: AnalysisRoleRules;
    }>(() => ({
      spouseInherits: true,
      roleRules: cloneRoleRules(defaultRoleRules, defaultRoleRules),
    }));
    const [guaranteePolicy, setGuaranteePolicy] = useState<GuaranteePolicy | null>(null);
    const [loadedGuaranteePolicy, setLoadedGuaranteePolicy] = useState<GuaranteePolicy | null>(null);
    const [guaranteeDirty, setGuaranteeDirty] = useState(false);
    const [guaranteeLoadError, setGuaranteeLoadError] = useState<string | null>(null);

    const applyPolicy = useCallback(
      (policy: AnalysisPolicyDTO) => {
        const nextInherit = spouseInheritsForDealType(policy, dealType);
        const nextRules = cloneRoleRules(policy.rules?.[dealType], defaultRoleRules);
        setSpouseInherits(nextInherit);
        setRoleRules(nextRules);
        setLoadedSnapshot({ spouseInherits: nextInherit, roleRules: nextRules });
      },
      [dealType, defaultRoleRules],
    );

    const load = useSettingsLoad(
      useCallback(async () => {
        const [policy, guaranteeResult] = await Promise.all([
          typeof settingsService.getAnalysisPolicy === "function"
            ? settingsService.getAnalysisPolicy()
            : Promise.resolve(DEFAULT_ANALYSIS_POLICY),
          dealType === "RENT" && typeof settingsService.getGuaranteePolicy === "function"
            ? settingsService
                .getGuaranteePolicy()
                .then((data) => ({ data, error: null as string | null }))
                .catch(() => ({
                  data: null as GuaranteePolicy | null,
                  error: "Não foi possível carregar a política de garantias locatícias.",
                }))
            : Promise.resolve({ data: null as GuaranteePolicy | null, error: null as string | null }),
        ]);
        applyPolicy(policy ?? DEFAULT_ANALYSIS_POLICY);
        if (dealType === "RENT") {
          setGuaranteePolicy(guaranteeResult.data);
          setLoadedGuaranteePolicy(guaranteeResult.data);
          setGuaranteeLoadError(guaranteeResult.error);
          setGuaranteeDirty(false);
        } else {
          setGuaranteePolicy(null);
          setLoadedGuaranteePolicy(null);
          setGuaranteeLoadError(null);
          setGuaranteeDirty(false);
        }
      }, [applyPolicy, dealType]),
    );

    useImperativeHandle(ref, () => ({
      save: async () => {
        load.requireReady();
        const saved =
          dealType === "SALE"
            ? await settingsService.updateSaleAnalysisPolicy({
                spouse_inherits_principal: spouseInherits,
                rules: roleRules,
              })
            : await settingsService.updateRentAnalysisPolicy({
                spouse_inherits_principal: spouseInherits,
                rules: roleRules,
              });
        applyPolicy(saved);
        queryClient?.setQueryData(analysisPolicyQueryKey(tenantId), saved);
        void queryClient?.invalidateQueries({ queryKey: ["analysis-policy"] });

        if (
          dealType === "RENT" &&
          guaranteeDirty &&
          guaranteePolicy &&
          typeof settingsService.updateGuaranteePolicy === "function"
        ) {
          try {
            const savedGuarantee = await settingsService.updateGuaranteePolicy({
              expected_revision: loadedGuaranteePolicy?.revision,
              enabled_types: guaranteePolicy.enabled_types,
              default_income_multiple: guaranteePolicy.default_income_multiple,
              block_signature_without_guarantee: guaranteePolicy.block_signature_without_guarantee,
              require_active_for_keys: guaranteePolicy.require_active_for_keys,
              guaranteed_payout_trigger_days: guaranteePolicy.guaranteed_payout_trigger_days ?? 15,
            });
            setGuaranteePolicy(savedGuarantee);
            setLoadedGuaranteePolicy(savedGuarantee);
            setGuaranteeDirty(false);
            void queryClient?.invalidateQueries({ queryKey: ["deal-guarantee"] });
          } catch (err) {
            const msg = err instanceof Error ? err.message : "erro inesperado";
            throw new Error(`Regras de análise salvas, porém falhou ao salvar a política de garantias: ${msg}`);
          }
        }
      },
      discard: () => {
        setSpouseInherits(loadedSnapshot.spouseInherits);
        setRoleRules(cloneRoleRules(loadedSnapshot.roleRules, defaultRoleRules));
        setGuaranteePolicy(loadedGuaranteePolicy);
        setGuaranteeDirty(false);
      },
    }));

    const toggleSpouse = (next: boolean) => {
      setSpouseInherits(next);
      onChange();
    };

    const toggleCell = (role: PartyRole, criterion: AnalysisCriterion) => {
      const current: AnalysisRequirement =
        roleRules?.[role]?.[criterion] === "required" ? "required" : "optional";
      const nextReq: AnalysisRequirement = current === "required" ? "optional" : "required";
      setRoleRules((prev) => ({
        ...prev,
        [role]: {
          ...prev?.[role],
          [criterion]: nextReq,
        },
      }));
      onChange();
    };

    if (!load.ready) return <SettingsLoadState error={load.error} retry={load.retry} />;

    return (
      <div className="space-y-6">
        <SectionCard title={copy.cardTitle} subtitle={copy.cardSubtitle}>
          <div className="divide-y divide-border">
            <FieldRow label={copy.spouseLabel} description={copy.spouseDescription}>
              <Toggle checked={spouseInherits} onChange={toggleSpouse} />
            </FieldRow>

            <div className="space-y-3 py-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <div>
                  <h4 className="text-sm font-bold text-foreground">
                    Obrigatoriedade por papel e critério
                  </h4>
                  <p className="text-caption text-muted-foreground">{copy.matrixSubtitle}</p>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[460px] text-left text-xs">
                  <thead className="bg-muted/50 text-micro font-bold uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Papel</th>
                      {ANALYSIS_CRITERIA.map((criterion) => (
                        <th key={criterion} className="px-3 py-2 text-center">
                          {ANALYSIS_CRITERION_LABELS[criterion]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {ANALYSIS_POLICY_CORE_ROLES[dealType].map((role) => {
                      const roleLabel = copy.roleLabels[role] ?? partyRoleLabel(role);
                      return (
                        <tr key={role}>
                          <td className="px-3 py-2.5 font-semibold text-foreground">
                            {roleLabel}
                          </td>
                          {ANALYSIS_CRITERIA.map((criterion) => {
                            const isRequired = roleRules?.[role]?.[criterion] === "required";
                            return (
                              <td key={criterion} className="px-2 py-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => toggleCell(role, criterion)}
                                  aria-pressed={isRequired}
                                  aria-label={`${dealType === "SALE" ? "Compra e Venda" : "Locação"} — ${roleLabel} — ${ANALYSIS_CRITERION_LABELS[criterion]}: ${isRequired ? "Obrigatório" : "Opcional"}`}
                                  className={clsx(
                                    "rounded-full border px-2.5 py-1 text-micro font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    isRequired
                                      ? "border-primary/45 bg-primary/12 text-primary hover:bg-primary/20"
                                      : "border-border bg-muted/70 text-foreground/80 hover:bg-muted hover:text-foreground",
                                  )}
                                >
                                  {isRequired ? "Obrigatório" : "Opcional"}
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex items-start gap-2.5 pt-3 text-micro text-muted-foreground">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
              <div className="space-y-1">
                <p>{copy.footnote}</p>
                <p>
                  Acesso gerenciado pela permissão <strong>{copy.permissionName}</strong> em{" "}
                  <strong>Permissões &amp; Acessos</strong>. Exceções pontuais para uma única pasta
                  continuam disponíveis no botão <strong>Parâmetros</strong> da Esteira para quem
                  possui aprovação ou gestão desta regra.
                </p>
              </div>
            </div>
          </div>
        </SectionCard>

        {dealType === "RENT" && guaranteeLoadError && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-warning/30 bg-status-warning-soft px-4 py-3 text-xs text-foreground">
            <span>{guaranteeLoadError}</span>
            <button
              type="button"
              onClick={() => void load.retry()}
              className="rounded-lg border border-border bg-card px-3 py-1.5 font-semibold hover:bg-muted"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {dealType === "RENT" && guaranteePolicy && (
          <GuaranteePolicySection
            policy={guaranteePolicy}
            onChange={(next) => {
              setGuaranteePolicy(next);
              setGuaranteeDirty(true);
              onChange();
            }}
          />
        )}
      </div>
    );
  },
);
