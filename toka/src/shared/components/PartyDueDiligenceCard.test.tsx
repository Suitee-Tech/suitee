import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PartyDTO } from "../services/deal.service";
import { PartyDueDiligenceCard } from "./PartyDueDiligenceCard";

const mocks = vi.hoisted(() => ({
  notifyApiError: vi.fn(),
}));

vi.mock("../services/errorToast", () => ({
  notifyApiError: mocks.notifyApiError,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function makeParty(id = "party-1"): PartyDTO {
  return {
    id,
    name: "Fernando Pessoa",
    email: "fernando@example.com",
    role: "tenant",
    is_primary: true,
    due_diligence: {
      score_serasa: 700,
      cnd_status: "OK",
      legal_opinion: "Sem restrições",
      status: "PENDING",
      updated_at: "2026-07-28T12:00:00.000Z",
    },
    created_at: "2026-07-28T12:00:00.000Z",
    updated_at: "2026-07-28T12:00:00.000Z",
  };
}

describe("PartyDueDiligenceCard async state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps the editor pending until the mutation succeeds and blocks duplicate saves", async () => {
    const user = userEvent.setup();
    const request = deferred<unknown>();
    const update = vi.fn().mockReturnValueOnce(request.promise);
    render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={makeParty()}
        onUpdatePartyDueDiligence={update}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Editar/i }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(update).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Salvando…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Salvando…" }));
    expect(update).toHaveBeenCalledTimes(1);

    await act(async () => {
      request.resolve({});
      await request.promise;
    });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Salvar" })).not.toBeInTheDocument();
    });
  });

  it("keeps the editor open and surfaces a failed mutation", async () => {
    const user = userEvent.setup();
    const error = new Error("update failed");
    const update = vi.fn().mockRejectedValueOnce(error);
    render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={makeParty()}
        onUpdatePartyDueDiligence={update}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Editar/i }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => {
      expect(mocks.notifyApiError).toHaveBeenCalledWith(error, {
        context: "Atualizar análise da parte",
      });
    });
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeEnabled();
  });

  it("does not let an old deal request close the editor for the next deal", async () => {
    const user = userEvent.setup();
    const request = deferred<unknown>();
    const update = vi.fn().mockReturnValueOnce(request.promise);
    const view = render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={makeParty()}
        onUpdatePartyDueDiligence={update}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Editar/i }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    view.rerender(
      <PartyDueDiligenceCard
        dealId="deal-2"
        party={makeParty()}
        onUpdatePartyDueDiligence={update}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Editar/i }));

    await act(async () => {
      request.resolve({});
      await request.promise;
    });

    expect(screen.getByRole("button", { name: "Salvar" })).toBeInTheDocument();
    expect(mocks.notifyApiError).not.toHaveBeenCalled();
  });
});
