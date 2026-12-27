import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PropertyGuaranteesSection } from "./PropertyGuaranteesSection";

const getGuaranteePolicyMock = vi.hoisted(() => vi.fn());

vi.mock("../services/settings.service", () => ({
  settingsService: {
    getGuaranteePolicy: getGuaranteePolicyMock,
  },
}));

beforeEach(() => {
  getGuaranteePolicyMock.mockReset();
});

afterEach(() => {
  cleanup();
});

function Harness({
  initialSelected = [],
  initialNotes = "",
  tenantId = "tenant-1",
}: {
  initialSelected?: string[];
  initialNotes?: string;
  tenantId?: string;
}) {
  const [selected, setSelected] = useState<string[]>(initialSelected);
  const [notes, setNotes] = useState(initialNotes);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false } },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <PropertyGuaranteesSection
        selected={selected}
        onChange={setSelected}
        notesValue={notes}
        tenantId={tenantId}
        notesRegister={{
          name: "guaranteeNotes",
          onChange: async (e) => {
            setNotes(e.target.value);
          },
          onBlur: async () => {},
          ref: () => {},
        }}
      />
    </QueryClientProvider>
  );
}

describe("PropertyGuaranteesSection", () => {
  it("exibe labels completos, regras legais e contagem de modalidades da imobiliária", async () => {
    getGuaranteePolicyMock.mockResolvedValue({
      enabled_types: ["SEGURO_FIANCA", "TITULO_CAPITALIZACAO", "GARANTIA_DIGITAL"],
      default_income_multiple: 3,
      ocr_confidence_threshold: 0.85,
      doc_max_age_days: 90,
      matricula_max_age_days: 30,
      renewal_alert_days: [60, 30],
      block_signature_without_guarantee: true,
      require_active_for_keys: true,
      allow_pending_post_sign_types: [],
      include_commission_in_royalties: false,
    });

    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.getByText("Garantias locatícias aceitas neste imóvel")).toBeInTheDocument();
    expect(screen.getByText(/Art\. 37 da Lei nº 8\.245\/1991/i)).toBeInTheDocument();
    expect(screen.getByText(/Seguro-incêndio/i)).toBeInTheDocument();

    // Full plain-language labels instead of truncated pills
    expect(
      screen.getByRole("button", { name: /Título de capitalização/i, pressed: false }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Carta fiança bancária/i, pressed: false }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /Cessão fiduciária de quotas de fundo/i,
        pressed: false,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Garantia digital \(fiança onerosa\)/i, pressed: false }),
    ).toBeInTheDocument();

    // Accurate deposit hints (Fiador and Sem garantia must not say "reembolsável")
    expect(screen.getByText(/Sem desembolso inicial/i)).toBeInTheDocument();
    expect(screen.getByText(/Sem garantia vinculada$/i)).toBeInTheDocument();
    expect(screen.getByText(/Devolvida ao fim sem débitos/i)).toBeInTheDocument();

    await waitFor(() =>
      expect(screen.getByText(/Herdará todas as/i)).toHaveTextContent(
        /3 modalidades habilitadas/i,
      ),
    );

    // Selecting an inactive modality shows zero-overlap alert
    const fiadorBtn = screen.getByRole("button", { name: /Fiador/i, pressed: false });
    await user.click(fiadorBtn);
    expect(fiadorBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Nenhuma das garantias marcadas está ativa em Configurações → Locação/i,
    );

    // Selecting an active modality clears the zero-overlap alert
    await user.click(
      screen.getByRole("button", { name: /Seguro-fiança locatícia/i, pressed: false }),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // Clear selection restores inheritance state
    await user.click(screen.getByRole("button", { name: "Limpar seleção" }));
    expect(screen.getByText(/Nenhuma opção restrita/i)).toBeInTheDocument();
  });

  it("exibe contador de caracteres e orientação nas observações sobre garantias", async () => {
    getGuaranteePolicyMock.mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.getByText("0/500")).toBeInTheDocument();
    expect(
      screen.getByText(/Exibido no site público e na ficha do imóvel/i),
    ).toBeInTheDocument();

    const textarea = screen.getByLabelText(/Observações sobre garantias/i);
    await user.type(textarea, "Renda mínima 3x");
    expect(screen.getByText("15/500")).toBeInTheDocument();
  });
});
