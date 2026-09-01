import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { proofService } from "../services/proof.service";
import { MarkPaidCommissionModal } from "./MarkPaidCommissionModal";

vi.mock("../services/proof.service", () => ({
  proofService: {
    upload: vi.fn(),
  },
}));

beforeAll(() => {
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

beforeEach(() => {
  vi.clearAllMocks();
});

describe("MarkPaidCommissionModal", () => {
  it("requires evidence when resolving a paid commission without proof", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const onSave = vi.fn().mockResolvedValue(undefined);

    render(
      <MarkPaidCommissionModal
        mode="attach-proof"
        commissionId="commission-1"
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );

    await user.click(screen.getByRole("button", { name: /anexar e resolver/i }));

    expect(await screen.findByText(/anexe um arquivo ou informe a URL/i)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("uploads a proof file and saves its URL", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const onSave = vi.fn().mockResolvedValue(undefined);
    vi.mocked(proofService.upload).mockResolvedValue({
      url: "https://files.example/commission-proof.pdf",
      filename: "commission-proof.pdf",
      size_bytes: 1024,
      expires_at: "2027-08-29T00:00:00Z",
    });

    render(
      <MarkPaidCommissionModal
        mode="attach-proof"
        commissionId="commission-2"
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );

    const file = new File(["proof"], "commission-proof.pdf", { type: "application/pdf" });
    await user.upload(screen.getByLabelText(/arquivo do comprovante/i), file);
    await user.click(screen.getByRole("button", { name: /anexar e resolver/i }));

    await waitFor(() => {
      expect(proofService.upload).toHaveBeenCalledWith(file, "commission");
      expect(onSave).toHaveBeenCalledWith("commission-2", {
        proof_url: "https://files.example/commission-proof.pdf",
        note: undefined,
      });
    });
  });

  it("keeps the selected file and allows retry when storage is unavailable", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const onSave = vi.fn().mockResolvedValue(undefined);
    vi.mocked(proofService.upload)
      .mockRejectedValueOnce({ response: { status: 503 } })
      .mockResolvedValueOnce({
        url: "https://files.example/commission-proof.pdf",
        filename: "commission-proof.pdf",
        size_bytes: 1024,
        expires_at: "2027-08-29T00:00:00Z",
      });

    render(
      <MarkPaidCommissionModal
        mode="attach-proof"
        commissionId="commission-retry"
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );

    const file = new File(["%PDF-1.4\n%%EOF"], "proof.pdf", { type: "application/pdf" });
    await user.upload(screen.getByLabelText(/arquivo do comprovante/i), file);
    await user.click(screen.getByRole("button", { name: /anexar e resolver/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/temporariamente indisponível/i);
    expect(screen.getByText("proof.pdf")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /anexar e resolver/i }));

    await waitFor(() => {
      expect(proofService.upload).toHaveBeenCalledTimes(2);
      expect(onSave).toHaveBeenCalledWith("commission-retry", {
        proof_url: "https://files.example/commission-proof.pdf",
        note: undefined,
      });
    });
  });
});
