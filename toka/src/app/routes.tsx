import { createBrowserRouter } from "react-router";
import { lazy, Suspense, type ComponentType } from "react";
import { RouteErrorFallback } from "./components/RouteErrorFallback";
import { RouteLoading } from "./components/RouteLoading";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { PortalProtectedRoute } from "./components/PortalProtectedRoute";
import { PortalRoot } from "./components/portal/PortalRoot";
import { PortalLayout } from "./components/portal/PortalLayout";
import { AdminRoot } from "../apps/admin/AdminRoot";
import { getAdminLayoutRouteObject } from "../apps/admin/adminRouteRegistry";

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
          getAdminLayoutRouteObject(),
        ],
      },
    ],
  },
]);
