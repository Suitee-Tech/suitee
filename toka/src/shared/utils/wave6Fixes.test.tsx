import { useRef } from "react";
import { act, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TerminateContractModal } from "../components/ContractLifecycleModals";
import { useAISSEStream } from "../components/ai/hooks/useAISSEStream";
import type { ChatMessage } from "../components/ai/types";
import { ContractStatus, type Contract } from "../contracts/types";
import { isPublicAuthRedirectExemptPath } from "../lib/publicRoutes";
import * as aiService from "../services/ai.service";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("../services/contract.service", () => ({
  contractService: {
    previewTerminationFee: vi.fn().mockResolvedValue({ suggested_fee: 0, explanation: "" }),
    terminate: vi.fn(),
  },
}));

describe("Wave 6 fixes", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("identifica corretamente rotas públicas isentas de redirecionamento de sessão", () => {
    expect(isPublicAuthRedirectExemptPath("/login")).toBe(true);
    expect(isPublicAuthRedirectExemptPath("/portal/login")).toBe(true);
    expect(isPublicAuthRedirectExemptPath("/verify")).toBe(true);
    expect(isPublicAuthRedirectExemptPath("/verify/ctr-123")).toBe(true);
    expect(isPublicAuthRedirectExemptPath("/pagamentos/sandbox/sbx-123")).toBe(true);
    expect(isPublicAuthRedirectExemptPath("/forgot-password")).toBe(true);
    expect(isPublicAuthRedirectExemptPath("/reset-password")).toBe(true);
    expect(isPublicAuthRedirectExemptPath("/privacy")).toBe(true);
    expect(isPublicAuthRedirectExemptPath("/portal/privacy")).toBe(true);

    expect(isPublicAuthRedirectExemptPath("/")).toBe(false);
    expect(isPublicAuthRedirectExemptPath("/contratos/ctr-123")).toBe(false);
    expect(isPublicAuthRedirectExemptPath("/mensagens")).toBe(false);
  });

  it("TerminateContractModal reconhece contratos RENT e rental como locação", () => {
    const rentalContract = {
      id: "ctr-rent-1",
      type: "RENT",
      status: ContractStatus.ACTIVE,
      value: 3500,
    } as Contract;

    const { rerender } = render(
      <TerminateContractModal open onClose={vi.fn()} contract={rentalContract} />,
    );
    expect(screen.getByText(/Devolução de caução/i)).toBeInTheDocument();
    expect(screen.getByText(/Exigir vistoria de saída concluída/i)).toBeInTheDocument();

    rerender(
      <TerminateContractModal
        open
        onClose={vi.fn()}
        contract={{ ...rentalContract, type: "rental" }}
      />,
    );
    expect(screen.getByText(/Exigir vistoria de saída concluída/i)).toBeInTheDocument();
  });

  it("useAISSEStream não aborta o stream SSE ao minimizar (open -> false), apenas ao desmontar", async () => {
    let capturedSignal: AbortSignal | undefined;
    let resolveStream!: () => void;

    vi.spyOn(aiService, "chatStream").mockImplementation(
      (_convId, _msg, _ctx, _onEvent, signal) =>
        new Promise<void>((resolve) => {
          capturedSignal = signal;
          resolveStream = resolve;
        }),
    );

    const messages: ChatMessage[] = [];
    const setMessages = vi.fn((updater) => {
      if (typeof updater === "function") {
        const next = updater(messages);
        messages.splice(0, messages.length, ...next);
      }
    });

    const { result, rerender, unmount } = renderHook(
      ({ open }: { open: boolean }) => {
        const convRef = useRef<string | null>("conv-1");
        return useAISSEStream({
          open,
          a2uiEnabled: false,
          screenContext: {},
          currentConversationIdRef: convRef,
          setCurrentConversationId: vi.fn(),
          setMessages,
          onConnectionChange: vi.fn(),
          onHideSuggestions: vi.fn(),
          onShowSuggestions: vi.fn(),
          onStandaloneA2UIEnvelope: vi.fn(),
          onUserInteracted: vi.fn(),
          onClearInput: vi.fn(),
        });
      },
      { initialProps: { open: true } },
    );

    let turnPromise!: Promise<void>;
    act(() => {
      turnPromise = result.current.runStreamTurn({ kind: "prompt", text: "Resuma pipeline" });
    });

    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    rerender({ open: false });
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);

    resolveStream();
    await act(async () => {
      await turnPromise;
    });
  });
});
