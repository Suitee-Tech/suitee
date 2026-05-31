import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { EsteiraDealDetails } from "../../../app/components/EsteiraDealDetails";
import { Button } from "../../../app/components/ui/button";
import type { DealStage, EsteiraDeal } from "../../../app/types/esteiraDeal";
import { useEsteiraDeals } from "../../../app/context/EsteiraDealsContext";
import { propertyService, type PropertyDTO } from "../../../app/services/property.service";
import { unwrapApiData } from "../../../app/services/api";
import { useDealQuery } from "../../../app/hooks/useDealQuery";
import { useLeadQuery } from "../../../app/hooks/useLeadQuery";

const dealStatusToStage: Record<string, DealStage> = {
  NEGOTIATION: "Em Negociação",
  PROPOSAL: "Proposta",
  ANALYSIS: "Análise",
  CONTRACT: "Contrato",
  CONVERTED: "Concluído",
  CANCELLED: "Perdido",
};

export function EsteiraDealDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { deals } = useEsteiraDeals();

  const [property, setProperty] = useState<PropertyDTO | null>(null);
  const [leadId, setLeadId] = useState<string | undefined>(undefined);

  const { data: dealDto, isLoading: dealLoading } = useDealQuery(id);
  const { data: lead } = useLeadQuery(leadId);

  const dealFromContext = useMemo(() => deals.find((d) => d.id === id) ?? null, [deals, id]);

  useEffect(() => {
    if (!dealDto) return;
    setLeadId(dealDto.customer_id);
    propertyService
      .getById(dealDto.property_id)
      .then((res) => setProperty(unwrapApiData<PropertyDTO>(res)))
      .catch(() => {
        toast.error("Não foi possível carregar o imóvel do negócio.");
      });
  }, [dealDto]);

  const contract = useMemo<EsteiraDeal | null>(() => {
    if (dealFromContext) return dealFromContext;
    if (!dealDto) return null;

    return {
      id: dealDto.id,
      displayId: dealDto.display_id,
      client: lead?.name ?? "Cliente Desconhecido",
      client_email: lead?.email ?? "",
      client_phone: lead?.phone ?? "",
      client_doc: lead?.document ?? "",
      clientId: dealDto.customer_id,
      property: property?.title ?? "Imóvel Desconhecido",
      propertyId: dealDto.property_id,
      type: dealDto.type === "SALE" ? "Venda" : "Locação",
      value: dealDto.value,
      stage: dealStatusToStage[dealDto.status] ?? "Em Negociação",
      date: new Date(dealDto.updated_at).toLocaleDateString("pt-BR"),
      created_at: dealDto.created_at,
      alerts: [],
      avatarUrl: lead?.avatar ?? "",
      brokerId: dealDto.broker_id,
    };
  }, [dealFromContext, dealDto, lead, property]);

  if (dealLoading && !contract) {
    return (
      <div className="p-8 flex items-center justify-center text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin mr-2" />
        Carregando negócio...
      </div>
    );
  }

  if (!id || (!dealLoading && !contract)) {
    return (
      <div className="p-8 flex flex-col items-center text-center text-muted-foreground">
        <p>Negócio não encontrado.</p>
        <Button onClick={() => navigate("/esteira")} className="mt-4">
          Voltar
        </Button>
      </div>
    );
  }

  return (
    <div className="h-full">
      {contract && <EsteiraDealDetails contract={contract} onClose={() => navigate("/esteira")} />}
    </div>
  );
}
