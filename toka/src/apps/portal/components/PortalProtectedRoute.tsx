import { Navigate, Outlet, useLocation } from 'react-router';
import { useSessionRecovery } from '../../../shared/context/SessionRecoveryContext';
import { usePortalAuth } from '../context/PortalAuthContext';

export function PortalProtectedRoute() {
  const { isAuthenticated, isLoading } = usePortalAuth();
  const { isRecovering } = useSessionRecovery();
  const location = useLocation();

  // T-03: durante a renovação proativa da sessão antes de o usuário entrar
  // (boot/retorno de aba ainda não autenticado), a rota segura a renderização.
  // Quando já está autenticado, renovações em segundo plano não devem desmontar
  // formulários nem modais abertos no portal.
  const holdForRecovery = isRecovering && !isAuthenticated;
  if (isLoading || holdForRecovery) {
    return (
      <div className="flex h-screen items-center justify-center bg-muted">
        <div role="status" aria-label="Carregando" className="flex flex-col items-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600" aria-hidden="true" />
          <p className="mt-4 text-sm text-muted-foreground">Carregando...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/portal/login" state={{ from: location }} replace />;
  }

  return <Outlet />;
}
