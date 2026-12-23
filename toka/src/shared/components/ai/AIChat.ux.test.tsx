import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createRef, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import * as aiService from "../../services/ai.service";
import { TooltipProvider } from "../../ui/tooltip";
import { ActionCard } from "./ActionCard";
import { AIChat } from "./AIChat";
import { JsonTable } from "./JsonTable";
import { ToolCallBadge } from "./ToolCallBadge";
import { A2UISurface } from "./a2ui/A2UISurface";
import { SUITE_CATALOG_ID } from "./a2ui/protocol";
import { ChatHeader } from "./components/ChatHeader";
import { ChatHistorySheet } from "./components/ChatHistorySheet";
import { ChatInput } from "./components/ChatInput";
import { ChatMessageItem } from "./components/ChatMessageItem";
import { ChatWelcome } from "./components/ChatWelcome";
import { TOOL_LABELS, toolPrompt } from "./components/chatConstants";
import { SlashMenu } from "./SlashMenu";
import { filterSlashCommands } from "./slashCommands";
import { resolveContextLabel, useAIChatContext } from "./hooks/useAIChatContext";
import { useAISSEStream } from "./hooks/useAISSEStream";
import type { ChatMessage } from "./types";

describe("Suitee IA UI/UX & Accessibility Contracts", () => {
  it("resolves root route label to Painel instead of generic fallback", () => {
    expect(resolveContextLabel("/")).toBe("Painel");
    expect(resolveContextLabel("/leads/123")).toBe("Leads · Detalhes");
    expect(resolveContextLabel("/configuracoes")).toBe("Configurações");
  });

  it("renders ChatHistorySheet without nested interactive buttons and highlights Nova conversa", () => {
    const onDelete = vi.fn();
    const { container } = render(
      <ChatHistorySheet
        open={true}
        onOpenChange={vi.fn()}
        historyLoading={false}
        conversations={[
          {
            id: "conv-1",
            tenant_id: "t1",
            account_id: "a1",
            title: "Lead Alice",
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        ]}
        conversationPreviews={{ "conv-1": "Resumo do atendimento" }}
        currentConversationId="conv-1"
        onNewConversation={vi.fn()}
        onClearHistory={vi.fn()}
        onRefresh={vi.fn()}
        onLoadConversation={vi.fn()}
        onDeleteConversation={onDelete}
        formatConversationTime={() => "06/12 19:00"}
      />,
    );

    expect(container.querySelector("button button")).toBeNull();
    const newBtn = screen.getByRole("button", { name: /Nova conversa/i });
    expect(newBtn.className).toContain("bg-primary");
    const deleteBtn = screen.getByRole("button", { name: "Excluir conversa Lead Alice" });
    fireEvent.click(deleteBtn);
    expect(onDelete).toHaveBeenCalledWith("conv-1", "Lead Alice");
  });

  it("preserves user draft in ActionCard raw JSON mode and validates cleanly", () => {
    const onPrimary = vi.fn();
    render(
      <ActionCard
        action={{
          id: "act-1",
          title: "Atualizar lead",
          inputs_schema: {
            type: "object",
            properties: { note: { type: "string", title: "Observação" } },
          },
          inputs_default: { note: "inicial" },
        }}
        onPrimary={onPrimary}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Editar JSON" }));
    const rawBox = screen.getByLabelText("Parâmetros em JSON") as HTMLTextAreaElement;
    fireEvent.change(rawBox, { target: { value: '{"note": ' } });
    expect(rawBox.value).toBe('{"note": ');
    expect(screen.getByText(/JSON incompleto/i)).toBeInTheDocument();

    fireEvent.change(rawBox, { target: { value: '{"note": "atualizada"}' } });
    expect(screen.queryByText(/JSON incompleto/i)).not.toBeInTheDocument();
  });

  it("keeps ChatWelcome visible without suggestions and adjusts desktop controls vs mobile/page", () => {
    render(
      <ChatWelcome
        greetingName="Bruno"
        contextLabel="Painel"
        isPage={false}
        isConnected={true}
        toolsError={null}
        suggestions={[]}
        isLoadingSuggestions={false}
        onSuggestionClick={vi.fn()}
      />,
    );

    expect(screen.getByText(/Olá, Bruno/)).toBeInTheDocument();
    expect(screen.getByText("Painel")).toBeInTheDocument();
    expect(screen.queryByText(/Ferramentas do sistema/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Atalhos rápidos/i)).not.toBeInTheDocument();
  });

  it("renders ChatHeader status colors and Voltar ao painel in page mode", () => {
    const { container, rerender } = render(
      <ChatHeader
        isConnected={false}
        availableToolNames={[]}
        isExpanded={false}
        isPage={false}
        onReloadTools={vi.fn()}
        onOpenHistory={vi.fn()}
        onNewConversation={vi.fn()}
        onToggleExpand={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const header = container.querySelector("header");
    expect(header?.className).toContain("min-h-14");
    expect(header?.className).not.toMatch(/(?:^|\s)h-14(?:\s|$)/);
    expect(container.querySelector(".bg-status-critical")).not.toBeNull();
    const expandBtn = screen.getByRole("button", { name: "Expandir painel" });
    expect(expandBtn.className).toContain("hidden");
    expect(expandBtn.className).toContain("md:inline-flex");

    rerender(
      <ChatHeader
        isConnected={true}
        availableToolNames={["search_leads"]}
        isExpanded={false}
        isPage={true}
        onReloadTools={vi.fn()}
        onOpenHistory={vi.fn()}
        onNewConversation={vi.fn()}
        onToggleExpand={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(container.querySelector("header")?.className).toContain("min-h-16");
    expect(container.querySelector(".bg-status-ok")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Voltar ao painel" })).toBeInTheDocument();
  });

  it("renders error alert with 1-click Retry in ChatMessageItem", () => {
    const onRetry = vi.fn();
    render(
      <MemoryRouter>
        <ChatMessageItem
          msg={{
            id: "err-1",
            role: "assistant",
            content: "Não consegui concluir a resposta da IA agora.",
            timestamp: new Date(),
            status: "error",
            retryPayload: { kind: "prompt", text: "Resuma meus leads" },
          }}
          userName="Bruno"
          executingActionId={null}
          onSendMessage={vi.fn()}
          onExecuteAction={vi.fn()}
          onRetry={onRetry}
          onSetInput={vi.fn()}
          onFocusInput={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Não consegui concluir a resposta da IA agora.");
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(onRetry).toHaveBeenCalledWith("err-1", { kind: "prompt", text: "Resuma meus leads" });
  });

  it("clears stray newlines when submitting empty input via Enter in ChatInput", () => {
    const onInputChange = vi.fn();
    const onSend = vi.fn();
    const inputRef = createRef<HTMLTextAreaElement>();

    render(
      <TooltipProvider>
        <ChatInput
          input={"\n"}
          isTyping={false}
          isPage={false}
          open={true}
          slashOpen={false}
          slashQuery=""
          slashCommands={[]}
          slashActiveIndex={0}
          inputRef={inputRef}
          onInputChange={onInputChange}
          onSend={onSend}
          onAbort={vi.fn()}
          onSlashSelect={vi.fn()}
          onSlashIndexChange={vi.fn()}
          onSlashOpenChange={vi.fn()}
        />
      </TooltipProvider>,
    );

    const textbox = screen.getByRole("combobox", { name: "Pergunte à Suitee IA" });
    fireEvent.keyDown(textbox, { key: "Enter" });
    expect(onInputChange).toHaveBeenCalledWith("");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("renders SlashMenu listbox in Portuguese and syncs aria-selected with activeIndex", () => {
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
    if (typeof HTMLElement.prototype.scrollIntoView !== "function") {
      HTMLElement.prototype.scrollIntoView = () => {};
    }

    render(
      <SlashMenu
        open={true}
        query=""
        commands={[
          { command: "leads", label: "/leads", description: "Listar leads", kind: "prompt", expand: "..." },
          { command: "imoveis", label: "/imoveis", description: "Listar imóveis", kind: "prompt", expand: "..." },
        ]}
        activeIndex={1}
        onSelect={vi.fn()}
      />,
    );

    const listboxes = screen.getAllByRole("listbox", { name: "Comandos rápidos" });
    expect(listboxes).toHaveLength(1);
    expect(screen.queryByRole("listbox", { name: "Suggestions" })).not.toBeInTheDocument();
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-selected", "false");
    expect(options[1]).toHaveAttribute("aria-selected", "true");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("retries automatically once when SSE ends abruptly without terminal event", async () => {
    const spy = vi
      .spyOn(aiService, "chatStream")
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(async (_convId, _msg, _ctx, onEvent) => {
        onEvent({
          type: "message",
          data: {
            conversation_id: "conv-reconnect",
            content: "Recuperado na reconexão",
          },
        });
        onEvent({ type: "done", data: { conversation_id: "conv-reconnect" } });
      });

    const messages: ChatMessage[] = [];
    const setMessages = vi.fn((updater) => {
      if (typeof updater === "function") {
        const next = updater(messages);
        messages.splice(0, messages.length, ...next);
      }
    });

    const { result } = renderHook(() => {
      const convRef = useRef<string | null>(null);
      return useAISSEStream({
        open: true,
        a2uiEnabled: true,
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
    });

    await act(async () => {
      await result.current.runStreamTurn({ kind: "prompt", text: "Resuma leads" });
    });

    await waitFor(() => {
      expect(spy).toHaveBeenCalledTimes(2);
    });
  });

  it("hides technical dry_run switch in ActionCard, translates status/tool badges to pt-BR, and resolves A2UI Button route contextPath", () => {
    render(
      <TooltipProvider>
        <ToolCallBadge toolName="get_financial_dashboard" status="done" resultPreview='{"message":"Contracts retrieved successfully"}' />
      </TooltipProvider>,
    );
    expect(screen.getByText("Painel de inadimplência")).toBeInTheDocument();

    render(
      <ActionCard
        action={{
          id: "act-status",
          tool_name: "update_deal_status",
          title: "Executar update_deal_status",
          inputs_schema: {
            type: "object",
            properties: {
              deal_id: { type: "string" },
              status: { type: "string", enum: ["NEGOTIATION", "CONVERTED"] },
              dry_run: { type: "boolean" },
            },
          },
          inputs_default: { deal_id: "d1", status: "CONVERTED", dry_run: false },
        }}
        onPrimary={vi.fn()}
      />,
    );
    expect(screen.getByText("Mover etapa do negócio")).toBeInTheDocument();
    expect(screen.getByText("Negócio")).toBeInTheDocument();
    expect(screen.queryByText(/dry_run|dry run/i)).not.toBeInTheDocument();
    expect(screen.getAllByText("Convertido").length).toBeGreaterThan(0);

    const onAction = vi.fn();
    render(
      <MemoryRouter>
        <A2UISurface
          surface={{
            surfaceId: "fin-mes",
            catalogId: SUITE_CATALOG_ID,
            title: "Resumo",
            rootId: "root",
            dataModel: {},
            components: {
              root: { id: "root", component: "Row", children: ["b1"] },
              b1: {
                id: "b1",
                component: "Button",
                label: "Ver repasses",
                action: { name: "open_path", contextPath: "/financeiro/repasses" },
              },
            },
          }}
          onUpdateData={vi.fn()}
          onAction={onAction}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Ver repasses" }));
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        actionName: "open_path",
        context: expect.objectContaining({
          openPath: "/financeiro/repasses",
          contextPath: "/financeiro/repasses",
        }),
      }),
    );
  });

  it("renders non-overlapping ChatInput composer, ChatHistorySheet filter and Atual badge, multiline ActionCard notes, and calm history avatars", () => {
    const srcSpy = vi.fn();
    Element.prototype.scrollIntoView = srcSpy;

    const { container: composerContainer } = render(
      <TooltipProvider>
        <ChatInput
          input="Olá"
          isTyping={false}
          isPage={false}
          open={true}
          slashOpen={false}
          slashQuery=""
          slashCommands={[]}
          slashActiveIndex={0}
          inputRef={createRef<HTMLTextAreaElement>()}
          onInputChange={vi.fn()}
          onSend={vi.fn()}
          onAbort={vi.fn()}
          onSlashSelect={vi.fn()}
          onSlashIndexChange={vi.fn()}
          onSlashOpenChange={vi.fn()}
        />
      </TooltipProvider>,
    );
    const sendBtn = composerContainer.querySelector('button[aria-label="Enviar"]');
    expect(sendBtn).not.toBeNull();
    expect(sendBtn?.className).not.toContain("absolute");

    render(
      <ChatHistorySheet
        open={true}
        onOpenChange={vi.fn()}
        historyLoading={false}
        conversations={[1, 2, 3, 4].map((n) => ({
          id: `conv-${n}`,
          tenant_id: "t1",
          account_id: "a1",
          title: n === 2 ? "Dashboard Financeiro" : `Conversa ${n}`,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }))}
        conversationPreviews={{ "conv-2": "Fluxo de caixa consolidado" }}
        currentConversationId="conv-1"
        onNewConversation={vi.fn()}
        onClearHistory={vi.fn()}
        onRefresh={vi.fn()}
        onLoadConversation={vi.fn()}
        onDeleteConversation={vi.fn()}
        formatConversationTime={() => "07/12 16:00"}
      />,
    );
    expect(screen.getByText("Atual")).toBeInTheDocument();
    const filterBox = screen.getByLabelText("Filtrar conversas no histórico");
    fireEvent.change(filterBox, { target: { value: "Financeiro" } });
    expect(screen.getByText("Dashboard Financeiro")).toBeInTheDocument();
    expect(screen.queryByText("Conversa 4")).not.toBeInTheDocument();

    const { container: msgContainer } = render(
      <MemoryRouter>
        <ChatMessageItem
          msg={{
            id: "hist-msg-1",
            role: "assistant",
            content: "Resumo pronto.",
            timestamp: new Date(),
            status: "ok",
          }}
          userName="Bruno"
          executingActionId={null}
          onSendMessage={vi.fn()}
          onExecuteAction={vi.fn()}
          onSetInput={vi.fn()}
          onFocusInput={vi.fn()}
        />
      </MemoryRouter>,
    );
    const avatarMark = msgContainer.querySelector('[data-testid="suitee-intelligence-mark"]');
    expect(avatarMark?.className).toContain("isolate");
    const avatarPulseRing = avatarMark?.querySelector('.animate-ai-pulse, [class*="group-hover:animate-ai-pulse"]');
    expect(avatarPulseRing).toBeNull();

    const historyRegion = screen.getByRole("region", { name: "Histórico de conversas" });
    expect(historyRegion.className).toContain("z-40");

    render(
      <ActionCard
        action={{
          id: "act-notes",
          tool_name: "update_deal_status",
          title: "Atualizar status",
          inputs_schema: {
            type: "object",
            properties: {
              observacoes: { type: "string", title: "Observações" },
            },
          },
          inputs_default: { observacoes: "Contrato de venda assinado por comprador e vendedor em dezembro" },
        }}
        onPrimary={vi.fn()}
      />,
    );
    const notesEl = screen.getByLabelText(/Observações/i);
    expect(notesEl.tagName.toLowerCase()).toBe("textarea");
    expect(srcSpy).not.toHaveBeenCalled();
  });

  it("translates JSON sub-fields in ActionCard and JsonTable without exposing raw English keys", async () => {
    const onPrimary = vi.fn();
    render(
      <ActionCard
        action={{
          id: "qual-1",
          tool_name: "update_lead",
          title: "Registrar faixa de interesse",
          inputs_schema: {
            type: "object",
            properties: {
              lead_id: { type: "string", title: "Lead" },
              qualification_json: { type: "string", title: "Qualificação detalhada (JSON)" },
            },
            required: ["lead_id", "qualification_json"],
          },
          inputs_default: {
            lead_id: "e1fb2cd8-152b-4f65-b348-3979c8e4e611",
            qualification_json: JSON.stringify({ interest_max_price: 4500000 }),
          },
        }}
        onPrimary={onPrimary}
      />,
    );

    expect(screen.getByText("Qualificação detalhada")).toBeInTheDocument();
    expect(screen.queryByText(/\(JSON\)/)).not.toBeInTheDocument();
    expect(screen.getByText("Vinculado")).toBeInTheDocument();
    expect(screen.getByText("#e1fb2cd8")).toBeInTheDocument();
    expect(screen.getByText("Valor máximo de interesse (R$)")).toBeInTheDocument();
    expect(screen.queryByText(/interest_max_price/)).not.toBeInTheDocument();

    const maxPriceInput = screen.getByLabelText("Valor máximo de interesse (R$)") as HTMLInputElement;
    expect(maxPriceInput.value).toMatch(/4\.500\.000/);

    // Clearing the only field in a required JSON object must block submit instead of allowing "{}"
    fireEvent.change(maxPriceInput, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Executar" }));
    await waitFor(() => {
      expect(screen.getByText("Qualificação detalhada é obrigatório.")).toBeInTheDocument();
    });
    expect(onPrimary).not.toHaveBeenCalled();

    fireEvent.change(maxPriceInput, { target: { value: "5000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Executar" }));

    await waitFor(() => {
      expect(onPrimary).toHaveBeenCalledWith(
        expect.objectContaining({ id: "qual-1" }),
        {
          lead_id: "e1fb2cd8-152b-4f65-b348-3979c8e4e611",
          qualification_json: JSON.stringify({ interest_max_price: 5000000 }),
        },
      );
    });

    render(
      <MemoryRouter>
        <JsonTable
          content={JSON.stringify([
            {
              name: "J*** A***",
              status: "CONTACTED",
              role: "owner",
              bedrooms: 3,
              qualification: { interest_max_price: 4500000 },
              history: [{ action: "STATUS_CHANGED", previous_status: "NEW", new_status: "CONTACTED" }],
            },
          ])}
        />
      </MemoryRouter>,
    );
    expect(screen.getAllByText("Em atendimento").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Quartos").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Qualificação").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Valor máximo de interesse \(R\$\):/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/status alterado/i).length).toBeGreaterThan(0);
  });

  it("validates email and phone masks, renders calendar date selector, and provides semantic lead selectors in ActionCard", async () => {
    const onPrimary = vi.fn();
    render(
      <ActionCard
        action={{
          id: "lead-edit-1",
          tool_name: "update_lead",
          title: "Atualizar lead",
          inputs_schema: {
            type: "object",
            properties: {
              lead_id: { type: "string" },
              email: { type: "string" },
              phone: { type: "string" },
              status: { type: "string" },
              role: { type: "string" },
              due_date: { type: "string" },
            },
            required: ["lead_id", "email", "phone"],
          },
          inputs_default: {
            lead_id: "e1fb2cd8-152b-4f65-b348-3979c8e4e611",
            email: "j***a@gmail.com",
            phone: "119999",
            status: "CONTACTED",
            role: "buyer",
            due_date: "2026-12-20",
          },
        }}
        onPrimary={onPrimary}
      />,
    );

    expect(screen.getAllByText("Em atendimento").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Comprador").length).toBeGreaterThan(0);
    expect(screen.getByText("20/12/2026")).toBeInTheDocument();

    const phoneInput = screen.getByLabelText(/Telefone/i) as HTMLInputElement;
    expect(phoneInput.value).toBe("(11) 9999");

    fireEvent.click(screen.getByRole("button", { name: "Executar" }));
    await waitFor(() => {
      expect(screen.getByText(/Substitua o e-mail mascarado/i)).toBeInTheDocument();
      expect(screen.getByText(/Telefone deve ter DDD/i)).toBeInTheDocument();
    });
    expect(onPrimary).not.toHaveBeenCalled();

    const emailInput = screen.getByLabelText(/E-mail/i) as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: "invalido" } });
    fireEvent.click(screen.getByRole("button", { name: "Executar" }));
    await waitFor(() => {
      expect(screen.getByText(/Informe um e-mail válido/i)).toBeInTheDocument();
    });

    fireEvent.change(emailInput, { target: { value: "jose@exemplo.com" } });
    fireEvent.change(phoneInput, { target: { value: "11999998888" } });
    expect(phoneInput.value).toBe("(11) 99999-8888");

    fireEvent.click(screen.getByRole("button", { name: "Executar" }));
    await waitFor(() => {
      expect(onPrimary).toHaveBeenCalledWith(
        expect.objectContaining({ id: "lead-edit-1" }),
        expect.objectContaining({
          email: "jose@exemplo.com",
          phone: "+5511999998888",
          status: "CONTACTED",
          role: "buyer",
          due_date: "2026-12-20",
        }),
      );
    });
  });

  it("permits executing vault-protected masked email and phone when backed by revealablePii, and unlocks PhoneInput on Alterar", async () => {
    const onPrimary = vi.fn();
    render(
      <ActionCard
        action={{
          id: "create-lead-vault",
          tool_name: "create_lead",
          title: "Criar lead Eli Matias",
          inputs_schema: {
            type: "object",
            properties: {
              name: { type: "string" },
              email: { type: "string" },
              phone: { type: "string" },
              source: { type: "string" },
            },
            required: ["name", "email", "phone", "source"],
          },
          inputs_default: {
            name: "Eli Matias",
            email: "e***s@gmail.com",
            phone: "***7539",
            source: "MANUAL",
          },
        }}
        revealablePii={[
          { token: "«PII:EMAIL:1»", kind: "email", masked: "e***s@gmail.com" },
          { token: "«PII:FONE:1»", kind: "phone", masked: "***7539" },
        ]}
        onPrimary={onPrimary}
      />,
    );

    expect(screen.getAllByText(/Protegido pela privacidade/i).length).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Executar" }));
    await waitFor(() => {
      expect(onPrimary).toHaveBeenCalledWith(
        expect.objectContaining({ id: "create-lead-vault" }),
        expect.objectContaining({
          name: "Eli Matias",
          email: "e***s@gmail.com",
          phone: "***7539",
          source: "MANUAL",
        }),
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Alterar telefone/i }));
    const editedPhoneInput = screen.getByLabelText(/Telefone/i) as HTMLInputElement;
    expect(editedPhoneInput.value).toBe("");
    fireEvent.change(editedPhoneInput, { target: { value: "11988887777" } });
    expect(editedPhoneInput.value).toBe("(11) 98888-7777");
  });

  it("marks executed ActionCards as Enviada and translates nested property_interest price_range cleanly", () => {
    const onPrimary = vi.fn();
    render(
      <ActionCard
        wasExecuted
        action={{
          id: "act-prop-range",
          tool_name: "update_lead",
          title: "Atualizar faixa de interesse",
          inputs_schema: {
            type: "object",
            properties: {
              lead_id: { type: "string" },
              property_interest_json: { type: "string" },
            },
            required: ["lead_id", "property_interest_json"],
          },
          inputs_default: {
            lead_id: "e1fb2cd8-152b-4f65-b348-3979c8e4e611",
            property_interest_json: JSON.stringify({ price_range: { min: 1000000, max: 4500000 } }),
          },
        }}
        onPrimary={onPrimary}
      />,
    );

    expect(screen.getByText("Enviada")).toBeInTheDocument();
    expect(screen.getByText(/Ação já enviada/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Executar" })).toBeDisabled();
    expect(screen.getByText("Perfil de interesse do imóvel")).toBeInTheDocument();
    expect(screen.getByText("Faixa de preço")).toBeInTheDocument();
    expect(screen.getByLabelText("Valor mínimo (R$)")).toBeInTheDocument();
    expect(screen.getByLabelText("Valor máximo (R$)")).toBeInTheDocument();

    const maxInput = screen.getByLabelText("Valor máximo (R$)") as HTMLInputElement;
    fireEvent.change(maxInput, { target: { value: "4800000" } });
    expect(screen.getByRole("button", { name: "Executar" })).not.toBeDisabled();
  });

  it("blocks required nested JSON object when all leaf fields are cleared to null/empty and prunes empty containers on submit", async () => {
    const onPrimary = vi.fn();
    render(
      <ActionCard
        action={{
          id: "act-prop-range-empty",
          title: "Atualizar faixa de interesse",
          inputs_schema: {
            type: "object",
            required: ["property_interest_json"],
            properties: {
              property_interest_json: {
                type: "string",
                title: "Perfil de interesse do imóvel",
              },
            },
          },
          inputs_default: {
            property_interest_json: JSON.stringify({ price_range: { min: 1000000, max: 4500000 } }),
          },
        }}
        onPrimary={onPrimary}
      />,
    );

    const minInput = screen.getByLabelText("Valor mínimo (R$)") as HTMLInputElement;
    const maxInput = screen.getByLabelText("Valor máximo (R$)") as HTMLInputElement;
    fireEvent.change(minInput, { target: { value: "" } });
    fireEvent.change(maxInput, { target: { value: "" } });
    fireEvent.blur(maxInput);

    expect(screen.getByText(/Perfil de interesse do imóvel é obrigatório/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Executar" }));
    expect(onPrimary).not.toHaveBeenCalled();

    fireEvent.change(maxInput, { target: { value: "4500000" } });
    fireEvent.click(screen.getByRole("button", { name: "Executar" }));
    await waitFor(() => {
      expect(onPrimary).toHaveBeenCalledTimes(1);
    });
    const submitted = JSON.parse(String(onPrimary.mock.calls[0]?.[1]?.property_interest_json));
    expect(submitted).toEqual({ price_range: { max: 4500000 } });
  });

  it("renders AIChat as non-blocking animated floating popover on desktop and modal bottom-sheet on mobile", async () => {
    const originalMatchMedia = window.matchMedia;
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    if (typeof HTMLElement.prototype.scrollIntoView !== "function") {
      HTMLElement.prototype.scrollIntoView = () => {};
    }
    const listConvSpy = vi.spyOn(aiService, "listConversations").mockResolvedValue([]);
    const suggestionsSpy = vi.spyOn(aiService, "getSuggestions").mockResolvedValue([]);
    const listToolsSpy = vi.spyOn(aiService, "listTools").mockResolvedValue({ mcp_connected: false, tools: [] });

    const setViewport = (matchesMd: boolean) => {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: matchesMd && query.includes("768"),
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
    };

    try {
      setViewport(true);
      const { unmount } = render(
        <TooltipProvider>
          <MemoryRouter>
            <AIChat isOpen={true} onClose={vi.fn()} user={{ email: "bruno@cariri.com.br", fullname: "Bruno Cariri" }} />
          </MemoryRouter>
        </TooltipProvider>,
      );

      await waitFor(() => {
        expect(listToolsSpy).toHaveBeenCalled();
      });
      const desktopDialog = screen.getByRole("dialog", { name: "Suitee IA" });
      expect(desktopDialog).toHaveAttribute("aria-modal", "false");
      expect(desktopDialog.className).toContain("origin-bottom-right");
      expect(desktopDialog.className).toContain("md:rounded-2xl");
      expect(desktopDialog.className).toContain("460px");

      fireEvent.click(screen.getByRole("button", { name: "Expandir painel" }));
      expect(desktopDialog.className).toContain("740px");
      unmount();

      setViewport(false);
      render(
        <TooltipProvider>
          <MemoryRouter>
            <AIChat isOpen={true} onClose={vi.fn()} user={{ email: "bruno@cariri.com.br", fullname: "Bruno Cariri" }} />
          </MemoryRouter>
        </TooltipProvider>,
      );
      await waitFor(() => {
        expect(screen.getByRole("dialog", { name: "Suitee IA" })).toHaveAttribute("aria-modal", "true");
      });
      const mobileDialog = screen.getByRole("dialog", { name: "Suitee IA" });
      expect(mobileDialog.className).toContain("h-[88dvh]");
      expect(mobileDialog.className).toContain("rounded-t-2xl");
    } finally {
      listConvSpy.mockRestore();
      suggestionsSpy.mockRestore();
      listToolsSpy.mockRestore();
      window.matchMedia = originalMatchMedia;
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it("filters slash commands by accent-insensitive query, RBAC tools, and screen entity priority", () => {
    const leadCommands = filterSlashCommands("", {
      availableToolNames: ["get_matched_properties", "add_lead_note_from_screen", "search_leads"],
      entity: "lead",
      screenPath: "/leads/lead-1",
    });
    expect(leadCommands[0].command).toBe("resumo");
    expect(leadCommands.slice(0, 3).map((c) => c.command)).toContain("match");
    expect(leadCommands.slice(0, 3).map((c) => c.command)).toContain("nota");
    expect(leadCommands.some((c) => c.command === "cobrancas")).toBe(false);

    const accentMatch = filterSlashCommands("cobranca");
    expect(accentMatch.some((c) => c.command === "cobrancas")).toBe(true);

    const aliasMatch = filterSlashCommands("limpar");
    expect(aliasMatch.some((c) => c.command === "clear")).toBe(true);

    // Comandos dependentes de entidade aberta não aparecem fora da tela de detalhe.
    const globalCommands = filterSlashCommands("", { screenPath: "/painel" });
    expect(globalCommands.some((c) => c.command === "match")).toBe(false);
    expect(globalCommands.some((c) => c.command === "nota")).toBe(false);
    expect(globalCommands.some((c) => c.command === "checklist")).toBe(false);
    expect(globalCommands.some((c) => c.command === "avancar")).toBe(false);
  });

  it("supports SlashMenu category badges, ChatInput '/' toggle button, and Tab template fill", () => {
    const onInputChange = vi.fn();
    const onSlashOpenChange = vi.fn();
    const onSlashTabComplete = vi.fn();
    const onSlashSelect = vi.fn();
    const cmd = {
      command: "nota",
      label: "/nota",
      description: "Registrar nota rápida",
      kind: "prompt" as const,
      category: "Contexto" as const,
      template: "Registre esta nota no histórico do lead atual: ",
      expand: "...",
    };

    const { rerender } = render(
      <TooltipProvider>
        <ChatInput
          input=""
          isTyping={false}
          isPage={false}
          open={true}
          slashOpen={false}
          slashQuery=""
          slashCommands={[cmd]}
          slashActiveIndex={0}
          inputRef={createRef<HTMLTextAreaElement>()}
          onInputChange={onInputChange}
          onSend={vi.fn()}
          onAbort={vi.fn()}
          onSlashSelect={onSlashSelect}
          onSlashTabComplete={onSlashTabComplete}
          onSlashIndexChange={vi.fn()}
          onSlashOpenChange={onSlashOpenChange}
        />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Abrir comandos rápidos" }));
    expect(onInputChange).toHaveBeenCalledWith("/");
    expect(onSlashOpenChange).toHaveBeenCalledWith(true);

    rerender(
      <TooltipProvider>
        <ChatInput
          input="/"
          isTyping={false}
          isPage={false}
          open={true}
          slashOpen={true}
          slashQuery=""
          slashCommands={[cmd]}
          slashActiveIndex={0}
          inputRef={createRef<HTMLTextAreaElement>()}
          onInputChange={onInputChange}
          onSend={vi.fn()}
          onAbort={vi.fn()}
          onSlashSelect={onSlashSelect}
          onSlashTabComplete={onSlashTabComplete}
          onSlashIndexChange={vi.fn()}
          onSlashOpenChange={onSlashOpenChange}
        />
      </TooltipProvider>,
    );

    expect(screen.getByText("Contexto")).toBeInTheDocument();
    const textbox = screen.getByRole("combobox", { name: "Pergunte à Suitee IA" });
    fireEvent.keyDown(textbox, { key: "Tab" });
    expect(onSlashTabComplete).toHaveBeenCalledWith(cmd);
    expect(onSlashSelect).not.toHaveBeenCalled();
  });

  it("provides specific Portuguese labels, prompts, and context routes for new domain tools", () => {
    for (const name of [
      "get_matched_properties",
      "search_inspections",
      "get_inspection_by_id",
      "list_checklist_templates",
      "search_tickets",
      "get_deal_stats",
      "get_financial_summary",
    ]) {
      expect(TOOL_LABELS[name]).toBeTruthy();
      expect(toolPrompt(name)).not.toContain(`Consulte "${TOOL_LABELS[name]}"`);
    }

    const { result } = renderHook(() =>
      useAIChatContext("/contratos/ctr-9", "", ["get_contract_by_id", "search_inspections"]),
    );
    expect(result.current.screenContext.entity).toBe("contract");
    expect(result.current.screenContext.entity_id).toBe("ctr-9");
    expect(result.current.screenShortcutTools).toEqual(["get_contract_by_id", "search_inspections"]);
    expect(resolveContextLabel("/contratos/ctr-9")).toBe("Contratos · Detalhes");
    expect(resolveContextLabel("/esteira/deals/deal-1")).toBe("Esteira · Detalhes");
    expect(resolveContextLabel("/vistorias")).toBe("Vistorias");
    expect(TOOL_LABELS.get_financial_dashboard).toBe("Painel de inadimplência");
  });

  it("does not mark ActionCard as Enviada when confirmAction fails (503/504/SSE error/empty done) and marks it after retry succeeds", async () => {
    const httpError = (status: number, message: string) =>
      Object.assign(new Error(message), { status });

    const onActionSucceeded = vi.fn();
    const listMessagesSpy = vi.spyOn(aiService, "listMessages").mockResolvedValue([]);
    const confirmSpy = vi
      .spyOn(aiService, "confirmAction")
      .mockRejectedValueOnce(httpError(503, "plan_access_unavailable"))
      .mockRejectedValueOnce(httpError(504, "Gateway Timeout"))
      .mockImplementationOnce(async (_convId, _actionId, _inputs, _ctx, onEvent) => {
        onEvent({ type: "error", data: { message: "Erro ao criar lead" } });
      })
      .mockImplementationOnce(async (_convId, _actionId, _inputs, _ctx, onEvent) => {
        onEvent({ type: "done", data: { conversation_id: "conv-act" } });
      })
      .mockImplementationOnce(async (_convId, _actionId, _inputs, _ctx, onEvent) => {
        onEvent({
          type: "message",
          data: { conversation_id: "conv-act", content: "Lead cadastrado com sucesso." },
        });
        onEvent({ type: "done", data: { conversation_id: "conv-act" } });
      });

    const messages: ChatMessage[] = [];
    const setMessages = vi.fn((updater) => {
      if (typeof updater === "function") {
        const next = updater(messages);
        messages.splice(0, messages.length, ...next);
      }
    });

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const action = { id: "create-lead-1", action_id: "create-lead-1", tool_name: "create_lead", title: "Cadastrar lead" };

    try {
      const { result } = renderHook(() => {
        const convRef = useRef<string | null>("conv-act");
        return useAISSEStream({
          open: true,
          a2uiEnabled: true,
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
          onActionSucceeded,
        });
      });

      // 503 -> sem callback de sucesso e sem polling de listMessages
      await act(async () => {
        await result.current.runStreamTurn({ kind: "action", action, inputs: { name: "Teste" } });
      });
      // 504 -> sem callback de sucesso e sem polling de listMessages
      await act(async () => {
        await result.current.runStreamTurn({ kind: "action", action, inputs: { name: "Teste" } });
      });
      // SSE error -> sem callback de sucesso
      await act(async () => {
        await result.current.runStreamTurn({ kind: "action", action, inputs: { name: "Teste" } });
      });
      // done vazio -> sem callback de sucesso
      await act(async () => {
        await result.current.runStreamTurn({ kind: "action", action, inputs: { name: "Teste" } });
      });

      expect(onActionSucceeded).not.toHaveBeenCalled();
      expect(listMessagesSpy).not.toHaveBeenCalled();

      // Tentativa bem-sucedida -> marca exatamente uma vez
      await act(async () => {
        await result.current.runStreamTurn({ kind: "action", action, inputs: { name: "Teste" } });
      });
      expect(confirmSpy).toHaveBeenCalledTimes(5);
      expect(onActionSucceeded).toHaveBeenCalledTimes(1);
      expect(onActionSucceeded).toHaveBeenCalledWith("create-lead-1");
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("keeps ActionCard executable in AIChat after 503 and flips to Enviada only when Tentar novamente succeeds", async () => {
    const actionBlock = [
      "Confirme o cadastro:",
      "```suitee_action",
      JSON.stringify({
        action_id: "create-lead-503",
        tool_name: "create_lead",
        title: "Cadastrar lead",
        primary_label: "Executar",
        inputs_schema: {
          type: "object",
          properties: { name: { type: "string", title: "Nome" } },
          required: ["name"],
        },
        inputs_default: { name: "Lead Retry" },
      }),
      "```",
    ].join("\n");

    const now = new Date().toISOString();
    vi.spyOn(aiService, "listConversations").mockResolvedValue([
      {
        id: "conv-retry-ui",
        tenant_id: "t1",
        account_id: "a1",
        title: "Lead Retry",
        created_at: now,
        updated_at: now,
      },
    ]);
    vi.spyOn(aiService, "listMessages").mockResolvedValue([
      {
        id: "m1",
        tenant_id: "t1",
        conversation_id: "conv-retry-ui",
        role: "assistant",
        content: actionBlock,
        created_at: now,
      },
    ]);
    vi.spyOn(aiService, "getSuggestions").mockResolvedValue([]);
    vi.spyOn(aiService, "listTools").mockResolvedValue({ mcp_connected: true, tools: [] });
    const confirmSpy = vi
      .spyOn(aiService, "confirmAction")
      .mockRejectedValueOnce(Object.assign(new Error("plan_access_unavailable"), { status: 503 }))
      .mockImplementationOnce(async (_convId, _actionId, _inputs, _ctx, onEvent) => {
        onEvent({
          type: "message",
          data: { conversation_id: "conv-retry-ui", content: "Lead cadastrado." },
        });
        onEvent({ type: "done", data: { conversation_id: "conv-retry-ui" } });
      });
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      render(
        <TooltipProvider>
          <MemoryRouter>
            <AIChat
              isOpen={true}
              onClose={vi.fn()}
              user={{ email: "corretor@exemplo.com.br", fullname: "Corretor Exemplo" }}
            />
          </MemoryRouter>
        </TooltipProvider>,
      );

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Executar" })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: "Executar" }));

      await waitFor(() => {
        expect(screen.getByText(/Não consegui executar essa ação agora/i)).toBeInTheDocument();
      });
      expect(screen.queryByText("Enviada")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Executar" })).not.toBeDisabled();

      fireEvent.click(screen.getByRole("button", { name: /Tentar novamente/i }));

      await waitFor(() => {
        expect(screen.getByText("Enviada")).toBeInTheDocument();
      });
      expect(confirmSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("button", { name: "Executar" })).toBeDisabled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});
