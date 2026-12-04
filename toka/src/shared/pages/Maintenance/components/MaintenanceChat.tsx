import React, { useState } from "react";
import { CalendarClock, Loader2, MessageSquare, Paperclip, Send, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../../ui/button";
import { NativeSelect } from "../../../ui/native-select";
import { MediaImage } from "../../../components/MediaImage";
import { getMediaUrl } from "../../../media";
import { useOptionalAuthUser } from "../../../context/AuthUserContext";
import { formatISODateBR, formatMoneyBR } from "../../../utils/format";
import { ModalHeader } from "./ModalShell";
import { maintenanceService, type MaintenanceTicket } from "../../../services/maintenance.service";

interface MaintenanceChatProps {
  selectedItem: MaintenanceTicket;
  isExpanded: boolean;
  toggleExpand: () => void;
  closeModal: () => void;
  modalMutationPending: boolean;
  onTicketUpdated?: (ticket: MaintenanceTicket) => void;
}

const TICKET_STATUS_OPTIONS = ["Em Análise", "Em Andamento", "Concluído", "Cancelado"] as const;

export function MaintenanceChat({
  selectedItem,
  isExpanded,
  toggleExpand,
  closeModal,
  modalMutationPending,
  onTicketUpdated,
}: MaintenanceChatProps) {
  const user = useOptionalAuthUser();
  const [messageText, setMessageText] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const comments = selectedItem.comments ?? [];

  const handleStatusChange = async (nextStatus: string) => {
    if (!nextStatus || nextStatus === selectedItem.status || updatingStatus) return;
    setUpdatingStatus(true);
    try {
      const res = await maintenanceService.changeStatus(selectedItem.id, nextStatus);
      const updated = (res as { data?: MaintenanceTicket })?.data ?? { ...selectedItem, status: nextStatus };
      onTicketUpdated?.(updated);
      toast.success(`Status alterado para ${nextStatus}.`);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(msg || "Não foi possível alterar o status deste chamado.");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleSendMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    const body = messageText.trim();
    if (!body || sendingMessage) return;
    setSendingMessage(true);
    try {
      const authorName =
        user?.fullname?.trim() ||
        [user?.firstname, user?.lastname].filter(Boolean).join(" ").trim() ||
        user?.email ||
        "Equipe";
      const res = await maintenanceService.addComment(selectedItem.id, {
        body,
        author_name: authorName,
        author_role: "operator",
      });
      const updated = (res as { data?: MaintenanceTicket })?.data;
      if (updated) {
        onTicketUpdated?.(updated);
      }
      setMessageText("");
      toast.success("Mensagem registrada.");
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(msg || "Não foi possível enviar a mensagem.");
    } finally {
      setSendingMessage(false);
    }
  };

  return (
    <>
      <ModalHeader
        title="Detalhes e Atendimento"
        icon={<MessageSquare className="w-5 h-5" />}
        selectedItem={selectedItem}
        isExpanded={isExpanded}
        toggleExpand={toggleExpand}
        closeModal={closeModal}
        modalMutationPending={modalMutationPending || sendingMessage || updatingStatus}
      />
      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-muted/50">
        {/* Resumo e controle de status */}
        <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground truncate">
                {selectedItem.type} · {selectedItem.category}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {selectedItem.requester} ({selectedItem.profile}) · Prioridade: <strong className="text-foreground">{selectedItem.priority || "Normal"}</strong>
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor={`ticket-status-${selectedItem.id}`} className="text-xs font-medium text-muted-foreground">
                Status
              </label>
              <NativeSelect
                id={`ticket-status-${selectedItem.id}`}
                compact
                value={selectedItem.status}
                disabled={updatingStatus}
                onChange={(e) => void handleStatusChange(e.target.value)}
              >
                {TICKET_STATUS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </NativeSelect>
            </div>
          </div>

          {selectedItem.description && (
            <p className="rounded-xl border border-border bg-muted/40 p-3 text-sm text-foreground whitespace-pre-wrap">
              {selectedItem.description}
            </p>
          )}

          {(selectedItem.scheduled_at || selectedItem.estimated_cost || selectedItem.actual_cost) && (
            <div className="flex flex-wrap gap-4 text-xs text-muted-foreground pt-1 border-t border-border">
              {selectedItem.scheduled_at && (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5 text-primary-600" />
                  Agendado para {formatISODateBR(selectedItem.scheduled_at)}
                </span>
              )}
              {(selectedItem.actual_cost || selectedItem.estimated_cost) ? (
                <span className="inline-flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 text-primary-600" />
                  Custo: <strong className="text-foreground">{formatMoneyBR(selectedItem.actual_cost || selectedItem.estimated_cost || 0, { withSymbol: true })}</strong>
                </span>
              ) : null}
            </div>
          )}
        </section>

        <div className="flex items-center justify-center">
          <span className="px-3 py-1 bg-muted text-muted-foreground text-micro font-bold rounded-full uppercase tracking-wider">Histórico de Mensagens</span>
        </div>

        {comments.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card p-6 text-center">
            <MessageSquare className="h-7 w-7 text-muted-foreground" />
            <p className="text-sm font-bold text-foreground">Nenhuma mensagem registrada</p>
            <p className="text-xs text-muted-foreground">Registre orientações, retornos ao cliente ou observações do atendimento abaixo.</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {comments.map((c) => (
              <div key={c.id} className="rounded-2xl border border-border bg-card p-3.5 shadow-xs">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-foreground">{c.author_name || "Equipe"}</span>
                  <span className="text-muted-foreground">{new Date(c.created_at).toLocaleString("pt-BR")}</span>
                </div>
                <p className="mt-1.5 text-sm text-foreground whitespace-pre-wrap">{c.body}</p>
              </div>
            ))}
          </div>
        )}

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
      <form onSubmit={handleSendMessage} className="px-4 py-4 border-t border-border bg-card flex items-center gap-2">
        <input
          type="text"
          value={messageText}
          onChange={(e) => setMessageText(e.target.value)}
          disabled={sendingMessage}
          placeholder="Registrar mensagem ou atualização do atendimento..."
          className="flex-1 px-4 py-2.5 bg-muted border border-border rounded-full text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
        />
        <Button type="submit" size="icon" className="rounded-full" disabled={!messageText.trim() || sendingMessage} aria-label="Enviar mensagem">
          {sendingMessage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        </Button>
      </form>
    </>
  );
}
