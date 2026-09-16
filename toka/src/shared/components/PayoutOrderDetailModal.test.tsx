import { describe, expect, it, vi, beforeAll, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { PayoutOrderDetailModal } from './PayoutOrderDetailModal';
import { payoutOrderService, type PayoutOrder } from '../services/payoutOrder.service';
import { proofService } from '../services/proof.service';

vi.mock('../permissions/usePermission', () => ({
  useCan: () => () => true,
  usePermission: () => true,
  useFunctionalRole: () => 'admin',
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

const order = {
  id: 'payout-1',
  tenant_id: 'tenant-1',
  recipient_id: 'broker-1',
  status: 'APPROVED',
  amount_cents: 320000,
  method: 'MANUAL_PIX',
  reference_month: '2026-09',
  created_at: '2026-09-01T10:00:00Z',
  updated_at: '2026-09-02T10:00:00Z',
  source_type: 'commission',
  recipient_type: 'broker',
  currency: 'BRL',
} as unknown as PayoutOrder;

beforeAll(() => {
  // jsdom não implementa as APIs de ponteiro/scroll que o Radix Dialog usa.
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.scrollIntoView ??= vi.fn();
  proto.hasPointerCapture ??= vi.fn(() => false);
  proto.setPointerCapture ??= vi.fn();
  proto.releasePointerCapture ??= vi.fn();
  (globalThis as Record<string, unknown>).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

const renderModal = (onUpdated = vi.fn()) => {
  render(<PayoutOrderDetailModal order={order} onClose={vi.fn()} onUpdated={onUpdated} />);
  return { onUpdated };
};

const pdfFile = () => new File(['%PDF-1.4 conteudo'], 'comprovante-pix.pdf', { type: 'application/pdf' });

/**
 * Antes só havia um campo de URL livre: o comprovante da ordem de pagamento era
 * um link externo, que o visualizador do sistema não consegue exibir — a
 * evidência existia e não podia ser conferida. O upload coloca o arquivo no
 * armazenamento do tenant, que é sempre visualizável.
 */
describe('PayoutOrderDetailModal · comprovante por upload', () => {
  it('oferece anexar arquivo, não apenas informar link', async () => {
    renderModal();
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByText(/Anexar arquivo \(PDF, JPG ou PNG/i)).toBeInTheDocument();
    expect(dialog.querySelector('input[type="file"]')).not.toBeNull();
  });

  it('envia o arquivo e grava a URL do armazenamento com o nome do próprio arquivo', async () => {
    const upload = vi.spyOn(proofService, 'upload').mockResolvedValue({
      url: 'https://storage.example/comprovante-pix.pdf',
      filename: 'comprovante-pix.pdf',
      size_bytes: 20,
    } as never);
    const markPaid = vi.spyOn(payoutOrderService, 'markPaid').mockResolvedValue(order);
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    renderModal();
    const dialog = await screen.findByRole('dialog');
    await user.upload(dialog.querySelector('input[type="file"]') as HTMLInputElement, pdfFile());
    await user.click(within(dialog).getByRole('button', { name: /Marcar como pago/i }));

    await waitFor(() => expect(markPaid).toHaveBeenCalled());
    expect(upload).toHaveBeenCalledWith(expect.any(File), 'payout');
    const [, payload] = markPaid.mock.calls[0];
    expect(payload.proof_url).toBe('https://storage.example/comprovante-pix.pdf');
    // O nome vem do upload: era digitado à mão e podia ficar vazio ou divergir.
    expect(payload.proof_filename).toBe('comprovante-pix.pdf');
  });

  it('mantém o link como alternativa', async () => {
    const markPaid = vi.spyOn(payoutOrderService, 'markPaid').mockResolvedValue(order);
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    renderModal();
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/ou link do comprovante/i), 'https://drive.example/recibo.pdf');
    await user.click(within(dialog).getByRole('button', { name: /Marcar como pago/i }));

    await waitFor(() => expect(markPaid).toHaveBeenCalled());
    expect(markPaid.mock.calls[0][1].proof_url).toBe('https://drive.example/recibo.pdf');
  });

  it('não conclui sem arquivo nem link', async () => {
    const markPaid = vi.spyOn(payoutOrderService, 'markPaid').mockResolvedValue(order);
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    renderModal();
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /Marcar como pago/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Anexe o arquivo do comprovante ou informe o link/i);
    expect(markPaid).not.toHaveBeenCalled();
  });

  it('atribui falha do arquivo ao armazenamento, não à gravação', async () => {
    vi.spyOn(proofService, 'upload').mockRejectedValue({ response: { status: 503 } });
    const markPaid = vi.spyOn(payoutOrderService, 'markPaid').mockResolvedValue(order);
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    renderModal();
    const dialog = await screen.findByRole('dialog');
    await user.upload(dialog.querySelector('input[type="file"]') as HTMLInputElement, pdfFile());
    await user.click(within(dialog).getByRole('button', { name: /Marcar como pago/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/armazenamento de comprovantes/i);
    expect(markPaid).not.toHaveBeenCalled();
  });
});
