import { useParams, Navigate } from "react-router";

export function ClientPortalLegacy() {
  const { token } = useParams<{ token: string }>();

  // Decode deal ID from token (format: "tenantID:dealID")
  let dealId = "";
  try {
    const decoded = token ? atob(token) : "";
    const parts = decoded.split(":");
    dealId = parts.length === 2 ? parts[1] : decoded;
  } catch {
    dealId = token || "";
  }

  if (dealId) {
    return <Navigate to={`/portal/deals/${dealId}`} replace />;
  }

  return <Navigate to="/portal" replace />;
}
