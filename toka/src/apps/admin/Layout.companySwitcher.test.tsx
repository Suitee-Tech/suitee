import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { Layout } from "./Layout";
import type { Company } from "../../shared/services/auth.service";

const mocks = vi.hoisted(() => ({
  sidebarStyle: "default" as "default" | "compact" | "minimal",
  currentCompanyId: "comp-1",
  companies: [] as Company[],
  canReadMembers: true,
  selectCompany: vi.fn(),
}));

vi.mock("../../shared/components/ai/AIChat", () => ({
  AIChat: () => null,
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
  useTheme: () => ({ theme: { sidebarStyle: mocks.sidebarStyle, logoUrl: null } }),
}));

vi.mock("../../shared/context/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: "u-1",
      fullname: "Jaqueline Carvalho",
      email: "jaqueline@cariri.com.br",
      profile: "owner",
      current_company_id: mocks.currentCompanyId,
    },
    companies: mocks.companies,
    logout: vi.fn(),
    selectCompany: mocks.selectCompany,
  }),
}));

vi.mock("../../shared/context/FocusModeContext", () => ({
  useFocusMode: () => ({ focusMode: false, toggleFocusMode: vi.fn() }),
}));

vi.mock("../../lib/permissions/PermissionsContext", () => ({
  usePermissionsContext: () => ({
    can: (perm: string) => (perm === "company:read_members" ? mocks.canReadMembers : true),
  }),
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

const twoCompanies: Company[] = [
  {
    id: "comp-1",
    name: "Cariri Matriz",
    tax_id: "11222333000181",
    email: "matriz@cariri.com.br",
    type: "imobiliaria",
    is_active: true,
    profile: "owner",
  },
  {
    id: "comp-2",
    name: "Cariri Litoral",
    tax_id: "44555666000177",
    email: "litoral@cariri.com.br",
    type: "imobiliaria",
    is_active: true,
    profile: "admin",
  },
];

function renderAt(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<div>Painel</div>} />
          <Route path="leads" element={<div data-testid="leads-list">Lista de Leads</div>} />
          <Route path="leads/:id" element={<div data-testid="lead-detail">Detalhe do Lead</div>} />
          <Route path="empresas" element={<div data-testid="empresas-page">Página Empresas</div>} />
        </Route>
        <Route path="/company-selection" element={<div data-testid="company-selection-page">Seleção</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Layout company logo switcher", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mocks.sidebarStyle = "default";
    mocks.currentCompanyId = "comp-1";
    mocks.companies = twoCompanies;
    mocks.canReadMembers = true;
    mocks.selectCompany.mockResolvedValue(undefined);
  });

  it("não exibe switcher quando usuário pertence a apenas uma empresa", () => {
    mocks.companies = [twoCompanies[0]];
    renderAt("/");

    expect(screen.queryByTestId("company-logo-switcher")).not.toBeInTheDocument();
    expect(screen.queryByTestId("company-footer-switcher")).not.toBeInTheDocument();
    expect(screen.getByAltText("Logo de Cariri Matriz")).toBeInTheDocument();
  });

  it("troca de empresa pela logo e redireciona rota de detalhe de volta à listagem", async () => {
    const user = userEvent.setup();
    renderAt("/leads/lead-999");

    expect(screen.getByTestId("lead-detail")).toBeInTheDocument();

    const logoTrigger = screen.getByTestId("company-logo-switcher");
    await user.click(logoTrigger);

    await user.click(await screen.findByText("Cariri Litoral"));

    await waitFor(() => {
      expect(mocks.selectCompany).toHaveBeenCalledWith("comp-2");
    });
    expect(screen.getByTestId("leads-list")).toBeInTheDocument();
  });

  it("exibe atalho contextual conforme permissão (Gerenciar empresas vs Ver todas as empresas)", async () => {
    const user = userEvent.setup();
    mocks.canReadMembers = false;
    renderAt("/");

    await user.click(screen.getByTestId("company-logo-switcher"));
    const fallbackItem = await screen.findByText("Ver todas as empresas");
    await user.click(fallbackItem);

    expect(screen.getByTestId("company-selection-page")).toBeInTheDocument();
  });

  it("oculta logo do tab-order quando sidebar desktop está recolhida e mantém switcher no rodapé", async () => {
    const user = userEvent.setup();
    mocks.sidebarStyle = "compact";
    renderAt("/");

    const logoTrigger = screen.getByTestId("company-logo-switcher");
    expect(logoTrigger.closest("[aria-hidden='true']")).not.toBeNull();

    const footerTrigger = screen.getByTestId("company-footer-switcher");
    await user.click(footerTrigger);
    expect(await screen.findByText("Cariri Litoral")).toBeInTheDocument();
  });

  it("preserva sidebar recolhida após troca de empresa via switcher de rodapé mesmo com remount", async () => {
    const user = userEvent.setup();
    const { unmount } = renderAt("/");

    const collapseBtn = screen.getByRole("button", { name: "Recolher menu" });
    await user.click(collapseBtn);

    const footerTrigger = screen.getByTestId("company-footer-switcher");
    expect(footerTrigger.closest("[aria-hidden='true']")).toBeNull();
    await user.click(footerTrigger);
    await user.click(await screen.findByText("Cariri Litoral"));
    expect(mocks.selectCompany).toHaveBeenCalledWith("comp-2");

    // Simula o ciclo de desmontagem/remontagem do ProtectedRoute + ThemeContext
    // ao trocar de empresa (`sidebarStyle` continua "default").
    unmount();
    mocks.currentCompanyId = "comp-2";
    renderAt("/");

    const logoAfterSwitch = screen.getByTestId("company-logo-switcher");
    expect(logoAfterSwitch.closest("[aria-hidden='true']")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Expandir menu" })).toBeInTheDocument();
  });
});
