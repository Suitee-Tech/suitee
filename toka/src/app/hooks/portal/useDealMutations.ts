import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  portalService,
  type CreateAppointmentRequest,
  type CreateMaintenanceTicketRequest,
  type CreateTicketRequest,
  type PortalAppointment,
  type PortalMaintenanceTicket,
  type PortalTicket,
  type PortalTicketComment,
} from "../../services/portal.service";
import { portalKeys } from "./queryKeys";

/**
 * Each mutation invalidates the smallest set of queries that observably depends
 * on the server change: the affected sub-resource AND the deal detail (since
 * the backend often returns updated counters/status on the parent deal).
 */

export function useUploadChecklistItem(dealId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, file }: { itemId: string; file?: File | null }) =>
      portalService.uploadChecklistItem(dealId!, itemId, file ?? null),
    onSuccess: () => {
      if (!dealId) return;
      qc.invalidateQueries({ queryKey: portalKeys.dealChecklist(dealId) });
      qc.invalidateQueries({ queryKey: portalKeys.deal(dealId) });
      qc.invalidateQueries({ queryKey: portalKeys.deals() });
    },
  });
}

export function useAcceptProposal(dealId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (proposalId: string) => portalService.acceptProposal(dealId!, proposalId),
    onSuccess: () => {
      if (!dealId) return;
      qc.invalidateQueries({ queryKey: portalKeys.deal(dealId) });
      qc.invalidateQueries({ queryKey: portalKeys.deals() });
    },
  });
}

export function useRejectProposal(dealId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ proposalId, reason, counterValue }: { proposalId: string; reason?: string; counterValue?: number }) =>
      portalService.rejectProposal(dealId!, proposalId, reason, counterValue),
    onSuccess: () => {
      if (!dealId) return;
      qc.invalidateQueries({ queryKey: portalKeys.deal(dealId) });
      qc.invalidateQueries({ queryKey: portalKeys.deals() });
    },
  });
}

export function useCreateDealAppointment(dealId: string | undefined) {
  const qc = useQueryClient();
  return useMutation<PortalAppointment, Error, CreateAppointmentRequest>({
    mutationFn: (req) => portalService.createDealAppointment(dealId!, req),
    onSuccess: () => {
      if (!dealId) return;
      qc.invalidateQueries({ queryKey: portalKeys.dealAppointments(dealId) });
      qc.invalidateQueries({ queryKey: portalKeys.deal(dealId) });
    },
  });
}

export function useCreateDealMaintenance(dealId: string | undefined) {
  const qc = useQueryClient();
  return useMutation<PortalMaintenanceTicket, Error, CreateMaintenanceTicketRequest>({
    mutationFn: (req) => portalService.createDealMaintenance(dealId!, req),
    onSuccess: () => {
      if (!dealId) return;
      qc.invalidateQueries({ queryKey: portalKeys.dealMaintenance(dealId) });
      qc.invalidateQueries({ queryKey: portalKeys.deal(dealId) });
    },
  });
}

export function useCreateDealTicket(dealId: string | undefined) {
  const qc = useQueryClient();
  return useMutation<PortalTicket, Error, CreateTicketRequest>({
    mutationFn: (req) => portalService.createDealTicket(dealId!, req),
    onSuccess: () => {
      if (!dealId) return;
      qc.invalidateQueries({ queryKey: portalKeys.dealTickets(dealId) });
      qc.invalidateQueries({ queryKey: portalKeys.deal(dealId) });
    },
  });
}

export function useAddTicketComment(ticketId: string | undefined, dealId?: string) {
  const qc = useQueryClient();
  return useMutation<
    PortalTicketComment,
    Error,
    { content: string; attachments?: string[]; clientRequestId?: string }
  >({
    // Issue #453: o caller é responsável por gerar/passar o
    // clientRequestId quando quiser ativar dedup. Não geramos aqui
    // porque um retry interno da mutation (network failure) precisa
    // reusar o mesmo crid — gerar no onMutate quebraria essa garantia.
    mutationFn: ({ content, attachments, clientRequestId }) =>
      portalService.addTicketComment(ticketId!, content, attachments, clientRequestId),
    onSuccess: () => {
      if (ticketId) qc.invalidateQueries({ queryKey: portalKeys.ticket(ticketId) });
      if (dealId) qc.invalidateQueries({ queryKey: portalKeys.dealTickets(dealId) });
    },
  });
}

export function useToggleDealFavorite(dealId: string | undefined) {
  const qc = useQueryClient();
  return useMutation<void, Error, { propertyId: string; favorite: boolean }>({
    mutationFn: async ({ propertyId, favorite }) => {
      if (favorite) {
        await portalService.addDealFavorite(dealId!, propertyId);
      } else {
        await portalService.removeDealFavorite(dealId!, propertyId);
      }
    },
    onSuccess: () => {
      if (!dealId) return;
      qc.invalidateQueries({ queryKey: portalKeys.dealFavorites(dealId) });
      qc.invalidateQueries({ queryKey: portalKeys.deal(dealId) });
    },
  });
}
