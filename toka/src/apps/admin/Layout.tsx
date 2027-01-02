import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import {
  Building2,
  Search,
  Menu,
  X,
  Users,
  Handshake,
  LogOut,
  PanelLeftClose,
  PanelLeft,
  Focus,
  Sparkles,
  UserCog,
  Plus,
  ChevronDown,
} from "lucide-react";
import { useState, useEffect, useCallback, useRef, lazy, Suspense } from "react";
import { clsx } from "clsx";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "../../shared/ui/tooltip";
import { Button } from "../../shared/ui/button";
import { SuiteeIntelligenceMark } from "../../shared/components/ai/SuiteeIntelligenceMark";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../../shared/ui/dialog";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "../../shared/ui/command";
import { CompanySwitcherMenu, resolvePostSwitchRoute } from "../../shared/components/CompanySwitcherMenu";
import { readSidebarExpandedPreference, writeSidebarExpandedPreference } from "../../shared/lib/sidebarPreference";
import { UserAvatar } from "../../shared/components/UserAvatar";
import { useGlobalSearch } from "../../shared/hooks/useGlobalSearch";
import { NotificationBell } from "../../shared/components/NotificationBell";
import { SystemNotificationPermissionPrompt } from "../../shared/components/SystemNotificationPermissionPrompt";
import { TermsAcceptanceModal } from "../../shared/components/TermsAcceptanceModal";
import { AcceptLeadModal } from "../../shared/components/AcceptLeadModal";
import { useTheme } from "../../shared/context/ThemeContext";
import { useAuth } from "../../shared/context/AuthContext";
import { useFocusMode } from "../../shared/context/FocusModeContext";
import { useIsAtLeastMd, useIsDesktop } from "../../shared/hooks/useMediaQuery";
const AIChat = lazy(() => import("../../shared/components/ai/AIChat").then(module => ({ default: module.AIChat })));
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { getVisibleAdminNavGroups } from "../../shared/admin/nav";
import { useSubscriptionAccess } from "../../shared/context/SubscriptionAccessContext";
import { SidebarPlanIndicator, planIndicatorView } from "../../shared/components/subscription/SidebarPlanIndicator";
import { SubscriptionStatusBanner } from "../../shared/components/subscription/SubscriptionStatusBanner";
import { UpgradePromptDialog } from "../../shared/components/subscription/UpgradePromptDialog";
import { AdminMobileBottomNav, shouldHideAdminMobileNav } from "./AdminMobileBottomNav";

export function Layout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [openNavGroups, setOpenNavGroups] = useState<Record<string, boolean>>({});
  const sidebarRef = useRef<HTMLElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const aiTriggerRef = useRef<HTMLButtonElement | null>(null);
  const aiBubbleRef = useRef<HTMLButtonElement | null>(null);
  const lastAiOpenerRef = useRef<"topbar" | "bubble">("bubble");
  const isDesktop = useIsDesktop();
  const isAtLeastMd = useIsAtLeastMd();
  const isDedicatedAiRoute = location.pathname.startsWith("/inteligencia");
  const isMessagesRoute =
    location.pathname === "/mensagens" || location.pathname.startsWith("/mensagens/");
  const isFinanceRoute =
    location.pathname === "/financeiro" ||
    location.pathname.startsWith("/financeiro/") ||
    location.pathname === "/inadimplencia" ||
    location.pathname === "/fiscal";
  const showMobileBottomNav = !shouldHideAdminMobileNav(location.pathname);
  const mobileNavOpen = !isDesktop && sidebarOpen;
  const [isAIPanelOpen, setIsAIPanelOpen] = useState(false);
  const [hasOpenedAI, setHasOpenedAI] = useState(false);
  useEffect(() => { if (isAIPanelOpen) setHasOpenedAI(true); }, [isAIPanelOpen]);
  const [isScanning, setIsScanning] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const { theme } = useTheme();
  const { user, companies, logout, selectCompany } = useAuth();
  const { focusMode, toggleFocusMode } = useFocusMode();
  const dockAiInNavbar = focusMode || isMessagesRoute || isFinanceRoute;
  const { can } = usePermissionsContext();
  const canManageCompanies = can("company:read_members");
  const manageCompaniesLabel = canManageCompanies ? "Gerenciar empresas" : "Ver todas as empresas";

  const handleSelectCompany = useCallback(
    async (companyId: string) => {
      if (typeof selectCompany !== "function") return;
      setSidebarOpen(false);
      const targetRoute = resolvePostSwitchRoute(location.pathname, location.search);
      if (targetRoute) {
        navigate(targetRoute, { replace: true });
      }
      await selectCompany(companyId);
    },
    [location.pathname, location.search, navigate, selectCompany],
  );

  const handleOpenCompanyManagement = useCallback(() => {
    setSidebarOpen(false);
    navigate(canManageCompanies ? "/empresas" : "/company-selection");
  }, [canManageCompanies, navigate]);
  const { access, hasFeature } = useSubscriptionAccess();
  // P1/A8: capacidade nomeada do assistente (o servidor exige `ai:use`).
  const canUseAI = can("ai:use");
  const canUseAIPlan = hasFeature("intelligence");
  const showAiBubble = canUseAI && !isDedicatedAiRoute && !dockAiInNavbar;

  const sidebarPrefUserId = user?.id;
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    const stored = readSidebarExpandedPreference(sidebarPrefUserId);
    return stored !== null ? stored : theme.sidebarStyle === "default";
  });

  const search = useGlobalSearch(searchQuery);

  useEffect(() => {
    const stored = readSidebarExpandedPreference(sidebarPrefUserId);
    setIsExpanded(stored !== null ? stored : theme.sidebarStyle === "default");
  }, [theme.sidebarStyle, sidebarPrefUserId]);

  const handleCloseAI = useCallback(() => {
    setIsAIPanelOpen(false);
    window.requestAnimationFrame(() => {
      const isFocusableLauncher = (el: HTMLButtonElement | null): el is HTMLButtonElement => {
        if (!el?.isConnected || el.disabled) return false;
        const style = window.getComputedStyle(el);
        return style.display !== "none" && style.visibility !== "hidden";
      };
      const preferred = lastAiOpenerRef.current === "topbar" ? aiTriggerRef.current : aiBubbleRef.current;
      const fallback = lastAiOpenerRef.current === "topbar" ? aiBubbleRef.current : aiTriggerRef.current;
      if (isFocusableLauncher(preferred)) {
        preferred.focus();
      } else if (isFocusableLauncher(fallback)) {
        fallback.focus();
      }
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (key === "j") {
        if (!canUseAI || isDedicatedAiRoute) return;
        e.preventDefault();
        if (!canUseAIPlan) {
          navigate("/assinatura");
          return;
        }
        lastAiOpenerRef.current = dockAiInNavbar ? "topbar" : "bubble";
        if (isAIPanelOpen) {
          handleCloseAI();
        } else {
          setIsAIPanelOpen(true);
        }
        return;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canUseAI, canUseAIPlan, dockAiInNavbar, handleCloseAI, isAIPanelOpen, isDedicatedAiRoute, navigate]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const opener = menuButtonRef.current;
    sidebarRef.current?.querySelector<HTMLElement>("[data-sidebar-close]")?.focus();
    return () => {
      if (opener?.isConnected && opener.offsetParent !== null) opener.focus();
    };
  }, [mobileNavOpen]);

  useEffect(() => {
    // Ao voltar para desktop a sidebar vira permanente; não faz sentido manter
    // o estado "aberto" do drawer e reabri-lo se a janela encolher de novo.
    if (isDesktop) setSidebarOpen(false);
  }, [isDesktop]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const node = sidebarRef.current;
    if (!node) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setSidebarOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        node.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    node.addEventListener("keydown", onKeyDown);
    return () => node.removeEventListener("keydown", onKeyDown);
  }, [mobileNavOpen]);

  const handleSearchOpenChange = useCallback((open: boolean) => {
    setSearchOpen(open);
    if (!open) setSearchQuery("");
  }, []);

  const handleSearchSelect = useCallback(
    (route: string) => {
      setSearchOpen(false);
      setSearchQuery("");
      navigate(route);
    },
    [navigate],
  );

  const hasAnySearchResult =
    search.groups.leads.length +
    search.groups.properties.length +
    search.groups.brokers.length +
    search.groups.deals.length >
    0;

  const isMinimal = theme.sidebarStyle === "minimal";
  const aiTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (aiTimerRef.current != null) {
        window.clearTimeout(aiTimerRef.current);
      }
    };
  }, []);

  const handleAIToggle = (source: "topbar" | "bubble" = "topbar") => {
    if (!canUseAI) return;
    if (!canUseAIPlan) {
      navigate("/assinatura");
      return;
    }
    lastAiOpenerRef.current = source;
    if (!isAIPanelOpen && !isScanning) {
      if (aiTimerRef.current != null) window.clearTimeout(aiTimerRef.current);
      setIsScanning(true);
      aiTimerRef.current = window.setTimeout(() => {
        setIsScanning(false);
        setIsAIPanelOpen(true);
        aiTimerRef.current = null;
      }, 240);
    } else if (isAIPanelOpen) {
      handleCloseAI();
    }
  };

  const filteredNavGroups = getVisibleAdminNavGroups({ user, can, hasFeature });
  const canManageSubscription = can("module:admin") && can("settings:manage_general");
  // O indicador conta o estado do plano (teste com prazo, plano ativo, upgrade
  // disponível) em vez de repetir "Assine o Pro" para quem já está no Pro.
  const planIndicator = canManageSubscription ? planIndicatorView(access) : null;

  // `h-dvh` (dynamic viewport height) em vez de `h-screen` (100vh): no mobile o
  // 100vh é maior que a área visível enquanto a barra de endereço aparece, então
  // a página inteira rolava e empurrava o cabeçalho e o input do chat para fora
  // da tela. Com dvh o shell acompanha o viewport visível.
  return (
    <div className="flex h-dvh w-full overflow-clip bg-muted text-foreground">
      <a
        href="#admin-content"
        className="sr-only z-[60] rounded-lg bg-card px-4 py-2 font-semibold text-foreground shadow-lg focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Ir para o conteúdo
      </a>
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-foreground/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        ref={sidebarRef}
        id="admin-sidebar"
        aria-label="Menu de navegação"
        aria-hidden={!isDesktop && !sidebarOpen ? true : undefined}
        inert={!isDesktop && !sidebarOpen ? true : undefined}
        role={mobileNavOpen ? "dialog" : undefined}
        aria-modal={mobileNavOpen ? true : undefined}
        className={clsx(
          "fixed inset-y-0 left-0 z-50 border-r transform transition-all duration-300 ease-in-out flex flex-col bg-card border-border",
          sidebarOpen ? "translate-x-0 w-64" : "-translate-x-full w-64",
          "lg:relative lg:translate-x-0",
          isExpanded ? "lg:w-64" : isMinimal ? "lg:w-16" : "lg:w-20",
        )}
      >
        <div
          className={clsx(
            "flex items-center h-16 border-b border-border transition-all duration-300",
            isExpanded ? "px-6 justify-between" : "px-6 justify-between lg:px-0 lg:justify-center",
          )}
        >
          <div
            aria-hidden={isDesktop && !isExpanded ? true : undefined}
            inert={isDesktop && !isExpanded ? true : undefined}
            className={clsx(
              "flex items-center overflow-hidden transition-all duration-300 whitespace-nowrap",
              isExpanded
                ? "min-w-0 flex-1 mr-2 opacity-100"
                : "min-w-0 flex-1 mr-2 lg:mr-0 lg:flex-none lg:w-0 lg:opacity-0",
            )}
          >
            <CompanySwitcherMenu
              companies={companies}
              currentCompanyId={user?.current_company_id}
              currentLogoUrl={theme.logoUrl || null}
              onSelectCompany={handleSelectCompany}
              onNavigateManage={handleOpenCompanyManagement}
              manageLabel={manageCompaniesLabel}
              variant="logo"
              side="bottom"
              align="start"
            />
          </div>

          <Button
            variant="ghost"
            size="icon"
            data-sidebar-close
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden size-9 shrink-0 text-muted-foreground hover:text-foreground"
            aria-label="Fechar menu"
            title="Fechar menu"
          >
            <X className="w-5 h-5" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              const next = !isExpanded;
              setIsExpanded(next);
              writeSidebarExpandedPreference(next, sidebarPrefUserId);
            }}
            className="group hidden lg:flex size-9 shrink-0 text-muted-foreground hover:text-primary hover:bg-primary/10"
            title={isExpanded ? "Recolher menu" : "Expandir menu"}
          >
            {isExpanded ? (
              <PanelLeftClose className="w-5 h-5 sidebar-icon" data-icon-motion="nudge-left" />
            ) : (
              <PanelLeft className="w-5 h-5 sidebar-icon" data-icon-motion="nudge-right" />
            )}
          </Button>
        </div>

        <nav className={clsx("flex-1 py-6 space-y-6 overflow-y-auto overflow-x-hidden scrollbar-none", isMinimal ? "px-2" : "px-3")}>
          {planIndicator && (
            <SidebarPlanIndicator
              view={planIndicator}
              expanded={isExpanded}
              onNavigate={() => setSidebarOpen(false)}
            />
          )}
          {filteredNavGroups.map((group, index) => {
            const groupId = group.id ?? `nav-group-${index}`;
            const isActiveGroup = group.items.some((item) =>
              location.pathname === item.to || location.pathname.startsWith(`${item.to}/`),
            );
            const storedOpen = group.id ? openNavGroups[group.id] : undefined;
            const groupOpen = !group.collapsible || !isExpanded || (storedOpen ?? isActiveGroup);
            return (
              <div key={groupId} className="flex flex-col space-y-1">
                {group.title && !group.collapsible && (
                  <div
                    className={clsx(
                      "px-3 text-xs font-semibold mb-1 transition-all duration-300 text-muted-foreground",
                      isExpanded ? "opacity-100" : "lg:opacity-0 lg:h-0 lg:overflow-hidden",
                    )}
                  >
                    {group.title}
                  </div>
                )}
                {group.title && group.collapsible && isExpanded && (
                  <button
                    type="button"
                    onClick={() => setOpenNavGroups((current) => ({ ...current, [groupId]: !groupOpen }))}
                    aria-expanded={groupOpen}
                    aria-controls={`${groupId}-items`}
                    aria-label={`${groupOpen ? "Recolher" : "Expandir"} ${group.title} (${group.items.length} itens)`}
                    title={`${groupOpen ? "Recolher" : "Expandir"} ${group.title}`}
                    className={clsx(
                      "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      isActiveGroup && !groupOpen
                        ? "bg-primary/10 text-primary"
                        : isActiveGroup
                          ? "text-foreground hover:bg-muted"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {group.icon && (
                      <group.icon
                        className="w-5 h-5 shrink-0 sidebar-icon"
                        data-icon-motion={group.iconMotion ?? "lift"}
                        aria-hidden="true"
                      />
                    )}
                    <span className="flex-1 truncate whitespace-nowrap">{group.title}</span>
                    <ChevronDown
                      className={clsx(
                        "w-4 h-4 shrink-0 text-muted-foreground transition-transform duration-200",
                        !groupOpen && "-rotate-90",
                        isActiveGroup && !groupOpen && "text-primary",
                      )}
                      aria-hidden="true"
                    />
                  </button>
                )}
                {groupOpen && (
                  <div
                    id={`${groupId}-items`}
                    className={clsx(
                      "flex flex-col",
                      group.collapsible && isExpanded ? "ml-5 border-l border-border pl-3 space-y-0.5" : "space-y-1",
                    )}
                  >
                    {group.items.map((item) => {
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          end={item.to === "/financeiro"}
                          onClick={() => setSidebarOpen(false)}
                          className={({ isActive }) =>
                            clsx(
                              "flex items-center rounded-lg text-sm font-medium transition-colors relative group",
                              isExpanded
                                ? "px-3 py-2.5 gap-3"
                                : isMinimal
                                  ? "lg:justify-center lg:px-0 lg:py-3 px-3 py-2.5 gap-3"
                                  : "lg:justify-center lg:px-0 lg:py-3 px-3 py-2.5 gap-3",
                              isActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                            )
                          }
                          title={!isExpanded ? item.label : undefined}
                        >
                          <item.icon
                            className="w-5 h-5 shrink-0 sidebar-icon"
                            data-icon-motion={item.iconMotion ?? "lift"}
                            aria-hidden="true"
                          />
                          <span
                            className={clsx(
                              "transition-all duration-300 whitespace-nowrap",
                              isExpanded ? "opacity-100 w-auto" : "lg:w-0 lg:opacity-0 opacity-100 w-auto",
                            )}
                          >
                            {item.label}
                          </span>
                        </NavLink>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="p-4 border-t border-border overflow-hidden">
          <div
            className={clsx(
              "flex items-center transition-all duration-300",
              isExpanded ? "gap-3" : "lg:flex-col lg:gap-3 lg:justify-center gap-3",
            )}
          >
            <UserAvatar
              name={user?.fullname || user?.firstname || "Usuário"}
              avatarUrl={user?.avatar_url || null}
              className={clsx(
                "bg-primary-100 text-primary-700 font-bold shrink-0 transition-all duration-300 overflow-hidden",
                isExpanded ? "w-10 h-10 text-sm" : "lg:w-8 lg:h-8 w-10 h-10 text-xs",
              )}
              fallbackClassName="bg-primary-100 text-primary-700 font-bold"
            />
            <div
              className={clsx(
                "flex-1 min-w-0 transition-all duration-300",
                isExpanded ? "opacity-100 w-auto block" : "lg:hidden opacity-100 w-auto block",
              )}
            >
              <p className="text-sm font-medium truncate text-foreground">{user?.fullname || user?.firstname || "Usuário"}</p>
              <p className="text-xs truncate text-muted-foreground">{user?.email || "usuario@suitee.com"}</p>
            </div>
            <CompanySwitcherMenu
              companies={companies}
              currentCompanyId={user?.current_company_id}
              currentLogoUrl={theme.logoUrl || null}
              onSelectCompany={handleSelectCompany}
              onNavigateManage={handleOpenCompanyManagement}
              manageLabel={manageCompaniesLabel}
              variant="icon"
              side={isExpanded ? "top" : "right"}
              align="end"
              triggerClassName={clsx(!isExpanded && "lg:w-full")}
            />
            <Button
              variant="ghost"
              size="icon"
              onClick={() => logout()}
              className={clsx(
                "group size-9 shrink-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10",
                !isExpanded && "lg:w-full",
              )}
              title="Sair"
            >
              <LogOut className="w-4 h-4 sidebar-icon" data-icon-motion="exit" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </aside>

      <div
        className="flex-1 flex flex-col min-w-0 overflow-clip relative"
        inert={mobileNavOpen ? true : undefined}
        aria-hidden={mobileNavOpen ? true : undefined}
      >
        <header className="flex items-center justify-between h-16 px-4 sm:px-6 lg:px-8 border-b border-border bg-card z-40 shrink-0">
          <div className="flex items-center gap-2 sm:gap-4 flex-1 min-w-0">
            <Button
              ref={menuButtonRef}
              variant="ghost"
              size="icon"
              className="group lg:hidden -ml-2 size-9 text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
              onClick={() => setSidebarOpen(true)}
              aria-label="Abrir menu de navegação"
              aria-expanded={sidebarOpen}
              aria-controls="admin-sidebar"
            >
              <Menu className="w-5 h-5 sidebar-icon" data-icon-motion="nudge-right" />
            </Button>

            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Buscar"
                    className="group sm:hidden size-9 text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                    onClick={() => setSearchOpen(true)}
                  >
                    <Search className="w-5 h-5 sidebar-icon" data-icon-motion="tilt" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={8}>
                  Buscar (⌘K)
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="group hidden sm:flex items-center max-w-md w-full relative text-left"
              aria-label="Abrir busca geral"
            >
              <Search
                className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors absolute left-3 pointer-events-none sidebar-icon"
                data-icon-motion="tilt"
              />
              <span className="w-full pl-10 pr-16 py-2 border border-transparent rounded-lg text-sm bg-muted text-muted-foreground group-hover:bg-muted/85 group-hover:border-primary/20 group-hover:text-foreground transition-all truncate">
                Buscar leads, imóveis, corretores, negócios...
              </span>
              <kbd className="pointer-events-none absolute right-3 hidden sm:inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-caption font-mono font-medium text-muted-foreground transition-colors group-hover:border-primary/25 group-hover:text-foreground">
                ⌘K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2 sm:gap-4">
            {canUseAI && dockAiInNavbar && !isDedicatedAiRoute && (
              <TooltipProvider delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      ref={aiTriggerRef}
                      type="button"
                      data-testid="suitee-ai-navbar-trigger"
                      aria-label={canUseAIPlan ? "Assistente de inteligência artificial" : "Conheça o plano Pro para usar a inteligência artificial"}
                      aria-expanded={isAIPanelOpen}
                      aria-controls={isAIPanelOpen ? "suitee-ai-panel" : undefined}
                      onClick={() => handleAIToggle("topbar")}
                      disabled={isScanning}
                      className={clsx(
                        // Botão transparente na barra: mantém o clique livre sem moldura circular sobre o FluidGlass.
                        "ai-blob-shape relative p-1.5 bg-transparent border-0 shadow-none transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] flex items-center justify-center group",
                        isAIPanelOpen || isScanning ? "text-primary" : "text-muted-foreground hover:text-primary",
                      )}
                    >
                      <SuiteeIntelligenceMark
                        size="sm"
                        tone="prominent"
                        fluid
                        locked={!canUseAIPlan}
                        live={isAIPanelOpen || isScanning}
                        pulse={isScanning ? "always" : "hover"}
                        overlay
                        shimmer
                      />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" sideOffset={8}>
                    {!canUseAIPlan ? "Suitee IA — conheça o plano Pro" : isScanning ? "Analisando tela..." : "Suitee IA (⌘J)"}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}

            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={toggleFocusMode}
                    // O tooltip não é nome acessível: sem aria-label, leitor de
                    // tela anuncia só "botão" e o ícone não diz o que faz.
                    aria-label={focusMode ? "Desativar Modo Foco" : "Ativar Modo Foco"}
                    aria-pressed={focusMode}
                    className={clsx(
                      "group relative size-9 rounded-full transition-colors duration-200",
                      focusMode
                        ? "bg-primary/15 text-primary hover:bg-primary/20"
                        : "text-muted-foreground hover:text-primary hover:bg-primary/10",
                    )}
                  >
                    <Focus
                      className={clsx(
                        "w-5 h-5 sidebar-icon",
                        !focusMode && "opacity-55 group-hover:opacity-100",
                      )}
                      data-icon-motion="focus"
                    />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={8}>
                  {focusMode ? "Desativar Modo Foco" : "Ativar Modo Foco"}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <NotificationBell userId={user?.id} />
            <SystemNotificationPermissionPrompt />
            {!location.pathname.startsWith("/leads") && (
              <Button onClick={() => navigate("/leads")} className="group hidden sm:flex" variant="default">
                <Plus className="w-4 h-4 sidebar-icon" data-icon-motion="plus-turn" />
                Novo Lead
              </Button>
            )}
          </div>
        </header>

        <Dialog open={searchOpen} onOpenChange={handleSearchOpenChange}>
          {/* overlayClassName garante backdrop semi-opaco mesmo se o tema sobrescrever o padrão */}
          <DialogContent className="overflow-hidden p-0 sm:max-w-lg" overlayClassName="bg-black/50" data-testid="global-search-dialog">
            <DialogHeader className="sr-only">
              <DialogTitle>Busca geral</DialogTitle>
              <DialogDescription>Busque por leads, imóveis, corretores e negócios</DialogDescription>
            </DialogHeader>
            <Command
              shouldFilter={false}
              className="[&_[cmdk-group-heading]]:text-muted-foreground **:data-[slot=command-input-wrapper]:h-12 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group]]:px-2 [&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-3 [&_[cmdk-item]_svg]:h-5 [&_[cmdk-item]_svg]:w-5"
            >
              <CommandInput
                placeholder="Buscar leads, imóveis, corretores, negócios..."
                value={searchQuery}
                onValueChange={setSearchQuery}
              />
              <CommandList className="max-h-[60vh] sm:max-h-[420px]">
                {!search.enabled && <CommandEmpty>Digite ao menos 2 caracteres para buscar.</CommandEmpty>}
                {search.enabled && search.isFetching && !hasAnySearchResult && (
                  <div className="py-6 text-center text-sm text-muted-foreground">Buscando…</div>
                )}
                {search.isEmpty && <CommandEmpty>Nenhum resultado para "{search.debouncedTerm}".</CommandEmpty>}

                {search.groups.leads.length > 0 && (
                  <CommandGroup heading="Leads">
                    {search.groups.leads.map((r) => (
                      <CommandItem key={`lead-${r.id}`} value={`lead-${r.id}`} onSelect={() => handleSearchSelect(r.route)}>
                        <Users className="size-4 text-muted-foreground" />
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate">{r.title}</span>
                          {r.subtitle && <span className="truncate text-xs text-muted-foreground">{r.subtitle}</span>}
                        </div>
                        {r.badge && <CommandShortcut>{r.badge}</CommandShortcut>}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}

                {search.groups.properties.length > 0 && (
                  <CommandGroup heading="Imóveis">
                    {search.groups.properties.map((r) => (
                      <CommandItem
                        key={`property-${r.id}`}
                        value={`property-${r.id}`}
                        onSelect={() => handleSearchSelect(r.route)}
                      >
                        <Building2 className="size-4 text-muted-foreground" />
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate">{r.title}</span>
                          {r.subtitle && <span className="truncate text-xs text-muted-foreground">{r.subtitle}</span>}
                        </div>
                        {r.badge && <CommandShortcut>{r.badge}</CommandShortcut>}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}

                {search.groups.brokers.length > 0 && (
                  <CommandGroup heading="Corretores">
                    {search.groups.brokers.map((r) => (
                      <CommandItem
                        key={`broker-${r.id}`}
                        value={`broker-${r.id}`}
                        onSelect={() => handleSearchSelect(r.route)}
                      >
                        <UserCog className="size-4 text-muted-foreground" />
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate">{r.title}</span>
                          {r.subtitle && <span className="truncate text-xs text-muted-foreground">{r.subtitle}</span>}
                        </div>
                        {r.badge && <CommandShortcut>{r.badge}</CommandShortcut>}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}

                {search.groups.deals.length > 0 && (
                  <CommandGroup heading="Negócios">
                    {search.groups.deals.map((r) => (
                      <CommandItem key={`deal-${r.id}`} value={`deal-${r.id}`} onSelect={() => handleSearchSelect(r.route)}>
                        <Handshake className="size-4 text-muted-foreground" />
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate">{r.title}</span>
                          {r.subtitle && <span className="truncate text-xs text-muted-foreground">{r.subtitle}</span>}
                        </div>
                        {r.badge && <CommandShortcut>{r.badge}</CommandShortcut>}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
              </CommandList>
            </Command>
          </DialogContent>
        </Dialog>

        <div className="flex-1 min-w-0 flex overflow-hidden relative">
          <main
            id="admin-content"
            tabIndex={-1}
            inert={isAIPanelOpen && canUseAI && !isAtLeastMd}
            className={clsx(
              "flex-1 min-w-0 overflow-auto relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60",
              showMobileBottomNav ? "pb-[calc(10rem+env(safe-area-inset-bottom))] md:pb-24" : "md:pb-24",
            )}
          >
            <SubscriptionStatusBanner />
            <UpgradePromptDialog />
            <AcceptLeadModal userId={user?.id} isAuthenticated />
            <TermsAcceptanceModal policyPath="/privacy" termsPath="/terms" onLogout={logout} />
            <Outlet />

            <div
              className={clsx(
                "absolute inset-0 z-50 pointer-events-none overflow-hidden transition-opacity duration-1000 ease-in-out",
                isScanning ? "opacity-100" : "opacity-0",
              )}
            >
              <div className="absolute inset-0 bg-background/5 dark:bg-background/2 backdrop-blur-[2px]" />

              <div
                className="absolute inset-0 shadow-[inset_0_0_100px_hsl(var(--primary)_/_0.2)] dark:shadow-[inset_0_0_120px_hsl(var(--primary)_/_0.15)] animate-pulse"
                style={{ animationDuration: "3s" }}
              />

              <div className="absolute inset-0 opacity-65 dark:opacity-50 mix-blend-screen dark:mix-blend-lighten">
                <div className="absolute -top-[20%] -right-[10%] w-[60%] h-[60%] bg-gradient-to-b from-primary/50 via-status-info/25 to-accent/35 rounded-full blur-[110px] animate-aurora-1" />
                <div className="absolute -top-[10%] -left-[10%] w-[50%] h-[50%] bg-gradient-to-br from-status-info/30 via-primary/45 to-accent/25 rounded-full blur-[130px] animate-aurora-2" />
                <div className="absolute -bottom-[20%] -left-[10%] w-[60%] h-[60%] bg-gradient-to-tr from-primary/45 via-accent/35 to-status-info/30 rounded-full blur-[110px] animate-aurora-3" />
                <div className="absolute -bottom-[10%] -right-[10%] w-[50%] h-[50%] bg-gradient-to-tl from-accent/40 via-status-info/25 to-primary/35 rounded-full blur-[130px] animate-aurora-4" />
              </div>

              <div className="absolute inset-2 rounded-[2rem] border border-primary/15 dark:border-primary/10 shadow-[inset_0_0_52px_color-mix(in_oklch,hsl(var(--primary))_14%,hsl(var(--status-info))_8%)]" />

              <div
                className={clsx(
                  "absolute top-10 left-1/2 -translate-x-1/2 transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]",
                  isScanning ? "opacity-100 translate-y-0 scale-100 blur-none" : "opacity-0 -translate-y-4 scale-95 blur-sm",
                )}
              >
                <div className="flex items-center gap-3.5 px-6 py-3 bg-card/85 backdrop-blur-2xl border border-primary/20 rounded-full shadow-[0_18px_44px_-12px_color-mix(in_oklch,hsl(var(--primary))_32%,hsl(var(--status-info))_24%)]">
                  <div className="relative flex items-center justify-center">
                    <Sparkles className="w-4 h-4 text-primary relative z-10" />
                    <div className="absolute inset-[-5px] rounded-full border border-primary/35 animate-ai-pulse" />
                    <div className="ai-orb-aura absolute inset-[-2px] blur-md rounded-full animate-ai-core" />
                  </div>
                  <span className="ai-text-gradient text-sm font-medium tracking-tight bg-clip-text text-transparent animate-ai-gradient">
                    Analisando o contexto da tela...
                  </span>
                </div>
              </div>
            </div>
          </main>

          {showAiBubble && (
            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    ref={aiBubbleRef}
                    type="button"
                    data-testid="suitee-ai-bubble"
                    aria-label={canUseAIPlan ? "Abrir assistente Suitee IA" : "Conheça o plano Pro para usar a inteligência artificial"}
                    aria-expanded={isAIPanelOpen}
                    aria-controls={isAIPanelOpen ? "suitee-ai-panel" : undefined}
                    aria-hidden={isAIPanelOpen || undefined}
                    tabIndex={isAIPanelOpen ? -1 : undefined}
                    onClick={() => handleAIToggle("bubble")}
                    disabled={isScanning}
                    className={clsx(
                      "ai-blob-shape fixed right-4 sm:right-6 z-40 group flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center overflow-visible bg-transparent border-0 shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                      showMobileBottomNav
                        ? "bottom-[calc(6.25rem+env(safe-area-inset-bottom))] md:bottom-6"
                        : "bottom-5 md:bottom-6",
                      "transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
                      isAIPanelOpen
                        ? "pointer-events-none scale-75 opacity-0"
                        : "hover:-translate-y-1 hover:scale-[1.06] active:scale-95",
                    )}
                  >
                    <SuiteeIntelligenceMark
                      size="bubble"
                      tone="prominent"
                      fluid
                      locked={!canUseAIPlan}
                      live={isScanning || isAIPanelOpen}
                      pulse={isScanning ? "always" : "hover"}
                      overlay
                      shimmer
                    />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="left" sideOffset={10}>
                  {!canUseAIPlan ? "Suitee IA — conheça o plano Pro" : "Suitee IA (⌘J)"}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}

          {/* P1/A8: o servidor exige `ai:use` nas rotas do assistente; o painel
              só aparece para quem tem a permissão (antes aparecia para todos e o
              botão viraria 403 depois de uma revogação por tenant). */}
          {canUseAI && !isDedicatedAiRoute && (isAIPanelOpen || hasOpenedAI) && (
            <Suspense fallback={<p role="status" className="sr-only">Carregando assistente…</p>}>
              <AIChat isOpen={isAIPanelOpen} onClose={handleCloseAI} />
            </Suspense>
          )}
          <AdminMobileBottomNav can={can} />
        </div>
      </div>
    </div>
  );
}
