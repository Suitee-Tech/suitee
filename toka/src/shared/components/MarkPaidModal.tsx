import { useForm, useWatch } from "react-hook-form";
import type { Control, UseFormSetValue } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, FileCheck2 } from "lucide-react";
import { toast } from "sonner";
import { chargeService, type Charge, type MarkPaidDTO } from "../services/charge.service";
import { useProofUpload } from "../hooks/useProofUpload";
import { useProofPolicy } from "../hooks/useProofPolicy";
import { Form } from "../ui/form";
import { Checkbox } from "../ui/checkbox";
import { DateField, MoneyField, SelectField } from "../ui/fields";
import { computeRemainingEconomicBreakdown } from "./ChargeDetailDrawer";
import { SettlementEffects } from "./SettlementEffects";
import type { SettlementEffectRow, SettlementEffectsData } from "../lib/lancamentos/settlement";
import { formatCompetencia, formatCurrencyBRL } from "../utils/format";
import { getChargeContextLabels } from "../lib/finance/chargeLabels";
import { isLikelyProofURL, proofErrorStageMessage } from "../utils/proof";
import { ProofAttachmentFields } from "./lancamentos/ProofAttachmentFields";
import {
  FinancialActionNotice,
  FinancialActionPanel,
  PanelSection,
} from "./finance/FinancialActionPanel";

interface MarkPaidModalProps {
  chargeId: string;
  defaultAmount: number;
  /** Cobrança completa (opcional) — habilita o painel de efeitos da baixa. */
  charge?: Charge;
  /** Tipo do contrato vinculado (ex.: SALE/RENT) para contextualizar labels quando charge.type for genérico. */
  contractType?: string;
  /** Cobrança anterior em aberto do mesmo contrato (aviso de regime de caixa). */
  earlierOpenCharge?: Charge | null;
  onClose: () => void;
  onSave: (chargeId: string, data: MarkPaidDTO) => Promise<void>;
}

// HTML <input type="date"> usa YYYY-MM-DD local-naive — convertemos pra ISO
// com 12:00 local no submit. 12:00 evita drift de fuso para o dia anterior.
const todayISODate = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
};

const PAYMENT_METHODS = [
  { value: "pix", label: "PIX" },
  { value: "boleto", label: "Boleto Bancário" },
  { value: "credit_card", label: "Cartão de Crédito" },
  { value: "transfer", label: "Transferência / TED" },
  { value: "cash", label: "Dinheiro" },
];

const schema = z.object({
  payment_method: z.string().min(1, "Selecione o método"),
  paid_amount: z.number().positive("Valor pago inválido"),
  paid_at: z.string().min(1, "Informe a data do pagamento"),
  proof_url: z.string().refine(isLikelyProofURL, "URL deve começar com http:// ou https://"),
  note: z.string(),
});
type FormValues = z.infer<typeof schema>;

export function MarkPaidModal({ chargeId, defaultAmount, charge, contractType, earlierOpenCharge, onClose, onSave }: MarkPaidModalProps) {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: "onTouched",
    defaultValues: {
      payment_method: "pix",
      paid_amount: defaultAmount,
      paid_at: todayISODate(),
      proof_url: "",
      note: "",
    },
  });

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [ackManualCancel, setAckManualCancel] = useState(false);
  const [hydratedGatewayCtx, setHydratedGatewayCtx] = useState<Charge["gateway_context"] | undefined>(charge?.gateway_context);
  const labels = useMemo(() => getChargeContextLabels(charge?.type, contractType), [charge?.type, contractType]);

  useEffect(() => {
    if (charge?.gateway_context) {
      setHydratedGatewayCtx(charge.gateway_context);
      return;
    }
    if (!chargeId || !charge?.payment_url || typeof chargeService?.getById !== "function") {
      setHydratedGatewayCtx(undefined);
      return;
    }
    let cancelled = false;
    Promise.resolve(chargeService.getById(chargeId))
      .then((res) => {
        const fresh = res?.data;
        if (!cancelled && fresh?.gateway_context) {
          setHydratedGatewayCtx(fresh.gateway_context);
        }
      })
      .catch(() => {
        // Non-blocking hydration fallback.
      });
    return () => {
      cancelled = true;
    };
  }, [chargeId, charge?.payment_url, charge?.gateway_context]);

  const hasActiveOnlineLink = Boolean(
    charge &&
      !charge.is_sandbox &&
      charge.payment_url &&
      !charge.stale_payment_link &&
      (!charge.payment_link_state || charge.payment_link_state === "active"),
  );
  const gwCtx = charge?.gateway_context ?? hydratedGatewayCtx;
  const needsManualLinkCancelAck = Boolean(
    hasActiveOnlineLink &&
      (gwCtx?.auto_cancel_on_manual_pay === false || gwCtx?.supports_remote_cancel === false),
  );

  // Estado e envio do comprovante vêm do hook compartilhado (N-06): o arquivo
  // enviado é reaproveitado se a gravação financeira falhar e o operador repetir.
  const proof = useProofUpload({
    purpose: "charge",
    onFileAccepted: () => {
      // Com arquivo anexado, o link deixa de ser a fonte — limpa para evitar
      // conflito de validação.
      form.setValue("proof_url", "", { shouldValidate: false });
      setSubmitError(null);
    },
    onFileCleared: () => setSubmitError(null),
  });

  // N-04: o resumo abaixo é uma prévia do que será gravado, então precisa
  // seguir o campo editável — `defaultAmount` apenas semeia o formulário.
  const paidAmount = useWatch({ control: form.control, name: "paid_amount", defaultValue: defaultAmount });

  // Política do tenant: o backend aplica a mesma regra na borda HTTP.
  const { proofRequired } = useProofPolicy();

  const settlementData = useMemo<SettlementEffectsData | null>(() => {
    if (!charge) return null;
    const bd = computeRemainingEconomicBreakdown(charge, paidAmount);
    // Duas casas em todas as linhas: é a divisão do dinheiro confirmado, e o
    // operador precisa enxergar os centavos que está registrando.
    const effects: SettlementEffectRow[] = [{ label: "Valor desta baixa", value: formatCurrencyBRL(paidAmount) }];
    if (bd.desconto > 0) effects.push({ label: "Descontos incidentes", value: `-${formatCurrencyBRL(bd.desconto)}`, accent: "critical" });
    if (bd.imobiliaria > 0) effects.push({ label: labels.agencyFee, value: formatCurrencyBRL(bd.imobiliaria), accent: "primary" });
    if (bd.corretor > 0) effects.push({ label: labels.brokerFee, value: formatCurrencyBRL(bd.corretor), accent: "primary" });
    if (bd.proprietario > 0) effects.push({ label: labels.ownerTransfer, value: formatCurrencyBRL(bd.proprietario), accent: "ok" });
    if (bd.parceiro > 0) effects.push({ label: labels.partnerTransfer, value: formatCurrencyBRL(bd.parceiro) });
    if (bd.tributario > 0) effects.push({ label: labels.taxWithheld, value: formatCurrencyBRL(bd.tributario) });
    if (bd.outros > 0) effects.push({ label: labels.other, value: formatCurrencyBRL(bd.outros), accent: "muted" });
    const hasLineItems = (charge.line_items?.length ?? 0) > 0;
    const credits: string[] = [];
    if (bd.proprietario > 0) credits.push("Obrigação ao proprietário");
    if (bd.corretor > 0) credits.push("Comissão a pagar");
    if (bd.imobiliaria > 0) credits.push("Receita da imobiliária");
    if (bd.parceiro > 0) credits.push("Repasse a parceiro");
    if (bd.tributario > 0) credits.push("Tributos retidos");
    if (bd.outros > 0) credits.push("Outros destinos econômicos");
    const isPartialSettlement =
      Number.isFinite(paidAmount) && paidAmount > 0 && paidAmount + 0.005 < bd.aReceber;

    const accounting = hasLineItems
      ? [
          "Débito: Caixa (valor recebido).",
          credits.length > 0
            ? `Crédito: ${credits.join(" + ")}.`
            : "Crédito: Contas derivadas da composição econômica da cobrança.",
        ]
      : [
          "Sem composição econômica vinculada: a baixa registrará o recebimento, mas não criará lançamento automático no razão.",
        ];
    const impactNote = isPartialSettlement
      ? "Baixa parcial: o saldo restante continuará em aberto e o repasse ao proprietário só é gerado na quitação integral."
      : "A baixa distribui o valor entre os destinos econômicos. Se houver mais de um item em aberto, a alocação é proporcional ao saldo de cada um.";

    return {
      title: "Registrar pagamento",
      effects,
      accounting,
      impactNote,
    };
  }, [charge, paidAmount, labels]);

  const onSubmit = async (values: FormValues) => {
    setSubmitError(null);

    // A política do tenant decide se a baixa manual exige comprovante; o
    // backend aplica a mesma regra. A checagem aqui antecipa a exigência para o
    // operador não enviar o arquivo e só então receber um 400.
    if (proofRequired && !proof.file && !values.proof_url.trim()) {
      const message = "Anexe um comprovante ou informe a URL do comprovante antes de confirmar o pagamento.";
      setSubmitError(message);
      toast.error(message);
      return;
    }

    // Etapa 1 — envio do arquivo. Uma falha aqui é do armazenamento e o arquivo
    // selecionado permanece para nova tentativa.
    let proofURL: string | undefined;
    try {
      proofURL = await proof.resolveProofURL(values.proof_url);
    } catch (err) {
      const message = proofErrorStageMessage(
        err,
        "upload",
        "Não foi possível enviar o comprovante. O arquivo selecionado foi mantido; tente novamente.",
      );
      setSubmitError(message);
      toast.error(message);
      console.error(err);
      return;
    }

    // Etapa 2 — gravação financeira. Não é falha de armazenamento: o
    // comprovante já está guardado e o resultado do registro é incerto, então a
    // orientação é verificar antes de repetir (a baixa não é idempotente).
    try {
      // paid_at ISO completo (meio-dia local) — backend aceita time.Time.
      const isoPaidAt = new Date(`${values.paid_at}T12:00:00`).toISOString();
      const payload: MarkPaidDTO = {
        payment_method: values.payment_method,
        paid_amount: values.paid_amount,
        paid_at: isoPaidAt,
        proof_url: proofURL,
        note: values.note.trim() || undefined,
      };
      await onSave(chargeId, payload);
      onClose();
    } catch (err) {
      const message = proofErrorStageMessage(
        err,
        "mutation",
        "Não foi possível confirmar o pagamento. Revise os dados e tente novamente.",
      );
      setSubmitError(message);
      toast.error(message);
      console.error(err);
    }
  };

  const formId = `mark-paid-${chargeId}`;

  return (
    <FinancialActionPanel
      onClose={onClose}
      title="Registrar pagamento"
      subtitle={charge ? `${charge.description} · ${formatCurrencyBRL(defaultAmount)}` : "Confirme o recebimento da cobrança"}
      icon={<CheckCircle2 className="size-5" />}
      iconClassName="bg-status-ok-soft text-status-ok"
      formId={formId}
      submitLabel="Confirmar recebimento"
      submitIcon={<FileCheck2 className="size-4" />}
      submitting={form.formState.isSubmitting}
      disableSubmit={needsManualLinkCancelAck && !ackManualCancel}
      submittingLabel={proof.uploading ? "Enviando comprovante…" : "Confirmando…"}
      error={submitError}
      dirty={form.formState.isDirty || Boolean(proof.file)}
      ariaLabel="Registrar pagamento"
    >
      <Form {...form}>
        <form id={formId} onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
          <PanelSection
            title="Dados do recebimento"
            description="Valor, data e forma de pagamento conferidos com o comprovante."
          >
            <SelectField
              control={form.control}
              name="payment_method"
              label="Método de pagamento"
              required
              options={PAYMENT_METHODS}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <MoneyField control={form.control} name="paid_amount" label="Valor recebido (R$)" required />
              <DateField
                control={form.control}
                name="paid_at"
                label="Data do pagamento"
                required
                max={todayISODate()}
              />
            </div>
          </PanelSection>

          <PanelSection
            title="Comprovante"
            description="Anexe o arquivo (ou informe o link) para o registro ficar auditável."
          >
            {/* Componente padrão compartilhado por TODOS os fluxos de baixa. */}
            <ProofAttachmentFields
              control={form.control as Control<any>}
              setValue={form.setValue as UseFormSetValue<any>}
              upload={proof}
              required={proofRequired}
            />
          </PanelSection>

          {hasActiveOnlineLink && (
            <FinancialActionNotice>
              <div className="space-y-2">
                {needsManualLinkCancelAck ? (
                  <>
                    <p className="font-bold">Atenção — link online ativo sem cancelamento automático</p>
                    <p>
                      Existe um link de pagamento ativo
                      {gwCtx?.provider_display_name ? ` (${gwCtx.provider_display_name})` : ""}
                      . Ele <strong>não será cancelado automaticamente</strong> ao confirmar esta baixa. Encerre-o manualmente no painel do provedor para evitar pagamento duplo.
                    </p>
                    <label
                      htmlFor={`ack-manual-cancel-${chargeId}`}
                      className="flex items-start gap-2 pt-1 text-foreground cursor-pointer"
                    >
                      <Checkbox
                        id={`ack-manual-cancel-${chargeId}`}
                        checked={ackManualCancel}
                        onCheckedChange={(v) => setAckManualCancel(Boolean(v))}
                        className="mt-0.5"
                      />
                      <span>Entendo o risco e vou encerrar o link no painel do provedor.</span>
                    </label>
                  </>
                ) : (
                  <p>
                    <span className="font-bold">Link online ativo: </span>
                    ao confirmar a quitação integral, solicitaremos automaticamente o cancelamento do link
                    {gwCtx?.provider_display_name ? ` em ${gwCtx.provider_display_name}` : ""}
                    . Boletos já agendados podem levar até 3 dias úteis para compensação bancária.
                  </p>
                )}
              </div>
            </FinancialActionNotice>
          )}

          {earlierOpenCharge && (
            <FinancialActionNotice>
              <span className="font-bold">Ordem de competência: </span>
              existe uma cobrança anterior em aberto neste contrato ({formatCompetencia(earlierOpenCharge.reference_month)}).
              No regime de caixa, quitar esta parcela antes poderá absorver o saldo de intermediação na competência atual.
            </FinancialActionNotice>
          )}

          <FinancialActionNotice>
            <span className="font-bold">Atenção: </span>
            com comprovante, observação ou data, o registro grava evidência na trilha de auditoria (operador + comprovante +
            data do pagamento).
          </FinancialActionNotice>

          {settlementData && (
            <PanelSection
              title="Destinos do valor"
              description="Prévia do que será gravado com o valor informado acima."
            >
              <SettlementEffects data={settlementData} />
            </PanelSection>
          )}
        </form>
      </Form>
    </FinancialActionPanel>
  );
}
