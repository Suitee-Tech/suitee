import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { propertyService, PropertyDTO, CreatePropertyDTO, UpdatePropertyDTO } from "../../../app/services/property.service";
import { Property } from "../../../app/data";
import { useAuth } from "../../../app/context/AuthContext";
import { toast } from "sonner";
import { unwrapApiData } from "../../../lib/axios";

export const propertyStatusMapReverse: Record<string, Property['status']> = {
  'prospecting': 'Em Captação',
  'in_portfolio': 'Em Portfólio',
  'published': 'Anunciado',
  'attending': 'Em Atendimento',
  'negotiating': 'Em Negociação',
  'proposal': 'Em Proposta',
  'analysis': 'Em Análise',
  'contract': 'Em Contrato',
  'rented': 'Alugado',
  'sold': 'Vendido',
  'administered': 'Em Administração',
  'rescission': 'Em Rescisão',
  'available': 'Disponível',
  'inactive': 'Inativo'
};

export const propertyStatusMap: Record<Property['status'], string> = {
  'Em Captação': 'prospecting',
  'Em Portfólio': 'in_portfolio',
  'Anunciado': 'published',
  'Em Atendimento': 'attending',
  'Em Negociação': 'negotiating',
  'Em Proposta': 'proposal',
  'Em Análise': 'analysis',
  'Em Contrato': 'contract',
  'Alugado': 'rented',
  'Vendido': 'sold',
  'Em Administração': 'administered',
  'Em Rescisão': 'rescission',
  'Disponível': 'available',
  'Inativo': 'inactive'
};

export const mapPropertyDtoToProperty = (dto: PropertyDTO): Property => {
  return {
    id: dto.id,
    displayId: dto.display_id,
    title: dto.title,
    description: dto.description,
    address: {
      street: dto.address.street || '',
      number: dto.address.number || '',
      complement: dto.address.complement || '',
      neighborhood: dto.address.neighborhood || '',
      city: dto.address.city || '',
      state: dto.address.state || '',
      stateCode: dto.address.state_code || dto.address.stateCode || '',
      postalCode: dto.address.postal_code || '',
      country: dto.address.country || 'Brasil',
      countryCode: dto.address.country_code || dto.address.countryCode || 'BR',
    },
    price: dto.listing_type === 'sale' ? (dto.pricing.sale_price?.current_amount || 0) : (dto.pricing.rent_price?.current_amount || 0),
    condominiumFee: dto.pricing.condominium_fee?.current_amount || 0,
    propertyTax: dto.pricing.property_tax?.current_amount || 0,
    type: dto.property_type.charAt(0).toUpperCase() + dto.property_type.slice(1), // Capitalize
    status: propertyStatusMapReverse[dto.status] || 'Disponível',
    beds: dto.features.bedrooms,
    baths: dto.features.bathrooms,
    suites: dto.features.suites,
    parkingSpaces: dto.features.parking_spaces,
    area: dto.areas.total_area_m2,
    amenities: dto.amenities || [],
    image: dto.media?.images?.[0]?.url || 'https://images.unsplash.com/photo-1560518883-ce09059eeffa?auto=format&fit=crop&q=80&w=800&h=500', // Fallback
    ownerId: dto.owner?.id,
    owners: dto.owners?.map(o => ({ id: o.id, percentage: o.percentage })),
    capturingBrokers: dto.capturing_brokers?.map(b => ({ id: b.id, role: b.role as any, creci: b.creci })),
    intermediationContractId: dto.intermediation_contract_id,
    availableFor: dto.available_for,
    interestedLeads: dto.interested_leads?.map(l => ({ id: l.lead_id, date: l.interested_at, source: l.source })),
    activeDealId: dto.active_deal_id,
    partnershipPortfolio: dto.partnership_portfolio,
    publicationStatus: dto.publication_status || 'draft',
    listingType: dto.listing_type || 'sale',
    condition: dto.condition || 'used'
  };
};

export const useProperties = () => {
  const { currentCompany, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();

  const propertiesQuery = useQuery({
    queryKey: ["properties", currentCompany?.id],
    queryFn: async () => {
      const response = await propertyService.getAll();
      const propertiesData = unwrapApiData<PropertyDTO[]>(response);
      return Array.isArray(propertiesData) ? propertiesData.map(mapPropertyDtoToProperty) : [];
    },
    enabled: !!currentCompany?.id && isAuthenticated,
    staleTime: 1000 * 60 * 5,
  });

  const addPropertyMutation = useMutation({
    mutationFn: async (property: Omit<Property, "id">) => {
      const dto: CreatePropertyDTO = {
        title: property.title,
        description: property.description,
        property_type: (property.type || "house").toLowerCase() as any,
        listing_type: "sale", // Default, could be derived from somewhere
        status: (propertyStatusMap[property.status] || "prospecting") as any,
        address: {
          street: property.address.street,
          number: property.address.number,
          complement: property.address.complement,
          neighborhood: property.address.neighborhood,
          city: property.address.city,
          state: property.address.state,
          postal_code: property.address.postalCode,
          country: property.address.country,
        },
        pricing: {
          sale_price: { current_amount: property.price },
          condominium_fee: { current_amount: property.condominiumFee || 0 },
          property_tax: { current_amount: property.propertyTax || 0 },
        },
        areas: {
          total_area_m2: property.area,
          usable_area_m2: property.area,
        },
        features: {
          bedrooms: property.beds,
          bathrooms: property.baths,
          suites: property.suites,
          parking_spaces: property.parkingSpaces,
        },
        media: {
          images: [{ url: property.image, order: 0 }]
        }
      };

      const response = await propertyService.create(dto);
      return mapPropertyDtoToProperty(unwrapApiData(response));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["properties"] });
      toast.success("Imóvel adicionado com sucesso!");
    },
    onError: () => {
      toast.error("Erro ao adicionar imóvel.");
    }
  });

  const updatePropertyStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: Property["status"] }) => {
      const dto: UpdatePropertyDTO = {
        status: (propertyStatusMap[status] || "prospecting") as any
      };
      const response = await propertyService.update(id, dto);
      return mapPropertyDtoToProperty(unwrapApiData(response));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["properties"] });
      toast.success("Status do imóvel atualizado!");
    },
    onError: () => {
      toast.error("Erro ao atualizar status do imóvel.");
    }
  });

  const updatePropertyMutation = useMutation({
    mutationFn: async ({ id, property }: { id: string; property: Partial<Property> }) => {
      const dto: UpdatePropertyDTO = {};
      if (property.title) dto.title = property.title;
      if (property.description) dto.description = property.description;
      if (property.status) dto.status = (propertyStatusMap[property.status] || "prospecting") as any;
      if (property.price !== undefined) {
        dto.pricing = {
          sale_price: { current_amount: property.price }
        };
      }
      
      const response = await propertyService.update(id, dto);
      return mapPropertyDtoToProperty(unwrapApiData(response));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["properties"] });
      toast.success("Imóvel atualizado com sucesso!");
    },
    onError: () => {
      toast.error("Erro ao atualizar imóvel.");
    }
  });

  return {
    properties: propertiesQuery.data || [],
    isLoading: propertiesQuery.isLoading,
    isError: propertiesQuery.isError,
    addProperty: async (property: Omit<Property, "id">) => { await addPropertyMutation.mutateAsync(property) },
    updatePropertyStatus: async (id: string, status: Property["status"]) => { await updatePropertyStatusMutation.mutateAsync({ id, status }) },
    updateProperty: async (id: string, updates: Partial<Property>) => { await updatePropertyMutation.mutateAsync({ id, updates }) },
    refetch: propertiesQuery.refetch,
  };
};
