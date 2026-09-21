import { useEffect } from "react";
import { Heart } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "../../../shared/ui/badge";
import { portalService, type PortalLead } from "../services/portal.service";
import { PortalEmpty, PortalError, PortalLoading } from "../components/PortalState";
import { usePortalAuth } from "../context/PortalAuthContext";
import { usePortalWebSocket } from "../hooks/usePortalWebSocket";
import { portalKeys } from "../hooks/queryKeys";
import { PortalPage } from "../shell/PortalPage";
import { PortalPageHeader } from "../shell/PortalPageHeader";

async function fetchPortalLeads(): Promise<PortalLead[]> {
  const data = await portalService.getLeads();
  return Array.isArray(data) ? data : [];
}

export function PortalLeads() {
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
      <PortalPage className="px-5">
        <PortalError onRetry={() => leadsQuery.refetch()} />
      </PortalPage>
    );
  }

  return (
    <PortalPage className="px-5">
      <PortalPageHeader title="Meus interesses" className="-mx-5 px-5" />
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
    </PortalPage>
  );
}
