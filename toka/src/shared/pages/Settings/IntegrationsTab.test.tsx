import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { IntegrationsTab } from "./IntegrationsTab";

const mockCan = vi.fn();
const mockListGateways = vi.fn();
const mockSigConfig = vi.fn();
const mockListPortals = vi.fn();
const mockDeletePortal = vi.fn();

vi.mock("../../context/PermissionsContext", () => ({
  usePermissionsContext: () => ({ can: mockCan }),
}));

vi.mock("../../context/SubscriptionAccessContext", () => ({
  useSubscriptionAccess: () => ({
    access: { access_control_enabled: false },
    hasFeature: () => true,
  }),
}));

vi.mock("../../services/paymentGateway.service", () => ({
  paymentGatewayService: {
    listGateways: () => mockListGateways(),
  },
}));

vi.mock("../../services/signature.service", () => ({
  signatureService: {
    getConfig: () => mockSigConfig(),
  },
}));

vi.mock("../../services/portal-integration.service", () => ({
  portalIntegrationService: {
    listIntegrations: () => mockListPortals(),
    deleteIntegration: (id: string) => mockDeletePortal(id),
    triggerSync: vi.fn(),
  },
}));

vi.mock("./WhatsAppSessionCard", () => ({
  WhatsAppSessionCard: () => <div data-testid="whatsapp-card" />,
}));

vi.mock("../../components/subscription/PremiumFeatureBadge", () => ({
  PremiumFeatureBadge: () => null,
}));

vi.mock("../../components/subscription/CrossSellBanner", () => ({
  CrossSellBanner: () => null,
}));

vi.mock("./PortalConfigModal", () => ({
  PortalConfigModal: ({ portalDef }: { portalDef: { name: string } }) => (
    <div data-testid="portal-modal">{portalDef.name}</div>
  ),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

describe("IntegrationsTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCan.mockReturnValue(true);
    mockListGateways.mockResolvedValue({
      configs: [],
      trusted_proxies_configured: true,
      sandbox_enabled_in_env: true,
      catalog: [],
    });
    mockSigConfig.mockResolvedValue({
      provider: "documenso",
      environment: "self-hosted",
      base_url: "https://sign.suitee.com.br",
      webhook_url: "",
      webhook_managed_internally: true,
      has_token: true,
      has_secret: true,
    });
    mockListPortals.mockResolvedValue([]);
  });

  it("esconde integrações mockadas, oculta gateway não configurado e exibe selo Em breve/Requer homologação", async () => {
    render(
      <MemoryRouter>
        <IntegrationsTab onChange={vi.fn()} />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/gerenciado internamente/i)).toBeInTheDocument();
    expect(screen.queryByText(/RD Station/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Google Calendar/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Conta Azul/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Gateway de Pagamento/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/suitee\.local/i)).not.toBeInTheDocument();
    expect(screen.getAllByText("Requer homologação")).toHaveLength(2);
    expect(screen.getAllByText("Em breve")).toHaveLength(2);
    expect(screen.getByRole("button", { name: /Endpoint/i })).toBeDisabled();
  });

  it("exibe gateway quando configurado e com permissão finance:read/manage_gateway", async () => {
    mockListGateways.mockResolvedValue({
      configs: [
        {
          id: "gw-1",
          provider: "asaas",
          environment: "production",
          status: "active",
          is_default: true,
          webhook_url: "https://api.suitee.com.br/webhooks/payment/whk_123456",
          has_webhook_secret: true,
          allowed_ips: [],
          enabled_methods: ["PIX"],
        },
      ],
      trusted_proxies_configured: true,
      sandbox_enabled_in_env: true,
      catalog: [{ provider: "asaas", display_name: "Asaas" }],
    });

    render(
      <MemoryRouter>
        <IntegrationsTab onChange={vi.fn()} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Gateway de Pagamento")).toBeInTheDocument();
    expect(screen.getByText("Asaas")).toBeInTheDocument();
    expect(screen.getByText("PRODUÇÃO")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Gerenciar/i })).toBeInTheDocument();
  });

  it("não consulta gateway quando usuário não tem permissão financeira", async () => {
    mockCan.mockReturnValue(false);

    render(
      <MemoryRouter>
        <IntegrationsTab onChange={vi.fn()} />
      </MemoryRouter>,
    );

    await screen.findByText(/gerenciado internamente/i);
    expect(mockListGateways).not.toHaveBeenCalled();
    expect(screen.queryByText("Gateway de Pagamento")).not.toBeInTheDocument();
  });

  it("abre modal ao clicar em Reconfigurar em portal com erro sem deletar", async () => {
    mockListPortals.mockResolvedValue([
      { id: "p-err", portal: "zap_imoveis", status: "error", sync_frequency: "12h" },
    ]);

    render(
      <MemoryRouter>
        <IntegrationsTab onChange={vi.fn()} />
      </MemoryRouter>,
    );

    const btn = await screen.findByRole("button", { name: "Reconfigurar" });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(screen.getByTestId("portal-modal")).toHaveTextContent("ZAP Imóveis");
    });
    expect(mockDeletePortal).not.toHaveBeenCalled();
  });
});
