import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { MaskedValue } from "./MaskedValue";
import { MessageContent } from "./MessageContent";
import * as aiService from "../../services/ai.service";

describe("MaskedValue and MessageContent PII masking", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders always_masked values with lock and no reveal button", () => {
    render(<MaskedValue value="***8900" kind="always_masked" conversationId="conv-1" />);
    expect(screen.getByText("***8900")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Revelar/i })).not.toBeInTheDocument();
  });

  it("reveals revealable email via audited endpoint and auto-hides after expiry", async () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(aiService, "revealPII").mockResolvedValue({
      token: "«PII:EMAIL:1»",
      kind: "email",
      value: "bruno@cariri.com.br",
      masked: "b***o@cariri.com.br",
      expires_in_seconds: 30,
    });

    render(
      <MaskedValue
        value="b***o@cariri.com.br"
        kind="email"
        conversationId="conv-1"
        revealablePii={[{ token: "«PII:EMAIL:1»", kind: "email", masked: "b***o@cariri.com.br" }]}
      />,
    );

    const btn = screen.getByRole("button", { name: "Revelar contato" });
    await act(async () => {
      fireEvent.click(btn);
    });

    expect(spy).toHaveBeenCalledWith("conv-1", "«PII:EMAIL:1»");
    expect(screen.getByText("bruno@cariri.com.br")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(screen.queryByText("bruno@cariri.com.br")).not.toBeInTheDocument();
    expect(screen.getByText("b***o@cariri.com.br")).toBeInTheDocument();
  });

  it("scrubs accidental raw PII in MessageContent markdown and mounts inline reveal buttons", async () => {
    vi.spyOn(aiService, "revealPII").mockResolvedValue({
      token: "«PII:FONE:1»",
      kind: "phone",
      value: "(85) 99876-5432",
      masked: "***5432",
      expires_in_seconds: 30,
    });

    render(
      <MemoryRouter>
        <MessageContent
          content={"Lead Bruno (CPF 123.456.789-09) — Telefone: ***5432"}
          conversationId="conv-2"
          revealablePii={[{ token: "«PII:FONE:1»", kind: "phone", masked: "***5432" }]}
        />
      </MemoryRouter>,
    );

    expect(screen.queryByText(/123\.456\.789-09/)).not.toBeInTheDocument();
    expect(screen.getByText(/\*\*\*\.789-09/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Revelar contato" }));
    await waitFor(() => {
      expect(screen.getByText("(85) 99876-5432")).toBeInTheDocument();
    });
  });

  it("reveals revealable substrings inside composite card text with >=24px touch button", async () => {
    vi.spyOn(aiService, "revealPII").mockResolvedValue({
      token: "«PII:EMAIL:9»",
      kind: "email",
      value: "maria@cariri.com.br",
      masked: "m***a@cariri.com.br",
      expires_in_seconds: 30,
    });

    render(
      <MaskedValue
        value="Principal: m***a@cariri.com.br"
        conversationId="conv-composite"
        revealablePii={[{ token: "«PII:EMAIL:9»", kind: "email", masked: "m***a@cariri.com.br" }]}
      />,
    );

    const btn = screen.getByRole("button", { name: "Revelar contato" });
    expect(btn.className).toContain("min-h-[24px]");
    fireEvent.click(btn);

    await waitFor(() => {
      expect(screen.getByText("maria@cariri.com.br")).toBeInTheDocument();
    });
  });
});
