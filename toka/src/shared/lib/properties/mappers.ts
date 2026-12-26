import type { Property, PropertyLegal } from "../../data";
import type {
  PropertyDTO,
  PropertyLegalDTO,
  PropertyStatus as BackendPropertyStatus,
} from "../../services/property.service";
import { getMediaUrl } from "../../media";
import { resolvePropertyListingType } from "../../utils/listingPrice";

export function buildPropertyLegalDto(
  next?: PropertyLegal,
  prev?: PropertyLegal,
): PropertyLegalDTO | undefined {
  const registrationNumber = next?.registrationNumber?.trim() || "";
  const notaryOffice = next?.notaryOffice?.trim() || "";
  const deedStatus = next?.deedStatus?.trim() || prev?.deedStatus?.trim() || "";
  if (!registrationNumber && !notaryOffice && !deedStatus) {
    return undefined;
  }
  return {
    ...(registrationNumber ? { registration_number: registrationNumber } : {}),
    ...(notaryOffice ? { notary_office: notaryOffice } : {}),
    ...(deedStatus ? { deed_status: deedStatus } : {}),
  };
}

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

const normalizeValidTimestamp = (raw?: string): string | undefined => {
  if (!raw || typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("0001-")) return undefined;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime()) || parsed.getUTCFullYear() < 1900) return undefined;
  return trimmed;
};

export const mapPropertyDtoToProperty = (dto: PropertyDTO): Property => {
  // Go serializa slices vazios com `omitempty`. Assim, um imóvel sem fotos
  // pode chegar como `media: {}` (principalmente registros antigos). Trate o
  // wire como não confiável para que um único item legado não derrube toda a
  // listagem em `dtos.map(mapPropertyDtoToProperty)`.
  const mediaImages = Array.isArray(dto.media?.images) ? dto.media.images : [];
  const mediaVideos = Array.isArray(dto.media?.videos) ? dto.media.videos : [];
  const images = mediaImages
    .filter((img) => img && typeof img.url === "string")
    .map((img, idx) => {
      const url = getMediaUrl(img.url);
      return {
        url,
        description: img.description,
        order: img.order ?? idx,
        filename: img.filename ?? extractPropertyImageFilename(url),
      };
    })
    .filter((img) => Boolean(img.url));

  const address = dto.address || ({} as PropertyDTO["address"]);
  const pricing = dto.pricing || ({} as PropertyDTO["pricing"]);
  const areas = dto.areas || ({} as PropertyDTO["areas"]);
  const features = dto.features || ({} as PropertyDTO["features"]);

  const salePrice = pricing.sale_price?.current_amount || 0;
  const rentPrice = pricing.rent_price?.current_amount || 0;
  const effectiveListingType = resolvePropertyListingType(dto.available_for, dto.listing_type);
  const rawLegal = dto.legal as
    | (PropertyLegalDTO & { registrationNumber?: string; notaryOffice?: string; deedStatus?: string })
    | undefined;
  const registrationNumber = rawLegal?.registration_number?.trim() || rawLegal?.registrationNumber?.trim() || "";
  const notaryOffice = rawLegal?.notary_office?.trim() || rawLegal?.notaryOffice?.trim() || "";
  const deedStatus = rawLegal?.deed_status?.trim() || rawLegal?.deedStatus?.trim() || "";
  const legal: PropertyLegal | undefined =
    registrationNumber || notaryOffice || deedStatus
      ? {
          ...(registrationNumber ? { registrationNumber } : {}),
          ...(notaryOffice ? { notaryOffice } : {}),
          ...(deedStatus ? { deedStatus } : {}),
        }
      : undefined;

  return {
    id: dto.id,
    displayId: dto.display_id,
    title: dto.title,
    description: dto.description,
    address: {
      street: address.street || "",
      number: address.number || "",
      complement: address.complement || "",
      neighborhood: address.neighborhood || "",
      city: address.city || "",
      state: address.state || "",
      stateCode: address.state_code || address.stateCode || "",
      postalCode: address.postalCode || address.postal_code || "",
      country: address.country || "Brasil",
      countryCode: address.country_code || address.countryCode || "BR",
      latitude: address.latitude,
      longitude: address.longitude,
    },
    price: effectiveListingType === "rent" ? rentPrice : salePrice,
    salePrice,
    saleOriginalPrice: pricing.sale_price?.original_amount || undefined,
    rentPrice,
    rentOriginalPrice: pricing.rent_price?.original_amount || undefined,
    condominiumFee: pricing.condominium_fee?.current_amount || 0,
    propertyTax: pricing.property_tax?.current_amount || 0,
    type: propertyTypeLabelFromBackend[String(dto.property_type || "").toLowerCase()] || "Apartamento",
    status: propertyStatusFromBackend[dto.status] || "Disponível",
    beds: features.bedrooms || 0,
    baths: features.bathrooms || 0,
    suites: features.suites || 0,
    parkingSpaces: features.parking_spaces || 0,
    area: areas.total_area_m2 || 0,
    amenities: Array.isArray(dto.amenities) ? dto.amenities : [],
    image: images[0]?.url || "",
    images,
    videos: mediaVideos,
    // Legacy single-owner is a Go zero-value struct ({ id: "" }) when unused.
    // Coerce the empty string to undefined so the `ownerId || owners[0].id`
    // chains downstream fall through to the real `owners[]` entry instead of
    // short-circuiting on "" (which `??` would not catch).
    ownerId: dto.owner?.id || undefined,
    owners: Array.isArray(dto.owners)
      ? dto.owners.map((o) => ({
          id: o.id,
          percentage: o.percentage,
          since: normalizeValidTimestamp(o.since),
        }))
      : undefined,
    capturingBrokers: Array.isArray(dto.capturing_brokers)
      ? dto.capturing_brokers.map((b) => ({
          id: b.id,
          role: b.role,
          creci: b.creci,
          commissionPct: b.commission_pct,
          capturedAt: normalizeValidTimestamp(b.captured_at),
        }))
      : undefined,
    intermediationContractId: dto.intermediation_contract_id,
    availableFor: Array.isArray(dto.available_for) ? dto.available_for : undefined,
    acceptedGuarantees: Array.isArray(dto.accepted_guarantees) ? dto.accepted_guarantees : undefined,
    guaranteeNotes: dto.guarantee_notes || undefined,
    interestedLeads: Array.isArray(dto.interested_leads)
      ? dto.interested_leads.map((l) => ({ id: l.lead_id, date: l.interested_at, source: l.source }))
      : undefined,
    activeDealId: dto.active_deal_id,
    partnershipPortfolio: dto.partnership_portfolio,
    captureExclusivity: dto.capture_exclusivity || "open",
    legal,
    publicationStatus: dto.publication_status || "draft",
    listingType: effectiveListingType,
    condition: dto.condition || "used",
  };
};
