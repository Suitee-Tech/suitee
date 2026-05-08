import { useState } from "react";
import { Clock, FileCheck, History, Plus, Users } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { useWsSubscription } from "../../hooks/useWsSubscription";
import type { EsteiraDeal } from "../../context/CRMContext";
import type { DealDTO } from "../../services/deal.service";
import { useDealsContext } from "../../context/DealsContext";
import { formatCurrencyBRL0, parseMoneyBR0 } from "../../utils/format";

type TabType = "proposta" | "partes" | "documentacao" | "analise" | "contrato";

type ProposalTabProps = {
  contract: EsteiraDeal;
  dealDetails: DealDTO | null;
  onRefresh: () => void;
  onGoToTab: (t: TabType) => void;
};

const ROLE_LABEL: Record<string, string> = {
  tenant: "Inquilino",
  buyer: "Comprador",
  owner: "Proprietário",
  guarantor: "Fiador/Avalista",
  witness: "Testemunha",
  spouse: "Cônjuge",
  attorney: "Procurador",
  legal_representative: "Representante legal",
  guardian: "Tutor",
  curator: "Curador",
};

export function ProposalTab({ contract, dealDetails, onRefresh, onGoToTab }: ProposalTabProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [newValue, setNewValue] = useState(contract.value);
  const [paymentMethod, setPaymentMethod] = useState("À Vista");
  const [notes, setNotes] = useState("");
  const { addProposal } = useDealsContext();

  const proposalStatusConfig = {
    DRAFT: { label: "Rascunho", className: "bg-muted text-muted-foreground" },
    SENT: { label: "Enviada", className: "bg-status-info-soft text-status-info" },
    ACCEPTED: { label: "Aceita", className: "bg-status-ok-soft text-status-ok" },
    REJECTED: { label: "Recusada", className: "bg-status-critical-soft text-status-critical" },
    COUNTER_OFFER: { label: "Contraproposta", className: "bg-status-warning-soft text-status-warning" },
  } as const;

  useWsSubscription("proposal_update", (event) => {
    if (event?.payload?.deal_id === contract.id) {
      onRefresh();
    }
  });

  const handleAddProposal = async () => {
    try {
      await addProposal(contract.id, {
        value: Number(newValue),
        payment_method: paymentMethod,
        notes,
        installments: 1,
        down_payment: 0,
      });
      toast.success("Proposta adicionada com sucesso!");
      setIsAdding(false);
      onRefresh();
    } catch (error) {
      console.error(error);
      toast.error("Erro ao adicionar proposta.");
    }
  };

  const proposals = dealDetails?.proposals || [];
  const latestProposal = proposals.length > 0 ? proposals[proposals.length - 1] : null;
  const parties = dealDetails?.parties ?? [];
  const customerRole = dealDetails?.type === "RENT" ? "tenant" : "buyer";
  const primaryCustomer = parties.find((p) => p.role === customerRole && p.is_primary);
  const primaryOwner = parties.find((p) => p.role === "owner" && p.is_primary);
  const acceptedBy = latestProposal?.accepted_by ?? [];
  const isAcceptedBy = (partyId?: string) => !!partyId && acceptedBy.some((a) => a.party_id === partyId);
  const requiredParties = [primaryCustomer, primaryOwner].filter(Boolean) as any[];
  const allRequiredAccepted = requiredParties.length > 0 && requiredParties.every((p) => isAcceptedBy(p.id));
  const missingRequiredPrimaries = !!dealDetails?.parties && (!primaryCustomer || !primaryOwner);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="col-span-2 bg-card p-5 rounded-2xl border border-border shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-bold text-foreground flex items-center gap-2">
              <FileCheck className="w-5 h-5 text-primary-600" />
              Proposta Atual
            </h3>
            {latestProposal && (
              <span className="bg-status-warning-soft text-status-warning text-xs font-bold px-2 py-1 rounded-lg flex items-center gap-1">
                <Clock className="w-3 h-3" /> {new Date(latestProposal.created_at).toLocaleDateString()}
              </span>
            )}
          </div>

          {latestProposal ? (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-muted-foreground">Valor Ofertado</p>
                <p className="text-lg font-bold text-foreground">{formatCurrencyBRL0(latestProposal.value)}</p>
                <span
                  className={clsx(
                    "inline-flex mt-1 text-micro font-bold px-2 py-1 rounded-lg",
                    proposalStatusConfig[latestProposal.status]?.className ?? "bg-muted text-muted-foreground",
                  )}
                >
                  {proposalStatusConfig[latestProposal.status]?.label ?? latestProposal.status}
                </span>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Forma de Pagamento</p>
                <p className="text-sm font-medium text-foreground">{latestProposal.payment_method}</p>
                {latestProposal.notes && (
                  <p className="text-xs text-muted-foreground mt-1 italic">"{latestProposal.notes}"</p>
                )}
              </div>
              {latestProposal.status === "COUNTER_OFFER" && latestProposal.counter_value && (
                <div className="col-span-2">
                  <p className="text-xs text-muted-foreground">Contraproposta do cliente</p>
                  <p className="text-lg font-bold text-status-warning">{formatCurrencyBRL0(latestProposal.counter_value)}</p>
                  {latestProposal.notes && (
                    <p className="text-xs text-muted-foreground italic">"{latestProposal.notes}"</p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="text-center py-4 text-muted-foreground text-sm">Nenhuma proposta registrada.</div>
          )}

          {missingRequiredPrimaries && (
            <div className="mt-4 p-4 bg-status-warning-soft rounded-xl border border-status-warning/30">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-status-warning">Partes primárias pendentes</div>
                  <div className="text-xs text-status-warning mt-1">
                    Defina {ROLE_LABEL[customerRole] ?? customerRole} primário e Proprietário primário para avançar com
                    proposta/contrato.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onGoToTab("partes")}
                  className="px-3 py-2 text-xs font-bold text-status-warning bg-card border border-status-warning/30 rounded-lg hover:bg-status-warning-soft transition-colors"
                >
                  Ir para Partes
                </button>
              </div>
            </div>
          )}

          {latestProposal && requiredParties.length > 0 && (
            <div className="mt-4 p-4 bg-muted rounded-xl border border-border">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold text-foreground">Aceite das partes primárias</p>
                <span
                  className={clsx(
                    "text-micro font-bold px-2 py-1 rounded-lg border",
                    allRequiredAccepted
                      ? "bg-status-ok-soft text-status-ok border-status-ok/30"
                      : "bg-status-warning-soft text-status-warning border-status-warning/30",
                  )}
                >
                  {allRequiredAccepted ? "Unânime" : "Pendente"}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {requiredParties.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-card border border-border"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-foreground truncate">{p.name || p.email || p.id}</div>
                      <div className="text-micro text-muted-foreground truncate">
                        {ROLE_LABEL[p.role] ?? p.role}
                      </div>
                    </div>
                    {isAcceptedBy(p.id) ? (
                      <span className="text-micro font-bold px-2 py-1 rounded-lg bg-status-ok-soft text-status-ok border border-status-ok/30">
                        Aceitou
                      </span>
                    ) : (
                      <span className="text-micro font-bold px-2 py-1 rounded-lg bg-status-warning-soft text-status-warning border border-status-warning/30">
                        Aguardando
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4 flex gap-2">
            <button
              onClick={() => setIsAdding(!isAdding)}
              className="flex-1 bg-primary-600 text-white text-sm font-bold py-2 rounded-lg hover:bg-primary-700 transition-colors flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" /> Nova Proposta
            </button>
            <button
              onClick={() => setShowHistory((v) => !v)}
              className="flex-1 bg-card border border-border text-foreground text-sm font-bold py-2 rounded-lg hover:bg-muted transition-colors flex items-center justify-center gap-2"
            >
              <History className="w-4 h-4" /> Histórico ({proposals.length})
            </button>
          </div>

          {isAdding && (
            <div className="mt-4 p-4 bg-muted rounded-xl border border-border animate-in fade-in slide-in-from-top-2">
              <h4 className="font-bold text-sm text-foreground mb-3">Nova Proposta</h4>
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-medium text-foreground">Valor</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatCurrencyBRL0(newValue)}
                    onChange={(e) => setNewValue(parseMoneyBR0(e.target.value) ?? 0)}
                    className="w-full mt-1 px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-foreground">Forma de pagamento</label>
                  <input
                    type="text"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full mt-1 px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-foreground">Observações</label>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={3}
                    className="w-full mt-1 px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 resize-none"
                  />
                </div>
                <div className="flex justify-end gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => setIsAdding(false)}
                    className="px-3 py-2 text-xs font-bold text-muted-foreground bg-muted rounded-lg hover:bg-background border border-border"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleAddProposal}
                    className="px-3 py-2 text-xs font-bold text-white bg-primary-600 rounded-lg hover:bg-primary-700 flex items-center gap-2"
                  >
                    <Plus className="w-3 h-3" /> Salvar Proposta
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
          <div>
            <h4 className="text-sm font-bold text-foreground mb-2 flex items-center gap-2">
              <Users className="w-4 h-4 text-primary-600" />
              Participantes
            </h4>
            {parties.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nenhuma parte cadastrada.</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-auto pr-1">
                {parties.map((p) => (
                  <div key={p.id} className="flex items-center justify-between px-3 py-2 rounded-xl bg-muted">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-foreground truncate">{p.name || p.email || p.id}</div>
                      <div className="text-micro text-muted-foreground truncate">
                        {ROLE_LABEL[p.role] ?? p.role}
                        {p.is_primary && " • Primário"}
                      </div>
                    </div>
                    {isAcceptedBy(p.id) && (
                      <span className="text-micro font-bold px-2 py-1 rounded-lg bg-status-ok-soft text-status-ok border border-status-ok/30">
                        Aceitou
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {showHistory && (
        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
              <History className="w-4 h-4 text-primary-600" />
              Histórico de Propostas
            </h4>
            <span className="text-caption text-muted-foreground">{proposals.length} registro(s)</span>
          </div>
          {proposals.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhuma proposta registrada.</p>
          ) : (
            <div className="space-y-3 max-h-72 overflow-auto pr-1">
              {proposals
                .slice()
                .reverse()
                .map((p) => (
                  <div key={p.id} className="flex items-start justify-between gap-3 px-3 py-2 rounded-xl bg-muted">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground">
                        {formatCurrencyBRL0(p.value)}{" "}
                        <span className="text-micro text-muted-foreground">
                          • {new Date(p.created_at).toLocaleDateString()}
                        </span>
                      </p>
                      <p className="text-caption text-muted-foreground">
                        {p.payment_method} ·{" "}
                        <span className={clsx(
                          "inline-flex text-micro font-bold px-2 py-0.5 rounded-lg",
                          proposalStatusConfig[p.status]?.className ?? "bg-muted text-muted-foreground",
                        )}>
                          {proposalStatusConfig[p.status]?.label ?? p.status}
                        </span>
                      </p>
                      {p.notes && <p className="text-caption text-muted-foreground mt-1 italic">"{p.notes}"</p>}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
