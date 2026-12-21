import { useContext, useEffect, useMemo, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { clsx } from "clsx";
import {
  AlertTriangle,
  FileSignature,
  Loader2,
  Settings2,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { ExpandableSidePanel } from "../../../../shared/components/ExpandableSidePanel";
import { useOptionalAuth } from "../../../../shared/context/AuthContext";
import { useDealsContext } from "../../../../shared/context/DealsContext";
import { usePermissionsContext } from "../../../../shared/context/PermissionsContext";
import { dealQueryKey } from "../../../../shared/deals/queries";
import { newestDeal } from "../../../../shared/deals/revisions";
import { useAnalysisPolicy } from "../../../../shared/hooks/useAnalysisPolicy";
import { useRequestScopeGuard } from "../../../../shared/hooks/useRequestScopeGuard";
import { getActiveCompanyId } from "../../../../shared/utils/tenant";
import {
  resolvePartyCriterionRequirement,
  type AnalysisOverrides,
  type AnalysisRequirement,
} from "../../../../shared/documents/analysisPolicy";
import {
  ANALYSIS_CRITERIA,
  ANALYSIS_CRITERION_LABELS,
  type AnalysisCriterion,
} from "../../../../shared/documents/types";
import { partyRoleLabel } from "../../../../shared/deals/partyLabels";
import { unwrapApiData } from "../../../../shared/services/api";
import {
  dealService,
  type DealDTO,
  type PartyDTO,
  type Signer,
} from "../../../../shared/services/deal.service";
import { notifyApiError } from "../../../../shared/services/errorToast";
import { Badge } from "../../../../shared/ui/badge";
import { AnalysisOverridesSection } from "./AnalysisOverridesSection";
import { StatusPill, type StatusTone } from "./PanelPrimitives";

interface ProposalSettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  deal: DealDTO;
}

const SIGNER_ROLE_LABELS: Record<string, string> = {
  comprador: "Comprador",
  vendedor: "Vendedor",
  inquilino: "Inquilino",
  locatario: "Locatário",
  locador: "Locador",
  proprietario: "Proprietário",
  fiador: "Fiador",
  avalista: "Avalista",
  testemunha: "Testemunha",
  conjuge: "Cônjuge",
  procurador: "Procurador",
  representante_legal: "Representante legal",
  tutor: "Tutor",
  curador: "Curador",
};

const SIGNER_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  PENDING: { label: "Pendente", tone: "neutral" },
  PENDENTE: { label: "Pendente", tone: "neutral" },
  VIEWED: { label: "Visualizado", tone: "info" },
  OPENED: { label: "Visualizado", tone: "info" },
  SIGNED: { label: "Assinado", tone: "ok" },
  ASSINADO: { label: "Assinado", tone: "ok" },
  REJECTED: { label: "Recusado", tone: "critical" },
  REFUSED: { label: "Recusado", tone: "critical" },
};

function isPartyRequired(p: PartyDTO): boolean {
  return p.signature_required ?? p.is_primary;
}

function isSignerRequired(s: Signer): boolean {
  return s.is_required ?? true;
}

type PendingRequirements = Record<string, true>;

function withoutPending(current: PendingRequirements, id: string): PendingRequirements {
  if (!(id in current)) return current;
  const next = { ...current };
  delete next[id];
  return next;
}

function cloneOverrides(
  source?: AnalysisOverrides,
  validPartyIds?: ReadonlySet<string>,
): AnalysisOverrides {
  const next: AnalysisOverrides = {};
  for (const [partyId, critMap] of Object.entries(source ?? {})) {
    if (validPartyIds && !validPartyIds.has(partyId)) continue;
    if (critMap && Object.keys(critMap).length > 0) {
      next[partyId] = { ...critMap };
    }
  }
  return next;
}

function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function ProposalSettingsDrawer({
  open,
  onClose,
  deal,
}: ProposalSettingsDrawerProps) {
  const { updateParty, updateSigner } = useDealsContext();
  const { can } = usePermissionsContext();
  const auth = useOptionalAuth();
  const tenantId = getActiveCompanyId(auth?.user) ?? deal.tenant_id ?? null;
  const queryClient = useContext(QueryClientContext);
  const analysisPolicy = useAnalysisPolicy();
  const beginScopedRequest = useRequestScopeGuard(deal.id);

  const [savingPartyIds, setSavingPartyIds] = useState<PendingRequirements>({});
  const [savingSignerIds, setSavingSignerIds] = useState<PendingRequirements>({});
  const [savingOverrideKey, setSavingOverrideKey] = useState<string | null>(null);

  const scopedPolicyPerm =
    deal.type === "RENT" ? "settings:manage_rent_analysis" : "settings:manage_sale_analysis";
  const canManageDefaultPolicy = can(scopedPolicyPerm);
  const canOverrideAnalysis = can("deals:approve") || canManageDefaultPolicy;
  const dealContextLabel = deal.type === "RENT" ? "Locação" : "Compra e Venda";

  const parties = useMemo(() => deal.parties ?? [], [deal.parties]);
  const signers = useMemo(() => deal.signers ?? [], [deal.signers]);
  const analysisParties = useMemo(
    () => parties.filter((party) => party.role !== "witness"),
    [parties],
  );

  const requiredPartiesCount = useMemo(
    () => parties.filter(isPartyRequired).length,
    [parties],
  );
  const requiredSignersCount = useMemo(
    () => signers.filter(isSignerRequired).length,
    [signers],
  );
  const requiredAnalysisCount = useMemo(
    () =>
      analysisParties.reduce(
        (sum, party) =>
          sum +
          ANALYSIS_CRITERIA.filter(
            (criterion) =>
              resolvePartyCriterionRequirement(deal, party, criterion, analysisPolicy) ===
              "required",
          ).length,
        0,
      ),
    [analysisParties, analysisPolicy, deal],
  );

  useEffect(() => {
    setSavingPartyIds({});
    setSavingSignerIds({});
    setSavingOverrideKey(null);
  }, [deal.id]);

  const handleTogglePartyRequired = async (party: PartyDTO, next: boolean) => {
    const isCurrent = beginScopedRequest();
    // Commit-on-confirm: never flip the checked state optimistically.
    setSavingPartyIds((current) => ({ ...current, [party.id]: true }));
    try {
      await updateParty(deal.id, party.id, { signature_required: next });
      if (!isCurrent()) return;
      toast.success(
        next ? "Aceite marcado como obrigatório." : "Aceite marcado como opcional.",
      );
    } catch (err) {
      if (!isCurrent()) return;
      notifyApiError(err, { context: "Atualizar parte" });
    } finally {
      if (isCurrent()) {
        setSavingPartyIds((current) => withoutPending(current, party.id));
      }
    }
  };

  const handleToggleSignerRequired = async (signer: Signer, next: boolean) => {
    const isCurrent = beginScopedRequest();
    // Commit-on-confirm: never flip the checked state optimistically.
    setSavingSignerIds((current) => ({ ...current, [signer.id]: true }));
    try {
      await updateSigner(deal.id, signer.id, { is_required: next });
      if (!isCurrent()) return;
      toast.success(
        next ? "Assinatura marcada como obrigatória." : "Assinatura marcada como opcional.",
      );
    } catch (err) {
      if (!isCurrent()) return;
      notifyApiError(err, { context: "Atualizar assinatura" });
    } finally {
      if (isCurrent()) {
        setSavingSignerIds((current) => withoutPending(current, signer.id));
      }
    }
  };

  const persistAnalysisOverrides = async (
    key: string,
    nextOverrides: AnalysisOverrides,
    successMessage: string,
  ) => {
    const isCurrent = beginScopedRequest();
    setSavingOverrideKey(key);
    try {
      const res = await dealService.updateAnalysisOverrides(deal.id, nextOverrides);
      if (!isCurrent()) return;
      const updatedDeal = unwrapApiData<DealDTO>(res);
      if (updatedDeal?.id) {
        const detailKey = dealQueryKey(deal.id, tenantId);
        const listPrefix = ["deals", tenantId ?? "no-tenant"] as const;
        // Cancel in-flight reads before updating the cache so stale responses cannot overwrite the saved override.
        await Promise.all([
          queryClient?.cancelQueries({ queryKey: detailKey, exact: true }),
          queryClient?.cancelQueries({ queryKey: listPrefix }),
        ]);
        queryClient?.setQueryData<DealDTO>(detailKey, (previous) =>
          newestDeal(previous, updatedDeal),
        );
        queryClient?.setQueriesData<DealDTO[]>({ queryKey: listPrefix }, (prev) => {
          if (!Array.isArray(prev)) return prev;
          const idx = prev.findIndex((item) => item.id === updatedDeal.id);
          if (idx === -1) return prev;
          const copy = prev.slice();
          copy[idx] = newestDeal(copy[idx], updatedDeal);
          return copy;
        });
        await queryClient?.invalidateQueries({ queryKey: detailKey, exact: true });
      }
      toast.success(successMessage);
    } catch (err) {
      if (!isCurrent()) return;
      notifyApiError(err, { context: "Atualizar critérios da análise" });
    } finally {
      if (isCurrent()) setSavingOverrideKey(null);
    }
  };

  const handleToggleAnalysisCriterion = (
    party: PartyDTO,
    criterion: AnalysisCriterion,
    nextReq: AnalysisRequirement,
  ) => {
    const validPartyIds = new Set(parties.map((p) => p.id));
    const nextOverrides = cloneOverrides(deal.analysis_overrides, validPartyIds);
    const tenantDefault = resolvePartyCriterionRequirement(
      { type: deal.type, parties: deal.parties, analysis_overrides: undefined },
      party,
      criterion,
      analysisPolicy,
    );
    if (nextReq === tenantDefault) {
      if (nextOverrides[party.id]) {
        delete nextOverrides[party.id][criterion];
        if (Object.keys(nextOverrides[party.id]).length === 0) {
          delete nextOverrides[party.id];
        }
      }
    } else {
      nextOverrides[party.id] = { ...(nextOverrides[party.id] ?? {}), [criterion]: nextReq };
    }
    const label = ANALYSIS_CRITERION_LABELS[criterion];
    void persistAnalysisOverrides(
      `${party.id}:${criterion}`,
      nextOverrides,
      nextReq === "required"
        ? `${label} marcado como obrigatório para ${party.name || "esta parte"}.`
        : `${label} marcado como opcional para ${party.name || "esta parte"}.`,
    );
  };

  const handleResetPartyOverrides = (party: PartyDTO) => {
    const validPartyIds = new Set(parties.map((p) => p.id));
    const nextOverrides = cloneOverrides(deal.analysis_overrides, validPartyIds);
    delete nextOverrides[party.id];
    void persistAnalysisOverrides(
      `${party.id}:__reset__`,
      nextOverrides,
      `Exceções removidas — ${party.name || "parte"} voltou ao padrão da imobiliária.`,
    );
  };

  return (
    <ExpandableSidePanel
      open={open}
      onClose={onClose}
      defaultSize="2xl"
      expandedSize="4xl"
      zIndex={60}
      renderHeader={({ expandButton, closeButton }) => (
        <div className="space-y-3 border-b border-border bg-card px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Settings2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold leading-tight text-foreground">
                    Parâmetros do Negócio
                  </h2>
                  <Badge variant="neutral" className="rounded-full text-caption font-semibold">
                    {dealContextLabel}
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  Defina obrigatoriedade de aceite, assinatura e exceções de análise desta pasta.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {expandButton}
              {closeButton}
            </div>
          </div>

          <nav
            aria-label="Seções dos parâmetros"
            className="flex flex-wrap gap-1.5 rounded-xl bg-muted/60 p-1"
          >
            <SectionJumpButton
              icon={UserCheck}
              label="Aceite"
              count={`${requiredPartiesCount}/${parties.length}`}
              onClick={() => scrollToSection("params-proposal")}
            />
            <SectionJumpButton
              icon={FileSignature}
              label="Assinatura"
              count={`${requiredSignersCount}/${signers.length}`}
              onClick={() => scrollToSection("params-signature")}
            />
            <SectionJumpButton
              icon={ShieldCheck}
              label="Análise"
              count={`${requiredAnalysisCount} obrig.`}
              onClick={() => scrollToSection("params-analysis")}
            />
          </nav>
        </div>
      )}
    >
      <div className="flex-1 space-y-5 overflow-y-auto bg-muted/50 p-5 sm:p-6">
        {/* Aceite da Proposta */}
        <section
          id="params-proposal"
          className="scroll-mt-4 overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
        >
          <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4 sm:flex-nowrap">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <UserCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-foreground">Aceite da Proposta</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Partes que precisam aceitar a proposta para liberar Análise e Contrato.
                  Padrão: partes principais.
                </p>
              </div>
            </div>
            <Badge variant="neutral" className="shrink-0 rounded-full text-caption font-semibold">
              {requiredPartiesCount} obrig.
            </Badge>
          </header>

          <div className="space-y-2.5 p-5">
            {parties.length === 0 && (
              <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-6 text-center text-sm text-muted-foreground">
                Nenhuma parte cadastrada ainda.
              </div>
            )}

            {parties.length > 0 && requiredPartiesCount === 0 && (
              <div className="flex items-start gap-2.5 rounded-xl border border-status-warning/30 bg-status-warning-soft px-3.5 py-2.5 text-xs text-status-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Sem partes obrigatórias, o negócio avança sem aceite formal da proposta.
                </span>
              </div>
            )}

            <ul className="space-y-2">
              {parties.map((party) => {
                const required = isPartyRequired(party);
                const saving = Boolean(savingPartyIds[party.id]);
                const roleLabel = partyRoleLabel(party.role);

                return (
                  <li
                    key={party.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/15 px-4 py-3 sm:flex-nowrap"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-words text-sm font-semibold text-foreground">
                          {party.name || "(sem nome)"}
                        </span>
                        {party.is_primary && (
                          <Badge
                            variant="neutral"
                            className="rounded-full text-caption font-semibold text-primary"
                          >
                            Principal
                          </Badge>
                        )}
                      </div>
                      <p className="break-words text-caption text-muted-foreground">
                        {roleLabel}
                        {party.email ? ` · ${party.email}` : ""}
                      </p>
                    </div>

                    <RequirementToggle
                      checked={required}
                      loading={saving}
                      accessibleLabel={`Aceite obrigatório para ${party.name || "parte sem nome"}`}
                      onChange={(next) => void handleTogglePartyRequired(party, next)}
                    />
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* Assinatura do Contrato */}
        <section
          id="params-signature"
          className="scroll-mt-4 overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
        >
          <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4 sm:flex-nowrap">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <FileSignature className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-foreground">Assinatura do Contrato</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Signatários que precisam assinar o contrato para concluir o negócio.
                  Padrão: todos obrigatórios.
                </p>
              </div>
            </div>
            <Badge variant="neutral" className="shrink-0 rounded-full text-caption font-semibold">
              {requiredSignersCount} obrig.
            </Badge>
          </header>

          <div className="space-y-2.5 p-5">
            {signers.length === 0 && (
              <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-6 text-center text-sm text-muted-foreground">
                Nenhum assinante cadastrado ainda.
              </div>
            )}

            {signers.length > 0 && requiredSignersCount === 0 && (
              <div className="flex items-start gap-2.5 rounded-xl border border-status-warning/30 bg-status-warning-soft px-3.5 py-2.5 text-xs text-status-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Sem assinantes obrigatórios, o contrato pode ser concluído sem nenhuma
                  assinatura.
                </span>
              </div>
            )}

            <ul className="space-y-2">
              {signers.map((signer) => {
                const required = isSignerRequired(signer);
                const saving = Boolean(savingSignerIds[signer.id]);
                const roleLabel =
                  SIGNER_ROLE_LABELS[(signer.role ?? "").toLowerCase()] ?? signer.role;
                const statusMeta = SIGNER_STATUS_META[signer.status?.toUpperCase?.() ?? ""] ?? {
                  label: signer.status,
                  tone: "neutral" as StatusTone,
                };

                return (
                  <li
                    key={signer.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/15 px-4 py-3 sm:flex-nowrap"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-words text-sm font-semibold text-foreground">
                          {signer.name || "(sem nome)"}
                        </span>
                        <StatusPill tone={statusMeta.tone}>{statusMeta.label}</StatusPill>
                      </div>
                      <p className="break-words text-caption text-muted-foreground">
                        {roleLabel}
                        {signer.email ? ` · ${signer.email}` : ""}
                      </p>
                    </div>

                    <RequirementToggle
                      checked={required}
                      loading={saving}
                      accessibleLabel={`Assinatura obrigatória para ${signer.name || "assinante sem nome"}`}
                      onChange={(next) => void handleToggleSignerRequired(signer, next)}
                    />
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* Critérios da Análise (override por pasta) */}
        <AnalysisOverridesSection
          deal={deal}
          parties={analysisParties}
          analysisPolicy={analysisPolicy}
          canOverride={canOverrideAnalysis}
          canManageDefaultPolicy={canManageDefaultPolicy}
          savingOverrideKey={savingOverrideKey}
          onToggleCriterion={handleToggleAnalysisCriterion}
          onResetPartyOverrides={handleResetPartyOverrides}
        />
      </div>
    </ExpandableSidePanel>
  );
}

function SectionJumpButton({
  icon: Icon,
  label,
  count,
  onClick,
}: {
  icon: typeof UserCheck;
  label: string;
  count: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-card hover:text-foreground hover:shadow-sm"
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
      <span className="rounded-full bg-card px-1.5 py-0.5 text-micro font-bold tabular-nums text-foreground/80">
        {count}
      </span>
    </button>
  );
}

interface RequirementToggleProps {
  checked: boolean;
  loading?: boolean;
  accessibleLabel: string;
  onChange: (next: boolean) => void;
}

function RequirementToggle({
  checked,
  loading = false,
  accessibleLabel,
  onChange,
}: RequirementToggleProps) {
  return (
    <div
      className={clsx(
        "inline-flex shrink-0 items-center gap-2.5 select-none",
        loading && "cursor-wait",
      )}
    >
      <span
        role="status"
        aria-live="polite"
        className={clsx(
          "inline-flex min-w-[4.75rem] items-center justify-end gap-1 text-xs font-medium",
          loading
            ? "text-muted-foreground"
            : checked
              ? "text-primary"
              : "text-muted-foreground",
        )}
      >
        {loading ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Salvando
          </>
        ) : checked ? (
          "Obrigatório"
        ) : (
          "Opcional"
        )}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-busy={loading}
        aria-label={accessibleLabel}
        disabled={loading}
        onClick={() => onChange(!checked)}
        className={clsx(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70",
          checked ? "bg-primary" : "border border-border bg-muted",
        )}
      >
        <span
          className={clsx(
            "inline-block h-4 w-4 rounded-full bg-card shadow transition-transform",
            checked ? "translate-x-4" : "translate-x-0.5",
          )}
        />
      </button>
    </div>
  );
}
