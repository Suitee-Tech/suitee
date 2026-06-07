import type { Property } from "../../data";
import type { PropertyDTO, PropertyStatus as BackendPropertyStatus } from "../../services/property.service";

export const propertyStatusFromBackend: Record<string, Property["status"]> = {
  prospecting: "Em Captação",
  in_portfolio: "Em Portfólio",
  published: "Anunciado",
  attending: "Em Atendimento",
  negotiating: "Em Negociação",
  proposal: "Em Proposta",
  analysis: "Em Análise",
  contract: "Em Contrato",
  rented: "Alugado",
  sold: "Vendido",
  administered: "Em Administração",
  rescission: "Em Rescisão",
  available: "Disponível",
  inactive: "Inativo",
};

export const propertyStatusToBackend: Record<Property["status"], BackendPropertyStatus> = {
  "Em Captação": "prospecting",
  "Em Portfólio": "in_portfolio",
  Anunciado: "published",
  "Em Atendimento": "attending",
  "Em Negociação": "negotiating",
  "Em Proposta": "proposal",
  "Em Análise": "analysis",
  "Em Contrato": "contract",
  Alugado: "rented",
  Vendido: "sold",
  "Em Administração": "administered",
  "Em Rescisão": "rescission",
  Disponível: "available",
  Inativo: "inactive",
};

export const extractPropertyImageFilename = (url?: string): string | undefined => {
  if (!url) return;
  try {
    const u = new URL(url, window.location.origin);
    const parts = u.pathname.split("/").filter(Boolean);
    const idx = parts.indexOf("toca-property-images");
    if (idx === -1) return;
    const rest = parts.slice(idx + 1).join("/");
    return rest || undefined;
  } catch {
    return;
  }
};

const propertyTypeLabelFromBackend: Record<string, Property["type"]> = {
  apartment: "Apartamento",
  house: "Casa",
  land: "Terreno",
  commercial: "Comercial",
};

export const mapPropertyDtoToProperty = (dto: PropertyDTO): Property => {
  const images = dto.media
    ? dto.media.images.map((img, idx) => ({
        url: img.url,
        description: img.description,
        order: img.order ?? idx,
        filename: img.filename ?? extractPropertyImageFilename(img.url),
      }))
    : undefined;

  return {
    id: dto.id,
    displayId: dto.display_id,
    title: dto.title,
    description: dto.description,
    address: {
      street: dto.address.street || "",
      number: dto.address.number || "",
      complement: dto.address.complement || "",
      neighborhood: dto.address.neighborhood || "",
      city: dto.address.city || "",
      state: dto.address.state || "",
      stateCode: dto.address.state_code || dto.address.stateCode || "",
      postalCode: dto.address.postalCode || dto.address.postal_code || "",
      country: dto.address.country || "Brasil",
      countryCode: dto.address.country_code || dto.address.countryCode || "BR",
      latitude: dto.address.latitude,
      longitude: dto.address.longitude,
    },
    price:
      dto.listing_type === "sale"
        ? dto.pricing.sale_price?.current_amount || 0
        : dto.pricing.rent_price?.current_amount || 0,
    condominiumFee: dto.pricing.condominium_fee?.current_amount || 0,
    propertyTax: dto.pricing.property_tax?.current_amount || 0,
    type: propertyTypeLabelFromBackend[String(dto.property_type || "").toLowerCase()] || "Apartamento",
    status: propertyStatusFromBackend[dto.status] || "Disponível",
    beds: dto.features.bedrooms,
    baths: dto.features.bathrooms,
    suites: dto.features.suites,
    parkingSpaces: dto.features.parking_spaces,
    area: dto.areas.total_area_m2,
    amenities: dto.amenities || [],
    image: images?.[0]?.url || dto.media?.images?.[0]?.url || "",
    images,
    videos: dto.media ? dto.media.videos || [] : undefined,
    // Legacy single-owner is a Go zero-value struct ({ id: "" }) when unused.
    // Coerce the empty string to undefined so the `ownerId || owners[0].id`
    // chains downstream fall through to the real `owners[]` entry instead of
    // short-circuiting on "" (which `??` would not catch).
    ownerId: dto.owner?.id || undefined,
    owners: dto.owners ? dto.owners.map((o) => ({ id: o.id, percentage: o.percentage })) : undefined,
    capturingBrokers: dto.capturing_brokers
      ? dto.capturing_brokers.map((b) => ({ id: b.id, role: b.role, creci: b.creci }))
      : undefined,
    intermediationContractId: dto.intermediation_contract_id,
    availableFor: dto.available_for,
    interestedLeads: dto.interested_leads?.map((l) => ({ id: l.lead_id, date: l.interested_at, source: l.source })),
    activeDealId: dto.active_deal_id,
    partnershipPortfolio: dto.partnership_portfolio,
    captureExclusivity: dto.capture_exclusivity || "open",
    publicationStatus: dto.publication_status || "draft",
    listingType: dto.listing_type || "sale",
    condition: dto.condition || "used",
  };
};
