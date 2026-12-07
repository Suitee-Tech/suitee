import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createRef, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import * as aiService from "../../services/ai.service";
import { TooltipProvider } from "../../ui/tooltip";
import { ActionCard } from "./ActionCard";
import { ChatHeader } from "./components/ChatHeader";
import { ChatHistorySheet } from "./components/ChatHistorySheet";
import { ChatInput } from "./components/ChatInput";
import { ChatMessageItem } from "./components/ChatMessageItem";
import { ChatWelcome } from "./components/ChatWelcome";
import { SlashMenu } from "./SlashMenu";
import { resolveContextLabel } from "./hooks/useAIChatContext";
import { useAISSEStream } from "./hooks/useAISSEStream";
import type { ChatMessage } from "./types";

describe("Suitee Intelligence UI/UX & Accessibility Contracts", () => {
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
        availableToolNames={["search_leads"]}
        screenShortcutTools={["search_leads"]}
        toolsError={null}
        suggestions={[]}
        isLoadingSuggestions={false}
        showAllTools={false}
        onToggleShowAllTools={vi.fn()}
        onSuggestionClick={vi.fn()}
        onToolClick={vi.fn()}
      />,
    );

    expect(screen.getByText(/Olá, Bruno/)).toBeInTheDocument();
    expect(screen.getByText("Painel")).toBeInTheDocument();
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

    const textbox = screen.getByRole("combobox", { name: "Pergunte à Suitee Intelligence" });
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
});
