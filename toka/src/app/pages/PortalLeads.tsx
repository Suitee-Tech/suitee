import { useEffect, useState } from "react";
import { Badge } from "../components/ui/badge";
import { Skeleton } from "../components/ui/skeleton";
import { usePortalWebSocket } from "../hooks/usePortalWebSocket";
import { portalService, type PortalLead } from "../services/portal.service";

export function PortalLeads() {
  const [leads, setLeads] = useState<PortalLead[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { onMessage } = usePortalWebSocket();

  useEffect(() => {
    const fetchLeads = async () => {
      try {
        const data = await portalService.getLeads();
        setLeads(Array.isArray(data) ? data : []);
      } catch (err) {
        console.error(err);
      } finally {
        setIsLoading(false);
      }
    };
    fetchLeads();
  }, []);

  useEffect(() => {
    return onMessage((type) => {
      if (type === "lead_status_changed") {
        portalService.getLeads().then((data) => setLeads(Array.isArray(data) ? data : [])).catch(() => {});
      }
    });
  }, [onMessage]);

  if (isLoading) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20 space-y-3">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
      <h1 className="text-[22px] font-bold text-slate-800 tracking-tight mb-6">Meus Interesses</h1>
      {leads.length === 0 ? (
        <div className="bg-white border border-slate-100 rounded-3xl p-6 shadow-sm text-gray-500">Nenhum interesse registrado no momento.</div>
      ) : (
        <div className="space-y-3">
          {leads.map((l) => (
            <div key={l.id} className="bg-white border border-slate-100 rounded-2xl p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[14px] font-bold text-slate-800">
                    {l.property_title ? l.property_title : l.preferred_location ? l.preferred_location : "Interesse"}
                  </div>
                  <div className="text-[12px] text-slate-500 mt-1">ID: {l.id}</div>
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
