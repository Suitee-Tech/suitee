import { lazy, Suspense, type ComponentType } from "react";
import type { RouteObject } from "react-router";
import {
  AlertCircle,
  Building2,
  CalendarDays,
  Crown,
  FileBarChart,
  FileCheck,
  FileSignature,
  FileText,
  Handshake,
  History,
  Inbox,
  Key,
  LayoutDashboard,
  MessageSquare,
  Receipt,
  Settings,
  Shuffle,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";
import { Layout } from "../../app/components/Layout";
import { RequirePermission } from "../../app/components/RequirePermission";
import { RouteErrorFallback } from "../../app/components/RouteErrorFallback";
import { RouteLoading } from "../../app/components/RouteLoading";
import { EsteiraRouteProviders } from "./EsteiraRouteProviders";

type UserLike = { permission?: string; functional_role?: string } | null | undefined;
const routeError = <RouteErrorFallback />;

export type AdminNavItem = {
  icon: ComponentType<any>;
  label: string;
  to: string;
  permission?: string;
};

export type AdminNavGroup = {
  title: string;
  permission?: string;
  items: AdminNavItem[];
};

const withSuspense = <P extends object>(Component: ComponentType<P>) => {
  return function SuspenseWrapper(props: P) {
    return (
      <Suspense fallback={<RouteLoading />}>
        <Component {...props} />
      </Suspense>
    );
  };
};

const DashboardPage = withSuspense(lazy(() => import("../../app/pages/Dashboard").then((m) => ({ default: m.Dashboard }))));
const LeadsPage = withSuspense(lazy(() => import("../../app/pages/Leads").then((m) => ({ default: m.Leads }))));
const LeadDetailsPage = withSuspense(lazy(() => import("../../app/pages/LeadDetails").then((m) => ({ default: m.LeadDetails }))));
const LeadRoulettePage = withSuspense(lazy(() => import("../../app/pages/LeadRoulette").then((m) => ({ default: m.LeadRoulette }))));
const PropertiesPage = withSuspense(lazy(() => import("../../app/pages/Properties").then((m) => ({ default: m.Properties }))));
const PropertyDetailsPage = withSuspense(lazy(() => import("../../app/pages/PropertyDetails").then((m) => ({ default: m.PropertyDetails }))));
const ContractsPage = withSuspense(lazy(() => import("../../app/pages/Contracts").then((m) => ({ default: m.Contracts }))));
const ContractDetailsPage = withSuspense(lazy(() => import("../../app/pages/ContractDetails").then((m) => ({ default: m.ContractDetails }))));
const ContractTemplatesPage = withSuspense(lazy(() => import("../../app/pages/ContractTemplates").then((m) => ({ default: m.ContractTemplates }))));
const DocumentsPage = withSuspense(lazy(() => import("../../app/pages/Documents").then((m) => ({ default: m.Documents }))));
const EsteiraPage = withSuspense(lazy(() => import("../../features/esteira/pages/Esteira").then((m) => ({ default: m.Esteira }))));
const EsteiraDealDetailPage = withSuspense(lazy(() => import("../../features/esteira/pages/EsteiraDealDetail").then((m) => ({ default: m.EsteiraDealDetail }))));
const FinancePage = withSuspense(lazy(() => import("../../app/pages/Finance").then((m) => ({ default: m.Finance }))));
const LancamentosInboxPage = withSuspense(lazy(() => import("../../app/pages/LancamentosInbox").then((m) => ({ default: m.LancamentosInbox }))));
const FinanceDashboardPage = withSuspense(lazy(() => import("../../app/pages/FinanceDashboard")));
const FiscalReportsPage = withSuspense(lazy(() => import("../../app/pages/FiscalReports").then((m) => ({ default: m.FiscalReports }))));
const InadimplenciaPage = withSuspense(lazy(() => import("../../app/pages/Inadimplencia").then((m) => ({ default: m.Inadimplencia }))));
const ReportsPage = withSuspense(lazy(() => import("../../app/pages/Reports").then((m) => ({ default: m.Reports }))));
const RentalsPage = withSuspense(lazy(() => import("../../app/pages/Rentals").then((m) => ({ default: m.Rentals }))));
const RentalDetailsPage = withSuspense(lazy(() => import("../../app/pages/RentalDetails").then((m) => ({ default: m.RentalDetails }))));
const MaintenancePage = withSuspense(lazy(() => import("../../app/pages/Maintenance").then((m) => ({ default: m.Maintenance }))));
const ChamadosPage = withSuspense(lazy(() => import("../../app/pages/Chamados")));
const PartnersPage = withSuspense(lazy(() => import("../../app/pages/Partners").then((m) => ({ default: m.Partners }))));
const MessagesPage = withSuspense(lazy(() => import("../../app/pages/Messages").then((m) => ({ default: m.Messages }))));
const CalendarPage = withSuspense(lazy(() => import("../../app/pages/Calendar").then((m) => ({ default: m.Calendar }))));
const SubscriptionPage = withSuspense(lazy(() => import("../../app/pages/Subscription").then((m) => ({ default: m.Subscription }))));
const AuditTrailPage = withSuspense(lazy(() => import("../../app/pages/AuditTrail").then((m) => ({ default: m.AuditTrail }))));
const EmpresasPage = withSuspense(lazy(() => import("../../app/pages/Empresas").then((m) => ({ default: m.Empresas }))));
const SettingsPage = withSuspense(lazy(() => import("../../app/pages/Settings").then((m) => ({ default: m.Settings }))));
const NotificationsPage = withSuspense(lazy(() => import("../../app/pages/Notifications").then((m) => ({ default: m.Notifications }))));
const FinancialSettingsPage = withSuspense(lazy(() => import("../../app/pages/FinancialSettings")));
const PayoutsPage = withSuspense(lazy(() => import("../../app/pages/Payouts")));
const ReguaPage = withSuspense(lazy(() => import("../../app/pages/Regua")));
const AccessDeniedPage = withSuspense(lazy(() => import("../../app/pages/AccessDenied")));
const CaptacoesPage = withSuspense(lazy(() => import("../../app/pages/CaptacoesPage").then((m) => ({ default: m.CaptacoesPage }))));

export const adminNavGroups: AdminNavGroup[] = [
  {
    title: "",
    items: [{ icon: LayoutDashboard, label: "Painel", to: "/" }],
  },
  {
    title: "CRM & Relacionamento",
    permission: "module:crm",
    items: [
      { icon: Users, label: "Leads (CRM)", to: "/leads", permission: "leads:read" },
      { icon: Shuffle, label: "Roleta de Leads", to: "/roleta", permission: "leads:configure_roulette" },
      { icon: MessageSquare, label: "Mensagens", to: "/mensagens" },
      { icon: CalendarDays, label: "Agenda", to: "/agenda" },
    ],
  },
  {
    title: "Portfólio & Negócios",
    permission: "module:portfolio",
    items: [
      { icon: Building2, label: "Imóveis", to: "/imoveis", permission: "properties:read" },
      { icon: FileCheck, label: "Esteira Digital", to: "/esteira", permission: "deals:read" },
      { icon: FileSignature, label: "Contratos", to: "/contratos", permission: "contracts:read" },
      { icon: FileText, label: "Modelos de Contrato", to: "/modelos-contrato", permission: "templates:read" },
      { icon: FileText, label: "Documentos", to: "/documentos", permission: "documents:read" },
    ],
  },
  {
    title: "Gestão de Locação",
    permission: "module:rentals",
    items: [
      { icon: Key, label: "Locação", to: "/locacao", permission: "rentals:read" },
      { icon: Wrench, label: "Manutenção", to: "/manutencao", permission: "rentals:inspect" },
      { icon: MessageSquare, label: "Chamados (Portal)", to: "/chamados", permission: "tickets:read" },
    ],
  },
  {
    title: "Financeiro",
    permission: "module:finance",
    items: [
      { icon: Inbox, label: "Lançamentos", to: "/financeiro/lancamentos", permission: "finance:read" },
      { icon: Wallet, label: "Financeiro", to: "/financeiro", permission: "finance:read" },
      { icon: Receipt, label: "Fiscal", to: "/fiscal", permission: "fiscal:read" },
      { icon: AlertCircle, label: "Recuperação", to: "/inadimplencia", permission: "charges:read" },
    ],
  },
  {
    title: "Inteligência & Expansão",
    permission: "module:intelligence",
    items: [
      { icon: FileBarChart, label: "Relatórios", to: "/relatorios", permission: "reports:read" },
      { icon: Handshake, label: "Parceiros & Franquias", to: "/parceiros" },
    ],
  },
  {
    title: "Administração",
    items: [
      { icon: Building2, label: "Empresas", to: "/empresas", permission: "company:read_members" },
      { icon: Crown, label: "Assinatura & Consumo", to: "/assinatura", permission: "module:admin" },
      { icon: History, label: "Audit Trail", to: "/audit-trail", permission: "system:view_audit_trail" },
      { icon: Settings, label: "Configurações", to: "/configuracoes" },
    ],
  },
];

export function getVisibleAdminNavGroups(params: {
  user: UserLike;
  can: (permission: string) => boolean;
}) {
  const { user, can } = params;

  const isAdmin =
    user?.permission === "owner" ||
    user?.permission === "admin" ||
    user?.functional_role === "admin";

  if (isAdmin) return adminNavGroups;

  return adminNavGroups
    .map((group) => {
      const hasModulePermission = group.permission ? can(group.permission) : true;
      if (!hasModulePermission) return { ...group, items: [] };
      return {
        ...group,
        items: group.items.filter((item) => (!item.permission ? true : can(item.permission))),
      };
    })
    .filter((g) => g.items.length > 0);
}

type AdminRouteDef = {
  index?: boolean;
  path?: string;
  Component: ComponentType<any>;
  permissions?: string[];
};

function withPermissions(node: React.ReactNode, permissions: string[]) {
  return permissions.reduceRight((acc, perm) => <RequirePermission permission={perm}>{acc}</RequirePermission>, node);
}

const LAYOUT_ROUTES: AdminRouteDef[] = [
  { index: true, Component: DashboardPage },
  { path: "leads", Component: LeadsPage, permissions: ["module:crm", "leads:read"] },
  { path: "leads/:id", Component: LeadDetailsPage, permissions: ["module:crm", "leads:read"] },
  { path: "roleta", Component: LeadRoulettePage, permissions: ["module:crm", "leads:configure_roulette"] },
  { path: "imoveis", Component: PropertiesPage, permissions: ["module:portfolio", "properties:read"] },
  { path: "captacoes", Component: CaptacoesPage, permissions: ["module:portfolio", "properties:capture"] },
  { path: "imoveis/:id", Component: PropertyDetailsPage, permissions: ["module:portfolio", "properties:read"] },
  { path: "contratos", Component: ContractsPage, permissions: ["module:portfolio", "contracts:read"] },
  { path: "contratos/:id", Component: ContractDetailsPage, permissions: ["module:portfolio", "contracts:read"] },
  { path: "modelos-contrato", Component: ContractTemplatesPage, permissions: ["module:portfolio", "templates:read"] },
  { path: "documentos", Component: DocumentsPage, permissions: ["module:portfolio", "documents:read"] },
  { path: "esteira", Component: EsteiraPage, permissions: ["module:portfolio", "deals:read"] },
  { path: "esteira/deals/:id", Component: EsteiraDealDetailPage, permissions: ["module:portfolio", "deals:read"] },
  { path: "financeiro", Component: FinancePage, permissions: ["module:finance", "finance:read"] },
  { path: "financeiro/lancamentos", Component: LancamentosInboxPage, permissions: ["module:finance", "finance:read"] },
  { path: "financeiro/dashboard", Component: FinanceDashboardPage, permissions: ["module:finance", "finance:read"] },
  { path: "financeiro/payouts", Component: PayoutsPage, permissions: ["module:finance", "finance:read"] },
  { path: "financeiro/regua", Component: ReguaPage, permissions: ["module:finance", "charges:write"] },
  { path: "configuracoes/financeiro", Component: FinancialSettingsPage, permissions: ["module:finance", "finance:write"] },
  { path: "inadimplencia", Component: InadimplenciaPage, permissions: ["module:finance", "charges:read"] },
  { path: "fiscal", Component: FiscalReportsPage, permissions: ["module:finance", "fiscal:read"] },
  { path: "relatorios", Component: ReportsPage, permissions: ["module:intelligence", "reports:read"] },
  { path: "parceiros", Component: PartnersPage, permissions: ["module:intelligence"] },
  { path: "mensagens", Component: MessagesPage, permissions: ["module:crm"] },
  { path: "agenda", Component: CalendarPage, permissions: ["module:crm"] },
  { path: "locacao", Component: RentalsPage, permissions: ["module:rentals", "rentals:read"] },
  { path: "locacao/:id", Component: RentalDetailsPage, permissions: ["module:rentals", "rentals:read"] },
  { path: "manutencao", Component: MaintenancePage, permissions: ["module:rentals", "rentals:inspect"] },
  { path: "chamados", Component: ChamadosPage, permissions: ["module:rentals", "tickets:read"] },
  { path: "assinatura", Component: SubscriptionPage, permissions: ["module:admin"] },
  { path: "audit-trail", Component: AuditTrailPage, permissions: ["system:view_audit_trail"] },
  { path: "empresas", Component: EmpresasPage, permissions: ["company:read_members"] },
  { path: "configuracoes", Component: SettingsPage },
  { path: "notificacoes", Component: NotificationsPage },
  { path: "access-denied", Component: AccessDeniedPage },
];

export function getAdminLayoutRoutes(): RouteObject[] {
  return LAYOUT_ROUTES.map((r) => {
    if (r.index) {
      return {
        index: true,
        errorElement: routeError,
        element: r.permissions ? withPermissions(<r.Component />, r.permissions) : <r.Component />,
      };
    }
    const isEsteiraRoute = r.path === "esteira" || r.path === "esteira/deals/:id";
    const element = isEsteiraRoute ? (
      <EsteiraRouteProviders>
        <r.Component />
      </EsteiraRouteProviders>
    ) : (
      <r.Component />
    );

    if (!r.permissions) return { path: r.path, Component: r.Component, errorElement: routeError };
    return { path: r.path, errorElement: routeError, element: withPermissions(element, r.permissions) };
  });
}

export function getAdminLayoutRouteObject(): RouteObject {
  return {
    path: "/",
    Component: Layout,
    errorElement: routeError,
    children: [
      ...getAdminLayoutRoutes(),
      { path: "*", Component: () => <div className="p-8 text-center text-muted-foreground">Pagina em construcao...</div> },
    ],
  };
}
