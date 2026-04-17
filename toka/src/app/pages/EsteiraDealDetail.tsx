import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { EsteiraDealDetails } from "../components/EsteiraDealDetails";
import { useCRM, DealStage, EsteiraDeal } from "../context/CRMContext";
import { DealDTO, dealService } from "../services/deal.service";
import { leadService } from "../services/lead.service";
import { propertyService, PropertyDTO } from "../services/property.service";
import { unwrapApiData } from "../services/api";
import { Loader2 } from "lucide-react";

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
  const { deals } = useCRM();

  const [dealDto, setDealDto] = useState<DealDTO | null>(null);
  const [property, setProperty] = useState<PropertyDTO | null>(null);
  const [lead, setLead] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  const dealFromContext = useMemo(() => deals.find((d) => d.id === id) ?? null, [deals, id]);

  useEffect(() => {
    if (!id) return;

    let cancelled = false;

    const run = async () => {
      setLoading(true);
      try {
        const dealRes = await dealService.getById(id);
        const deal = unwrapApiData<DealDTO>(dealRes);
        if (cancelled) return;
        setDealDto(deal);

        const [propertyRes, leadRes] = await Promise.all([
          propertyService.getById(deal.property_id),
          leadService.getById(deal.customer_id),
        ]);
        if (cancelled) return;
        setProperty(unwrapApiData<PropertyDTO>(propertyRes));
        setLead(leadRes);
      } catch (e) {
        if (!cancelled) {
          toast.error("Não foi possível carregar o negócio.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    run();

    return () => {
      cancelled = true;
    };
  }, [id]);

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

  if (loading && !contract) {
    return (
      <div className="p-8 flex items-center justify-center text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin mr-2" />
        Carregando negócio...
      </div>
    );
  }

  if (!id || (!loading && !contract)) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        Negócio não encontrado.
      </div>
    );
  }

  return (
    <div className="h-full">
      {contract && (
        <EsteiraDealDetails contract={contract} onClose={() => navigate("/esteira")} />
      )}
    </div>
  );
}

