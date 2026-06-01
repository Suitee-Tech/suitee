import { useQuery } from "@tanstack/react-query";
import { fetchPropertiesList, fetchProperty, propertiesListQueryKey, propertyQueryKey, type PropertyFilter } from "./queries";

export function usePropertyQuery(id: string | undefined) {
  return useQuery({
    queryKey: id ? propertyQueryKey(id) : (["property", ""] as const),
    queryFn: () => fetchProperty(id ?? ""),
    enabled: Boolean(id),
  });
}

export function usePropertiesQuery(filter: PropertyFilter = {}) {
  return useQuery({
    queryKey: propertiesListQueryKey(filter),
    queryFn: () => fetchPropertiesList(filter),
  });
}

