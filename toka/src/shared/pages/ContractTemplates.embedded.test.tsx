import PizZip from "pizzip";
import { forwardRef, useImperativeHandle } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ContractTemplates } from "./ContractTemplates";

function makeMinimalDocxBlob(text = "Contrato {{buyer_name}}"): Blob {
  const zip = new PizZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body>
</w:document>`,
  );
  const bytes = zip.generate({ type: "uint8array" });
  return new Blob([bytes.buffer as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

const editorSpies = vi.hoisted(() => ({
  insert: vi.fn(async () => ({ success: true })),
  replace: vi.fn(async () => ({ success: true })),
  queryMatch: vi.fn(async () => ({ items: [] as Array<{ target: unknown }> })),
  selectionCurrent: vi.fn(async () => ({ selectionTarget: { from: 1, to: 1 } })),
  replaceDocument: vi.fn(async () => ({ ok: true })),
  exportEditorsToDOCX: vi.fn(),
  openSurface: vi.fn(),
  blocksList: vi.fn(async () => ({ blocks: [] as Array<{ nodeId: string; text: string }> })),
  setSelectionTarget: vi.fn(),
  lastProps: null as Record<string, unknown> | null,
}));

// O editor de modelos é DOCX (SuperDoc) + detecção de variáveis: pesado e
// dependente de canvas. Aqui ele é reduzido ao mínimo para provar o CONTRATO do
// modo embutido — o painel da esteira monta esta tela para cadastrar o primeiro
// modelo, e nesse modo ela abre direto no cadastro, fecha pelo `onExit` e devolve
// o modelo salvo por `onSaved`.
vi.mock("superdoc", () => ({
  BlankDOCX: new Uint8Array(),
  getFileObject: async (_content: unknown, name: string) =>
    new File([new Uint8Array()], name, {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }),
}));

vi.mock("@superdoc-dev/react", () => ({
  SuperDocEditor: forwardRef((props: Record<string, unknown>, ref) => {
    editorSpies.lastProps = props;
    useImperativeHandle(ref, () => ({
      getInstance: () => ({
        replaceDocument: editorSpies.replaceDocument,
        exportEditorsToDOCX: editorSpies.exportEditorsToDOCX,
        openSurface: editorSpies.openSurface,
        activeEditor: {
          doc: {
            blocks: { list: editorSpies.blocksList },
            query: { match: editorSpies.queryMatch },
            selection: { current: editorSpies.selectionCurrent },
            insert: editorSpies.insert,
            replace: editorSpies.replace,
          },
          authoring: { setSelectionTarget: editorSpies.setSelectionTarget },
        },
      }),
    }));
    return (
      <div data-testid="superdoc-editor" className="superdoc-editor-container">
        <p data-source-node-id="block-1" data-layout-story="body">
          VENDEDOR(A): , CPF/CNPJ
        </p>
      </div>
    );
  }),
}));

vi.mock("../hooks/useVariableDetection", () => ({
  useVariableDetection: () => ({ allFoundKeys: [], identifiedVars: [], unidentifiedKeys: [], isScanning: false, triggerScan: vi.fn() }),
}));

vi.mock("../hooks/useDomVariableHighlight", () => ({ useDomVariableHighlight: vi.fn() }));

vi.mock("../components/contract-editor/VariableSidebar", () => ({
  VariableSidebar: ({ onInsertVariable }: { onInsertVariable: (key: string) => void }) => (
    <button type="button" onClick={() => onInsertVariable("buyer_name")}>
      {"Inserir {{buyer_name}}"}
    </button>
  ),
}));
vi.mock("../components/contract-editor/TextToVariablePopover", () => ({ TextToVariablePopover: () => null }));
vi.mock("../components/contract-editor/VariableMappingDialog", () => ({ VariableMappingDialog: () => null }));

const templateMocks = vi.hoisted(() => ({
  list: vi.fn(
    async (): Promise<
      Array<{
        id: string;
        name: string;
        description: string;
        content: string;
        variables: string[];
        created_at: string;
        updated_at: string;
      }>
    > => [],
  ),
  create: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../services/template.service", () => ({ templateService: templateMocks }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  templateMocks.list.mockResolvedValue([]);
});

describe("ContractTemplates no modo embutido", () => {
  it("abre direto no cadastro e esconde a lista e a tela cheia", async () => {
    render(<ContractTemplates embedded onExit={vi.fn()} onSaved={vi.fn()} />);

    expect(await screen.findByPlaceholderText("Nome do modelo...")).toBeInTheDocument();
    expect(await screen.findByTestId("superdoc-editor")).toBeInTheDocument();
    // A LISTA da tela de modelos nunca aparece dentro do painel da esteira.
    expect(screen.queryByRole("heading", { name: "Modelos de Contrato" })).not.toBeInTheDocument();
    expect(screen.queryByTitle("Tela Cheia")).not.toBeInTheDocument();
  });

  it("fecha pelo onExit em vez de voltar para a lista", async () => {
    const onExit = vi.fn();
    const user = userEvent.setup();
    render(<ContractTemplates embedded onExit={onExit} onSaved={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Fechar cadastro do modelo" }));

    expect(onExit).toHaveBeenCalledTimes(1);
    // Sem `onExit` a tela cairia na lista de modelos; dentro do painel ela
    // apenas some — quem fecha o painel é a esteira.
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Modelos de Contrato" })).not.toBeInTheDocument(),
    );
  });

  it("na rota, segue abrindo pela lista (o cadastro não abre sozinho)", async () => {
    render(<ContractTemplates />);

    expect(await screen.findByRole("heading", { name: "Modelos de Contrato" })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Nome do modelo...")).not.toBeInTheDocument();
  });

  it("insere variável diretamente no cursor do editor ao clicar na barra lateral", async () => {
    const user = userEvent.setup();
    render(<ContractTemplates embedded onExit={vi.fn()} onSaved={vi.fn()} />);

    const insertBtn = await screen.findByRole("button", { name: /Inserir/ });
    await user.click(insertBtn);

    await waitFor(() =>
      expect(editorSpies.insert).toHaveBeenCalledWith({
        target: { from: 1, to: 1 },
        value: "{{buyer_name}}",
        type: "text",
      }),
    );
  });

  it("abre diretamente um modelo existente no modo embutido via initialTemplateId e filtra na lista", async () => {
    templateMocks.list.mockResolvedValue([
      { id: "tpl-venda", name: "Contrato de Venda Residencial", description: "Modelo padrão", content: "", variables: ["deal_type"], created_at: "", updated_at: "" },
      { id: "tpl-loc", name: "Contrato de Locação", description: "Residencial", content: "", variables: ["rent_monthly_amount"], created_at: "", updated_at: "" },
    ]);

    const { unmount } = render(<ContractTemplates embedded initialTemplateId="tpl-venda" onExit={vi.fn()} onSaved={vi.fn()} />);
    expect(await screen.findByDisplayValue("Contrato de Venda Residencial")).toBeInTheDocument();
    unmount();

    render(<ContractTemplates />);
    expect(await screen.findByText("Contrato de Venda Residencial")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Buscar modelo de contrato" }), {
      target: { value: "Locação" },
    });
    expect(screen.queryByText("Contrato de Venda Residencial")).not.toBeInTheDocument();
    expect(screen.getByText("Contrato de Locação")).toBeInTheDocument();
  });

  it("configura SuperDoc em modo contained, toolbar PT-BR responsiva, busca localizada e menu de contexto", async () => {
    render(<ContractTemplates embedded onExit={vi.fn()} onSaved={vi.fn()} />);

    const editorEl = await screen.findByTestId("superdoc-editor");
    expect(editorSpies.lastProps?.contained).toBe(true);
    expect(editorSpies.lastProps?.zoom).toMatchObject({ mode: "fit-width" });
    expect(editorSpies.lastProps?.uiDisplayFallbackFont).toContain("Figtree");
    expect(editorSpies.lastProps?.ui).toMatchObject({
      toolbar: {
        responsiveTo: "container",
        overflow: "menu",
        strings: { undo: "Desfazer", redo: "Refazer" },
        includeItems: ["watermark", "page-number"],
      },
      search: { strings: { findPlaceholder: "Localizar no documento..." } },
    });
    expect(
      (editorSpies.lastProps?.ui as { contextMenu?: { sections?: Array<{ id: string }> } })
        ?.contextMenu?.sections?.[0]?.id,
    ).toBe("suitee-variables");
    expect(editorEl.closest(".max-w-\\[850px\\]")).toBeNull();
  });

  it("protege alterações não salvas ao sair, permite salvar com Ctrl+S e abre simulação preenchida", async () => {
    const onExit = vi.fn();
    const user = userEvent.setup();
    editorSpies.exportEditorsToDOCX.mockResolvedValue([
      makeMinimalDocxBlob("Contrato {{deal_type}} com {{buyer_name}}"),
    ]);
    templateMocks.create.mockResolvedValue({
      id: "tpl-new",
      name: "Minuta Teste",
      description: "",
      content: "",
      variables: ["deal_type", "buyer_name"],
      created_at: "",
      updated_at: "",
    });

    render(<ContractTemplates embedded onExit={onExit} onSaved={vi.fn()} />);

    const nameInput = await screen.findByPlaceholderText("Nome do modelo...");
    await user.type(nameInput, "Minuta Teste");
    expect(screen.getByText("Alterações não salvas")).toBeInTheDocument();

    // Tentar sair pede confirmação antes de descartar.
    await user.click(screen.getByRole("button", { name: "Fechar cadastro do modelo" }));
    await screen.findByRole("button", { name: "Descartar e sair" });
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onExit).not.toHaveBeenCalled();

    // Botão Simular abre diálogo com dados fictícios preenchidos.
    await user.click(screen.getByRole("button", { name: /Simular/ }));
    expect(await screen.findByText("Simulação de Contrato Preenchido")).toBeInTheDocument();
    expect(await screen.findByText(/2 tag\(s\) simulada\(s\) em contexto de Venda/)).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });

    // Atalho Ctrl+S dispara salvamento direto.
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    await waitFor(() => expect(templateMocks.create).toHaveBeenCalledTimes(1));
  });

  it("abre checklist flutuante via openSurface no editor de modelos", async () => {
    const user = userEvent.setup();
    render(<ContractTemplates embedded onExit={vi.fn()} onSaved={vi.fn()} />);

    await screen.findByTestId("superdoc-editor");
    await user.click(screen.getByRole("button", { name: /Checklist/ }));

    expect(editorSpies.openSurface).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "template-clause-audit",
        mode: "floating",
        title: "Checklist de Cláusulas",
      }),
    );
  });

  it("insere variável arrastada no caractere exato do ponto de soltura", async () => {
    editorSpies.blocksList.mockResolvedValue({
      blocks: [{ nodeId: "block-1", text: "VENDEDOR(A): , CPF/CNPJ" }],
    });
    render(<ContractTemplates embedded onExit={vi.fn()} onSaved={vi.fn()} />);

    const editorEl = await screen.findByTestId("superdoc-editor");
    const paragraph = editorEl.querySelector('[data-source-node-id="block-1"]')!;
    const textNode = paragraph.firstChild as Text;

    (document as unknown as { caretRangeFromPoint?: () => Range }).caretRangeFromPoint = () => {
      const r = document.createRange();
      r.setStart(textNode, "VENDEDOR(A): ".length);
      r.collapse(true);
      return r;
    };

    const dataTransfer = {
      types: ["text/plain"],
      dropEffect: "copy",
      getData: (mime: string) => (mime === "text/plain" ? "{{seller_name}}" : ""),
    };

    fireEvent.drop(paragraph, { clientX: 120, clientY: 80, dataTransfer });

    await waitFor(() =>
      expect(editorSpies.insert).toHaveBeenCalledWith({
        target: {
          kind: "selection",
          start: { kind: "text", blockId: "block-1", offset: 13 },
          end: { kind: "text", blockId: "block-1", offset: 13 },
        },
        value: "{{seller_name}}",
        type: "text",
      }),
    );
  });
});
