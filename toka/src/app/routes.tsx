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
import { Rentals } from "./pages/Rentals";
import { Partners } from "./pages/Partners";
import { Inadimplencia } from "./pages/Inadimplencia";
import { Maintenance } from "./pages/Maintenance";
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
import { ClientPortal } from "./pages/ClientPortal";
import { ContractTemplates } from "./pages/ContractTemplates";
import { FiscalReports } from "./pages/FiscalReports";
import { ForgotPassword } from "./pages/ForgotPassword";
import { ResetPassword } from "./pages/ResetPassword";
import { AcceptInvite } from "./pages/AcceptInvite";
import { Notifications } from "./pages/Notifications";

const routeError = <RouteErrorFallback />;

export const router = createBrowserRouter([
 { path: "/login", Component: Login },
 { path: "/forgot-password", Component: ForgotPassword },
 { path: "/reset-password", Component: ResetPassword },
 { path: "/invite", Component: AcceptInvite },
 { path: "/company-selection", Component: CompanySelection },
 { path: "/onboarding", Component: Onboarding },
 { path: "/portal/:token", Component: ClientPortal },
 {
 element: <ProtectedRoute />,
 errorElement: routeError,
 children: [
 {
 path: "/",
 Component: Layout,
 children: [
 { index: true, Component: Dashboard, errorElement: routeError },
 { path: "leads", Component: Leads, errorElement: routeError },
 { path: "leads/:id", Component: LeadDetails, errorElement: routeError },
 { path: "roleta", Component: LeadRoulette, errorElement: routeError },
 { path: "imoveis", Component: Properties, errorElement: routeError },
 { path: "imoveis/:id", Component: PropertyDetails, errorElement: routeError },
 { path: "contratos/:id", Component: ContractDetails, errorElement: routeError },
 { path: "modelos-contrato", Component: ContractTemplates, errorElement: routeError },
 { path: "documentos", Component: Documents, errorElement: routeError },
 { path: "esteira", Component: Esteira, errorElement: routeError },
 { path: "financeiro", Component: Finance, errorElement: routeError },
 { path: "inadimplencia", Component: Inadimplencia, errorElement: routeError },
 { path: "fiscal", Component: FiscalReports, errorElement: routeError },
 { path: "relatorios", Component: Reports, errorElement: routeError },
 { path: "locacao", Component: Rentals, errorElement: routeError },
 { path: "manutencao", Component: Maintenance, errorElement: routeError },
 { path: "parceiros", Component: Partners, errorElement: routeError },
 { path: "mensagens", Component: Messages, errorElement: routeError },
 { path: "agenda", Component: Calendar, errorElement: routeError },
 { path: "assinatura", Component: Subscription, errorElement: routeError },
 { path: "audit-trail", Component: AuditTrail, errorElement: routeError },
 { path: "empresas", Component: Empresas, errorElement: routeError },
 { path: "configuracoes", Component: Settings, errorElement: routeError },
 { path: "notificacoes", Component: Notifications, errorElement: routeError },
 { path: "*", Component: () => <div className="p-8 text-center text-muted-foreground dark:text-muted-foreground">Pagina em construcao...</div> },
 ],
 },
 ],
 },
]);
