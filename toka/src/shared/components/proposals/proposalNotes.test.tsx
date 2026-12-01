import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { htmlToProposalMarkdown, normalizeProposalMarkdown } from "./proposalNotes";
import { ProposalNotesContent } from "./ProposalNotesContent";
import { ProposalRichTextEditor } from "./ProposalRichTextEditor";

afterEach(() => {
  cleanup();
});

describe("proposalNotes utilities & rich components", () => {
  it("breaks unbroken inline numbered clauses into clean blocks while keeping currency decimals intact", () => {
    const legacy =
      "Condições para aquisição 1. Valor total de R$ 3.000.000,00 à vista. 2. Sinal de negócio de R$ 150.000,00.";
    const normalized = normalizeProposalMarkdown(legacy);
    expect(normalized).toContain("Condições para aquisição\n\n1. Valor total de R$ 3.000.000,00 à vista.");
    expect(normalized).toContain("\n\n2. Sinal de negócio de R$ 150.000,00.");
  });

  it("converts pasted rich HTML into readable Markdown", () => {
    const html =
      "<h3>Condições</h3><p>Pagamento <strong>à vista</strong> em <em>até 45 dias</em>.</p><ol><li>Sinal de 5%</li><li>Saldo na escritura</li></ol>";
    const md = htmlToProposalMarkdown(html);
    expect(md).toContain("### Condições");
    expect(md).toContain("Pagamento **à vista** em *até 45 dias*.");
    expect(md).toContain("1. Sinal de 5%\n2. Saldo na escritura");
  });

  it("renders rich Markdown conditions without literal quotes and supports expand/collapse", () => {
    const longText = `### Condições\n\n**Valor:** R$ 3.000.000\n\n- Sinal na assinatura\n- Saldo na escritura\n\n${"Cláusula adicional detalhada sobre posse, transferência e despesas cartorárias. ".repeat(6)}`;
    render(<ProposalNotesContent notes={longText} collapsible defaultExpanded={false} collapseLength={120} />);

    expect(screen.getByText("Condições")).toBeInTheDocument();
    expect(screen.getByText("Valor:")).toBeInTheDocument();
    expect(screen.queryByText(/^"/)).not.toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: /Ler condições completas/i });
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: /Recolher condições/i })).toBeInTheDocument();
  });

  it("preserves sequential ordered list start numbers across separate clauses", () => {
    const legacy = "Condições gerais 1. Primeira cláusula aqui. 2. Segunda cláusula aqui. 3. Terceira cláusula aqui.";
    const { container } = render(<ProposalNotesContent notes={legacy} />);
    const ols = container.querySelectorAll("ol");
    expect(ols.length).toBeGreaterThan(0);
    expect(ols[0]?.getAttribute("start") ?? "1").toBe("1");
    expect(screen.getByText("Primeira cláusula aqui.")).toBeInTheDocument();
    expect(screen.getByText("Segunda cláusula aqui.")).toBeInTheDocument();
    expect(screen.getByText("Terceira cláusula aqui.")).toBeInTheDocument();
    // Each separate <ol> (when broken by paragraph) preserves start attribute instead of resetting to 1
    if (ols.length > 1) {
      expect(ols[1].getAttribute("start")).toBe("2");
    }
  });

  it("supports toolbar formatting, HTML paste and live preview in ProposalRichTextEditor", () => {
    const handleChange = vi.fn();
    const { rerender } = render(<ProposalRichTextEditor value="" onChange={handleChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Negrito" }));
    expect(handleChange).toHaveBeenCalledWith("**texto em destaque**");

    rerender(<ProposalRichTextEditor value="Pagamento **à vista**" onChange={handleChange} />);
    const editor = screen.getByLabelText("Condições e observações");
    fireEvent.paste(editor, {
      clipboardData: {
        getData: (type: string) =>
          type === "text/html" ? "<p><strong>Cláusula 1</strong>: Prazo 30 dias</p>" : "",
      },
    });
    expect(handleChange).toHaveBeenCalledWith("Pagamento **à vista****Cláusula 1**: Prazo 30 dias");

    fireEvent.click(screen.getByRole("button", { name: /Visualizar/i }));
    expect(screen.getByText("à vista")).toBeInTheDocument();
  });
});
