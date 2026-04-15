import { useState, useEffect } from "react";
import portalApi from "../services/portal-api";

export function PortalLeads() {
  const [leads, setLeads] = useState<any[]>([]);

  useEffect(() => {
    const fetchLeads = async () => {
      try {
        const res = await portalApi.get('/client-portal/leads');
        setLeads(res.data?.data || []);
      } catch (err) {
        console.error(err);
      }
    };
    fetchLeads();
  }, []);

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
      <h1 className="text-[22px] font-bold text-slate-800 tracking-tight mb-6">Meus Interesses</h1>
      <div className="bg-white border border-slate-100 rounded-3xl p-6 shadow-sm mb-6 flex flex-col gap-4">
        {leads.length === 0 ? (
          <p className="text-gray-500">Nenhum interesse registrado no momento.</p>
        ) : (
          <ul>
            {leads.map((l: any) => (
              <li key={l.id} className="border-b p-4">
                <div className="font-bold">
                  {l.property_title 
                    ? `Interesse em ${l.property_title}` 
                    : l.preferred_location 
                      ? `Interesse em ${l.preferred_location}`
                      : "Imóvel / Interesse"}
                </div>
                <div className="text-sm text-gray-500">Status: {l.status}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
