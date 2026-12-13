import { useMemo, useState } from "react";
import { Building2, Check, ChevronsUpDown, Loader2 } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import type { Company } from "../services/auth.service";
import { CompanyLogo } from "./CompanyLogo";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

const PROFILE_LABELS: Record<string, string> = {
  owner: "Proprietário",
  admin: "Administrador",
  member: "Membro",
};

const DETAIL_ROUTE_PARENTS: Array<{ pattern: RegExp; fallback: string }> = [
  { pattern: /^\/leads\/[^/]+/, fallback: "/leads" },
  { pattern: /^\/imoveis\/[^/]+/, fallback: "/imoveis" },
  { pattern: /^\/contratos\/[^/]+/, fallback: "/contratos" },
  { pattern: /^\/locacao\/[^/]+/, fallback: "/locacao" },
  { pattern: /^\/esteira\/deals\/[^/]+/, fallback: "/esteira" },
  { pattern: /^\/mensagens\/[^/]+/, fallback: "/mensagens" },
];

export function formatCompanyProfile(profile?: string): string {
  const key = (profile || "").trim().toLowerCase();
  if (!key) return "Membro";
  if (PROFILE_LABELS[key]) return PROFILE_LABELS[key];
  return profile!.trim();
}

function formatCnpjCompact(taxId?: string): string {
  const digits = (taxId || "").replace(/\D/g, "");
  if (digits.length !== 14) return "";
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

/**
 * Evita manter URLs de registro único do tenant anterior (`/leads/:id`,
 * `/imoveis/:id`, `/mensagens?channel=...`) após a troca de empresa, devolvendo
 * o usuário à listagem correspondente enquanto preserva telas gerais (`/`, `/leads`, etc.).
 */
export function resolvePostSwitchRoute(pathname: string, search = ""): string | null {
  for (const rule of DETAIL_ROUTE_PARENTS) {
    if (rule.pattern.test(pathname)) return rule.fallback;
  }
  if (pathname === "/mensagens" && search) {
    const params = new URLSearchParams(search);
    if (params.has("channel")) return "/mensagens";
  }
  return null;
}

export interface CompanySwitcherMenuProps {
  companies: Company[];
  currentCompanyId?: string;
  currentLogoUrl?: string | null;
  onSelectCompany?: (companyId: string) => Promise<void>;
  onNavigateManage?: () => void;
  manageLabel?: string;
  variant?: "logo" | "icon";
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  triggerClassName?: string;
  testId?: string;
}

export function CompanySwitcherMenu({
  companies,
  currentCompanyId,
  currentLogoUrl,
  onSelectCompany,
  onNavigateManage,
  manageLabel = "Gerenciar empresas",
  variant = "logo",
  side = "bottom",
  align = "start",
  triggerClassName,
  testId,
}: CompanySwitcherMenuProps) {
  const [open, setOpen] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  const uniqueCompanies = useMemo(
    () => Array.from(new Map(companies.map((company) => [company.id, company])).values()),
    [companies],
  );

  const activeCompany = useMemo(
    () =>
      uniqueCompanies.find((company) => company.id === currentCompanyId) ??
      uniqueCompanies[0] ??
      null,
    [uniqueCompanies, currentCompanyId],
  );

  const activeCompanyId = activeCompany?.id;
  const hasMultipleCompanies = uniqueCompanies.length > 1;

  if (!hasMultipleCompanies) {
    if (variant === "icon") return null;
    return (
      <CompanyLogo
        logoUrl={currentLogoUrl || null}
        alt={activeCompany?.name ? `Logo de ${activeCompany.name}` : "Logo da empresa"}
        className="h-8 w-auto object-contain shrink-0"
      />
    );
  }

  const handleSelect = async (event: Event, company: Company) => {
    if (switchingId !== null) {
      event.preventDefault();
      return;
    }
    if (company.id === activeCompanyId || !onSelectCompany) {
      setOpen(false);
      return;
    }
    event.preventDefault();
    setSwitchingId(company.id);
    try {
      await onSelectCompany(company.id);
      setOpen(false);
      toast.success(`Empresa alterada para ${company.name}.`);
    } catch {
      toast.error("Não foi possível trocar de empresa.");
    } finally {
      setSwitchingId(null);
    }
  };

  const triggerLabel = activeCompany?.name
    ? `Trocar empresa — atual: ${activeCompany.name}`
    : "Trocar empresa";

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        {variant === "icon" ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-testid={testId ?? "company-footer-switcher"}
            disabled={switchingId !== null}
            className={clsx(
              "group size-9 shrink-0 text-muted-foreground hover:text-primary-700 hover:bg-primary-100 data-[state=open]:bg-primary-100 data-[state=open]:text-primary-700",
              triggerClassName,
            )}
            title="Trocar empresa"
            aria-label={triggerLabel}
          >
            {switchingId ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Building2 className="w-4 h-4 sidebar-icon" data-icon-motion="lift" aria-hidden="true" />
            )}
          </Button>
        ) : (
          <button
            type="button"
            data-testid={testId ?? "company-logo-switcher"}
            disabled={switchingId !== null}
            title="Trocar empresa"
            aria-label={triggerLabel}
            className={clsx(
              "group flex items-center gap-2 rounded-xl px-2 py-1.5 -ml-2 max-w-full min-w-0 transition-colors cursor-pointer",
              "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              "data-[state=open]:bg-muted disabled:opacity-60",
              triggerClassName,
            )}
          >
            <CompanyLogo
              logoUrl={currentLogoUrl || null}
              alt=""
              className="h-8 max-w-[128px] w-auto object-contain shrink-0"
            />
            <span className="flex size-5 items-center justify-center rounded-md text-muted-foreground transition-colors group-hover:text-foreground shrink-0">
              {switchingId ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" aria-hidden="true" />
              ) : (
                <ChevronsUpDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </span>
          </button>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent
        side={side}
        align={align}
        sideOffset={8}
        className="w-72 rounded-xl p-1.5 shadow-lg border-border"
      >
        <DropdownMenuLabel className="flex items-center justify-between px-2.5 py-1.5 text-xs font-semibold text-muted-foreground">
          <span>Trocar empresa</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-caption font-medium text-foreground">
            {uniqueCompanies.length}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        <div className="max-h-72 overflow-y-auto space-y-0.5 py-0.5">
          {uniqueCompanies.map((company) => {
            const isCurrent = company.id === activeCompanyId;
            const isBusy = switchingId === company.id;
            const metaParts = [
              formatCompanyProfile(company.profile),
              formatCnpjCompact(company.tax_id) || company.email,
            ].filter(Boolean);

            return (
              <DropdownMenuItem
                key={company.id}
                disabled={switchingId !== null && !isBusy}
                onSelect={(event) => void handleSelect(event, company)}
                aria-current={isCurrent ? "true" : undefined}
                className={clsx(
                  "flex items-center gap-3 rounded-lg px-2.5 py-2 cursor-pointer",
                  isCurrent && "bg-primary/10 focus:bg-primary/15",
                )}
              >
                <div
                  className={clsx(
                    "flex size-8 shrink-0 items-center justify-center rounded-lg border overflow-hidden",
                    isCurrent
                      ? "bg-card border-primary/30"
                      : "bg-muted border-border text-muted-foreground",
                  )}
                >
                  {isCurrent && currentLogoUrl ? (
                    <CompanyLogo logoUrl={currentLogoUrl} alt="" className="h-5 w-5 object-contain" />
                  ) : (
                    <span className="text-xs font-bold uppercase">
                      {company.name ? company.name.charAt(0) : "E"}
                    </span>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <p
                    className={clsx(
                      "truncate text-sm font-medium leading-tight",
                      isCurrent ? "text-primary font-semibold" : "text-foreground",
                    )}
                  >
                    {company.name}
                  </p>
                  <p className="truncate text-caption text-muted-foreground mt-0.5">
                    {metaParts.join(" · ")}
                  </p>
                </div>

                {isBusy ? (
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
                ) : isCurrent ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-caption font-semibold text-primary shrink-0">
                    <Check className="w-3 h-3" aria-hidden="true" />
                    Atual
                  </span>
                ) : null}
              </DropdownMenuItem>
            );
          })}
        </div>

        {onNavigateManage && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={switchingId !== null}
              onSelect={() => {
                setOpen(false);
                onNavigateManage();
              }}
              className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{manageLabel}</span>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
