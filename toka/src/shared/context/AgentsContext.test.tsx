import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentsProvider, useAgentsContext } from "./AgentsContext";

const mocks = vi.hoisted(() => ({
  getAll: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  listCompanyMembers: vi.fn(),
}));

vi.mock("../services/broker.service", () => ({
  brokerService: {
    getAll: mocks.getAll,
    create: mocks.create,
    update: mocks.update,
  },
}));

vi.mock("../hooks/useDataChangeRefresh", () => ({
  useDataChangeRefresh: () => {},
}));

vi.mock("../lib/agentsCache", () => ({
  readAgentsCache: () => [],
  writeAgentsCache: () => {},
}));

describe("AgentsProvider read/write separation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAll.mockResolvedValue({ data: { data: [] } });
    mocks.create.mockResolvedValue({ data: { data: {} } });
    mocks.update.mockResolvedValue({ data: { data: {} } });
    mocks.listCompanyMembers.mockResolvedValue([
      { account_id: "u-2", email: "b@toca.test", name: "Corretor Novo", profile: "member", functional_role: "corretor" },
    ]);
  });

  const makeWrapper = (canWriteBrokers: boolean) =>
    function Wrapper({ children }: { children: ReactNode }) {
      return (
        <AgentsProvider
          isAuthenticated
          companyId="comp-1"
          permissionsLoading={false}
          canReadBrokers
          canWriteBrokers={canWriteBrokers}
          listCompanyMembers={mocks.listCompanyMembers}
        >
          {children}
        </AgentsProvider>
      );
    };

  it("does not trigger POST/PUT /brokers on boot or window focus", async () => {
    renderHook(() => useAgentsContext(), { wrapper: makeWrapper(true) });
    await waitFor(() => expect(mocks.getAll).toHaveBeenCalledTimes(1));

    act(() => window.dispatchEvent(new Event("focus")));
    expect(mocks.listCompanyMembers).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("gates explicit syncBrokers behind canWriteBrokers", async () => {
    const readOnly = renderHook(() => useAgentsContext(), { wrapper: makeWrapper(false) });
    await waitFor(() => expect(mocks.getAll).toHaveBeenCalledTimes(1));

    await act(async () => {
      await readOnly.result.current.syncBrokers();
    });
    expect(mocks.listCompanyMembers).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();

    const writable = renderHook(() => useAgentsContext(), { wrapper: makeWrapper(true) });
    await waitFor(() => expect(mocks.getAll).toHaveBeenCalledTimes(2));

    await act(async () => {
      await writable.result.current.syncBrokers();
    });
    expect(mocks.listCompanyMembers).toHaveBeenCalledWith("comp-1");
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });
});
