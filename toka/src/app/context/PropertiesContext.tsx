import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Property } from "../data";
import { formatPropertyAddress } from "../data";
import { useAuth } from "./AuthContext";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { propertyService, type CreatePropertyDTO, type PropertyDTO, type UpdatePropertyDTO } from "../services/property.service";
import { partnershipService } from "../services/partnership.service";
import { unwrapApiData } from "../services/api";
import { notifyApiError } from "../services/errorToast";
import { mapPropertyDtoToProperty, propertyStatusToBackend } from "../lib/properties/mappers";
import { mapSharedPropertiesToProperties, mergeOwnedAndShared } from "../lib/partnerships/sharedContent";
import { fetchPropertiesList, propertiesListQueryKey } from "../queries/properties";
import { useLeadsContext } from "./LeadsContext";
import { coerceMoneyBR } from "../utils/format";

type PropertiesContextValue = {
  properties: Property[];
  setProperties: React.Dispatch<React.SetStateAction<Property[]>>;
  fetchProperties: () => Promise<void>;
  // Phase 8 fix — retorna a property criada para que PropertyModal/Wizards
  // possam fazer upload deferred de imagens (precisam do id real). null
  // quando a criação falha.
  addProperty: (property: Omit<Property, "id">) => Promise<Property | null>;
  updateProperty: (id: string, updates: Partial<Property>) => Promise<void>;
  updatePropertyStatus: (id: string, status: Property["status"]) => Promise<void>;
};

const PropertiesContext = createContext<PropertiesContextValue | null>(null);

export function PropertiesProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();
  const { leads, updateLead } = useLeadsContext();

  const [properties, setProperties] = useState<Property[]>([]);

  const fetchProperties = useCallback(async () => {
    const dtos = await queryClient.fetchQuery({
      queryKey: propertiesListQueryKey({ limit: 1000, offset: 0 }),
      queryFn: () => fetchPropertiesList({ limit: 1000, offset: 0 }),
    });
    const mapped = Array.isArray(dtos) ? dtos.map(mapPropertyDtoToProperty) : [];

    // Onda 9 — imóveis compartilhados por parceiros tornam-se cidadãos de
    // primeira classe da carteira. Buscamos só com `shared_content:read` e
    // fundimos na lista (dedup por id; os próprios têm precedência). Falha
    // do compartilhado é tolerada — não pode derrubar a carteira própria.
    if (can("shared_content:read")) {
      try {
        const shared = await partnershipService.getAllSharedProperties();
        const sharedMapped = await mapSharedPropertiesToProperties(shared);
        setProperties(mergeOwnedAndShared(mapped, sharedMapped));
        return;
      } catch (e) {
        notifyApiError(e, { context: "Carregar imóveis compartilhados", silent: true });
      }
    }
    setProperties(mapped);
  }, [can, queryClient]);

  // Reset cached properties when the active company changes to avoid showing
  // listings from the previous tenant during the next fetch.
  const previousCompanyId = useRef<string | undefined>(user?.current_company_id);
  useEffect(() => {
    const next = user?.current_company_id;
    const prev = previousCompanyId.current;
    if (prev && next && prev !== next) {
      setProperties([]);
      queryClient.removeQueries({ queryKey: ["properties"] });
      queryClient.removeQueries({ queryKey: ["property"] });
    }
    previousCompanyId.current = next;
  }, [queryClient, user?.current_company_id]);

  useEffect(() => {
    if (isAuthenticated) return;
    setProperties([]);
    queryClient.removeQueries({ queryKey: ["properties"] });
    queryClient.removeQueries({ queryKey: ["property"] });
  }, [isAuthenticated, queryClient]);

  useEffect(() => {
    if (!isAuthenticated || !user?.current_company_id || permissionsLoading) return;
    const shouldFetch =
      can("properties:read") || can("deals:read") || can("deals:write") || can("shared_content:read");
    if (shouldFetch) {
      fetchProperties().catch((e) => notifyApiError(e, { context: 'Carregar imóveis' }));
    }
  }, [can, fetchProperties, isAuthenticated, permissionsLoading, user?.current_company_id]);

  const propertyTypeMap: Record<string, string> = {
    Apartamento: "apartment",
    Casa: "house",
    Terreno: "land",
    Comercial: "commercial",
    Cobertura: "apartment",
    Studio: "apartment",
    Loft: "apartment",
    "Sítio/Fazenda": "land",
    apartment: "apartment",
    house: "house",
    land: "land",
    commercial: "commercial",
    Apartment: "apartment",
    House: "house",
    Land: "land",
    Commercial: "commercial",
  };

  const addProperty = useCallback(
    async (property: Omit<Property, "id">) => {
      const tempId = `P-TEMP-${Date.now()}`;
      const newProperty: Property = { ...property, id: tempId };
      setProperties((prev) => [newProperty, ...prev]);

      try {
        const backendType = propertyTypeMap[property.type] || "apartment";
        const price = coerceMoneyBR((property as any).price);
        const condominiumFee = coerceMoneyBR((property as any).condominiumFee);
        const propertyTax = coerceMoneyBR((property as any).propertyTax);

        const dto: CreatePropertyDTO = {
          title: property.title,
          description: property.description || property.title,
          status: propertyStatusToBackend[property.status] || "prospecting",
          property_type: backendType as any,
          listing_type: "sale",
          condition: "used",
          publication_status: "draft",
          address: {
            street: property.address.street,
            number: property.address.number,
            complement: property.address.complement || "",
            neighborhood: property.address.neighborhood,
            city: property.address.city,
            state: property.address.state,
            stateCode: property.address.stateCode,
            postalCode: property.address.postalCode,
            country: property.address.country || "Brasil",
            countryCode: property.address.countryCode || "BR",
            formatted_address: formatPropertyAddress(property.address),
            latitude: property.address.latitude || undefined,
            longitude: property.address.longitude || undefined,
          } as any,
          pricing: {
            sale_price: {
              current_amount: price,
              original_amount: price,
              currency: "BRL",
            },
            condominium_fee: condominiumFee > 0
              ? { current_amount: condominiumFee, original_amount: condominiumFee, currency: "BRL" }
              : undefined,
            property_tax: propertyTax > 0
              ? { current_amount: propertyTax, original_amount: propertyTax, currency: "BRL" }
              : undefined,
          },
          areas: { total_area_m2: property.area, usable_area_m2: property.area },
          features: {
            bedrooms: property.beds,
            bathrooms: property.baths,
            suites: property.suites || 0,
            parking_spaces: property.parkingSpaces || 0,
          },
          amenities: property.amenities || [],
          media: {
            images: (() => {
              const imgs =
                (property.images || [])
                  .filter((img) => img.url && !img.url.startsWith("blob:"))
                  .map((img, idx) => ({ url: img.url, description: img.description, order: img.order ?? idx })) || [];
              if (imgs.length > 0) return imgs;
              if (property.image) return [{ url: property.image, order: 0 }];
              return [];
            })(),
            videos: (property.videos || []).filter((v) => v.url),
          },
          owners: property.owners?.map((o) => ({ id: o.id, type: "person", percentage: o.percentage })),
          capturing_brokers: property.capturingBrokers?.map((b) => ({ id: b.id, role: b.role as any, creci: b.creci })),
          intermediation_contract_id: property.intermediationContractId,
          available_for: property.availableFor as any,
          partnership_portfolio: property.partnershipPortfolio,
          capture_exclusivity: property.captureExclusivity || "open",
        };

        const response = await propertyService.create(dto);
        const responseData = unwrapApiData<PropertyDTO>(response);
        const createdProp = mapPropertyDtoToProperty(responseData);

        setProperties((prev) => prev.map((p) => (p.id === tempId ? createdProp : p)));

        if (dto.owners && dto.owners.length > 0) {
          for (const owner of dto.owners) {
            const ownerLead = leads.find((l) => l.id === owner.id);
            if (ownerLead && ownerLead.property !== createdProp.id) {
              await updateLead(owner.id, { property: createdProp.id, leadType: "captacao" });
            }
          }
        }

        toast.success("Imóvel criado com sucesso!");
        return createdProp;
      } catch {
        setProperties((prev) => prev.filter((p) => p.id !== tempId));
        toast.error("Erro ao criar imóvel. Verifique os dados.");
        return null;
      }
    },
    [leads, updateLead],
  );

  const updateProperty = useCallback(
    async (id: string, updates: Partial<Property>) => {
      setProperties((prev) => prev.map((p) => (p.id === id ? { ...p, ...updates } : p)));

      try {
        const oldProp = properties.find((p) => p.id === id);
        if (!oldProp) throw new Error("Property not found");
        const salePrice = coerceMoneyBR((updates as any).price ?? (oldProp as any).price);
        const condoPrice = coerceMoneyBR((updates as any).condominiumFee ?? (oldProp as any).condominiumFee);
        const taxPrice = coerceMoneyBR((updates as any).propertyTax ?? (oldProp as any).propertyTax);

        const dto: UpdatePropertyDTO = {
          title: updates.title !== undefined ? updates.title : oldProp.title,
          description: updates.description !== undefined ? updates.description : oldProp.description || oldProp.title,
          status: propertyStatusToBackend[updates.status !== undefined ? updates.status : oldProp.status] || "prospecting",
          publication_status:
            updates.publicationStatus !== undefined ? updates.publicationStatus : oldProp.publicationStatus || "draft",
          property_type: (propertyTypeMap[updates.type !== undefined ? updates.type : oldProp.type] || "apartment") as any,
          listing_type: updates.listingType !== undefined ? updates.listingType : oldProp.listingType || "sale",
          condition: updates.condition !== undefined ? updates.condition : oldProp.condition || "used",
          address: updates.address
            ? ({
                street: updates.address.street,
                number: updates.address.number,
                complement: updates.address.complement || "",
                neighborhood: updates.address.neighborhood,
                city: updates.address.city,
                state: updates.address.state,
                stateCode: updates.address.stateCode,
                postalCode: updates.address.postalCode,
                country: updates.address.country || "Brasil",
                countryCode: updates.address.countryCode || "BR",
                formatted_address: formatPropertyAddress(updates.address),
                latitude: updates.address.latitude || undefined,
                longitude: updates.address.longitude || undefined,
              } as any)
            : ({
                street: oldProp.address.street,
                number: oldProp.address.number,
                complement: oldProp.address.complement || "",
                neighborhood: oldProp.address.neighborhood,
                city: oldProp.address.city,
                state: oldProp.address.state,
                stateCode: oldProp.address.stateCode,
                postalCode: oldProp.address.postalCode,
                country: oldProp.address.country || "Brasil",
                countryCode: oldProp.address.countryCode || "BR",
                latitude: oldProp.address.latitude || undefined,
                longitude: oldProp.address.longitude || undefined,
              } as any),
          pricing: {
            sale_price: { current_amount: salePrice, original_amount: salePrice, currency: "BRL" },
            condominium_fee:
              updates.condominiumFee !== undefined || oldProp.condominiumFee !== undefined
                ? {
                    current_amount: condoPrice,
                    original_amount: condoPrice,
                    currency: "BRL",
                  }
                : undefined,
            property_tax:
              updates.propertyTax !== undefined || oldProp.propertyTax !== undefined
                ? {
                    current_amount: taxPrice,
                    original_amount: taxPrice,
                    currency: "BRL",
                  }
                : undefined,
          },
          areas: {
            total_area_m2: updates.area !== undefined ? updates.area : oldProp.area,
            usable_area_m2: updates.area !== undefined ? updates.area : oldProp.area,
          },
          features: {
            bedrooms: updates.beds !== undefined ? updates.beds : oldProp.beds,
            bathrooms: updates.baths !== undefined ? updates.baths : oldProp.baths,
            suites: updates.suites !== undefined ? updates.suites : oldProp.suites || 0,
            parking_spaces: updates.parkingSpaces !== undefined ? updates.parkingSpaces : oldProp.parkingSpaces || 0,
          } as any,
          amenities: updates.amenities !== undefined ? updates.amenities : oldProp.amenities,
          media: {
            images:
              updates.images !== undefined
                ? updates.images
                    .filter((img) => img.url && !img.url.startsWith("blob:"))
                    .map((img, idx) => ({ url: img.url, description: img.description, order: img.order ?? idx }))
                : (oldProp.images || [])
                    .filter((img) => img.url && !img.url.startsWith("blob:"))
                    .map((img, idx) => ({ url: img.url, description: img.description, order: img.order ?? idx })),
            videos: updates.videos !== undefined ? updates.videos.filter((v) => v.url) : (oldProp.videos || []).filter((v) => v.url),
          },
          owners: updates.owners !== undefined ? updates.owners.map((o) => ({ id: o.id, type: "person", percentage: o.percentage })) : oldProp.owners?.map((o) => ({ id: o.id, type: "person", percentage: o.percentage })),
          capturing_brokers:
            updates.capturingBrokers !== undefined
              ? updates.capturingBrokers.map((b) => ({ id: b.id, role: b.role as any, creci: b.creci }))
              : oldProp.capturingBrokers?.map((b) => ({ id: b.id, role: b.role as any, creci: b.creci })),
          intermediation_contract_id:
            updates.intermediationContractId !== undefined ? updates.intermediationContractId : oldProp.intermediationContractId,
          available_for: updates.availableFor !== undefined ? (updates.availableFor as any) : (oldProp.availableFor as any),
          partnership_portfolio:
            updates.partnershipPortfolio !== undefined ? updates.partnershipPortfolio : oldProp.partnershipPortfolio,
          capture_exclusivity:
            updates.captureExclusivity !== undefined ? updates.captureExclusivity : oldProp.captureExclusivity,
        };

        await propertyService.update(id, dto);
      } catch (err) {
        notifyApiError(err, { context: 'Atualizar imóvel' });
        fetchProperties().catch((e) => notifyApiError(e, { context: 'Recarregar imóveis', silent: true }));
      }
    },
    [fetchProperties, properties],
  );

  const updatePropertyStatus = useCallback(
    async (id: string, status: Property["status"]) => {
      await updateProperty(id, { status });
    },
    [updateProperty],
  );

  const value = useMemo<PropertiesContextValue>(
    () => ({ properties, setProperties, fetchProperties, addProperty, updateProperty, updatePropertyStatus }),
    [addProperty, fetchProperties, properties, updateProperty, updatePropertyStatus],
  );

  return <PropertiesContext.Provider value={value}>{children}</PropertiesContext.Provider>;
}

export function usePropertiesContext() {
  const ctx = useContext(PropertiesContext);
  if (!ctx) {
    throw new Error("usePropertiesContext must be used within PropertiesProvider");
  }
  return ctx;
}
