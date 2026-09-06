import { useState } from 'react';
import { Upload, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Button } from '../ui/button';
import { proofService } from '../services/proof.service';
import type { PayoutSettlementMethod } from '../services/payoutOrder.service';

interface PayoutMarkPaidModalProps {
  open: boolean;
  payoutId: string | null;
  payoutLabel?: string;
  onClose: () => void;
  onConfirm: (input: {
    method: PayoutSettlementMethod;
    proofUrl: string;
    proofFilename: string;
    note?: string;
  }) => Promise<void> | void;
}

export function PayoutMarkPaidModal({
  open,
  payoutId,
  payoutLabel,
  onClose,
  onConfirm,
}: PayoutMarkPaidModalProps) {
  const [method, setMethod] = useState<PayoutSettlementMethod>('MANUAL_PIX');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setMethod('MANUAL_PIX');
    setNote('');
    setFile(null);
  };

  const handleConfirm = async () => {
    if (!file) {
      toast.error('Anexe o comprovante antes de confirmar.');
      return;
    }
    setSubmitting(true);
    try {
      setUploading(true);
      const upload = await proofService.upload(file, 'payout');
      setUploading(false);
      await onConfirm({
        method,
        proofUrl: upload.url,
        proofFilename: upload.filename,
        note,
      });
      reset();
      onClose();
    } catch (err) {
      console.error('mark paid failed', err);
      toast.error('Não foi possível marcar como pago.');
    } finally {
      setUploading(false);
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !submitting && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Marcar ordem como paga</DialogTitle>
          <DialogDescription>{payoutLabel ? `Ordem para ${payoutLabel}` : payoutId}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div>
            <label className="block text-sm font-medium mb-1">Método</label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as PayoutSettlementMethod)}
              className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm"
            >
              <option value="MANUAL_PIX">PIX</option>
              <option value="MANUAL_TED">TED</option>
              <option value="OTHER">Outro</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Comprovante</label>
            <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-border rounded-xl cursor-pointer hover:border-primary-600 transition-colors">
              <Upload className="w-4 h-4" />
              <span className="text-sm">
                {file ? file.name : 'Selecionar arquivo (PDF, JPG, PNG)'}
              </span>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <p className="text-xs text-muted-foreground mt-1">Máx. 20MB.</p>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Observação (opcional)</label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm"
              placeholder="Ex.: PIX enviado ao Itaú 0001/12345-6"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button onClick={handleConfirm} disabled={submitting || !file}>
            {(uploading || submitting) && (
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
            )}
            Confirmar pagamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
