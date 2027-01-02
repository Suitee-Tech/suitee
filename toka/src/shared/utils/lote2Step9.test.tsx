import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";

vi.mock("../services/ai.service", () => ({
  listConversations: vi.fn().mockResolvedValue({ conversations: [] }),
  listMessages: vi.fn().mockResolvedValue({ messages: [] }),
  deleteConversation: vi.fn().mockResolvedValue(undefined),
  clearConversations: vi.fn().mockResolvedValue(undefined),
}));

import { useAIChatHistory } from "../components/ai/hooks/useAIChatHistory";
import { AuditLogProvider, useAuditLogContext } from "../context/AuditLogContext";
import { ViewPreferencesProvider, useViewPreferencesContext } from "../context/ViewPreferencesContext";
import { PermissionsContext, type PermissionsContextValue } from "../context/PermissionsContext";
import { RequirePermission } from "../components/RequirePermission";
import { publishTenantChange } from "../lib/dataSync";
import { getAdminLayoutRoutes } from "../../apps/admin/adminRouteRegistry";
import { BillCard } from "../../apps/portal/components/finance/BillCard";
import {
  formatDateISOBRT,
  formatLocalDateISO,
  formatMonthISOBRT,
  monthStartISOBRT,
  yearStartISOBRT,
} from "./format";

function makePermsValue(overrides: Partial<PermissionsContextValue> = {}): PermissionsContextValue {
  return {
    functionalRole: "gestor",
    baseRole: "",
    hasTenantWideScope: false,
    profile: "custom",
    permissions: new Set<string>(),
    can: () => false,
    isLoading: false,
    refresh: async () => {},
    ...overrides,
  };
}

describe("Lote 2 Step 9 regressions", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("formata datas civis em BRT mesmo após 21:00 BRT (dia seguinte em UTC)", () => {
    // 2026-12-08T22:30:00-03:00 === 2026-12-09T01:30:00.000Z
    const lateNightBRT = new Date("2026-12-09T01:30:00.000Z");
    expect(formatDateISOBRT(lateNightBRT)).toBe("2026-12-08");
    expect(formatMonthISOBRT(lateNightBRT)).toBe("2026-12");
    expect(monthStartISOBRT(0, lateNightBRT)).toBe("2026-12-01");
    expect(monthStartISOBRT(2, lateNightBRT)).toBe("2026-10-01");
    expect(yearStartISOBRT(lateNightBRT)).toBe("2026-01-01");

    // Virada de ano em UTC que ainda é 31/12 em Brasília
    const newYearsEveLateBRT = new Date("2026-01-01T01:00:00.000Z");
    expect(formatDateISOBRT(newYearsEveLateBRT)).toBe("2025-12-31");
    expect(yearStartISOBRT(newYearsEveLateBRT)).toBe("2025-01-01");

    expect(formatLocalDateISO(new Date(2026, 11, 8))).toBe("2026-12-08");
  });

  it("useAIChatHistory zera conversa em memória ao trocar de empresa ou fazer logout", () => {
    const onResetConversation = vi.fn();
    const onHydratedMessages = vi.fn();
    const onConversationLoaded = vi.fn();
    const canSkipHydration = () => false;

    const { result, rerender } = renderHook(
      ({ user }: { user: { id: string; email: string; current_company_id: string } | null }) =>
        useAIChatHistory({
          open: false,
          user,
          historyOpen: false,
          onHydratedMessages,
          onConversationLoaded,
          onResetConversation,
          canSkipHydration,
        }),
      {
        initialProps: {
          user: { id: "u1", email: "op@imob.com", current_company_id: "tenant-a" } as {
            id: string;
            email: string;
            current_company_id: string;
          } | null,
        },
      },
    );

    act(() => {
      result.current.setCurrentConversationId("conv-a");
    });
    expect(result.current.currentConversationId).toBe("conv-a");

    rerender({ user: { id: "u1", email: "op@imob.com", current_company_id: "tenant-b" } });
    expect(onResetConversation).toHaveBeenCalledTimes(1);
    expect(result.current.currentConversationId).toBeNull();

    act(() => {
      result.current.setCurrentConversationId("conv-b");
    });
    rerender({ user: null });
    expect(onResetConversation).toHaveBeenCalledTimes(2);
    expect(result.current.currentConversationId).toBeNull();
  });

  it("AuditLogProvider limpa o histórico em memória quando o tenant muda", () => {
    const { result } = renderHook(() => useAuditLogContext(), {
      wrapper: ({ children }) => <AuditLogProvider>{children}</AuditLogProvider>,
    });

    act(() => {
      result.current.appendAuditLogEntry({
        id: "entry-1",
        entityId: "prop-1",
        entityType: "property",
        action: "edicao",
        timestamp: "2026-12-08T12:00:00Z",
        user: "Ana",
        changes: [],
      });
    });
    expect(result.current.auditLog).toHaveLength(1);

    act(() => {
      publishTenantChange("tenant-2");
    });
    expect(result.current.auditLog).toHaveLength(0);
  });

  it("ViewPreferencesProvider isola preferências por companyId no localStorage", async () => {
    const user = userEvent.setup();
    localStorage.setItem("suitee-view-preferences:tenant-a", JSON.stringify({ rentals: { view: "grid" } }));

    function Probe() {
      const { preferences, setScopePreference } = useViewPreferencesContext();
      return (
        <div>
          <span data-testid="prefs">{JSON.stringify(preferences)}</span>
          <button type="button" onClick={() => setScopePreference("rentals", { view: "list" })}>
            mudar
          </button>
        </div>
      );
    }

    const { rerender } = render(
      <ViewPreferencesProvider companyId="tenant-a">
        <Probe />
      </ViewPreferencesProvider>,
    );
    expect(JSON.parse(screen.getByTestId("prefs").textContent || "{}")).toEqual({ rentals: { view: "grid" } });

    rerender(
      <ViewPreferencesProvider companyId="tenant-b">
        <Probe />
      </ViewPreferencesProvider>,
    );
    expect(JSON.parse(screen.getByTestId("prefs").textContent || "{}")).toEqual({});

    await user.click(screen.getByRole("button", { name: "mudar" }));

    expect(JSON.parse(localStorage.getItem("suitee-view-preferences:tenant-a") || "{}").rentals).toEqual({
      view: "grid",
    });
    expect(JSON.parse(localStorage.getItem("suitee-view-preferences:tenant-b") || "{}").rentals).toEqual({
      view: "list",
    });
  });

  it("BillCard bloqueia javascript: e abre apenas URLs externas seguras em payment_url", async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);

    const baseBill = {
      id: "chg-1",
      description: "Aluguel Dezembro",
      due_date: "2026-12-10T00:00:00Z",
      amount: 2500,
      total_amount: 2500,
      status: "PENDING",
      payment_url: "javascript:alert(1)",
    };

    const { rerender } = render(
      <MemoryRouter>
        <BillCard bill={baseBill} />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: /Pagar agora/i }));
    expect(openSpy).not.toHaveBeenCalled();

    rerender(
      <MemoryRouter>
        <BillCard bill={{ ...baseBill, payment_url: "https://pay.suitee.com.br/pix/123", enabled_methods: ["PIX"] }} />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: /Pagar via PIX/i }));
    expect(openSpy).toHaveBeenCalledWith("https://pay.suitee.com.br/pix/123", "_blank", "noopener,noreferrer");
  });

  it("RequirePermission e /inadimplencia aceitam collections:read ou charges:read e bloqueiam durante isLoading", () => {
    const route: any = getAdminLayoutRoutes().find((r: any) => r.path === "inadimplencia");
    const serialized = JSON.stringify(route?.element);
    expect(serialized).toContain("module:finance");
    expect(serialized).toContain("collections:read");
    expect(serialized).toContain("charges:read");

    const { rerender } = render(
      <PermissionsContext.Provider value={makePermsValue({ isLoading: true, can: () => true })}>
        <RequirePermission permission={["collections:read", "charges:read"]}>
          <div>Conteúdo protegido</div>
        </RequirePermission>
      </PermissionsContext.Provider>,
    );
    expect(screen.queryByText("Conteúdo protegido")).not.toBeInTheDocument();

    rerender(
      <PermissionsContext.Provider value={makePermsValue({ can: (p) => p === "collections:read" })}>
        <RequirePermission permission={["collections:read", "charges:read"]}>
          <div>Conteúdo protegido</div>
        </RequirePermission>
      </PermissionsContext.Provider>,
    );
    expect(screen.getByText("Conteúdo protegido")).toBeInTheDocument();

    rerender(
      <PermissionsContext.Provider value={makePermsValue({ can: (p) => p === "finance:read" })}>
        <RequirePermission permission={["collections:read", "charges:read"]}>
          <div>Conteúdo protegido</div>
        </RequirePermission>
      </PermissionsContext.Provider>,
    );
    expect(screen.queryByText("Conteúdo protegido")).not.toBeInTheDocument();
    expect(screen.getByText("Acesso negado.")).toBeInTheDocument();
  });
});
