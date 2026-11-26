import type { MaintenanceTicket } from "../../services/maintenance.service";

export type ModalState = 'none' | 'chat' | 'cobranca' | 'agendamento' | 'nova';

export interface PanelDraft {
  activeModal: ModalState;
  ticket: MaintenanceTicket | null;
  schedule: { supplierId: string; date: string; time: string; instructions: string };
}
