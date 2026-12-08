import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VerifySignature } from "./VerifySignature";
import { SignatureVerificationError } from "../services/signatureVerification.service";

const mocks = vi.hoisted(() => ({
  fetchPublicSignatureVerification: vi.fn(),
}));

vi.mock("../services/signatureVerification.service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../services/signatureVerification.service")>();
  return {
    ...actual,
    fetchPublicSignatureVerification: mocks.fetchPublicSignatureVerification,
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("VerifySignature", () => {
  it("renders verified certificate details, hashes, and masked signers for a valid contract", async () => {
    mocks.fetchPublicSignatureVerification.mockResolvedValue({
      contract_id: "6b46de4a-c848-4a06-bf26-5110fd61d49a",
      envelope_id: "env-42",
      kind: "contract",
      status: "FINISHED",
      verified: true,
      created_at: "2026-12-02T12:00:00Z",
      completed_at: "2026-12-02T14:00:00Z",
      documents: [{ filename: "contrato.pdf", sha256: "deadbeef1234" }],
      signers: [
        {
          name: "Lucas Mendes Barros",
          email_hint: "lu***@ex***.com",
          role: "sign",
          status: "SIGNED",
          signed_at: "2026-12-02T14:00:00Z",
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={["/verify/6b46de4a-c848-4a06-bf26-5110fd61d49a"]}>
        <Routes>
          <Route path="/verify/:contractId" element={<VerifySignature />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Documento assinado e autêntico")).toBeInTheDocument();
    });
    expect(screen.getByText("deadbeef1234")).toBeInTheDocument();
    expect(screen.getByText("Lucas Mendes Barros")).toBeInTheDocument();
    expect(screen.getByText("Signatário · lu***@ex***.com")).toBeInTheDocument();
  });

  it("renders error alert when verification endpoint returns not found", async () => {
    mocks.fetchPublicSignatureVerification.mockRejectedValue(
      new SignatureVerificationError(
        "Nenhum registro de assinatura eletrônica foi encontrado para este código.",
        "not_found",
      ),
    );

    render(
      <MemoryRouter initialEntries={["/verify/11111111-1111-4111-8111-111111111111"]}>
        <Routes>
          <Route path="/verify/:contractId" element={<VerifySignature />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(
      screen.getByText("Nenhum registro de assinatura eletrônica foi encontrado para este código."),
    ).toBeInTheDocument();
  });

  it("normalizes /verify/20<uuid> URL artifact to the canonical contract UUID", async () => {
    mocks.fetchPublicSignatureVerification.mockResolvedValue({
      contract_id: "b3a352d4-83dc-4209-92d0-fe70c684d2aa",
      envelope_id: "5ba64ede-ea97-46ae-a966-83a87cd0847c",
      kind: "contract",
      status: "FINISHED",
      verified: true,
      created_at: "2026-12-07T11:25:54Z",
      completed_at: "2026-12-07T11:27:19Z",
      documents: [{ filename: "contrato.pdf", sha256: "80ce0aa8" }],
      signers: [],
    });

    render(
      <MemoryRouter initialEntries={["/verify/20b3a352d4-83dc-4209-92d0-fe70c684d2aa"]}>
        <Routes>
          <Route path="/verify/:contractId" element={<VerifySignature />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Documento assinado e autêntico")).toBeInTheDocument();
    });
    expect(mocks.fetchPublicSignatureVerification).toHaveBeenCalledWith(
      "b3a352d4-83dc-4209-92d0-fe70c684d2aa",
      expect.any(AbortSignal),
    );
  });
});
