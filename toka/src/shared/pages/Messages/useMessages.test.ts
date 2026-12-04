import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMessages } from "./useMessages";

const mocks = vi.hoisted(() => ({
  listChannels: vi.fn(),
  getMessages: vi.fn(),
  listTemplates: vi.fn(),
  markRead: vi.fn(),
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
vi.mock("../../services/lead.service", () => ({ leadService: {} }));
vi.mock("../../services/broker.service", () => ({ brokerService: {} }));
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
    deals: [{ id: "deal-1234-5678", propertyTitle: "Studio Centro", client: "Carlos" }],
    dealDTOs: [],
  }),
}));
vi.mock("../../context/LeadsContext", () => ({ useLeadsContext: () => ({ leads: [] }) }));
vi.mock("../../context/AgentsContext", () => ({ useAgentsContext: () => ({ agents: [] }) }));
vi.mock("../../ws/useWsSubscription", () => ({ useWsSubscription: () => {} }));
vi.mock("../../hooks/useConfirmAction", () => ({
  useConfirmAction: () => ({ confirmAction: vi.fn(), confirmationDialog: null }),
}));

describe("useMessages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.markRead.mockResolvedValue(undefined);
    mocks.listTemplates.mockResolvedValue([]);
    mocks.getMessages.mockResolvedValue([]);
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
});
