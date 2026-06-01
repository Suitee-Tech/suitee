export { PayoutOrderDetailModal } from "../../shared/components/PayoutOrderDetailModal";

import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import {
  PayoutOrder,
  PayoutSettlementMethod,
  payoutOrderService,
} from '../services/payoutOrder.service';
import { formatMoneyBR } from '../utils/format';

interface PayoutOrderDetailModalProps {
  order: PayoutOrder;
  onClose: () => void;
  onUpdated: () => void;
}

// Detail slide-over showing source/recipient/amount/history and exposing
// the operator actions for the order's current status: Approve, MarkPaid
// (with proof URL + filename), Cancel.
//
// The proof URL is captured as a free-form text input today — the front
// office can paste a Drive/Dropbox link of the receipt. A later iteration
// can swap it for a multipart upload that lands the file in the project's
// existing storage and pre-fills the URL.
function PayoutOrderDetailModalApp({ order, onClose, onUpdated }: PayoutOrderDetailModalProps) {
  const [saving, setSaving] = useState(false);
  const [method, setMethod] = useState<PayoutSettlementMethod>('MANUAL_PIX');
  const [proofURL, setProofURL] = useState('');
  const [proofFilename, setProofFilename] = useState('');
  const [note, setNote] = useState('');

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
    if (!proofURL) {
      toast.error('Comprovante (URL) é obrigatório.');
      return;
    }
    setSaving(true);
    try {
      await payoutOrderService.markPaid(order.id, {
        method,
        proof_url: proofURL,
        proof_filename: proofFilename,
        note,
      });
      toast.success('Marcado como pago.');
      onUpdated();
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Falha ao marcar como pago.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async () => {
    if (!window.confirm('Cancelar este repasse?')) return;
    setSaving(true);
    try {
      await payoutOrderService.cancel(order.id);
      toast.success('Cancelado.');
      onUpdated();
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Falha ao cancelar.');
    } finally {
      setSaving(false);
    }
  };

  const canApprove = order.status === 'PENDING_REVIEW';
  const canMarkPaid = order.status === 'APPROVED';
  const canCancel = order.status === 'PENDING_REVIEW' || order.status === 'APPROVED';

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <div className="border-b border-border bg-muted/50 px-6 py-4 pr-12">
          <DialogTitle className="text-lg font-bold">Repasse</DialogTitle>
          <DialogDescription className="text-xs">{order.id}</DialogDescription>
        </div>
        <div className="flex-1 overflow-y-auto p-6 space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-xs text-muted-foreground">Destinatário</div>
              <div className="font-medium">{order.recipient_label || order.recipient_id || '—'}</div>
              <div className="text-xs">{order.recipient_type}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Valor</div>
              <div className="font-mono text-lg font-bold">
                {formatMoneyBR(order.amount_cents / 100)}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Origem</div>
              <div>{order.source_type}</div>
              {order.source_id && (
                <div className="text-xs font-mono break-all">{order.source_id}</div>
              )}
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Status</div>
              <div className="font-bold">{order.status}</div>
            </div>
          </div>

          {order.source_ref && (
            <div className="rounded-md bg-muted/30 p-3 text-xs">
              <div className="mb-1 font-bold uppercase text-muted-foreground">Detalhe da origem</div>
              <pre className="whitespace-pre-wrap break-all">{JSON.stringify(order.source_ref, null, 2)}</pre>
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
                  <option value="ABACATE_PAYOUT">Abacate Payout</option>
                  <option value="OTHER">Outro</option>
                </select>
              </div>
              <div>
                <label className="block text-xs mb-1">URL do comprovante *</label>
                <input
                  type="url"
                  required
                  value={proofURL}
                  onChange={(e) => setProofURL(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-md border border-border bg-background px-2 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">Nome do arquivo</label>
                <input
                  type="text"
                  value={proofFilename}
                  onChange={(e) => setProofFilename(e.target.value)}
                  className="w-full rounded-md border border-border bg-background px-2 py-1.5"
                />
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
              <Button type="submit" size="sm" disabled={saving} className="w-full">
                Marcar como pago
              </Button>
            </form>
          )}

          {order.proof_url && (
            <div className="rounded-md bg-emerald-50 p-3 text-xs">
              <div className="font-bold text-emerald-700">Comprovante</div>
              <a href={order.proof_url} target="_blank" rel="noreferrer" className="text-emerald-700 underline break-all">
                {order.proof_filename || order.proof_url}
              </a>
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-border bg-muted/30 px-6 py-3 gap-2">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Fechar
          </Button>
          {canCancel && (
            <Button variant="outline" onClick={handleCancel} disabled={saving}>
              Cancelar repasse
            </Button>
          )}
          {canApprove && (
            <Button onClick={handleApprove} disabled={saving}>
              Aprovar
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

void PayoutOrderDetailModalApp;
