import { createBrowserRouter } from "react-router";
import { lazy, Suspense, type ComponentType } from "react";
import { Layout } from "./components/Layout";
import { RouteErrorFallback } from "./components/RouteErrorFallback";
import { RouteLoading } from "./components/RouteLoading";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { PortalProtectedRoute } from "./components/PortalProtectedRoute";
import { PortalRoot } from "./components/portal/PortalRoot";
import { PortalLayout } from "./components/portal/PortalLayout";
import { RequirePermission } from "./components/RequirePermission";
import { AdminRoot } from "../apps/admin/AdminRoot";

const routeError = <RouteErrorFallback />;

const withSuspense = <P extends object>(Component: ComponentType<P>) => {
	return function SuspenseWrapper(props: P) {
		return (
			<Suspense fallback={<RouteLoading />}>
				<Component {...props} />
			</Suspense>
		);
	};
};

const LoginPage = withSuspense(lazy(() => import("./pages/Login").then((m) => ({ default: m.Login }))));
const ForgotPasswordPage = withSuspense(lazy(() => import("./pages/ForgotPassword").then((m) => ({ default: m.ForgotPassword }))));
const ResetPasswordPage = withSuspense(lazy(() => import("./pages/ResetPassword").then((m) => ({ default: m.ResetPassword }))));
const AcceptInvitePage = withSuspense(lazy(() => import("./pages/AcceptInvite").then((m) => ({ default: m.AcceptInvite }))));
const CompanySelectionPage = withSuspense(lazy(() => import("./pages/CompanySelection").then((m) => ({ default: m.CompanySelection }))));
const OnboardingPage = withSuspense(lazy(() => import("./pages/Onboarding").then((m) => ({ default: m.Onboarding }))));

const DashboardPage = withSuspense(lazy(() => import("./pages/Dashboard").then((m) => ({ default: m.Dashboard }))));
const LeadsPage = withSuspense(lazy(() => import("./pages/Leads").then((m) => ({ default: m.Leads }))));
const LeadDetailsPage = withSuspense(lazy(() => import("./pages/LeadDetails").then((m) => ({ default: m.LeadDetails }))));
const LeadRoulettePage = withSuspense(lazy(() => import("./pages/LeadRoulette").then((m) => ({ default: m.LeadRoulette }))));
const PropertiesPage = withSuspense(lazy(() => import("./pages/Properties").then((m) => ({ default: m.Properties }))));
const PropertyDetailsPage = withSuspense(lazy(() => import("./pages/PropertyDetails").then((m) => ({ default: m.PropertyDetails }))));
const ContractDetailsPage = withSuspense(lazy(() => import("./pages/ContractDetails").then((m) => ({ default: m.ContractDetails }))));
const ContractsPage = withSuspense(lazy(() => import("./pages/Contracts").then((m) => ({ default: m.Contracts }))));
const ContractTemplatesPage = withSuspense(lazy(() => import("./pages/ContractTemplates").then((m) => ({ default: m.ContractTemplates }))));
const DocumentsPage = withSuspense(lazy(() => import("./pages/Documents").then((m) => ({ default: m.Documents }))));
const EsteiraDealDetailPage = withSuspense(lazy(() => import("./pages/EsteiraDealDetail").then((m) => ({ default: m.EsteiraDealDetail }))));
const EsteiraPage = withSuspense(lazy(() => import("./pages/Esteira").then((m) => ({ default: m.Esteira }))));
const FinancePage = withSuspense(lazy(() => import("./pages/Finance").then((m) => ({ default: m.Finance }))));
const LancamentosInboxPage = withSuspense(lazy(() => import("./pages/LancamentosInbox").then((m) => ({ default: m.LancamentosInbox }))));
const FinancialSettingsPage = withSuspense(lazy(() => import("./pages/FinancialSettings")));
const FinanceDashboardPage = withSuspense(lazy(() => import("./pages/FinanceDashboard")));
const ReguaPage = withSuspense(lazy(() => import("./pages/Regua")));
const PayoutsPage = withSuspense(lazy(() => import("./pages/Payouts")));
const InadimplenciaPage = withSuspense(lazy(() => import("./pages/Inadimplencia").then((m) => ({ default: m.Inadimplencia }))));
const FiscalReportsPage = withSuspense(lazy(() => import("./pages/FiscalReports").then((m) => ({ default: m.FiscalReports }))));
const ReportsPage = withSuspense(lazy(() => import("./pages/Reports").then((m) => ({ default: m.Reports }))));
const RentalsPage = withSuspense(lazy(() => import("./pages/Rentals").then((m) => ({ default: m.Rentals }))));
const RentalDetailsPage = withSuspense(lazy(() => import("./pages/RentalDetails").then((m) => ({ default: m.RentalDetails }))));
const MaintenancePage = withSuspense(lazy(() => import("./pages/Maintenance").then((m) => ({ default: m.Maintenance }))));
const ChamadosPage = withSuspense(lazy(() => import("./pages/Chamados")));
const PartnersPage = withSuspense(lazy(() => import("./pages/Partners").then((m) => ({ default: m.Partners }))));
const MessagesPage = withSuspense(lazy(() => import("./pages/Messages").then((m) => ({ default: m.Messages }))));
const CalendarPage = withSuspense(lazy(() => import("./pages/Calendar").then((m) => ({ default: m.Calendar }))));
const SubscriptionPage = withSuspense(lazy(() => import("./pages/Subscription").then((m) => ({ default: m.Subscription }))));
const AuditTrailPage = withSuspense(lazy(() => import("./pages/AuditTrail").then((m) => ({ default: m.AuditTrail }))));
const EmpresasPage = withSuspense(lazy(() => import("./pages/Empresas").then((m) => ({ default: m.Empresas }))));
const SettingsPage = withSuspense(lazy(() => import("./pages/Settings").then((m) => ({ default: m.Settings }))));
const NotificationsPage = withSuspense(lazy(() => import("./pages/Notifications").then((m) => ({ default: m.Notifications }))));
const AccessDeniedPage = withSuspense(lazy(() => import("./pages/AccessDenied")));
const InteligenciaPage = withSuspense(lazy(() => import("./pages/Inteligencia")));

const PortalLoginPage = withSuspense(lazy(() => import("./pages/PortalLogin").then((m) => ({ default: m.PortalLogin }))));
const PortalDashboardPage = withSuspense(lazy(() => import("./pages/PortalDashboard").then((m) => ({ default: m.PortalDashboard }))));
const PortalDealDetailPage = withSuspense(lazy(() => import("./pages/PortalDealDetail").then((m) => ({ default: m.PortalDealDetail }))));
const PortalMenuPage = withSuspense(lazy(() => import("./pages/PortalMenu").then((m) => ({ default: m.PortalMenu }))));
const PortalFinancePage = withSuspense(lazy(() => import("./pages/PortalFinance").then((m) => ({ default: m.PortalFinance }))));
const PortalBuscarPage = withSuspense(lazy(() => import("./pages/PortalBuscar").then((m) => ({ default: m.PortalBuscar }))));
const PortalMessagesPage = withSuspense(lazy(() => import("./pages/PortalMessages").then((m) => ({ default: m.PortalMessages }))));
const PortalChamadosPage = withSuspense(lazy(() => import("./pages/PortalChamados").then((m) => ({ default: m.PortalChamados }))));
const PortalProfilePage = withSuspense(lazy(() => import("./pages/PortalProfile").then((m) => ({ default: m.PortalProfile }))));
const PortalLeadsPage = withSuspense(lazy(() => import("./pages/PortalLeads").then((m) => ({ default: m.PortalLeads }))));
const PortalNotificationsPage = withSuspense(lazy(() => import("./pages/PortalNotifications").then((m) => ({ default: m.PortalNotifications }))));
const PortalSupportPage = withSuspense(lazy(() => import("./pages/PortalSupport").then((m) => ({ default: m.PortalSupport }))));
// Issue #458 — "Declaração para IR" (Informe de Rendimentos) no portal do owner.
const PortalInformeRendimentosPage = withSuspense(lazy(() => import("./pages/PortalInformeRendimentos").then((m) => ({ default: m.PortalInformeRendimentos }))));
// Phase 5 — consolidated rentals + owner-facing properties view.
const PortalRentalsPage = withSuspense(lazy(() => import("./pages/PortalRentals").then((m) => ({ default: m.PortalRentals }))));
const PortalRentalDetailsPage = withSuspense(lazy(() => import("./pages/PortalRentalDetails").then((m) => ({ default: m.PortalRentalDetails }))));
const PortalImoveisPage = withSuspense(lazy(() => import("./pages/PortalImoveis").then((m) => ({ default: m.PortalImoveis }))));
// Phase 6 — captação workflows.
const CaptacoesPage = withSuspense(lazy(() => import("./pages/CaptacoesPage").then((m) => ({ default: m.CaptacoesPage }))));
// LGPD #477 — Política de Privacidade (renderizada de markdown estático).
const PrivacyPagePage = withSuspense(lazy(() => import("./pages/PrivacyPage").then((m) => ({ default: m.PrivacyPage }))));

export const router = createBrowserRouter([
  { path: "/portal/privacy", Component: PrivacyPagePage },
  {
    Component: PortalRoot,
    errorElement: routeError,
    children: [
      { path: "/portal/login", Component: PortalLoginPage },
      {
        element: <PortalProtectedRoute />,
        children: [
          {
            Component: PortalLayout,
            children: [
              { path: "/portal", Component: PortalDashboardPage },
              { path: "/portal/deals/:id", Component: PortalDealDetailPage },
              { path: "/portal/menu", Component: PortalMenuPage },
              { path: "/portal/finance", Component: PortalFinancePage },
              { path: "/portal/informe-rendimentos", Component: PortalInformeRendimentosPage },
              { path: "/portal/buscar", Component: PortalBuscarPage },
              { path: "/portal/mensagens", Component: PortalMessagesPage },
              { path: "/portal/chamados", Component: PortalChamadosPage },
              { path: "/portal/perfil", Component: PortalProfilePage },
              { path: "/portal/leads", Component: PortalLeadsPage },
              { path: "/portal/locacao", Component: PortalRentalsPage },
              { path: "/portal/locacao/:id", Component: PortalRentalDetailsPage },
              { path: "/portal/imoveis", Component: PortalImoveisPage },
              { path: "/portal/notificacoes", Component: PortalNotificationsPage },
              { path: "/portal/suporte", Component: PortalSupportPage },
            ],
          },
        ],
      },
    ],
  },
  {
    Component: AdminRoot,
    errorElement: routeError,
    children: [
      { path: "/login", Component: LoginPage },
      { path: "/forgot-password", Component: ForgotPasswordPage },
      { path: "/reset-password", Component: ResetPasswordPage },
      { path: "/invite", Component: AcceptInvitePage },
      { path: "/company-selection", Component: CompanySelectionPage },
      { path: "/onboarding", Component: OnboardingPage },
      { path: "/privacy", Component: PrivacyPagePage },
      {
        element: <ProtectedRoute />,
        errorElement: routeError,
        children: [
          { path: "inteligencia", Component: InteligenciaPage, errorElement: routeError },
          {
            path: "/",
            Component: Layout,
            children: [
              { index: true, Component: DashboardPage, errorElement: routeError },
              { path: "leads", element: <RequirePermission permission="leads:read"><LeadsPage /></RequirePermission>, errorElement: routeError },
              { path: "leads/:id", element: <RequirePermission permission="leads:read"><LeadDetailsPage /></RequirePermission>, errorElement: routeError },
              { path: "roleta", element: <RequirePermission permission="leads:configure_roulette"><LeadRoulettePage /></RequirePermission>, errorElement: routeError },
              { path: "imoveis", element: <RequirePermission permission="properties:read"><PropertiesPage /></RequirePermission>, errorElement: routeError },
              { path: "captacoes", element: <RequirePermission permission="properties:capture"><CaptacoesPage /></RequirePermission>, errorElement: routeError },
              { path: "imoveis/:id", element: <RequirePermission permission="properties:read"><PropertyDetailsPage /></RequirePermission>, errorElement: routeError },
              { path: "contratos", element: <RequirePermission permission="contracts:read"><ContractsPage /></RequirePermission>, errorElement: routeError },
              { path: "contratos/:id", element: <RequirePermission permission="contracts:read"><ContractDetailsPage /></RequirePermission>, errorElement: routeError },
              { path: "modelos-contrato", element: <RequirePermission permission="templates:read"><ContractTemplatesPage /></RequirePermission>, errorElement: routeError },
              { path: "documentos", element: <RequirePermission permission="documents:read"><DocumentsPage /></RequirePermission>, errorElement: routeError },
              { path: "esteira/deals/:id", element: <RequirePermission permission="deals:read"><EsteiraDealDetailPage /></RequirePermission>, errorElement: routeError },
              { path: "esteira", element: <RequirePermission permission="deals:read"><EsteiraPage /></RequirePermission>, errorElement: routeError },
              { path: "financeiro", element: <RequirePermission permission="finance:read"><FinancePage /></RequirePermission>, errorElement: routeError },
              { path: "financeiro/lancamentos", element: <RequirePermission permission="finance:read"><LancamentosInboxPage /></RequirePermission>, errorElement: routeError },
              { path: "financeiro/dashboard", element: <RequirePermission permission="finance:read"><FinanceDashboardPage /></RequirePermission>, errorElement: routeError },
              { path: "financeiro/payouts", element: <RequirePermission permission="finance:read"><PayoutsPage /></RequirePermission>, errorElement: routeError },
              { path: "financeiro/regua", element: <RequirePermission permission="charges:write"><ReguaPage /></RequirePermission>, errorElement: routeError },
              { path: "configuracoes/financeiro", element: <RequirePermission permission="finance:write"><FinancialSettingsPage /></RequirePermission>, errorElement: routeError },
              { path: "inadimplencia", element: <RequirePermission permission="charges:read"><InadimplenciaPage /></RequirePermission>, errorElement: routeError },
              { path: "fiscal", element: <RequirePermission permission="fiscal:read"><FiscalReportsPage /></RequirePermission>, errorElement: routeError },
              { path: "relatorios", element: <RequirePermission permission="reports:read"><ReportsPage /></RequirePermission>, errorElement: routeError },
              { path: "locacao", element: <RequirePermission permission="rentals:read"><RentalsPage /></RequirePermission>, errorElement: routeError },
              { path: "locacao/:id", element: <RequirePermission permission="rentals:read"><RentalDetailsPage /></RequirePermission>, errorElement: routeError },
              { path: "manutencao", element: <RequirePermission permission="rentals:inspect"><MaintenancePage /></RequirePermission>, errorElement: routeError },
              { path: "chamados", element: <RequirePermission permission="tickets:read"><ChamadosPage /></RequirePermission>, errorElement: routeError },
              { path: "parceiros", Component: PartnersPage, errorElement: routeError },
              { path: "mensagens", Component: MessagesPage, errorElement: routeError },
              { path: "agenda", Component: CalendarPage, errorElement: routeError },
              { path: "assinatura", Component: SubscriptionPage, errorElement: routeError },
              { path: "audit-trail", element: <RequirePermission permission="system:view_audit_trail"><AuditTrailPage /></RequirePermission>, errorElement: routeError },
              { path: "empresas", element: <RequirePermission permission="company:read_members"><EmpresasPage /></RequirePermission>, errorElement: routeError },
              { path: "configuracoes", Component: SettingsPage, errorElement: routeError },
              { path: "notificacoes", Component: NotificationsPage, errorElement: routeError },
              { path: "access-denied", Component: AccessDeniedPage, errorElement: routeError },
              { path: "*", Component: () => <div className="p-8 text-center text-muted-foreground">Pagina em construcao...</div> },
            ],
          },
        ],
      },
    ],
  },
]);
