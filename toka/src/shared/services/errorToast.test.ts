import { describe, expect, it, vi, beforeEach } from "vitest";

const toastErrorMock = vi.hoisted(() => vi.fn());

vi.mock("sonner", () => ({
  toast: {
    error: toastErrorMock,
  },
}));

import { notifyApiError } from "./errorToast";

describe("notifyApiError — erros de imóvel e captação", () => {
  beforeEach(() => {
    toastErrorMock.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("traduz invalid capturing broker para mensagem acionável em português", () => {
    notifyApiError(
      {
        response: {
          status: 400,
          data: { message: "invalid capturing broker for tenant: broker abc-123 not found" },
        },
      },
      { context: "Erro ao criar imóvel" },
    );

    expect(toastErrorMock).toHaveBeenCalledWith(
      "Erro ao criar imóvel: O corretor captador selecionado não está cadastrado ou ativo nesta imobiliária. Selecione um corretor válido ou remova o vínculo para adicioná-lo depois.",
    );
  });

  it("traduz invalid owner lead para português", () => {
    notifyApiError(
      {
        response: {
          status: 400,
          data: { error: "invalid owner lead for tenant: lead xyz not found" },
        },
      },
      { context: "Erro ao registrar captação" },
    );

    expect(toastErrorMock).toHaveBeenCalledWith(
      "Erro ao registrar captação: O proprietário selecionado não foi encontrado nesta imobiliária. Selecione um cliente/lead válido ou remova o vínculo.",
    );
  });

  it("traduz erro de captação exclusiva compartilhada", () => {
    notifyApiError(
      {
        response: {
          status: 400,
          data: { message: "property with exclusive capture cannot be shared in the partnership portfolio" },
        },
      },
      { context: "Salvar imóvel" },
    );

    expect(toastErrorMock).toHaveBeenCalledWith(
      "Salvar imóvel: Imóveis com captação exclusiva não podem ser compartilhados no portfólio de parceiros.",
    );
  });
});
