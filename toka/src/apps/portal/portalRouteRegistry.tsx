import { lazy, Suspense, type ComponentType } from "react";
import type { RouteObject } from "react-router";
import { PortalProtectedRoute } from "../../app/components/PortalProtectedRoute";
import { RouteErrorFallback } from "../../shared/components/RouteErrorFallback";
import { RouteLoading } from "../../shared/components/RouteLoading";
import { PortalRoot } from "./PortalRoot";
import { PortalLayout } from "./shell/PortalLayout";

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

const PortalLoginPage = withSuspense(lazy(() => import("../../app/pages/PortalLogin").then((m) => ({ default: m.PortalLogin }))));
const PortalDashboardPage = withSuspense(lazy(() => import("../../app/pages/PortalDashboard").then((m) => ({ default: m.PortalDashboard }))));
const PortalDealDetailPage = withSuspense(lazy(() => import("../../app/pages/PortalDealDetail").then((m) => ({ default: m.PortalDealDetail }))));
const PortalMenuPage = withSuspense(lazy(() => import("../../app/pages/PortalMenu").then((m) => ({ default: m.PortalMenu }))));
const PortalFinancePage = withSuspense(lazy(() => import("../../app/pages/PortalFinance").then((m) => ({ default: m.PortalFinance }))));
const PortalBuscarPage = withSuspense(lazy(() => import("../../app/pages/PortalBuscar").then((m) => ({ default: m.PortalBuscar }))));
const PortalMessagesPage = withSuspense(lazy(() => import("../../app/pages/PortalMessages").then((m) => ({ default: m.PortalMessages }))));
const PortalChamadosPage = withSuspense(lazy(() => import("../../app/pages/PortalChamados").then((m) => ({ default: m.PortalChamados }))));
const PortalProfilePage = withSuspense(lazy(() => import("../../app/pages/PortalProfile").then((m) => ({ default: m.PortalProfile }))));
const PortalLeadsPage = withSuspense(lazy(() => import("../../app/pages/PortalLeads").then((m) => ({ default: m.PortalLeads }))));
const PortalNotificationsPage = withSuspense(lazy(() => import("../../app/pages/PortalNotifications").then((m) => ({ default: m.PortalNotifications }))));
const PortalSupportPage = withSuspense(lazy(() => import("../../app/pages/PortalSupport").then((m) => ({ default: m.PortalSupport }))));
const PortalInformeRendimentosPage = withSuspense(
  lazy(() => import("../../app/pages/PortalInformeRendimentos").then((m) => ({ default: m.PortalInformeRendimentos }))),
);
const PortalRentalsPage = withSuspense(lazy(() => import("../../app/pages/PortalRentals").then((m) => ({ default: m.PortalRentals }))));
const PortalRentalDetailsPage = withSuspense(
  lazy(() => import("../../app/pages/PortalRentalDetails").then((m) => ({ default: m.PortalRentalDetails }))),
);
const PortalImoveisPage = withSuspense(lazy(() => import("../../app/pages/PortalImoveis").then((m) => ({ default: m.PortalImoveis }))));
const PrivacyPagePage = withSuspense(lazy(() => import("../../app/pages/PrivacyPage").then((m) => ({ default: m.PrivacyPage }))));

export function getPortalRouteObjects(): RouteObject[] {
  return [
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
  ];
}
