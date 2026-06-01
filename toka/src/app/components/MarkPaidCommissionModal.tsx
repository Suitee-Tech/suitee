import { useState, type FormEvent } from 'react';
import { CheckCircle2, FileCheck2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';

export { MarkPaidCommissionModal } from "../../shared/components/MarkPaidCommissionModal";

interface MarkPaidCommissionPayload {
  proof_url?: string;
  note?: string;
}

interface MarkPaidCommissionModalProps {
  commissionId: string;
  brokerLabel?: string;
  netAmount?: number;
  onClose: () => void;
  onSave: (commissionId: string, data: MarkPaidCommissionPayload) => Promise<void>;
}

const isLikelyURL = (s: string) => {
  if (!s) return true;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
};

function MarkPaidCommissionModalApp({ commissionId, brokerLabel, netAmount, onClose, onSave }: MarkPaidCommissionModalProps) {
  const [form, setForm] = useState<{ proof_url: string; note: string }>({ proof_url: '', note: '' });
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const proofInvalid = !!touched.proof_url && !isLikelyURL(form.proof_url);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.proof_url && !isLikelyURL(form.proof_url)) {
      setTouched((p) => ({ ...p, proof_url: true }));
      toast.error('URL de comprovante inválida.');
      return;
    }
    setSaving(true);
    try {
      await onSave(commissionId, {
        proof_url: form.proof_url.trim() || undefined,
        note: form.note.trim() || undefined,
      });
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
        <div className="flex items-center gap-3 border-b border-border bg-muted/50 px-6 py-4 pr-12">
          <div className="p-2 bg-status-ok-soft rounded-xl">
            <CheckCircle2 className="w-5 h-5 text-status-ok" />
          </div>
          <div>
            <DialogTitle className="text-lg font-bold text-foreground">Marcar Comissão como Paga</DialogTitle>
            <DialogDescription className="text-xs">
              {brokerLabel ? `Comissão de ${brokerLabel}` : 'Confirme o pagamento da comissão'}
              {netAmount !== undefined && ` · líquido ${netAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`}
            </DialogDescription>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          <div>
            <label className="block text-sm font-bold text-foreground mb-1 flex items-center gap-1">
              <FileCheck2 className="w-3.5 h-3.5 text-muted-foreground" /> URL do Comprovante (opcional)
            </label>
            <input
              type="url"
              value={form.proof_url}
              onChange={(e) => setForm({ ...form, proof_url: e.target.value })}
              onBlur={() => setTouched((p) => ({ ...p, proof_url: true }))}
              placeholder="https://drive.google.com/… ou https://s3…/comprovante.pdf"
              className={`w-full px-4 py-2.5 rounded-xl border bg-muted focus:bg-card transition-all outline-none ${
                proofInvalid
                  ? 'border-status-critical focus:ring-2 focus:ring-status-critical/20'
                  : 'border-border focus:ring-2 focus:ring-status-ok/20 focus:border-status-ok'
              }`}
            />
            {proofInvalid && (
              <p className="mt-1 text-xs text-status-critical">URL deve começar com http:// ou https://</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-bold text-foreground mb-1">Observação (opcional)</label>
            <textarea
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              rows={3}
              placeholder="Ex: TED 14:30 dia 22 — conferido com extrato"
              className="w-full resize-y px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-status-ok/20 focus:border-status-ok transition-all outline-none text-sm"
            />
          </div>

          <div className="p-3 bg-status-warning-soft border border-status-warning/30 rounded-xl text-xs text-status-warning flex gap-2">
            <span className="font-bold">Atenção:</span>
            <p>
              O pagamento é registrado no audit trail. Anexar comprovante facilita auditoria fiscal e disputas futuras.
            </p>
          </div>

          <DialogFooter className="pt-2 border-t border-border">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" variant="success" loading={saving} loadingText="Confirmando...">
              Confirmar Pagamento
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

void MarkPaidCommissionModalApp;
