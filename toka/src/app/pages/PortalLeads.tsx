export { PortalLeads } from "../../apps/portal/pages/PortalLeads";
import { useEffect } from "react";
import { Heart } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "../components/ui/badge";
import { usePortalWebSocket } from "../hooks/usePortalWebSocket";
import { portalService, type PortalLead } from "../services/portal.service";
import { PortalEmpty, PortalError, PortalLoading } from "../components/portal/PortalState";
import { portalKeys } from "../hooks/portal/queryKeys";
import { usePortalAuth } from "../context/PortalAuthContext";

async function fetchPortalLeads(): Promise<PortalLead[]> {
  const data = await portalService.getLeads();
  return Array.isArray(data) ? data : [];
}

function PortalLeadsApp() {
  const { isAuthenticated } = usePortalAuth();
  const { onMessage } = usePortalWebSocket();
  const queryClient = useQueryClient();
  const leadsQuery = useQuery({
    queryKey: portalKeys.leads(),
    queryFn: fetchPortalLeads,
    enabled: isAuthenticated,
  });
  const leads = leadsQuery.data ?? [];

  useEffect(() => {
    return onMessage((type) => {
      if (type === "lead_status_changed") {
        queryClient.invalidateQueries({ queryKey: portalKeys.leads() });
      }
    });
  }, [onMessage, queryClient]);

  if (leadsQuery.isPending) {
    return <PortalLoading rows={3} />;
  }

  if (leadsQuery.isError) {
    return (
      <div className="max-w-lg mx-auto px-5 pt-8 pb-20">
        <PortalError onRetry={() => leadsQuery.refetch()} />
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
      <h1 className="text-section font-bold text-foreground tracking-tight mb-6">Meus Interesses</h1>
      {leads.length === 0 ? (
        <PortalEmpty
          icon={Heart}
          title="Nenhum interesse registrado"
          description="Seus imóveis favoritos e interesses aparecerão aqui."
        />
      ) : (
        <div className="space-y-3">
          {leads.map((l) => (
            <div key={l.id} className="bg-card border border-border rounded-2xl p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-foreground">
                    {l.property_title ? l.property_title : l.preferred_location ? l.preferred_location : "Interesse"}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">ID: {l.id}</div>
                </div>
                <Badge variant="outline">{l.status}</Badge>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

void PortalLeadsApp;
