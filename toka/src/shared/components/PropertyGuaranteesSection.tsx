import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { UseFormRegisterReturn } from "react-hook-form";
import { AlertTriangle, Check, Info, ShieldCheck } from "lucide-react";
import { clsx } from "clsx";
import {
  GUARANTEE_CATALOG,
  getGuaranteeDepositHint,
} from "../lib/guaranteePricing";
import type { GuaranteePolicy, GuaranteeType } from "../services/guarantee.service";
import { settingsService } from "../services/settings.service";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

interface PropertyGuaranteesSectionProps {
  selected: string[];
  onChange: (next: string[]) => void;
  notesValue: string;
  notesRegister: UseFormRegisterReturn;
  tenantId?: string;
  isOpen?: boolean;
}

const MAX_NOTES_LENGTH = 500;

export function propertyGuaranteePolicyQueryKey(tenantId?: string) {
  return ["settings", "guarantee-policy", tenantId ?? ""] as const;
}

export function PropertyGuaranteesSection({
  selected,
  onChange,
  notesValue,
  notesRegister,
  tenantId,
  isOpen = true,
}: PropertyGuaranteesSectionProps) {
  const canQueryPolicy =
    isOpen &&
    Boolean(tenantId) &&
    typeof settingsService?.getGuaranteePolicy === "function";

  const policyQuery = useQuery<GuaranteePolicy | null>({
    queryKey: propertyGuaranteePolicyQueryKey(tenantId),
    queryFn: async () => {
      try {
        return await settingsService.getGuaranteePolicy();
      } catch {
        return null;
      }
    },
    enabled: canQueryPolicy,
    staleTime: 60_000,
    retry: false,
  });

  const enabledTypes = useMemo(() => {
    const raw = policyQuery.data?.enabled_types;
    if (!Array.isArray(raw) || raw.length === 0) return null;
    return new Set<GuaranteeType>(raw);
  }, [policyQuery.data?.enabled_types]);

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const activeOverlap = useMemo(() => {
    if (!enabledTypes) return null;
    return GUARANTEE_CATALOG.filter(
      (item) => selectedSet.has(item.type) && enabledTypes.has(item.type),
    );
  }, [enabledTypes, selectedSet]);

  const noOverlapWithPolicy =
    Boolean(enabledTypes) && selected.length > 0 && activeOverlap !== null && activeOverlap.length === 0;

  const toggleModality = (code: GuaranteeType) => {
    if (selectedSet.has(code)) {
      onChange(selected.filter((entry) => entry !== code));
    } else {
      onChange([...selected, code]);
    }
  };

  return (
    <div className="md:col-span-2 rounded-2xl border border-border bg-muted/35 p-4 space-y-3.5">
      <div className="flex items-start gap-2.5">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-bold text-foreground">
            Garantias locatícias aceitas neste imóvel
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Cada contrato exige apenas <strong>uma</strong> garantia ativa (Art. 37 da Lei nº
            8.245/1991). Marque quais modalidades o inquilino poderá escolher — deixar todas
            desmarcadas herda automaticamente as opções habilitadas na imobiliária.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-card/80 px-3 py-2 text-xs">
        <span className="text-muted-foreground">
          {selected.length === 0 ? (
            enabledTypes ? (
              <>
                Nenhuma opção restrita · Herdará todas as{" "}
                <strong className="text-foreground">{enabledTypes.size}</strong>{" "}
                {enabledTypes.size === 1 ? "modalidade habilitada" : "modalidades habilitadas"} em{" "}
                <strong className="text-foreground">Configurações → Locação</strong>.
              </>
            ) : (
              "Nenhuma opção restrita · Herdará todas as modalidades habilitadas na imobiliária."
            )
          ) : (
            <>
              <strong className="text-foreground">{selected.length}</strong>{" "}
              {selected.length === 1 ? "modalidade selecionada" : "modalidades selecionadas"} · Regra
              final: interseção com <strong className="text-foreground">Configurações → Locação</strong>.
            </>
          )}
        </span>
        {selected.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="shrink-0 font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
          >
            Limpar seleção
          </button>
        )}
      </div>

      {noOverlapWithPolicy && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-status-warning/40 bg-status-warning-soft px-3 py-2 text-xs text-status-warning"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Nenhuma das garantias marcadas está ativa em{" "}
            <strong>Configurações → Locação</strong>. Ajuste as opções abaixo ou a política da
            imobiliária para evitar bloqueio ao criar a negociação.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {GUARANTEE_CATALOG.map((item) => {
          const checked = selectedSet.has(item.type);
          const disabledInPolicy = enabledTypes !== null && !enabledTypes.has(item.type);
          return (
            <div
              key={item.type}
              className={clsx(
                "relative flex items-start gap-1.5 rounded-xl border p-3 transition-colors",
                checked
                  ? disabledInPolicy
                    ? "border-status-warning/50 bg-status-warning-soft/50"
                    : "border-primary/45 bg-primary/8"
                  : "border-border bg-card hover:border-primary/30 hover:bg-muted/40",
              )}
            >
              <button
                type="button"
                aria-pressed={checked}
                onClick={() => toggleModality(item.type)}
                className="flex min-w-0 flex-1 items-start gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
              >
                <span
                  aria-hidden="true"
                  className={clsx(
                    "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                    checked
                      ? disabledInPolicy
                        ? "border-status-warning bg-status-warning text-card"
                        : "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-transparent",
                  )}
                >
                  <Check className="h-3 w-3" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold leading-snug text-foreground">
                      {item.label}
                    </span>
                    {disabledInPolicy && (
                      <span
                        className={clsx(
                          "rounded-full px-1.5 py-0.5 text-micro font-semibold leading-none",
                          checked
                            ? "bg-status-warning/20 text-status-warning"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        Inativa na imobiliária
                      </span>
                    )}
                  </span>
                  <span className="mt-1 block text-caption leading-snug text-muted-foreground">
                    {item.summary}
                  </span>
                  <span className="mt-1.5 block text-micro font-medium text-muted-foreground/90">
                    {item.approvalSpeed} · {getGuaranteeDepositHint(item.type)}
                  </span>
                </span>
              </button>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Base legal e perfil de ${item.label}`}
                    className="mt-0.5 shrink-0 rounded-sm p-0.5 text-muted-foreground/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Info className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-xs leading-relaxed">
                  <p className="font-semibold">{item.legalLabel}</p>
                  <p className="mt-0.5 opacity-90">
                    {item.riskProfile} ·{" "}
                    {item.defaultPayout === "GUARANTEED_PAYOUT"
                      ? "Repasse garantido pela parceira"
                      : "Cobrança na carteira própria"}
                  </p>
                  {disabledInPolicy && (
                    <p className="mt-1 opacity-90">
                      Desativada no momento em Configurações → Locação.
                    </p>
                  )}
                </TooltipContent>
              </Tooltip>
            </div>
          );
        })}
      </div>

      <p className="flex items-start gap-1.5 text-caption leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/80" aria-hidden="true" />
        <span>
          <strong>Seguro-incêndio</strong> é um encargo legal separado (Art. 22, VIII) e coexiste
          com qualquer garantia escolhida — por isso não aparece como modalidade acima.
        </span>
      </p>

      <div>
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <label
            htmlFor="property-guarantee-notes"
            className="block text-xs font-bold text-foreground"
          >
            Observações sobre garantias{" "}
            <span className="font-normal text-muted-foreground">(opcional)</span>
          </label>
          <span className="text-caption tabular-nums text-muted-foreground">
            {notesValue.length}/{MAX_NOTES_LENGTH}
          </span>
        </div>
        <textarea
          id="property-guarantee-notes"
          maxLength={MAX_NOTES_LENGTH}
          rows={2}
          {...notesRegister}
          placeholder="Ex.: Renda líquida mínima de 3× o pacote; no fiador, exige imóvel quitado na cidade; título de capitalização de 6× o pacote."
          className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/20 resize-none"
        />
        <p className="mt-1 text-caption text-muted-foreground">
          Exibido no site público e na ficha do imóvel para orientar interessados e corretores.
        </p>
      </div>
    </div>
  );
}
