import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMessages } from "./useMessages";

const mocks = vi.hoisted(() => ({
  companyId: "comp-1",
  listChannels: vi.fn(),
  getMessages: vi.fn(),
  listTemplates: vi.fn(),
  markRead: vi.fn(),
  sendMessage: vi.fn(),
  uploadAttachment: vi.fn(),
  getLeadById: vi.fn(),
  getBrokerById: vi.fn(),
  wsHandler: null as null | ((evt: { type: string; payload: unknown }) => void),
}));

vi.mock("react-router", () => ({
  useLocation: () => ({ search: "", pathname: "/mensagens" }),
}));

vi.mock("../../services/message.service", () => ({
  messageService: {
    listChannels: mocks.listChannels,
    getMessages: mocks.getMessages,
    listTemplates: mocks.listTemplates,
    markRead: mocks.markRead,
    sendMessage: mocks.sendMessage,
    uploadAttachment: mocks.uploadAttachment,
    getMetrics: vi.fn().mockResolvedValue(null),
  },
  normalizeMessageChannel: (c: unknown) => c,
  getOtherChannelParticipant: () => undefined,
}));

vi.mock("../../services/settings.service", () => ({
  settingsService: { listCompanyMembers: vi.fn().mockResolvedValue([]) },
}));
vi.mock("../../services/lead.service", () => ({
  leadService: { getById: mocks.getLeadById },
}));
vi.mock("../../services/broker.service", () => ({
  brokerService: { getById: mocks.getBrokerById },
}));
vi.mock("../../services/api", () => ({
  getAccessToken: () => "tok",
  toGatewayUrl: (u: string) => u,
  withGatewayToken: (u: string) => u,
}));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "user-1", firstname: "Rafael", current_company_id: mocks.companyId } }),
}));
vi.mock("../../context/DealsContext", () => ({
  useOptionalDealsContext: () => ({
    dealDTOs: [{ id: "deal-1234-5678", display_id: "Studio Centro" }],
  }),
}));
vi.mock("../../context/LeadsContext", () => ({ useLeadsContext: () => ({ leads: [] }) }));
vi.mock("../../context/AgentsContext", () => ({ useAgentsContext: () => ({ agents: [] }) }));
vi.mock("../../ws/useWsSubscription", () => ({
  useWsSubscription: (_eventType: string, cb: (evt: { type: string; payload: unknown }) => void) => {
    mocks.wsHandler = cb;
  },
}));
vi.mock("../../hooks/useConfirmAction", () => ({
  useConfirmAction: () => ({ confirmAction: vi.fn(), confirmationDialog: null }),
}));

describe("useMessages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.companyId = "comp-1";
    mocks.markRead.mockResolvedValue(undefined);
    mocks.listTemplates.mockResolvedValue([]);
    mocks.getMessages.mockResolvedValue([]);
    mocks.getBrokerById.mockRejectedValue(new Error("not found"));
    mocks.getLeadById.mockRejectedValue(new Error("not found"));
    mocks.listChannels.mockResolvedValue([
      {
        id: "ch-1",
        type: "deal",
        entity_id: "deal-1234-5678",
        name: "Negociação deal-1234-5678",
        status: "active",
        participants: [],
        updated_at: "2026-12-03T10:00:00Z",
      },
      {
        id: "ch-2",
        type: "deal",
        entity_id: "c3a67381-893c-4598-ba8e-18e62686b855",
        name: "Negociação c3a67381-893c-4598-ba8e-18e62686b855",
        status: "active",
        participants: [],
        updated_at: "2026-12-03T09:00:00Z",
      },
    ]);
  });

  it("filtra canais pelo nome resolvido sem erro de inicialização (TDZ)", async () => {
    const { result } = renderHook(() => useMessages());
    await waitFor(() => expect(result.current.channels).toHaveLength(2));

    act(() => {
      result.current.setChannelSearch("Studio Centro");
    });
    expect(result.current.filteredChannels.map((c) => c.id)).toEqual(["ch-1"]);

    act(() => {
      result.current.setChannelSearch("#c3a67381");
    });
    expect(result.current.filteredChannels.map((c) => c.id)).toEqual(["ch-2"]);
  });

  it("resolve participante UUID uma única vez sem loop nem poluição por sender_name UUID", async () => {
    const brokerUUID = "11111111-1111-4111-8111-111111111111";
    const missingUUID = "22222222-2222-4222-8222-222222222222";
    mocks.listChannels.mockResolvedValue([
      {
        id: "ch-participants",
        type: "direct",
        name: "Atendimento",
        status: "active",
        participants: [brokerUUID, missingUUID],
        last_message: {
          id: "m-1",
          channel_id: "ch-participants",
          sender_id: brokerUUID,
          sender_name: brokerUUID, // UUID cru não deve impedir resolução nem poluir o mapa
          content: "Olá",
          content_type: "text",
          sent_at: "2026-12-03T10:00:00Z",
        },
        updated_at: "2026-12-03T10:00:00Z",
      },
    ]);
    mocks.getBrokerById.mockImplementation(async (id: string) => {
      if (id === brokerUUID) return { data: { data: { id: brokerUUID, name: "Mariana Corretora" } } };
      throw new Error("not found");
    });

    const { result } = renderHook(() => useMessages());
    await waitFor(() => {
      expect(result.current.resolveParticipantName(brokerUUID)).toBe("Mariana Corretora");
    });
    expect(mocks.getBrokerById).toHaveBeenCalledTimes(2);
    expect(mocks.getBrokerById).toHaveBeenCalledWith(brokerUUID);
    expect(mocks.getBrokerById).toHaveBeenCalledWith(missingUUID);
    expect(mocks.getLeadById).toHaveBeenCalledTimes(1);
    expect(mocks.getLeadById).toHaveBeenCalledWith(missingUUID);
    expect(result.current.resolveParticipantName(missingUUID)).toBe("22222222");
  });

  it("atualiza session_status em canais whatsapp ao receber evento whatsapp_session_changed via WS", async () => {
    mocks.listChannels.mockResolvedValue([
      {
        id: "ch-wa",
        type: "whatsapp",
        name: "Contato WA",
        status: "open",
        session_status: "DISCONNECTED",
        participants: [],
        updated_at: "2026-12-03T10:00:00Z",
      },
    ]);

    const { result } = renderHook(() => useMessages());
    await waitFor(() => expect(result.current.channels).toHaveLength(1));

    act(() => {
      mocks.wsHandler?.({
        type: "whatsapp_session_changed",
        payload: { session_id: "comp-1", status: "connected" },
      });
    });

    expect(result.current.channels[0].session_status).toBe("CONNECTED");
  });

  it("isola canais/mensagens por empresa e zera estado na troca de tenant", async () => {
    mocks.getMessages.mockResolvedValue({
      messages: [
        {
          id: "msg-t1",
          channel_id: "ch-1",
          tenant_id: "comp-1",
          sender_id: "user-2",
          sender_name: "Ana",
          content: "Mensagem tenant 1",
          content_type: "text",
          sent_at: "2026-12-03T10:00:00Z",
        },
      ],
    });

    const { result, rerender } = renderHook(() => useMessages());
    await waitFor(() => expect(result.current.messages).toHaveLength(1));

    mocks.companyId = "comp-2";
    mocks.listChannels.mockResolvedValueOnce([
      {
        id: "ch-comp2",
        type: "direct",
        name: "Canal Tenant 2",
        status: "active",
        participants: [],
        updated_at: "2026-12-03T11:00:00Z",
      },
    ]);
    mocks.getMessages.mockResolvedValueOnce({ messages: [] });

    rerender();

    await waitFor(() => {
      expect(result.current.channels.map((c) => c.id)).toEqual(["ch-comp2"]);
    });
    expect(result.current.activeChannelId).toBe("ch-comp2");
  });

  it("atualiza reações via WS sem mutação in-place e deduplica anexo otimista", async () => {
    const initialMsg = {
      id: "msg-1",
      channel_id: "ch-1",
      tenant_id: "comp-1",
      sender_id: "user-2",
      sender_name: "Ana",
      content: "Oi",
      content_type: "text" as const,
      reactions: [{ emoji: "👍", user_ids: ["user-2"] }],
      sent_at: "2026-12-03T10:00:00Z",
    };
    mocks.getMessages.mockResolvedValue({ messages: [initialMsg] });
    mocks.uploadAttachment.mockResolvedValue({ id: "att-1", url: "/files/1.pdf", filename: "1.pdf", size: 120 });

    let resolveSend!: (msg: typeof initialMsg) => void;
    mocks.sendMessage.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve as (msg: typeof initialMsg) => void;
        }),
    );

    const { result } = renderHook(() => useMessages());
    await waitFor(() => expect(result.current.messages).toHaveLength(1));

    const prevReactionObj = initialMsg.reactions[0];
    act(() => {
      mocks.wsHandler?.({
        type: "reaction_added",
        payload: { channel_id: "ch-1", message_id: "msg-1", emoji: "👍", user_id: "user-1" },
      });
    });
    expect(result.current.messages[0].reactions?.[0].user_ids).toEqual(["user-2", "user-1"]);
    expect(prevReactionObj.user_ids).toEqual(["user-2"]);

    act(() => {
      mocks.wsHandler?.({
        type: "reaction_removed",
        payload: { channel_id: "ch-1", message_id: "msg-1", emoji: "👍", user_id: "user-2" },
      });
    });
    expect(result.current.messages[0].reactions?.[0].user_ids).toEqual(["user-1"]);

    act(() => {
      result.current.setAttachments([new File(["pdf"], "contrato.pdf", { type: "application/pdf" })]);
    });

    let sendPromise!: Promise<void>;
    act(() => {
      sendPromise = result.current.handleSendMessage(vi.fn());
    });

    await waitFor(() =>
      expect(result.current.messages.some((m) => m.id.startsWith("temp-"))).toBe(true),
    );

    const serverAttachmentMsg = {
      id: "msg-real-att",
      channel_id: "ch-1",
      tenant_id: "comp-1",
      sender_id: "user-1",
      sender_name: "Rafael",
      content: "Arquivo enviado",
      content_type: "file" as const,
      attachments: [{ id: "att-1", url: "/files/1.pdf", filename: "1.pdf", size: 120 }],
      sent_at: "2026-12-03T10:02:00Z",
    };

    act(() => {
      mocks.wsHandler?.({ type: "new_message", payload: serverAttachmentMsg });
    });
    expect(result.current.messages.filter((m) => m.id.startsWith("temp-"))).toHaveLength(0);
    expect(result.current.messages.filter((m) => m.id === "msg-real-att")).toHaveLength(1);

    await act(async () => {
      resolveSend(serverAttachmentMsg as unknown as typeof initialMsg);
      await sendPromise;
    });

    expect(result.current.messages.filter((m) => m.id === "msg-real-att")).toHaveLength(1);
    expect(result.current.messages.filter((m) => m.id.startsWith("temp-"))).toHaveLength(0);
  });

  it("repete uma vez o fetch inicial quando abortado e sinaliza messagesError em falha persistente", async () => {
    const abortErr = Object.assign(new Error("canceled"), { code: "ERR_CANCELED" });
    const recoveredMsg = {
      id: "msg-rec",
      channel_id: "ch-1",
      tenant_id: "comp-1",
      sender_id: "user-2",
      sender_name: "Carlos Corretor",
      content: "Olá Carlos, alinhamento E2E!",
      content_type: "text" as const,
      sent_at: "2026-12-03T10:00:00Z",
    };

    mocks.getMessages
      .mockRejectedValueOnce(abortErr)
      .mockResolvedValueOnce({ messages: [recoveredMsg] });

    const { result, unmount } = renderHook(() => useMessages());
    await waitFor(() => {
      expect(result.current.isLoadingMessages).toBe(false);
      expect(result.current.messages).toHaveLength(1);
    });
    expect(result.current.messagesError).toBe(false);
    expect(mocks.getMessages).toHaveBeenCalledTimes(2);
    unmount();

    vi.clearAllMocks();
    mocks.listChannels.mockResolvedValue([
      { id: "ch-1", type: "direct", name: "Carlos", status: "active", participants: [], updated_at: "2026-12-03T10:00:00Z" },
    ]);
    mocks.getMessages.mockRejectedValue(abortErr);

    const { result: errResult } = renderHook(() => useMessages());
    await waitFor(() => {
      expect(errResult.current.isLoadingMessages).toBe(false);
      expect(errResult.current.messagesError).toBe(true);
    });
    expect(errResult.current.messages).toHaveLength(0);
  });
});
