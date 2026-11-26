import React from "react";
import { DollarSign } from "lucide-react";
import { clsx } from "clsx";
import { Button } from "../../../ui/button";
import { MoneyInput } from "../../../ui/money-input";
import { ModalHeader } from "./ModalShell";
import type { MaintenanceTicket, AdvancedBy, BillingTarget, PayerRole } from "../../../services/maintenance.service";
import type { Charge } from "../../../services/charge.service";
import type { OwnerTransfer } from "../../../services/transfer.service";
import { formatCompetencia, formatISODateBR, formatMoneyBR } from "../../../utils/format";

interface BillingDestinationOption {
  id: BillingTarget;
  label: string;
  available: boolean;
  hint: string;
}

interface MaintenanceBillingProps {
  selectedItem: MaintenanceTicket;
  isExpanded: boolean;
  toggleExpand: () => void;
  closeModal: () => void;
  modalMutationPending: boolean;

  cobrancaValor: number | null;
  setCobrancaValor: (v: number | null) => void;
  cobrancaDesc: string;
  setCobrancaDesc: (v: string) => void;
  cobrancaPayerRole: PayerRole;
  setCobrancaPayerRole: (v: PayerRole) => void;
  cobrancaTarget: BillingTarget;
  setCobrancaTarget: (v: BillingTarget) => void;
  cobrancaAdvancedBy: AdvancedBy;
  setCobrancaAdvancedBy: (v: AdvancedBy) => void;
  cobrancaSubmitting: boolean;
  schedulingTicketId: string | null;

  billingContractLabel: string;
  billingPartyLabel: string;
  destinationsLoading: boolean;
  destinationOptions: BillingDestinationOption[];
  destinationBlocked: boolean;
  billingNature: { movement: boolean; message: string };
  billingPreview: string | null;

  handleCreateCobranca: () => Promise<void>;
}

export function MaintenanceBilling({
  selectedItem,
  isExpanded,
  toggleExpand,
  closeModal,
  modalMutationPending,
  cobrancaValor,
  setCobrancaValor,
  cobrancaDesc,
  setCobrancaDesc,
  cobrancaPayerRole,
  setCobrancaPayerRole,
  cobrancaTarget,
  setCobrancaTarget,
  cobrancaAdvancedBy,
  setCobrancaAdvancedBy,
  cobrancaSubmitting,
  schedulingTicketId,
  billingContractLabel,
  billingPartyLabel,
  destinationsLoading,
  destinationOptions,
  destinationBlocked,
  billingNature,
  billingPreview,
  handleCreateCobranca,
}: MaintenanceBillingProps) {
  return (
    <>
      <ModalHeader
        title="Integração Financeira"
        icon={<DollarSign className="w-5 h-5" />}
        selectedItem={selectedItem}
        isExpanded={isExpanded}
        toggleExpand={toggleExpand}
        closeModal={closeModal}
        modalMutationPending={modalMutationPending}
      />
      <div className="flex-1 overflow-y-auto p-6 space-y-6">

        <div className="bg-primary-50 border border-primary-100 p-4 rounded-xl">
          <h3 className="text-sm font-bold text-primary-900 mb-1">Lançamento de Cobrança</h3>
          <p className="text-xs text-primary-700">
            Defina quem será o responsável pelo custo deste serviço. O sistema "Automático" irá gerar a cobrança no módulo financeiro.
          </p>
        </div>

        <div>
          <label className="block text-sm font-bold text-foreground mb-1.5">Valor do Serviço *</label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-bold">R$</span>
            <MoneyInput
              placeholder="0,00"
              value={cobrancaValor ?? undefined}
              onChange={(v) => setCobrancaValor(v ?? null)}
              className="w-full pl-10 pr-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
            />
          </div>
        </div>

        {/* Contexto do lançamento */}
        <div className="rounded-xl border border-border bg-muted p-4 text-xs space-y-1">
          <p className="text-micro font-bold uppercase tracking-wider text-muted-foreground">Destino do lançamento</p>
          <p className="text-foreground">
            <span className="font-bold">Contrato:</span> {billingContractLabel}
          </p>
          <p className="text-foreground">
            <span className="font-bold">Imóvel:</span> {selectedItem.property_title || "não informado"}
          </p>
          <p className="text-foreground">
            <span className="font-bold">Parte responsável:</span> {billingPartyLabel}
          </p>
        </div>

        <div className="space-y-3">
          <label className="block text-sm font-bold text-foreground mb-1.5">Responsabilidade Financeira *</label>

          <label className="flex items-start gap-3 p-4 bg-card border border-border rounded-xl cursor-pointer hover:border-primary-600 transition-colors group">
            <input
              type="radio"
              name="charge_target"
              value="tenant"
              checked={cobrancaPayerRole === 'tenant'}
              onChange={() => setCobrancaPayerRole('tenant')}
              className="mt-0.5 text-primary-600 focus:ring-primary-600 border-border"
            />
            <div className="min-w-0">
              <span className="block text-sm font-bold text-foreground group-hover:text-primary-700">Cobrar do Inquilino</span>
              <span className="block text-xs text-muted-foreground mt-1">
                Soma o valor na próxima cobrança em aberto de {billingPartyLabel}, discriminado na composição.
              </span>
            </div>
          </label>

          <label className="flex items-start gap-3 p-4 bg-card border border-border rounded-xl cursor-pointer hover:border-primary-600 transition-colors group">
            <input
              type="radio"
              name="charge_target"
              value="owner"
              checked={cobrancaPayerRole === 'owner'}
              onChange={() => setCobrancaPayerRole('owner')}
              className="mt-0.5 text-primary-600 focus:ring-primary-600 border-border"
            />
            <div className="min-w-0">
              <span className="block text-sm font-bold text-foreground group-hover:text-primary-700">Descontar do Proprietário</span>
              <span className="block text-xs text-muted-foreground mt-1">
                Abate o valor no próximo repasse pendente ao proprietário do imóvel. Não gera cobrança ao inquilino.
              </span>
            </div>
          </label>
        </div>

        <div className="space-y-3">
          <label className="block text-sm font-bold text-foreground mb-1.5">Quem pagou o serviço *</label>
          <div className="grid grid-cols-3 gap-2">
            {([
              { id: 'imobiliaria' as AdvancedBy, label: 'Imobiliária' },
              { id: 'proprietario' as AdvancedBy, label: 'Proprietário' },
              { id: 'inquilino' as AdvancedBy, label: 'Inquilino' },
            ]).map((option) => (
              <label
                key={option.id}
                className={clsx(
                  'flex cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-2 text-label transition-colors',
                  cobrancaAdvancedBy === option.id
                    ? 'border-primary-600 bg-primary-50 font-bold text-primary-700'
                    : 'border-border bg-card text-muted-foreground hover:border-primary-600',
                )}
              >
                <input
                  type="radio"
                  name="advanced_by"
                  value={option.id}
                  checked={cobrancaAdvancedBy === option.id}
                  onChange={() => setCobrancaAdvancedBy(option.id)}
                  className="sr-only"
                />
                {option.label}
              </label>
            ))}
          </div>
          <p className={clsx('text-caption', billingNature.movement ? 'text-muted-foreground' : 'font-bold text-status-warning')}>
            {billingNature.message}
          </p>
        </div>

        {/* Destino do lançamento financeiro */}
        <div className="space-y-3">
          <label className="block text-sm font-bold text-foreground mb-1.5">Como lançar no financeiro *</label>
          {destinationOptions.map((option) => {
            const disabled = !option.available || destinationsLoading;
            return (
              <label
                key={option.id}
                aria-disabled={disabled}
                className={clsx(
                  "flex items-start gap-3 p-4 bg-card border rounded-xl transition-colors",
                  disabled ? "border-border opacity-60 cursor-not-allowed" : "border-border cursor-pointer hover:border-primary-600 group",
                  !disabled && cobrancaTarget === option.id && "border-primary-600 ring-1 ring-primary-600/30",
                )}
              >
                <input
                  type="radio"
                  name="billing_target"
                  value={option.id}
                  checked={cobrancaTarget === option.id}
                  disabled={disabled}
                  onChange={() => setCobrancaTarget(option.id)}
                  className="mt-0.5 text-primary-600 focus:ring-primary-600 border-border disabled:cursor-not-allowed"
                />
                <div className="min-w-0">
                  <span className={clsx("block text-sm font-bold", disabled ? "text-muted-foreground" : "text-foreground group-hover:text-primary-700")}>
                    {option.label}
                  </span>
                  <span className="block text-xs text-muted-foreground mt-1">{option.hint}</span>
                  {!disabled && cobrancaTarget === option.id && billingPreview && (
                    <span className="mt-1.5 block text-xs font-medium text-primary-700">{billingPreview}</span>
                  )}
                </div>
              </label>
            );
          })}
          {destinationsLoading && <p className="text-caption text-muted-foreground">Verificando o que o contrato permite…</p>}
          <p className="text-caption text-muted-foreground">
            {cobrancaPayerRole === 'owner'
              ? 'Se o custo final for menor que o retido, a diferença volta no próximo repasse pendente — sem repasse seguinte, é paga ao proprietário como crédito avulso.'
              : 'Se o custo final for menor que o cobrado, a diferença vira desconto na próxima cobrança em aberto — sem cobrança seguinte, é devolvida ao inquilino como crédito avulso.'}
          </p>
          {destinationBlocked && (
            <p className="text-caption font-bold text-status-warning">
              O contrato não permite este lançamento agora. A cobrança avulsa continua válida.
            </p>
          )}
        </div>

        <div>
          <label className="block text-sm font-bold text-foreground mb-1.5">Descrição na Fatura</label>
          <input
            type="text"
            value={cobrancaDesc}
            onChange={(e) => setCobrancaDesc(e.target.value)}
            placeholder={`Serviço de ${selectedItem.category} - OS ${selectedItem.id}`}
            className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
          />
        </div>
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
          onClick={handleCreateCobranca}
          loading={cobrancaSubmitting}
          loadingText="Lançando..."
          disabled={cobrancaValor === null || destinationBlocked}
          className="flex-2"
        >
          <DollarSign className="w-4 h-4" /> Lançar no Financeiro
        </Button>
      </div>
    </>
  );
}
