import { useMemo, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router";
import {
  Building2,
  CalendarPlus,
  FileCheck,
  Handshake,
  Home,
  Plus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { clsx } from "clsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../shared/ui/popover";

type AdminMobileTab = {
  label: string;
  to: string;
  icon: typeof Home;
  permission?: string;
  end?: boolean;
};

const PRIMARY_TABS: AdminMobileTab[] = [
  { label: "Hoje", to: "/", icon: Home, end: true },
  { label: "Leads", to: "/leads", icon: Users, permission: "leads:read" },
  { label: "Imóveis", to: "/imoveis", icon: Building2, permission: "properties:read" },
  { label: "Negócios", to: "/esteira", icon: FileCheck, permission: "deals:read" },
];

export function shouldHideAdminMobileNav(pathname: string): boolean {
  if (pathname.startsWith("/inteligencia")) return true;
  if (pathname === "/mensagens" || pathname.startsWith("/mensagens/")) return true;
  // Detalhe de lead exibe barra contextual fixa de WhatsApp / Ligar no rodapé.
  if (/^\/leads\/[^/]+/.test(pathname)) return true;
  return false;
}

export function AdminMobileBottomNav({
  can,
}: {
  can: (permission: string) => boolean;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [quickOpen, setQuickOpen] = useState(false);

  const visibleTabs = useMemo(
    () => PRIMARY_TABS.filter((tab) => !tab.permission || can(tab.permission)),
    [can],
  );

  const quickActions = useMemo(
    () =>
      [
        {
          label: "Novo Lead",
          description: "Cadastro rápido no CRM",
          icon: UserPlus,
          to: "/leads?new=1",
          visible: can("leads:write"),
        },
        {
          label: "Novo Negócio",
          description: "Abrir na Esteira Digital",
          icon: Handshake,
          to: "/esteira",
          visible: can("deals:write"),
        },
        {
          label: "Novo Imóvel",
          description: "Acessar estoque de imóveis",
          icon: Building2,
          to: "/imoveis",
          visible: can("properties:write") || can("properties:capture"),
        },
        {
          label: "Agendar Compromisso",
          description: "Abrir agenda do dia",
          icon: CalendarPlus,
          to: "/agenda",
          visible: can("deals:read"),
        },
      ].filter((action) => action.visible),
    [can],
  );

  if (shouldHideAdminMobileNav(location.pathname) || visibleTabs.length === 0) {
    return null;
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 md:hidden">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-muted via-muted/85 to-transparent"
      />
      <div className="relative mx-auto flex max-w-md items-center gap-2.5 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <nav
          aria-label="Navegação rápida"
          className="pointer-events-auto flex flex-1 items-center justify-around rounded-full border border-border/80 bg-card/95 p-1.5 shadow-[0_10px_30px_-8px_rgba(15,23,42,0.18)] backdrop-blur-lg"
        >
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  clsx(
                    "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-2 py-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                    isActive
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={isActive ? 2.4 : 2} aria-hidden="true" />
                    <span className="max-w-full truncate text-micro font-semibold leading-tight">
                      {tab.label}
                    </span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {quickActions.length > 0 && (
          <Popover open={quickOpen} onOpenChange={setQuickOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={quickOpen ? "Fechar atalhos de criação" : "Criar novo registro"}
                aria-expanded={quickOpen}
                className="pointer-events-auto flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full border border-border/80 bg-card/95 text-foreground shadow-[0_10px_30px_-8px_rgba(15,23,42,0.2)] backdrop-blur-lg transition-transform active:scale-95 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                {quickOpen ? <X className="h-5 w-5" /> : <Plus className="h-5 w-5" strokeWidth={2.25} />}
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              align="end"
              sideOffset={12}
              className="w-60 rounded-2xl border-border p-1.5 shadow-xl"
            >
              <div className="px-2.5 py-1.5 text-micro font-semibold uppercase tracking-wide text-muted-foreground">
                Ação rápida
              </div>
              <div className="space-y-0.5">
                {quickActions.map((action) => {
                  const Icon = action.icon;
                  return (
                    <button
                      key={action.label}
                      type="button"
                      onClick={() => {
                        setQuickOpen(false);
                        navigate(action.to);
                      }}
                      className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-foreground">{action.label}</span>
                        <span className="block truncate text-caption text-muted-foreground">{action.description}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>
    </div>
  );
}
