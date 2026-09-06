import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ProcessRepasseModal } from "./ProcessRepasseModal";
import type { OwnerTransfer } from "../services/transfer.service";

const baseTransfer: OwnerTransfer = {
  id: "t1",
  tenant_id: "tenant-1",
  contract_id: "c1",
  owner_id: "owner-1",
  property_id: "p1",
  reference_month: "2026-09",
  gross_rent: 3750,
  net_amount: 3450,
  status: "APPROVED",
} as OwnerTransfer;

describe("ProcessRepasseModal", () => {
  it("renderiza o modal com upload de comprovante e observação", () => {
    render(<ProcessRepasseModal transferId="t1" transfer={baseTransfer} onClose={vi.fn()} onProcess={vi.fn()} />);
    expect(screen.getByText("Processar Repasse")).toBeInTheDocument();
    expect(screen.getByText(/Arquivo do comprovante/i)).toBeInTheDocument();
    expect(screen.getByText(/URL do comprovante/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Observação/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Confirmar Repasse/i })).toBeInTheDocument();
  });

  it("submete o comprovante/observação ao processar o repasse", async () => {
    const onProcess = vi.fn().mockResolvedValue(undefined);
    render(<ProcessRepasseModal transferId="t1" transfer={baseTransfer} onClose={vi.fn()} onProcess={onProcess} />);

    fireEvent.change(screen.getByLabelText(/Observação/i), { target: { value: "TED enviado 14:30" } });
    fireEvent.change(screen.getByLabelText(/URL do comprovante/i), { target: { value: "https://s3.example/recibo.pdf" } });

    fireEvent.click(screen.getByRole("button", { name: /Confirmar Repasse/i }));

    await waitFor(() => expect(onProcess).toHaveBeenCalledTimes(1));
    expect(onProcess).toHaveBeenCalledWith("t1", {
      proof_url: "https://s3.example/recibo.pdf",
      note: "TED enviado 14:30",
    });
  });

  it("permite anexar um arquivo pelo input de comprovante", () => {
    render(<ProcessRepasseModal transferId="t1" transfer={baseTransfer} onClose={vi.fn()} onProcess={vi.fn()} />);
    const fileInput = document.getElementById("repasse-proof-file") as HTMLInputElement;
    expect(fileInput).toBeTruthy();
    expect(fileInput.getAttribute("accept")).toBe(".pdf,.jpg,.jpeg,.png");
  });

  it("não conclui o repasse sem comprovante", async () => {
    const onProcess = vi.fn();
    render(<ProcessRepasseModal transferId="t1" transfer={baseTransfer} onClose={vi.fn()} onProcess={onProcess} />);

    fireEvent.click(screen.getByRole("button", { name: /Confirmar Repasse/i }));

    expect(await screen.findByText(/Anexe um comprovante ou informe a URL/i)).toBeInTheDocument();
    expect(onProcess).not.toHaveBeenCalled();
  });
});
