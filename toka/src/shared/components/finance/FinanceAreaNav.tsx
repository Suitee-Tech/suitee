import { Link, useInRouterContext, useLocation } from "react-router";
import { clsx } from "clsx";

import { usePermissionsContext } from "../../context/PermissionsContext";

type FinanceAreaDef = {
  to: string;
  label: string;
  end?: boolean;
  aliases?: string[];
  /** Se informada, exige qualquer uma das permissões após carregamento do perfil. */
  anyPermission?: string[];
};

type FinancePillarDef = {
  id: string;
  label: string;
  items: ReadonlyArray<FinanceAreaDef>;
};

const FINANCE_PILLARS: ReadonlyArray<FinancePillarDef> = [
  {
    id: "overview",
    label: "Visão Geral",
    items: [
      { to: "/financeiro", label: "Painel", end: true },
      { to: "/financeiro/lancamentos", label: "Lançamentos" },
      { to: "/financeiro/conciliacao", label: "Conferência" },
    ],
  },
  {
    id: "receber",
    label: "Receber",
    items: [
      { to: "/financeiro/cobrancas", label: "Recebimentos", aliases: ["/financeiro/regua"] },
      { to: "/financeiro/contas", label: "Contas & encargos" },
    ],
  },
  {
    id: "pagar",
    label: "Pagar",
    items: [
      { to: "/financeiro/repasses", label: "Repasses" },
      { to: "/financeiro/payouts", label: "Ordens de pagamento", aliases: ["/financeiro/payouts-lista"] },
    ],
  },
  {
    id: "comissoes",
    label: "Comissões",
    items: [
      { to: "/financeiro/comissoes", label: "Comissões" },
      { to: "/financeiro/adiantamentos", label: "Adiantamentos" },
    ],
  },
  {
    id: "inadimplencia",
    label: "Inadimplência",
    items: [
      { to: "/inadimplencia", label: "Inadimplência", anyPermission: ["collections:read", "charges:read"] },
    ],
  },
  {
    id: "fiscal",
    label: "Fiscal",
    items: [
      { to: "/fiscal", label: "Fiscal", end: true, anyPermission: ["fiscal:read"] },
      { to: "/financeiro/impostos", label: "Impostos retidos" },
    ],
  },
];

function isAreaActive(item: FinanceAreaDef, pathname: string): boolean {
  return item.end
    ? pathname === item.to
    : pathname === item.to || pathname.startsWith(`${item.to}/`) || Boolean(item.aliases?.includes(pathname));
}

/** Navegação canônica compartilhada por todas as áreas do financeiro (6 pilares + sub-abas contextuais). */
export function FinanceAreaNav() {
  const inRouter = useInRouterContext();
  if (!inRouter) return null;
  return <FinanceAreaNavLinks />;
}

function FinanceAreaNavLinks() {
  const { pathname } = useLocation();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

  const visiblePillars = FINANCE_PILLARS.map((pillar) => ({
    ...pillar,
    items: pillar.items.filter((item) => {
      if (!item.anyPermission || permissionsLoading) return true;
      return item.anyPermission.some((perm) => can(perm));
    }),
  })).filter((pillar) => pillar.items.length > 0);

  const activePillar =
    visiblePillars.find((pillar) => pillar.items.some((item) => isAreaActive(item, pathname))) ?? null;
  const showSubTabs = Boolean(activePillar && activePillar.items.length > 1);

  return (
    <div className="space-y-2 max-w-full">
      <nav aria-label="Áreas do financeiro" className="relative max-w-full">
        <div className="flex flex-nowrap overflow-x-auto scrollbar-none items-center gap-1 rounded-xl border border-border bg-muted p-1 pr-6">
          {visiblePillars.map((pillar) => {
            const isActive = activePillar?.id === pillar.id;
            const target = pillar.items[0].to;
            const isSingleRoute = pillar.items.length === 1;
            return (
              <Link
                key={pillar.id}
                to={target}
                aria-current={isActive ? (isSingleRoute ? "page" : "true") : undefined}
                className={clsx(
                  "shrink-0 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors",
                  isActive
                    ? "bg-card text-primary-700 shadow-sm"
                    : "text-muted-foreground hover:bg-card/70 hover:text-foreground",
                )}
              >
                {pillar.label}
              </Link>
            );
          })}
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-1 right-1 w-6 rounded-r-lg bg-gradient-to-l from-muted to-transparent sm:hidden" />
      </nav>

      {showSubTabs && activePillar && (
        <nav aria-label={`Subáreas de ${activePillar.label}`} className="max-w-full border-b border-border">
          <div className="flex flex-nowrap overflow-x-auto scrollbar-none items-center gap-4">
            {activePillar.items.map((item) => {
              const isActive = isAreaActive(item, pathname);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={isActive ? "page" : undefined}
                  className={clsx(
                    "shrink-0 border-b-2 px-1 pb-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors -mb-px",
                    isActive
                      ? "border-primary text-primary-700"
                      : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
