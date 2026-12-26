import type { ReactNode } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { clsx } from "clsx";
import type {
  DealGuarantee,
  GuaranteeBillingChannel,
  GuaranteeCommissionKind,
  GuaranteeSubtype,
  GuaranteeType,
} from "../../../../../shared/services/guarantee.service";
import {
  GUARANTEE_BILLING_CHANNEL_OPTIONS,
  GUARANTEE_SUBTYPE_OPTIONS,
  type GuaranteeCatalogItem,
  type PackagePriceSimulation,
} from "../../../../../shared/lib/guaranteePricing";
import { formatGuaranteeTypeLabel } from "../../../../../shared/components/contracts/ContractGuaranteeCard";
import { Button } from "../../../../../shared/ui/button";
import { MoneyInput } from "../../../../../shared/ui/money-input";
import { NativeSelect } from "../../../../../shared/ui/native-select";
import { formatCurrencyBRL } from "../../../../../shared/utils/format";

interface GuaranteeModalityFieldsProps {
  active: DealGuarantee | null;
  selectedType: GuaranteeType;
  selectedCatalog?: GuaranteeCatalogItem;
  subtype: GuaranteeSubtype;
  onChangeSubtype: (value: GuaranteeSubtype) => void;
  billingChannel: GuaranteeBillingChannel;
  onChangeBillingChannel: (value: GuaranteeBillingChannel) => void;
  chargeMonthly: boolean;
  onChangeChargeMonthly: (value: boolean) => void;
  providerName: string;
  onChangeProviderName: (value: string) => void;
  totalAmount: number | undefined;
  onChangeTotalAmount: (value: number | undefined) => void;
  installmentAmount: number | undefined;
  onChangeInstallmentAmount: (value: number | undefined) => void;
  installments: number;
  onChangeInstallments: (value: number) => void;
  policyOrRef: string;
  onChangePolicyOrRef: (value: string) => void;
  savingsAccountSummary: string;
  onChangeSavingsAccountSummary: (value: string) => void;
  registrationNumber: string;
  onChangeRegistrationNumber: (value: string) => void;
  notaryOffice: string;
  onChangeNotaryOffice: (value: string) => void;
  validFrom: string;
  onChangeValidFrom: (value: string) => void;
  validUntil: string;
  onChangeValidUntil: (value: string) => void;
  commissionKind: GuaranteeCommissionKind;
  onChangeCommissionKind: (value: GuaranteeCommissionKind) => void;
  commissionAmount: number | undefined;
  onChangeCommissionAmount: (value: number | undefined) => void;
  simulation: PackagePriceSimulation;
  depositCapPct: number;
  isSwitchingType: boolean;
  noAcceptedOverlap: boolean;
  canWrite: boolean;
  saving: boolean;
  showWorkflow: boolean;
  onToggleWorkflow: () => void;
  onSave: () => void;
}

export function GuaranteeModalityFields(props: GuaranteeModalityFieldsProps) {
  const {
    active,
    selectedType,
    selectedCatalog,
    subtype,
    billingChannel,
    chargeMonthly,
    simulation,
    depositCapPct,
    isSwitchingType,
    noAcceptedOverlap,
    canWrite,
    saving,
    showWorkflow,
  } = props;

  const hasProvider =
    selectedType === "SEGURO_FIANCA" ||
    selectedType === "GARANTIA_DIGITAL" ||
    selectedType === "TITULO_CAPITALIZACAO" ||
    selectedType === "CARTA_FIANCA_BANCARIA" ||
    selectedType === "CESSAO_FIDUCIARIA";
  const hasValidityDates =
    selectedType === "SEGURO_FIANCA" ||
    selectedType === "TITULO_CAPITALIZACAO" ||
    selectedType === "GARANTIA_DIGITAL" ||
    selectedType === "CARTA_FIANCA_BANCARIA";

  return (
    <>
      {isSwitchingType && active && (
        <div className="flex items-start gap-2.5 rounded-xl border border-status-warning/30 bg-status-warning-soft px-3.5 py-3 text-xs text-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-status-warning" />
          <div>
            <strong>Troca de garantia (Art. 37):</strong> ao salvar, a garantia atual (
            {formatGuaranteeTypeLabel(active.type, active.subtype)}) será inativada e preservada no histórico antes de ativar{" "}
            {selectedCatalog?.label}. Os documentos pessoais já aprovados do inquilino não são perdidos.
          </div>
        </div>
      )}

      {selectedType === "CAUCAO" && subtype === "IMOVEL" && (
        <LegalCallout tone="warning">
          <strong>Atenção (STJ):</strong> imóvel único declarado como bem de família é impenhorável e pode inviabilizar a execução da caução. Recomenda-se matrícula atualizada (até 30 dias) e averbação no Cartório de RI.
        </LegalCallout>
      )}
      {selectedType === "FIADOR" && (
        <LegalCallout tone="info">
          <strong>Outorga conjugal (Súmula 332 STJ):</strong> fiador(a) pessoa física exige assinatura do cônjuge — apenas separação <em>convencional</em> dispensa (separação obrigatória ainda exige). Garanta o papel <code>fiador</code> em Partes e Signatários.
        </LegalCallout>
      )}
      {selectedType === "SEM_GARANTIA" && (
        <LegalCallout tone="warning">
          <strong>Art. 42 e Art. 59 §1º IX:</strong> sem garantia é permitido cobrar o aluguel antecipadamente até o 6º dia útil do mês vincendo e requerer despejo liminar (mediante caução judicial de 3 meses pelo locador). <em>Locações por temporada (até 90 dias, Art. 48–50) podem cobrar antecipado mesmo com garantia.</em>
        </LegalCallout>
      )}

      <div className="rounded-xl border border-border bg-muted/25 p-4 space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {selectedType === "CAUCAO" && (
            <div className="sm:col-span-2 lg:col-span-1">
              <label htmlFor="guarantee-subtype" className="mb-1 block text-xs font-medium text-muted-foreground">
                Subtipo da caução
              </label>
              <NativeSelect
                id="guarantee-subtype"
                value={subtype}
                onChange={(e) => props.onChangeSubtype(e.target.value as GuaranteeSubtype)}
                disabled={!canWrite}
              >
                {GUARANTEE_SUBTYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}

          {selectedCatalog?.supportsMonthlyInstallment && (
            <div>
              <label htmlFor="guarantee-billing-channel" className="mb-1 block text-xs font-medium text-muted-foreground">
                Canal de cobrança
              </label>
              <NativeSelect
                id="guarantee-billing-channel"
                value={billingChannel}
                onChange={(e) => {
                  const next = e.target.value as GuaranteeBillingChannel;
                  props.onChangeBillingChannel(next);
                  props.onChangeChargeMonthly(next === "BOLETO");
                }}
                disabled={!canWrite}
              >
                {GUARANTEE_BILLING_CHANNEL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}

          {hasProvider && (
            <div>
              <label htmlFor="guarantee-provider" className="mb-1 block text-xs font-medium text-muted-foreground">
                Seguradora / Garantidora / Banco
              </label>
              <input
                id="guarantee-provider"
                type="text"
                value={props.providerName}
                onChange={(e) => props.onChangeProviderName(e.target.value)}
                disabled={!canWrite}
                placeholder="Ex.: Porto Seguro, Loft, Brasilcap"
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
          )}

          {selectedType !== "FIADOR" && selectedType !== "SEM_GARANTIA" && (
            <div>
              <label htmlFor="guarantee-total" className="mb-1 block text-xs font-medium text-muted-foreground">
                {selectedType === "CAUCAO" && subtype === "DINHEIRO"
                  ? "Valor da caução em dinheiro"
                  : "Valor total / cobertura"}
              </label>
              <MoneyInput
                id="guarantee-total"
                withSymbol
                placeholder="R$ 0,00"
                value={props.totalAmount}
                onChange={props.onChangeTotalAmount}
                disabled={!canWrite}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
              />
              {selectedType === "CAUCAO" && subtype === "DINHEIRO" && simulation.depositCapCents > 0 && (
                <div className="mt-1.5 space-y-1">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={clsx(
                        "h-full rounded-full transition-all",
                        simulation.exceedsDepositCap ? "bg-status-critical" : "bg-status-ok",
                      )}
                      style={{ width: `${depositCapPct}%` }}
                    />
                  </div>
                  <p
                    className={clsx(
                      "text-micro",
                      simulation.exceedsDepositCap ? "font-bold text-status-critical" : "text-muted-foreground",
                    )}
                  >
                    {simulation.exceedsDepositCap
                      ? `Excede o teto legal de 3× o aluguel puro (${formatCurrencyBRL(simulation.depositCapCents / 100)}).`
                      : `Teto legal (Art. 38 §2º): ${formatCurrencyBRL(simulation.depositCapCents / 100)}`}
                  </p>
                </div>
              )}
            </div>
          )}

          {selectedCatalog?.supportsMonthlyInstallment && (
            <>
              <div>
                <label htmlFor="guarantee-installment" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Valor da parcela mensal
                </label>
                <MoneyInput
                  id="guarantee-installment"
                  withSymbol
                  placeholder="R$ 0,00"
                  value={props.installmentAmount}
                  onChange={props.onChangeInstallmentAmount}
                  disabled={!canWrite}
                  className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="guarantee-installments" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Parcelas
                </label>
                <input
                  id="guarantee-installments"
                  type="number"
                  min={1}
                  max={60}
                  value={props.installments}
                  onChange={(e) => props.onChangeInstallments(Math.max(1, Number(e.target.value) || 12))}
                  disabled={!canWrite}
                  className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
            </>
          )}

          {selectedType !== "FIADOR" && selectedType !== "SEM_GARANTIA" && (
            <div>
              <label htmlFor="guarantee-policy" className="mb-1 block text-xs font-medium text-muted-foreground">
                Nº da apólice / proposta / ref.
              </label>
              <input
                id="guarantee-policy"
                type="text"
                value={props.policyOrRef}
                onChange={(e) => props.onChangePolicyOrRef(e.target.value)}
                disabled={!canWrite}
                placeholder="Opcional até emissão"
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
          )}

          {selectedType === "CAUCAO" && subtype === "DINHEIRO" && (
            <div className="sm:col-span-2">
              <label htmlFor="guarantee-bank" className="mb-1 block text-xs font-medium text-muted-foreground">
                Conta poupança vinculada (para cláusula contratual)
              </label>
              <input
                id="guarantee-bank"
                type="text"
                value={props.savingsAccountSummary}
                onChange={(e) => props.onChangeSavingsAccountSummary(e.target.value)}
                disabled={!canWrite}
                placeholder="Ex.: Banco X · Ag 0001 · Poupança 12345-6"
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
          )}

          {selectedType === "CAUCAO" && subtype === "IMOVEL" && (
            <>
              <div>
                <label htmlFor="guarantee-reg" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Matrícula do imóvel caucionado
                </label>
                <input
                  id="guarantee-reg"
                  type="text"
                  value={props.registrationNumber}
                  onChange={(e) => props.onChangeRegistrationNumber(e.target.value)}
                  disabled={!canWrite}
                  placeholder="Ex.: Matrícula nº 12.345"
                  className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
              <div>
                <label htmlFor="guarantee-notary" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Cartório de Registro de Imóveis
                </label>
                <input
                  id="guarantee-notary"
                  type="text"
                  value={props.notaryOffice}
                  onChange={(e) => props.onChangeNotaryOffice(e.target.value)}
                  disabled={!canWrite}
                  placeholder="Ex.: 2º Ofício de RI"
                  className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
            </>
          )}

          {hasValidityDates && (
            <>
              <div>
                <label htmlFor="guarantee-valid-from" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Início da vigência
                </label>
                <input
                  id="guarantee-valid-from"
                  type="date"
                  value={props.validFrom}
                  onChange={(e) => props.onChangeValidFrom(e.target.value)}
                  disabled={!canWrite}
                  className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="guarantee-valid-until" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Fim da vigência
                </label>
                <input
                  id="guarantee-valid-until"
                  type="date"
                  value={props.validUntil}
                  onChange={(e) => props.onChangeValidUntil(e.target.value)}
                  disabled={!canWrite}
                  className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
                />
              </div>
            </>
          )}

          {selectedCatalog?.commissionEligible && (
            <>
              <div>
                <label htmlFor="guarantee-comm-kind" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Comissão acessória (conta 3.1.05)
                </label>
                <NativeSelect
                  id="guarantee-comm-kind"
                  value={props.commissionKind}
                  onChange={(e) => props.onChangeCommissionKind(e.target.value as GuaranteeCommissionKind)}
                  disabled={!canWrite}
                >
                  <option value="NONE">Sem comissão acessória</option>
                  <option value="UPFRONT">Única na emissão</option>
                  <option value="RECURRING">Recorrente</option>
                </NativeSelect>
              </div>
              {props.commissionKind !== "NONE" && (
                <div>
                  <label htmlFor="guarantee-comm-val" className="mb-1 block text-xs font-medium text-muted-foreground">
                    Valor da comissão
                  </label>
                  <MoneyInput
                    id="guarantee-comm-val"
                    withSymbol
                    placeholder="R$ 0,00"
                    value={props.commissionAmount}
                    onChange={props.onChangeCommissionAmount}
                    disabled={!canWrite}
                    className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
                  />
                </div>
              )}
            </>
          )}
        </div>

        {selectedCatalog?.supportsMonthlyInstallment && billingChannel === "BOLETO" && (
          <label className="flex items-start gap-2.5 text-xs text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={chargeMonthly}
              onChange={(e) => props.onChangeChargeMonthly(e.target.checked)}
              disabled={!canWrite}
              className="mt-0.5"
            />
            <span>
              Incluir parcela automaticamente no boleto mensal como <strong>liquidação direta</strong> (conta <code>2.1.09</code>, separada do repasse do proprietário e sem pró-rata por padrão).
            </span>
          </label>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-xs text-muted-foreground">
            {selectedCatalog?.defaultPayout === "GUARANTEED_PAYOUT"
              ? "Repasse garantido pela parceira"
              : "Inadimplência na carteira própria"}
            {" · "}
            {selectedCatalog?.legalLabel}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {active && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={props.onToggleWorkflow}
              >
                {showWorkflow ? "Ocultar esteira manual" : "Esteira & análise manual"}
              </Button>
            )}
            {canWrite && (
              <div className="flex flex-wrap items-center gap-2">
                {active?.workflow_status !== "GARANTIA_ATIVA" && (
                  <span className="text-micro text-muted-foreground">Não efetiva a cobertura</span>
                )}
                <Button
                  type="button"
                  size="sm"
                  loading={saving}
                  disabled={simulation.exceedsDepositCap || noAcceptedOverlap}
                  onClick={props.onSave}
                >
                  {isSwitchingType
                    ? "Trocar registro"
                    : active?.workflow_status === "GARANTIA_ATIVA"
                      ? "Salvar alterações"
                      : active
                        ? "Atualizar registro"
                        : "Salvar simulação / registro"}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function LegalCallout({ tone, children }: { tone: "info" | "warning"; children: ReactNode }) {
  return (
    <div
      className={clsx(
        "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs text-foreground",
        tone === "warning"
          ? "border-status-warning/30 bg-status-warning-soft"
          : "border-status-info/25 bg-status-info-soft",
      )}
    >
      {tone === "warning" ? (
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-status-warning" />
      ) : (
        <Info className="mt-0.5 size-4 shrink-0 text-status-info" />
      )}
      <div className="leading-relaxed">{children}</div>
    </div>
  );
}
