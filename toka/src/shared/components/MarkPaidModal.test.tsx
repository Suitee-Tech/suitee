import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { MarkPaidModal } from "./MarkPaidModal";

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

describe("MarkPaidModal", () => {
  it("preserva o payload no submit (valor mascarado, data ISO, opcionais undefined)", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<MarkPaidModal chargeId="charge-1" defaultAmount={150} onClose={onClose} onSave={onSave} />);

    // valor pré-preenchido com a máscara de moeda
    expect((screen.getByLabelText(/valor recebido/i) as HTMLInputElement).value).toMatch(/150,00/);

    await user.click(screen.getByRole("button", { name: /confirmar recebimento/i }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [id, payload] = onSave.mock.calls[0];
    expect(id).toBe("charge-1");
    expect(payload.payment_method).toBe("pix");
    expect(payload.paid_amount).toBe(150);
    expect(payload.paid_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(payload.proof_url).toBeUndefined();
    expect(payload.note).toBeUndefined();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("bloqueia o submit e valida URL de comprovante inválida", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<MarkPaidModal chargeId="c2" defaultAmount={100} onClose={vi.fn()} onSave={onSave} />);

    await user.type(screen.getByLabelText(/url do comprovante/i), "not-a-url");
    await user.click(screen.getByRole("button", { name: /confirmar recebimento/i }));

    expect(await screen.findByText(/URL deve começar com http/i)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });
});
