import { useEffect, useRef, useState } from "react";
import { Navigate, Outlet } from "react-router";
import { useAuth } from "../context/AuthContext";

export const ProtectedRoute = () => {
  const { isAuthenticated, isLoading } = useAuth();
  const [shouldRedirect, setShouldRedirect] = useState(false);
  const redirectTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      // Delay the redirect slightly so that brief intermediate
      // renders during the initial auth transition (e.g. a batched
      // state update race) do not trigger a Navigate that starts
      // downloading the /login chunk only to cancel it immediately
      // afterwards, causing ERR_ABORTED.
      redirectTimer.current = setTimeout(() => {
        setShouldRedirect(true);
      }, 150);
    } else {
      setShouldRedirect(false);
    }

    return () => {
      if (redirectTimer.current) clearTimeout(redirectTimer.current);
    };
  }, [isAuthenticated, isLoading]);

  if (isLoading || (!isAuthenticated && !shouldRedirect)) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-muted ">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent"></div>
      </div>
    );
  }

  if (shouldRedirect) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
};
