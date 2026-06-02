import { useQuery } from "@tanstack/react-query";
import {
  portalService,
  type PortalAppointment,
  type PortalCharge,
  type PortalFavoriteIDs,
  type PortalMaintenanceTicket,
  type PortalPropertySummary,
  type PortalTicket,
} from "../services/portal.service";
import type { ChecklistItemDTO } from "../../../shared/services/deal.service";
import { portalKeys } from "./queryKeys";

const enabled = (dealId: string | undefined): dealId is string => Boolean(dealId);

export function usePortalDealProperty(dealId: string | undefined) {
  return useQuery<PortalPropertySummary>({
    queryKey: dealId ? portalKeys.dealProperty(dealId) : ["portal", "deal", "", "property"],
    queryFn: () => portalService.getDealProperty(dealId!),
    enabled: enabled(dealId),
  });
}

export function usePortalDealChecklist(dealId: string | undefined) {
  return useQuery<ChecklistItemDTO[]>({
    queryKey: dealId ? portalKeys.dealChecklist(dealId) : ["portal", "deal", "", "checklist"],
    queryFn: async () => {
      const data = await portalService.getDealChecklist(dealId!);
      return Array.isArray(data) ? (data as ChecklistItemDTO[]) : [];
    },
    enabled: enabled(dealId),
  });
}

export function usePortalDealCharges(dealId: string | undefined) {
  return useQuery<PortalCharge[]>({
    queryKey: dealId ? portalKeys.dealCharges(dealId) : ["portal", "deal", "", "charges"],
    queryFn: () => portalService.getDealCharges(dealId!),
    enabled: enabled(dealId),
  });
}

export function usePortalDealTickets(dealId: string | undefined) {
  return useQuery<PortalTicket[]>({
    queryKey: dealId ? portalKeys.dealTickets(dealId) : ["portal", "deal", "", "tickets"],
    queryFn: () => portalService.getDealTickets(dealId!),
    enabled: enabled(dealId),
  });
}

export function usePortalDealMaintenance(dealId: string | undefined) {
  return useQuery<PortalMaintenanceTicket[]>({
    queryKey: dealId ? portalKeys.dealMaintenance(dealId) : ["portal", "deal", "", "maintenance"],
    queryFn: () => portalService.getDealMaintenance(dealId!),
    enabled: enabled(dealId),
  });
}

export function usePortalDealAppointments(dealId: string | undefined) {
  return useQuery<PortalAppointment[]>({
    queryKey: dealId ? portalKeys.dealAppointments(dealId) : ["portal", "deal", "", "appointments"],
    queryFn: () => portalService.getDealAppointments(dealId!),
    enabled: enabled(dealId),
  });
}

export function usePortalDealFavorites(dealId: string | undefined) {
  return useQuery<PortalFavoriteIDs>({
    queryKey: dealId ? portalKeys.dealFavorites(dealId) : ["portal", "deal", "", "favorites"],
    queryFn: () => portalService.getDealFavorites(dealId!),
    enabled: enabled(dealId),
  });
}
