import { unwrapApiData } from "../../app/services/api";
import { propertyService, type PropertyDTO, type PropertyFilter } from "../../app/services/property.service";

export type { PropertyDTO, PropertyFilter } from "../../app/services/property.service";

export const propertiesListQueryKey = (filter: PropertyFilter = {}) => ["properties", filter] as const;
export const propertyQueryKey = (id: string) => ["property", id] as const;

export const fetchPropertiesList = async (filter: PropertyFilter = {}): Promise<PropertyDTO[]> => {
  const res = await propertyService.getAll(filter);
  return unwrapApiData<PropertyDTO[]>(res);
};

export const fetchProperty = async (id: string): Promise<PropertyDTO> => {
  const res = await propertyService.getById(id);
  return unwrapApiData<PropertyDTO>(res);
};
