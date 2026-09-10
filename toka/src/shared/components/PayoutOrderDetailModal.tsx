import { useState, type FormEvent } from 'react';
import { AlertTriangle, FileText, Paperclip, UserRound, WalletCards } from 'lucide-react';
import { toast } from 'sonner';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetTitle,
} from '../ui/sheet';
import { Button } from '../ui/button';
import { useProofUpload } from '../hooks/useProofUpload';
import { isLikelyProofURL, proofErrorStageMessage } from '../utils/proof';
import { FinancialProofCard } from './lancamentos/FinancialProofCard';
import { RentalFundingProgressCard } from './lancamentos/RentalFundingProgressCard';
import { ConfirmDialog } from './ConfirmDialog';
import { useCan } from '../permissions/usePermission';
import {
  PayoutOrder,
  PayoutSettlementMethod,
  payoutOrderService,
} from '../services/payoutOrder.service';
import { formatMoneyBR, formatCompetencia } from '../utils/format';

interface PayoutOrderDetailModalProps {
  order: PayoutOrder;
  onClose: () => void;
  onUpdated: () => void;
}

const STATUS_LABEL: Record<PayoutOrder['status'], string> = {
  DRAFT: 'Aguardando aluguéis',
  PENDING_REVIEW: 'Aguardando revisão',
  APPROVED: 'Aprovado',
  PAID: 'Pago',
  FAILED: 'Falhou',
  CANCELLED: 'Cancelado',
};

// Detail slide-over showing source/recipient/amount/history and exposing
// the operator actions for the order's current status: Approve, MarkPaid
// (with proof evidence), Cancel.
//
// O comprovante aceita ARQUIVO (enviado para o armazenamento do projeto) ou
// link. Antes só havia o campo de URL livre: um link do Drive/Dropbox não é
// exibível dentro do sistema, então a evidência existia e não podia ser
// conferida — o visualizador não consegue determinar o formato de um documento
// externo. Com o upload, o comprovante fica no armazenamento do tenant e é
// sempre visualizável.
export function PayoutOrderDetailModal({ order, onClose, onUpdated }: PayoutOrderDetailModalProps) {
  const can = useCan();
  const [saving, setSaving] = useState(false);
  const [method, setMethod] = useState<PayoutSettlementMethod>('MANUAL_PIX');
  const [typedProofURL, setTypedProofURL] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Máquina de estado compartilhada do comprovante (N-06): reaproveita o arquivo
  // já enviado entre tentativas e sinaliza falha de armazenamento separadamente
  // da falha de gravação.
  const proof = useProofUpload({
    purpose: 'payout',
    onFileAccepted: () => {
      // Com arquivo anexado, o link deixa de ser a fonte.
      setTypedProofURL('');
      setSubmitError(null);
    },
    onFileCleared: () => setSubmitError(null),
  });
  const [note, setNote] = useState('');
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const fundingRequiredCents = order.funding_required_cents ?? 0;
  const fundedAmountCents = order.funded_amount_cents ?? 0;
  const fundingOutstandingCents = Math.max(0, fundingRequiredCents - fundedAmountCents);
  const fundingBlocked = fundingRequiredCents > 0 && fundingOutstandingCents > 0;

  const handleApprove = async () => {
    setSaving(true);
    try {
      await payoutOrderService.approve(order.id);
      toast.success('Aprovado.');
      onUpdated();
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Falha ao aprovar.');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkPaid = async (e: FormEvent) => {
    e.preventDefault();
    const typed = typedProofURL.trim();
    if (!proof.file && !typed) {
      const message = 'Anexe o arquivo do comprovante ou informe o link antes de marcar como pago.';
      setSubmitError(message);
      toast.error(message);
      return;
    }
    if (typed && !isLikelyProofURL(typed)) {
      const message = 'O link do comprovante deve começar com http:// ou https://.';
      setSubmitError(message);
      toast.error(message);
      return;
    }

    setSaving(true);
    setSubmitError(null);
    try {
      // Etapa 1 — envio do arquivo.
      let proofURL = typed || undefined;
      let filename = '';
      if (proof.file) {
        proofURL = await proof.resolveProofURL();
        // O nome vem do próprio upload: era digitado à mão, o que deixava a
        // evidência sem identificação confiável.
        filename = proof.file.name;
      }

      await payoutOrderService.markPaid(order.id, {
        method,
        proof_url: proofURL ?? '',
        proof_filename: filename,
        note,
      });
      toast.success('Marcado como pago.');
      onUpdated();
    } catch (err) {
      const message = proofErrorStageMessage(
        err,
        proof.file ? 'upload' : 'mutation',
        (err as any)?.response?.data?.message ?? 'Falha ao marcar como pago.',
      );
      setSubmitError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async () => {
    setSaving(true);
    try {
      await payoutOrderService.cancel(order.id);
      setCancelConfirmOpen(false);
      toast.success('Ordem de pagamento cancelada.');
      onUpdated();
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Falha ao cancelar.');
      throw err;
    } finally {
      setSaving(false);
    }
  };

  const canApprove = can('finance:approve_transfer') && order.status === 'PENDING_REVIEW' && !fundingBlocked;
  const canMarkPaid = can('finance:approve_transfer') && order.status === 'APPROVED';
  const canCancel = can('finance:write') && (order.status === 'DRAFT' || order.status === 'PENDING_REVIEW' || order.status === 'APPROVED');

  return (
    <>
    <Sheet open onOpenChange={(next) => { if (!next) onClose(); }}>
      <SheetContent side="right" expandable className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <div className="border-b border-border bg-muted/50 px-6 py-4 pr-12">
          <SheetTitle className="text-lg font-bold">Ordem de pagamento</SheetTitle>
          <SheetDescription className="text-xs">{order.id}</SheetDescription>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto p-6 text-sm">
          <div className="flex items-start justify-between gap-4 rounded-xl border border-border bg-card p-4">
            <div className="flex min-w-0 items-start gap-3">
              <span className="rounded-lg bg-primary/10 p-2 text-primary">
                <UserRound className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-muted-foreground">Destinatário</p>
                <p className="truncate font-bold text-foreground">{order.recipient_label || order.recipient_id || '—'}</p>
                <p className="text-xs text-muted-foreground">{order.recipient_type === 'broker' ? 'Corretor' : order.recipient_type}</p>
              </div>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-xs font-semibold text-muted-foreground">Valor contratual</p>
              <p className="font-mono text-lg font-bold text-foreground">{formatMoneyBR(order.amount_cents / 100)}</p>
              <span className="mt-1 inline-flex rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-bold text-foreground">
                {STATUS_LABEL[order.status]}
              </span>
            </div>
          </div>

          <RentalFundingProgressCard
            requiredCents={fundingRequiredCents}
            fundedCents={fundedAmountCents}
            entries={order.funding_entries}
          />

          {fundingBlocked && (
            <div className="flex gap-3 rounded-xl border border-status-warning/30 bg-status-warning-soft p-4">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-status-warning" />
              <div>
                <p className="text-sm font-bold text-foreground">Aprovação ainda bloqueada</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Faltam {formatMoneyBR(fundingOutstandingCents / 100)} de caixa recebido. O sistema liberará esta ordem automaticamente para revisão quando os próximos aluguéis completarem a cobertura.
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-xs text-muted-foreground">Origem</div>
              <div className="font-medium">{order.source_type === 'manual' ? 'Contrato assinado' : order.source_type === 'charge' ? 'Cobrança recebida' : 'Liquidação de royalty'}</div>
              {order.source_id && (
                <div className="text-xs font-mono break-all">{order.source_id}</div>
              )}
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Status</div>
              <div className="font-bold">{STATUS_LABEL[order.status]}</div>
            </div>
          </div>

          {order.source_ref && (
            <div className="rounded-xl border border-border bg-muted/30 p-4 text-xs">
              <div className="mb-3 flex items-center gap-2 font-bold uppercase text-muted-foreground">
                <FileText className="size-3.5" /> Contexto da obrigação
              </div>
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {order.contract_id && <SourceFact label="Contrato" value={order.contract_id} />}
                {typeof order.source_ref.deal_id === 'string' && <SourceFact label="Negócio" value={order.source_ref.deal_id} />}
                {typeof order.source_ref.reference_month === 'string' && <SourceFact label="Competência" value={formatCompetencia(order.source_ref.reference_month)} />}
                {typeof order.source_ref.split_pct === 'number' && <SourceFact label="Participação" value={`${order.source_ref.split_pct}%`} />}
              </dl>
            </div>
          )}

          {order.history && order.history.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-bold uppercase text-muted-foreground">Histórico</div>
              <ul className="space-y-1 text-xs">
                {order.history.map((h, idx) => (
                  <li key={idx}>
                    <span className="font-mono">{new Date(h.at).toLocaleString('pt-BR')}</span>{' '}
                    <span className="font-bold">{h.action}</span>
                    {h.actor && <span className="text-muted-foreground"> por {h.actor}</span>}
                    {h.note && <span className="text-muted-foreground"> — {h.note}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {canMarkPaid && (
            <form className="space-y-3 rounded-md border border-border p-3" onSubmit={handleMarkPaid}>
              <div className="text-xs font-bold uppercase text-muted-foreground">Confirmar pagamento</div>
              <div>
                <label className="block text-xs mb-1">Método</label>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PayoutSettlementMethod)}
                  className="w-full rounded-md border border-border bg-background px-2 py-1.5"
                >
                  <option value="MANUAL_PIX">PIX manual</option>
                  <option value="MANUAL_TED">TED manual</option>
                  <option value="OTHER">Outro</option>
                </select>
              </div>
              <div>
                <label className="block text-xs mb-1">Comprovante *</label>
                {/* Upload primeiro: um arquivo no armazenamento do tenant é
                    sempre exibível dentro do sistema, enquanto um link externo
                    depende de o provedor permitir a leitura. */}
                <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-border bg-background px-2 py-2 text-xs hover:border-primary-600">
                  <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {proof.file ? proof.file.name : 'Anexar arquivo (PDF, JPG ou PNG, até 20 MB)'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="sr-only"
                    onChange={proof.handleFileChange}
                  />
                </label>
                {proof.file && (
                  <button
                    type="button"
                    onClick={proof.clearFile}
                    className="mt-1 text-xs text-muted-foreground underline hover:text-foreground"
                  >
                    Remover arquivo
                  </button>
                )}
              </div>
              <div>
                <label className="block text-xs mb-1" htmlFor="payout-proof-link">
                  ou link do comprovante
                </label>
                <input
                  id="payout-proof-link"
                  type="url"
                  value={typedProofURL}
                  onChange={(e) => setTypedProofURL(e.target.value)}
                  placeholder="https://..."
                  disabled={Boolean(proof.file)}
                  className="w-full rounded-md border border-border bg-background px-2 py-1.5 disabled:opacity-50"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Link externo fica sob controle do provedor e pode não abrir dentro do sistema. Prefira anexar o
                  arquivo.
                </p>
              </div>
              <div>
                <label className="block text-xs mb-1">Observação</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full rounded-md border border-border bg-background px-2 py-1.5"
                />
              </div>
              {submitError && (
                <div role="alert" className="rounded-md border border-status-critical/30 bg-status-critical-soft p-2 text-xs text-status-critical">
                  {submitError}
                </div>
              )}
              <Button type="submit" size="sm" loading={saving} loadingText="Salvando..." className="w-full">
                Marcar como pago
              </Button>
            </form>
          )}

          {order.proof_url && (
            <FinancialProofCard url={order.proof_url} filename={order.proof_filename} />
          )}
        </div>

        <SheetFooter className="flex-row items-center justify-between gap-2 border-t border-border bg-muted/30 px-6 py-3">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Fechar
          </Button>
          <div className="flex items-center gap-2">
            {canCancel && (
              <Button variant="outline" onClick={() => setCancelConfirmOpen(true)} disabled={saving}>
                Cancelar ordem
              </Button>
            )}
            {canApprove && (
              <Button onClick={handleApprove} disabled={saving}>
                Aprovar pagamento
              </Button>
            )}
            {fundingBlocked && (
              <span className="hidden items-center gap-1.5 text-xs font-medium text-muted-foreground sm:flex">
                <WalletCards className="size-3.5" /> Aguardando recebimentos
              </span>
            )}
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
    <ConfirmDialog
      open={cancelConfirmOpen}
      title="Cancelar ordem de pagamento"
      description={`A ordem para ${order.recipient_label || order.recipient_id || 'o destinatário informado'} será encerrada sem registrar pagamento.`}
      confirmLabel="Cancelar ordem"
      variant="warning"
      onConfirm={handleCancel}
      onCancel={() => setCancelConfirmOpen(false)}
    />
    </>
  );
}

function SourceFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold text-muted-foreground">{label}</dt>
      <dd className="truncate font-mono text-xs font-medium text-foreground" title={value}>{value}</dd>
    </div>
  );
}
