import React from "react";
import { MessageSquare, Paperclip, Send, Wrench } from "lucide-react";
import { Button } from "../../../ui/button";
import { MediaImage } from "../../../components/MediaImage";
import { getMediaUrl } from "../../../media";
import { ModalHeader } from "./ModalShell";
import type { MaintenanceTicket } from "../../../services/maintenance.service";

interface MaintenanceChatProps {
  selectedItem: MaintenanceTicket;
  isExpanded: boolean;
  toggleExpand: () => void;
  closeModal: () => void;
  modalMutationPending: boolean;
}

export function MaintenanceChat({
  selectedItem,
  isExpanded,
  toggleExpand,
  closeModal,
  modalMutationPending,
}: MaintenanceChatProps) {
  return (
    <>
      <ModalHeader
        title="Atendimento Integrado"
        icon={<MessageSquare className="w-5 h-5" />}
        selectedItem={selectedItem}
        isExpanded={isExpanded}
        toggleExpand={toggleExpand}
        closeModal={closeModal}
        modalMutationPending={modalMutationPending}
      />
      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-muted/50">
        <div className="flex items-center justify-center">
          <span className="px-3 py-1 bg-muted text-muted-foreground text-micro font-bold rounded-full uppercase tracking-wider">Histórico de Mensagens</span>
        </div>

        {/* Atendimento — sem mensagens registradas */}
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <MessageSquare className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm font-bold text-foreground">Nenhuma mensagem registrada</p>
          <p className="text-xs text-muted-foreground">Este atendimento ainda não possui histórico de conversas. Acompanhe o status e os anexos da solicitação.</p>
          {selectedItem.status && (
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-status-warning-soft border border-status-warning/30 px-3 py-1 text-micro font-bold text-status-warning">
              <Wrench className="w-3 h-3" /> Status: {selectedItem.status}
            </span>
          )}
        </div>

        {selectedItem.attachments && selectedItem.attachments.length > 0 && (
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-foreground">
              <Paperclip className="w-4 h-4 text-primary-600" />
              Arquivos enviados pelo cliente ({selectedItem.attachments.length})
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              {selectedItem.attachments.map((attachment, index) => {
                const url = getMediaUrl(attachment);
                if (!url) return null;
                return (
                  <a key={attachment} href={url} target="_blank" rel="noreferrer" className="overflow-hidden rounded-xl border border-border bg-card">
                    <MediaImage src={url} alt={`Arquivo enviado ${index + 1}`} className="h-32 w-full object-cover" fallback={<div className="flex h-32 items-center justify-center text-xs text-muted-foreground">Arquivo indisponível</div>} />
                  </a>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Chat Input */}
      <div className="px-4 py-4 border-t border-border bg-card flex items-center gap-2">
        <Button variant="ghost" size="icon" className="rounded-full text-muted-foreground hover:text-primary-600 hover:bg-primary-50">
          <Paperclip className="w-5 h-5" />
        </Button>
        <input
          type="text"
          placeholder="Digite sua mensagem..."
          className="flex-1 px-4 py-2.5 bg-muted border border-border rounded-full text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
        />
        <Button size="icon" className="rounded-full">
          <Send className="w-4 h-4" />
        </Button>
      </div>
    </>
  );
}
