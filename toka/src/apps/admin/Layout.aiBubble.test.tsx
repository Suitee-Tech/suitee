import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { Layout } from "./Layout";

vi.mock("../../shared/components/ai/AIChat", () => ({
  AIChat: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div role="dialog" aria-label="Suitee Intelligence" data-testid="mock-ai-chat" /> : null,
}));

vi.mock("../../shared/components/NotificationBell", () => ({
  NotificationBell: () => <div data-testid="notification-bell" />,
}));

vi.mock("../../shared/components/SystemNotificationPermissionPrompt", () => ({
  SystemNotificationPermissionPrompt: () => null,
}));

vi.mock("../../shared/components/TermsAcceptanceModal", () => ({
  TermsAcceptanceModal: () => null,
}));

vi.mock("../../shared/components/AcceptLeadModal", () => ({
  AcceptLeadModal: () => null,
}));

vi.mock("../../shared/hooks/useGlobalSearch", () => ({
  useGlobalSearch: () => ({
    enabled: false,
    isFetching: false,
    isEmpty: false,
    debouncedTerm: "",
    groups: { leads: [], properties: [], brokers: [], deals: [] },
  }),
}));

vi.mock("../../shared/hooks/useMediaQuery", () => ({
  useIsDesktop: () => true,
  useIsAtLeastMd: () => true,
}));

vi.mock("../../shared/context/ThemeContext", () => ({
  useTheme: () => ({ theme: { sidebarStyle: "default", logoUrl: null } }),
}));

vi.mock("../../shared/context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "u-1", fullname: "Jaqueline Carvalho", email: "jaqueline@cariri.com.br", profile: "owner" },
    companies: [],
    logout: vi.fn(),
  }),
}));

vi.mock("../../shared/context/FocusModeContext", () => ({
  useFocusMode: () => ({ focusMode: false, toggleFocusMode: vi.fn() }),
}));

vi.mock("../../lib/permissions/PermissionsContext", () => ({
  usePermissionsContext: () => ({ can: () => true }),
}));

vi.mock("../../shared/context/SubscriptionAccessContext", () => ({
  useSubscriptionAccess: () => ({ access: null, hasFeature: () => true }),
}));

vi.mock("../../shared/admin/nav", () => ({
  getVisibleAdminNavGroups: () => [],
}));

vi.mock("../../shared/components/subscription/SidebarPlanIndicator", () => ({
  SidebarPlanIndicator: () => null,
  planIndicatorView: () => null,
}));

function renderLayout(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<div>Painel</div>} />
          <Route path="mensagens" element={<div>Mensagens</div>} />
          <Route path="mensagens/:channelId" element={<div>Canal</div>} />
          <Route path="financeiro/*" element={<div>Financeiro</div>} />
          <Route path="inadimplencia" element={<div>Inadimplência</div>} />
          <Route path="fiscal" element={<div>Fiscal</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("Layout AI launcher positioning", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders floating AI bubble on regular routes outside focus mode", () => {
    renderLayout("/");
    expect(screen.getByTestId("suitee-ai-bubble")).toBeInTheDocument();
    expect(screen.queryByTestId("suitee-ai-navbar-trigger")).not.toBeInTheDocument();
  });

  it("moves the AI launcher to the top navbar on /mensagens so the send button is unobstructed", async () => {
    renderLayout("/mensagens?channel=c838c408-cc4d-4f93-be1e-5bbdf0de3cd9");

    expect(screen.queryByTestId("suitee-ai-bubble")).not.toBeInTheDocument();
    const navbarTrigger = screen.getByTestId("suitee-ai-navbar-trigger");
    expect(navbarTrigger).toBeInTheDocument();

    fireEvent.click(navbarTrigger);
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });

    expect(screen.getByTestId("mock-ai-chat")).toBeInTheDocument();
  });

  it("moves the AI launcher to the top navbar on finance routes so it never covers tables", () => {
    for (const path of ["/financeiro", "/financeiro/cobrancas", "/inadimplencia", "/fiscal"]) {
      const { unmount } = renderLayout(path);
      expect(screen.queryByTestId("suitee-ai-bubble")).not.toBeInTheDocument();
      expect(screen.getByTestId("suitee-ai-navbar-trigger")).toBeInTheDocument();
      unmount();
    }
  });
});
