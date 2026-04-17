import { createBrowserRouter } from "react-router";
import { Layout } from "./components/Layout";
import { RouteErrorFallback } from "./components/RouteErrorFallback";
import { Dashboard } from "./pages/Dashboard";
import { Leads } from "./pages/Leads";
import { Properties } from "./pages/Properties";
import { Messages } from "./pages/Messages";
import { Calendar } from "./pages/Calendar";
import { LeadDetails } from "./pages/LeadDetails";
import { PropertyDetails } from "./pages/PropertyDetails";
import { Finance } from "./pages/Finance";
import { ContractDetails } from "./pages/ContractDetails";
import { Esteira } from "./pages/Esteira";
import { EsteiraDealDetail } from "./pages/EsteiraDealDetail";
import { Rentals } from "./pages/Rentals";
import { Partners } from "./pages/Partners";
import { Inadimplencia } from "./pages/Inadimplencia";
import { Maintenance } from "./pages/Maintenance";
import Chamados from "./pages/Chamados";
import { LeadRoulette } from "./pages/LeadRoulette";
import { Login } from "./pages/Login";
import { CompanySelection } from "./pages/CompanySelection";
import { Onboarding } from "./pages/Onboarding";
import { Settings } from "./pages/Settings";
import { AuditTrail } from "./pages/AuditTrail";
import { Subscription } from "./pages/Subscription";
import { Reports } from "./pages/Reports";
import { Empresas } from "./pages/Empresas";
import { Documents } from "./pages/Documents";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { PortalProtectedRoute } from "./components/PortalProtectedRoute";
import { PortalRoot } from "./components/portal/PortalRoot";
import { PortalLayout } from "./components/portal/PortalLayout";
import { ClientPortalLegacy } from "./pages/ClientPortalLegacy";
import { PortalLogin } from "./pages/PortalLogin";
import { PortalDashboard } from "./pages/PortalDashboard";
import { PortalDealDetail } from "./pages/PortalDealDetail";
import { PortalMenu } from "./pages/PortalMenu";
import { PortalBuscar } from "./pages/PortalBuscar";
import { PortalFinance } from "./pages/PortalFinance";
import { PortalMessages } from "./pages/PortalMessages";
import { PortalChamados } from "./pages/PortalChamados";
import { PortalProfile } from "./pages/PortalProfile";
import { PortalLeads } from "./pages/PortalLeads";
import { PortalNotifications } from "./pages/PortalNotifications";
import { PortalSupport } from "./pages/PortalSupport";
import { ContractTemplates } from "./pages/ContractTemplates";
import { FiscalReports } from "./pages/FiscalReports";
import { ForgotPassword } from "./pages/ForgotPassword";
import { ResetPassword } from "./pages/ResetPassword";
import { AcceptInvite } from "./pages/AcceptInvite";
import { Notifications } from "./pages/Notifications";
import AccessDenied from "./pages/AccessDenied";
import { RequirePermission } from "./components/RequirePermission";

const routeError = <RouteErrorFallback />;

export const router = createBrowserRouter([
 { path: "/login", Component: Login },
 { path: "/forgot-password", Component: ForgotPassword },
 { path: "/reset-password", Component: ResetPassword },
 { path: "/invite", Component: AcceptInvite },
 { path: "/company-selection", Component: CompanySelection },
  { path: "/onboarding", Component: Onboarding },
  { path: "/portal/:token", Component: ClientPortalLegacy },
  {
    // PortalRoot provides PortalAuthContext — isolated from admin AuthContext
    Component: PortalRoot,
    errorElement: routeError,
    children: [
      { path: "/portal/login", Component: PortalLogin },
      {
        element: <PortalProtectedRoute />,
        children: [
          {
            Component: PortalLayout,
            children: [
                { path: "/portal", Component: PortalDashboard },
                { path: "/portal/deals/:id", Component: PortalDealDetail },
                { path: "/portal/menu", Component: PortalMenu },
                { path: "/portal/finance", Component: PortalFinance },
                { path: "/portal/buscar", Component: PortalBuscar },
                { path: "/portal/mensagens", Component: PortalMessages },
                { path: "/portal/chamados", Component: PortalChamados },
                { path: "/portal/perfil", Component: PortalProfile },
                { path: "/portal/leads", Component: PortalLeads },
                { path: "/portal/notificacoes", Component: PortalNotifications },
                { path: "/portal/suporte", Component: PortalSupport },
              ],
          },
        ],
      },
    ],
  },
  {
    element: <ProtectedRoute />,
 errorElement: routeError,
 children: [
 {
 path: "/",
 Component: Layout,
 children: [
 { index: true, Component: Dashboard, errorElement: routeError },
 { path: "leads", element: <RequirePermission permission="leads:read"><Leads /></RequirePermission>, errorElement: routeError },
 { path: "leads/:id", element: <RequirePermission permission="leads:read"><LeadDetails /></RequirePermission>, errorElement: routeError },
 { path: "roleta", element: <RequirePermission permission="leads:configure_roulette"><LeadRoulette /></RequirePermission>, errorElement: routeError },
 { path: "imoveis", element: <RequirePermission permission="properties:read"><Properties /></RequirePermission>, errorElement: routeError },
 { path: "imoveis/:id", element: <RequirePermission permission="properties:read"><PropertyDetails /></RequirePermission>, errorElement: routeError },
 { path: "contratos/:id", element: <RequirePermission permission="contracts:read"><ContractDetails /></RequirePermission>, errorElement: routeError },
 { path: "modelos-contrato", element: <RequirePermission permission="templates:read"><ContractTemplates /></RequirePermission>, errorElement: routeError },
 { path: "documentos", element: <RequirePermission permission="documents:read"><Documents /></RequirePermission>, errorElement: routeError },
 { path: "esteira/deals/:id", element: <RequirePermission permission="deals:read"><EsteiraDealDetail /></RequirePermission>, errorElement: routeError },
 { path: "esteira", element: <RequirePermission permission="deals:read"><Esteira /></RequirePermission>, errorElement: routeError },
 { path: "financeiro", element: <RequirePermission permission="finance:read"><Finance /></RequirePermission>, errorElement: routeError },
 { path: "inadimplencia", element: <RequirePermission permission="charges:read"><Inadimplencia /></RequirePermission>, errorElement: routeError },
 { path: "fiscal", element: <RequirePermission permission="fiscal:read"><FiscalReports /></RequirePermission>, errorElement: routeError },
 { path: "relatorios", element: <RequirePermission permission="reports:read"><Reports /></RequirePermission>, errorElement: routeError },
 { path: "locacao", element: <RequirePermission permission="rentals:read"><Rentals /></RequirePermission>, errorElement: routeError },
 { path: "manutencao", element: <RequirePermission permission="rentals:inspect"><Maintenance /></RequirePermission>, errorElement: routeError },
 { path: "chamados", element: <RequirePermission permission="tickets:read"><Chamados /></RequirePermission>, errorElement: routeError },
 { path: "parceiros", Component: Partners, errorElement: routeError },
 { path: "mensagens", Component: Messages, errorElement: routeError },
 { path: "agenda", Component: Calendar, errorElement: routeError },
 { path: "assinatura", Component: Subscription, errorElement: routeError },
 { path: "audit-trail", element: <RequirePermission permission="system:view_audit_trail"><AuditTrail /></RequirePermission>, errorElement: routeError },
 { path: "empresas", element: <RequirePermission permission="company:read_members"><Empresas /></RequirePermission>, errorElement: routeError },
 { path: "configuracoes", Component: Settings, errorElement: routeError },
 { path: "notificacoes", Component: Notifications, errorElement: routeError },
 { path: "access-denied", Component: AccessDenied, errorElement: routeError },
 { path: "*", Component: () => <div className="p-8 text-center text-muted-foreground dark:text-muted-foreground">Pagina em construcao...</div> },
 ],
 },
 ],
 },
]);
