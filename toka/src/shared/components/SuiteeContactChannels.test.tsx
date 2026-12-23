import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  SUITEE_COMMERCIAL_EMAIL,
  SUITEE_SUPPORT_EMAIL,
  buildMailtoHref,
  safeMailtoUrl,
} from "../config/contact";
import { SuiteeContactChannels } from "./SuiteeContactChannels";

describe("contact config", () => {
  it("monta href mailto codificando assunto", () => {
    expect(buildMailtoHref(SUITEE_COMMERCIAL_EMAIL, "Plano Enterprise Suitee")).toBe(
      "mailto:comercial@suitee.com.br?subject=Plano%20Enterprise%20Suitee",
    );
    expect(buildMailtoHref(SUITEE_SUPPORT_EMAIL)).toBe("mailto:suporte@suitee.com.br");
  });

  it("valida URLs mailto com segurança", () => {
    expect(safeMailtoUrl("mailto:suporte@suitee.com.br")).toBe("mailto:suporte@suitee.com.br");
    expect(safeMailtoUrl("mailto:comercial@suitee.com.br?subject=Teste%20Suitee")).toBe(
      "mailto:comercial@suitee.com.br?subject=Teste%20Suitee",
    );
    expect(safeMailtoUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeMailtoUrl("mailto:suporte@suitee.com.br?subject=a\nb")).toBeUndefined();
    expect(safeMailtoUrl("https://suitee.com.br")).toBeUndefined();
  });
});

describe("SuiteeContactChannels", () => {
  it.each(["compact", "grid"] as const)("exibe suporte e comercial no modo %s", async (variant) => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<SuiteeContactChannels variant={variant} />);

    expect(screen.getByRole("link", { name: SUITEE_SUPPORT_EMAIL })).toHaveAttribute(
      "href",
      "mailto:suporte@suitee.com.br?subject=Suporte%20Suitee",
    );
    expect(screen.getByRole("link", { name: SUITEE_COMMERCIAL_EMAIL })).toHaveAttribute(
      "href",
      "mailto:comercial@suitee.com.br?subject=Contato%20Comercial%20Suitee",
    );

    fireEvent.click(screen.getByRole("button", { name: `Copiar ${SUITEE_SUPPORT_EMAIL}` }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(SUITEE_SUPPORT_EMAIL));
    expect(
      await screen.findByRole("button", { name: `${SUITEE_SUPPORT_EMAIL} copiado` }),
    ).toBeInTheDocument();
  });
});
