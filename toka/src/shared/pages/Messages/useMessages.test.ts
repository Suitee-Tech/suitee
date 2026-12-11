import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMessages } from "./useMessages";

const mocks = vi.hoisted(() => ({
  listChannels: vi.fn(),
  getMessages: vi.fn(),
  listTemplates: vi.fn(),
  markRead: vi.fn(),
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
  useAuth: () => ({ user: { id: "user-1", firstname: "Rafael", current_company_id: "comp-1" } }),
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
});
