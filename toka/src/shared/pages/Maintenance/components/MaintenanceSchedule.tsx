import React from "react";
import { Calendar, CheckCircle2 } from "lucide-react";
import { Button } from "../../../ui/button";
import { SupplierPicker } from "../../../components/suppliers/SupplierPicker";
import { ModalHeader } from "./ModalShell";
import type { MaintenanceTicket } from "../../../services/maintenance.service";
import type { Supplier } from "../../../services/supplier.service";

interface MaintenanceScheduleProps {
  selectedItem: MaintenanceTicket;
  isExpanded: boolean;
  toggleExpand: () => void;
  closeModal: () => void;
  modalMutationPending: boolean;
  scheduleSupplierId: string;
  setScheduleSupplierId: (id: string) => void;
  setScheduleSupplier: (supplier: Supplier | undefined) => void;
  scheduleDate: string;
  setScheduleDate: (date: string) => void;
  scheduleTime: string;
  setScheduleTime: (time: string) => void;
  scheduleInstructions: string;
  setScheduleInstructions: (instructions: string) => void;
  schedulingTicketId: string | null;
  handleConfirmSchedule: () => Promise<void>;
  contracts: Array<{ id: string; display_id?: string }>;
  navigate: (path: string) => void;
  contractText: (id?: string) => string;
}

export function MaintenanceSchedule({
  selectedItem,
  isExpanded,
  toggleExpand,
  closeModal,
  modalMutationPending,
  scheduleSupplierId,
  setScheduleSupplierId,
  setScheduleSupplier,
  scheduleDate,
  setScheduleDate,
  scheduleTime,
  setScheduleTime,
  scheduleInstructions,
  setScheduleInstructions,
  schedulingTicketId,
  handleConfirmSchedule,
  contracts,
  navigate,
  contractText,
}: MaintenanceScheduleProps) {
  return (
    <>
      <ModalHeader
        title="Gestão da Locação"
        icon={<Calendar className="w-5 h-5" />}
        selectedItem={selectedItem}
        isExpanded={isExpanded}
        toggleExpand={toggleExpand}
        closeModal={closeModal}
        modalMutationPending={modalMutationPending}
      />
      <div className="flex-1 overflow-y-auto p-6 space-y-6">

        <div className="bg-muted border border-border p-4 rounded-xl flex items-center justify-between">
          <div>
            <p className="text-xs text-muted-foreground font-bold uppercase tracking-wider">Contrato Vinculado</p>
            <p className="text-sm font-bold text-primary-600 mt-1">{contractText(selectedItem.contract_id)}</p>
          </div>
          {(() => {
            const linkedContract = contracts.find(c => c.id === selectedItem.contract_id || c.display_id === selectedItem.contract_id);
            return (
              <Button
                variant="outline"
                size="sm"
                disabled={!linkedContract}
                onClick={() => {
                  if (!linkedContract) return;
                  navigate(`/contratos/${linkedContract.id}`);
                  closeModal();
                }}
              >
                Ver Contrato
              </Button>
            );
          })()}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="col-span-2">
            <SupplierPicker
              value={scheduleSupplierId}
              onChange={setScheduleSupplierId}
              onSupplierSelected={setScheduleSupplier}
              required
            />
          </div>

          <div>
            <label htmlFor="schedule-date" className="block text-sm font-bold text-foreground mb-1.5">Data Agendada *</label>
            <input
              id="schedule-date"
              type="date"
              value={scheduleDate}
              onChange={(event) => setScheduleDate(event.target.value)}
              className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
            />
          </div>

          <div>
            <label htmlFor="schedule-time" className="block text-sm font-bold text-foreground mb-1.5">Horário *</label>
            <input
              id="schedule-time"
              type="time"
              value={scheduleTime}
              onChange={(event) => setScheduleTime(event.target.value)}
              className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="maintenance-schedule-instructions" className="block text-sm font-bold text-foreground mb-1.5">Instruções para o Fornecedor/Vistoriador</label>
          <textarea
            id="maintenance-schedule-instructions"
            rows={4}
            value={scheduleInstructions}
            onChange={(event) => setScheduleInstructions(event.target.value)}
            placeholder="Descreva os detalhes do serviço a ser realizado ou itens específicos para a vistoria..."
            className="w-full px-4 py-3 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"
          />
        </div>

        <label className="flex items-center gap-3 p-4 bg-status-ok-soft border border-status-ok/30 rounded-xl cursor-pointer">
          <input type="checkbox" className="w-4 h-4 text-status-ok rounded border-status-ok/40 focus:ring-status-ok" defaultChecked />
          <span className="text-sm font-medium text-status-ok">Notificar o {selectedItem.profile.toLowerCase()} automaticamente por WhatsApp sobre o agendamento.</span>
        </label>

      </div>

      <div className="px-6 py-4 border-t border-border flex gap-3 bg-muted">
        <Button
          variant="outline"
          onClick={closeModal}
          disabled={schedulingTicketId === selectedItem.id}
          className="flex-1"
        >
          Cancelar
        </Button>
        <Button
          onClick={handleConfirmSchedule}
          loading={schedulingTicketId === selectedItem.id}
          loadingText="Confirmando..."
          disabled={schedulingTicketId === selectedItem.id}
          className="flex-2"
        >
          <CheckCircle2 className="w-4 h-4" /> Confirmar Agendamento
        </Button>
      </div>
    </>
  );
}
