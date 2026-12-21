import { clsx } from "clsx";
import { ExternalLink, Loader2, Lock, RotateCcw, ShieldCheck } from "lucide-react";
import { Link } from "react-router";
import {
  getSpouseInheritanceInfo,
  resolvePartyCriterionRequirement,
  type AnalysisPolicyDTO,
  type AnalysisRequirement,
} from "../../../../shared/documents/analysisPolicy";
import {
  ANALYSIS_CRITERIA,
  ANALYSIS_CRITERION_LABELS,
  type AnalysisCriterion,
} from "../../../../shared/documents/types";
import { partyRoleLabel } from "../../../../shared/deals/partyLabels";
import type { DealDTO, PartyDTO } from "../../../../shared/services/deal.service";
import { Badge } from "../../../../shared/ui/badge";
import { Button } from "../../../../shared/ui/button";

interface AnalysisOverridesSectionProps {
  id?: string;
  deal: DealDTO;
  parties: PartyDTO[];
  analysisPolicy: AnalysisPolicyDTO;
  canOverride: boolean;
  canManageDefaultPolicy: boolean;
  savingOverrideKey: string | null;
  onToggleCriterion: (
    party: PartyDTO,
    criterion: AnalysisCriterion,
    nextReq: AnalysisRequirement,
  ) => void;
  onResetPartyOverrides?: (party: PartyDTO) => void;
}

export function AnalysisOverridesSection({
  id = "params-analysis",
  deal,
  parties,
  analysisPolicy,
  canOverride,
  canManageDefaultPolicy,
  savingOverrideKey,
  onToggleCriterion,
  onResetPartyOverrides,
}: AnalysisOverridesSectionProps) {
  const settingsPath =
    deal.type === "RENT" ? "/configuracoes?tab=analysis_rent" : "/configuracoes?tab=analysis_sale";
  const dealContextLabel = deal.type === "RENT" ? "Locação" : "Compra e Venda";
  const totalOverridesCount = parties.reduce((acc, party) => {
    const map = deal.analysis_overrides?.[party.id];
    return acc + (map ? Object.keys(map).length : 0);
  }, 0);

  return (
    <section
      id={id}
      aria-label="Critérios da análise"
      className="scroll-mt-4 overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
    >
      <header className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-foreground">
                Critérios da Análise ({dealContextLabel})
              </h3>
              {totalOverridesCount > 0 && (
                <Badge variant="info" className="rounded-full text-caption font-semibold">
                  {totalOverridesCount}{" "}
                  {totalOverridesCount === 1 ? "exceção ativa" : "exceções ativas"}
                </Badge>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {canOverride
                ? "Ajuste exceções pontuais desta pasta sem alterar o padrão da imobiliária. Cônjuges herdam automaticamente as regras do titular salvo se houver exceção individual."
                : "Os critérios seguem as regras definidas para a imobiliária."}
            </p>
          </div>
        </div>

        {canManageDefaultPolicy && (
          <Link
            to={settingsPath}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-muted"
          >
            Padrão em Configurações
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        )}
      </header>

      <div className="space-y-3 p-5">
        {!canOverride && (
          <div className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Definido pelas regras da imobiliária — somente leitura para o seu perfil.
              Solicite a um gestor ou operações para alterar exceções desta pasta.
            </span>
          </div>
        )}

        {parties.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-6 text-center text-sm text-muted-foreground">
            Nenhuma parte sujeita à análise cadastrada ainda.
          </div>
        ) : (
          <ul className="space-y-3">
            {parties.map((party) => {
              const spouseInfo = getSpouseInheritanceInfo(deal, party, analysisPolicy);
              const partyOverrides = deal.analysis_overrides?.[party.id];
              const hasPartyOverrides = Boolean(
                partyOverrides && Object.keys(partyOverrides).length > 0,
              );
              const isResettingParty = savingOverrideKey === `${party.id}:__reset__`;

              return (
                <li
                  key={party.id}
                  className="space-y-3 rounded-xl border border-border bg-muted/20 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-words text-sm font-bold text-foreground">
                          {party.name || party.email || "(sem nome)"}
                        </span>
                        <Badge
                          variant="neutral"
                          className="rounded-full text-caption font-semibold text-foreground/80"
                        >
                          {partyRoleLabel(party.role)}
                        </Badge>
                        {party.is_primary && (
                          <Badge
                            variant="neutral"
                            className="rounded-full text-caption font-semibold text-primary"
                          >
                            Principal
                          </Badge>
                        )}
                      </div>
                      {spouseInfo && (
                        <p
                          className="mt-1 text-caption font-medium text-primary/90"
                          title={spouseInfo.contextHint}
                        >
                          {spouseInfo.label}
                        </p>
                      )}
                    </div>

                    {canOverride && hasPartyOverrides && onResetPartyOverrides && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={savingOverrideKey !== null}
                        onClick={() => onResetPartyOverrides(party)}
                        className="h-7 gap-1 px-2 text-caption font-semibold text-muted-foreground hover:text-foreground"
                      >
                        {isResettingParty ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        )}
                        Restaurar padrão
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {ANALYSIS_CRITERIA.map((criterion) => {
                      const effective = resolvePartyCriterionRequirement(
                        deal,
                        party,
                        criterion,
                        analysisPolicy,
                      );
                      const isRequired = effective === "required";
                      const isSaving = savingOverrideKey === `${party.id}:${criterion}`;
                      const isOverridden = Boolean(partyOverrides?.[criterion]);
                      const label = ANALYSIS_CRITERION_LABELS[criterion];

                      return (
                        <button
                          key={criterion}
                          type="button"
                          disabled={!canOverride || isSaving || savingOverrideKey !== null}
                          onClick={() => {
                            if (!canOverride) return;
                            onToggleCriterion(
                              party,
                              criterion,
                              isRequired ? "optional" : "required",
                            );
                          }}
                          aria-pressed={isRequired}
                          aria-label={`${label}: ${isRequired ? "Obrigatório" : "Opcional"}`}
                          title={
                            !canOverride
                              ? "Somente leitura — requer permissão de aprovação ou gestão desta regra"
                              : isOverridden
                                ? "Exceção desta pasta (clique para alternar)"
                                : "Seguindo regra padrão (clique para personalizar nesta pasta)"
                          }
                          className={clsx(
                            "flex h-full flex-col items-start justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            isRequired
                              ? "border-primary/40 bg-primary/8 text-foreground hover:bg-primary/12"
                              : "border-border bg-card text-foreground hover:bg-muted/60",
                            !canOverride ? "cursor-default" : "cursor-pointer disabled:cursor-wait disabled:opacity-65",
                          )}
                        >
                          <div className="flex w-full items-center justify-between gap-1">
                            <span className="text-xs font-bold text-foreground">{label}</span>
                            {isSaving ? (
                              <Loader2
                                className="h-3.5 w-3.5 shrink-0 animate-spin text-primary"
                                aria-hidden="true"
                              />
                            ) : isOverridden ? (
                              <span className="rounded bg-status-info-soft px-1.5 py-0.5 text-micro font-bold text-status-info">
                                Exc.
                              </span>
                            ) : null}
                          </div>
                          <span
                            className={clsx(
                              "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-micro font-semibold",
                              isRequired
                                ? "border-primary/35 bg-primary/12 text-primary"
                                : "border-border bg-muted/70 text-foreground/80",
                            )}
                          >
                            {isRequired ? "Obrigatório" : "Opcional"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
