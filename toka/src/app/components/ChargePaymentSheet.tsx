import { useState } from 'react';
import { Copy, ExternalLink, QrCode, Check } from 'lucide-react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './ui/sheet';
import { Button } from './ui/button';
import { formatMoneyBR } from '../utils/format';
import { API_URL } from '../services/api';

interface Charge {
  id: string;
  description?: string;
  payment_url?: string;
  total_amount?: { amount?: number; value?: number } | number;
  amount?: { amount?: number; value?: number } | number;
  due_date?: string;
  status?: string;
}

interface ChargePaymentSheetProps {
  charge: Charge | null;
  open: boolean;
  onClose: () => void;
}

function amountOf(field: Charge['amount'] | Charge['total_amount']): number {
  if (!field) return 0;
  if (typeof field === 'number') return field;
  if (typeof field === 'object') {
    const v = (field as { amount?: number; value?: number }).amount ?? (field as { value?: number }).value;
    return typeof v === 'number' ? v : 0;
  }
  return 0;
}

/**
 * Bottom-sheet de pagamento. Renderiza o QR PIX servido pelo
 * `GET /charges/:id/qr` em <img>, oferece "copiar link" e
 * "abrir checkout" no Abacate. Substitui o window.open direto.
 */
export function ChargePaymentSheet({ charge, open, onClose }: ChargePaymentSheetProps) {
  const [copied, setCopied] = useState(false);
  if (!charge) return null;

  const total = amountOf(charge.total_amount) || amountOf(charge.amount);
  const qrSrc = `${API_URL}/charges/${charge.id}/qr?format=png`;
  const paymentUrl = charge.payment_url || '';

  const handleCopy = async () => {
    if (!paymentUrl) return;
    try {
      await navigator.clipboard.writeText(paymentUrl);
      setCopied(true);
      toast.success('Link copiado');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Não foi possível copiar');
    }
  };

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="bottom" className="max-h-[90vh] overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <QrCode className="w-5 h-5" /> Pagamento
          </SheetTitle>
          <SheetDescription>{charge.description || 'Cobrança'}</SheetDescription>
        </SheetHeader>

        <div className="py-4 space-y-4">
          <div className="text-center">
            <p className="text-sm text-muted-foreground">Total a pagar</p>
            <p className="text-3xl font-bold text-foreground">{formatMoneyBR(total)}</p>
            {charge.due_date && (
              <p className="text-xs text-muted-foreground mt-1">
                Vencimento {new Date(charge.due_date).toLocaleDateString('pt-BR')}
              </p>
            )}
          </div>

          {paymentUrl ? (
            <div className="flex flex-col items-center gap-3">
              <div className="bg-white p-3 rounded-xl border border-border shadow-sm">
                <img
                  src={qrSrc}
                  alt="QR Code PIX"
                  className="w-64 h-64"
                  loading="lazy"
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                  }}
                />
              </div>
              <div className="w-full flex gap-2">
                <Button variant="outline" className="flex-1" onClick={handleCopy}>
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span className="ml-2">Copiar link</span>
                </Button>
                <Button className="flex-1" onClick={() => window.open(paymentUrl, '_blank', 'noopener,noreferrer')}>
                  <ExternalLink className="w-4 h-4" />
                  <span className="ml-2">Abrir checkout</span>
                </Button>
              </div>
              <p className="text-xs text-center text-muted-foreground max-w-sm">
                Escaneie o QR no app do seu banco para pagar via PIX ou clique em "Abrir checkout" para escolher outro método.
              </p>
            </div>
          ) : (
            <div className="text-center py-8">
              <p className="text-sm text-muted-foreground">
                Esta cobrança ainda não tem link de pagamento gerado. Aguarde alguns instantes e atualize a página.
              </p>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
