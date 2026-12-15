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

const FINANCE_AREAS: ReadonlyArray<FinanceAreaDef> = [
  { to: "/financeiro", label: "Painel", end: true },
  { to: "/financeiro/lancamentos", label: "Lançamentos" },
  { to: "/financeiro/cobrancas", label: "Recebimentos", aliases: ["/financeiro/regua"] },
  { to: "/financeiro/comissoes", label: "Comissões" },
  { to: "/financeiro/adiantamentos", label: "Adiantamentos" },
  { to: "/financeiro/impostos", label: "Impostos retidos" },
  { to: "/financeiro/repasses", label: "Repasses" },
  { to: "/financeiro/contas", label: "Contas & encargos" },
  { to: "/financeiro/conciliacao", label: "Conferência" },
  { to: "/financeiro/payouts", label: "Ordens de pagamento", aliases: ["/financeiro/payouts-lista"] },
  { to: "/inadimplencia", label: "Inadimplência", anyPermission: ["collections:read", "charges:read"] },
  { to: "/fiscal", label: "Fiscal", anyPermission: ["fiscal:read"] },
];

/** Navegação canônica compartilhada por todas as áreas do financeiro. */
export function FinanceAreaNav() {
  const inRouter = useInRouterContext();
  if (!inRouter) return null;
  return <FinanceAreaNavLinks />;
}

function FinanceAreaNavLinks() {
  const { pathname } = useLocation();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

  const visibleAreas = FINANCE_AREAS.filter((item) => {
    if (!item.anyPermission || permissionsLoading) return true;
    return item.anyPermission.some((perm) => can(perm));
  });

  return (
    <nav aria-label="Áreas do financeiro" className="max-w-full">
      <div className="flex flex-nowrap overflow-x-auto scrollbar-none sm:flex-wrap items-center gap-1 rounded-xl border border-border bg-muted p-1">
        {visibleAreas.map((item) => {
          const isActive = item.end
            ? pathname === item.to
            : pathname === item.to || pathname.startsWith(`${item.to}/`) || item.aliases?.includes(pathname);
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={isActive ? "page" : undefined}
              className={clsx(
                "shrink-0 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors",
                isActive
                  ? "bg-card text-primary-700 shadow-sm"
                  : "text-muted-foreground hover:bg-card/70 hover:text-foreground",
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
