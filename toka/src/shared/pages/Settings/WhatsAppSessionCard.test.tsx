import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { WhatsAppSessionCard } from "./WhatsAppSessionCard";
import { whatsAppSessionService } from "../../services/whatsapp-session.service";

vi.mock("../../services/whatsapp-session.service", () => ({
  whatsAppSessionService: {
    getSession: vi.fn(),
    createSession: vi.fn(),
    deleteSession: vi.fn(),
    getSessionEvents: vi.fn(),
  },
}));

vi.mock("../../ws/useWsSubscription", () => ({
  useWsSubscription: vi.fn(),
}));

vi.mock("../../context/SubscriptionAccessContext", () => ({
  useSubscriptionAccess: () => ({
    access: { access_control_enabled: false },
    hasFeature: () => true,
  }),
}));

vi.mock("../../components/subscription/PremiumFeatureBadge", () => ({
  PremiumFeatureBadge: () => null,
}));

vi.mock("../../components/subscription/CrossSellBanner", () => ({
  CrossSellBanner: () => null,
}));

vi.mock("sonner", () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("WhatsAppSessionCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(whatsAppSessionService.getSessionEvents).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("exibe a recomendação de número exclusivo antes de conectar", async () => {
    vi.mocked(whatsAppSessionService.getSession).mockResolvedValue({
      status: "NOT_CONNECTED",
    });

    render(<WhatsAppSessionCard />);

    expect(
      await screen.findByText(/Recomendamos usar um número exclusivo para a imobiliária/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Evite conectar seu WhatsApp pessoal/i)
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Conectar WhatsApp/i })).toBeInTheDocument();
  });

  it("preserva o QR Code visível se o polling retornar QR_REQUIRED sem qr_code", async () => {
    vi.mocked(whatsAppSessionService.getSession)
      .mockResolvedValueOnce({ status: "NOT_CONNECTED" })
      .mockResolvedValue({ status: "QR_REQUIRED" });

    vi.mocked(whatsAppSessionService.createSession).mockResolvedValue({
      status: "QR_REQUIRED",
      qr_code: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    });

    render(<WhatsAppSessionCard />);

    const connectBtn = await screen.findByRole("button", { name: /Conectar WhatsApp/i });
    fireEvent.click(connectBtn);

    const qrImg = await screen.findByAltText("QR Code WhatsApp");
    expect(qrImg).toBeInTheDocument();

    // Avança o intervalo de 3s para disparar o polling que retorna qr_code ausente
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3200);
    });

    await waitFor(() => {
      expect(whatsAppSessionService.getSession).toHaveBeenCalledTimes(2);
    });

    // O QR deve permanecer na tela sem piscar para spinner
    expect(screen.getByAltText("QR Code WhatsApp")).toBeInTheDocument();
  });

  it("reinicia sessão não pareada ao clicar em Gerar novo QR", async () => {
    vi.mocked(whatsAppSessionService.getSession).mockResolvedValue({
      status: "QR_REQUIRED",
      qr_code: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    });
    vi.mocked(whatsAppSessionService.deleteSession).mockResolvedValue();
    vi.mocked(whatsAppSessionService.createSession).mockResolvedValue({
      status: "QR_REQUIRED",
      qr_code: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    });

    render(<WhatsAppSessionCard />);

    const restartBtn = await screen.findByRole("button", { name: /Gerar novo QR/i });
    fireEvent.click(restartBtn);

    await waitFor(() => {
      expect(whatsAppSessionService.deleteSession).toHaveBeenCalledTimes(1);
      expect(whatsAppSessionService.createSession).toHaveBeenCalledTimes(1);
    });
  });

  it("não exibe alerta de não configurado enquanto ainda está carregando", async () => {
    let resolveFetch!: (v: { status: "NOT_CONNECTED" }) => void;
    vi.mocked(whatsAppSessionService.getSession).mockImplementation(
      () => new Promise((res) => { resolveFetch = res; })
    );

    render(<WhatsAppSessionCard />);

    expect(screen.getByText(/verificando…/i)).toBeInTheDocument();
    expect(
      screen.queryByText(/não está habilitado neste servidor/i)
    ).not.toBeInTheDocument();

    await act(async () => {
      resolveFetch({ status: "NOT_CONNECTED" });
    });
    expect(await screen.findByRole("button", { name: /Conectar WhatsApp/i })).toBeInTheDocument();
  });

  it("exibe estado recuperável em erro 504 em vez de falso não configurado", async () => {
    vi.mocked(whatsAppSessionService.getSession).mockRejectedValue({
      response: { status: 504 },
    });

    render(<WhatsAppSessionCard />);

    expect(
      await screen.findByText(/Serviço WhatsApp temporariamente indisponível/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/não está habilitado neste servidor/i)
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Tentar novamente/i })).toBeInTheDocument();
  });

  it("exibe copy clara sobre conversas em Mensagens quando conectado", async () => {
    vi.mocked(whatsAppSessionService.getSession).mockResolvedValue({
      status: "CONNECTED",
      phone: "+5564999990000",
    });

    render(<WhatsAppSessionCard />);

    expect(
      await screen.findByText(/abrem uma nova conversa em Mensagens\./i)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/canal de suporte/i)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTitle(/\+55/)
    ).not.toBeInTheDocument();
  });

  it("não expõe detalhes internos de infra quando NOT_CONFIGURED", async () => {
    vi.mocked(whatsAppSessionService.getSession).mockResolvedValue({
      status: "NOT_CONFIGURED",
    });

    render(<WhatsAppSessionCard />);

    expect(
      await screen.findByText(/ainda não está habilitada neste ambiente/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/OPENWA_API_KEY/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/toca-comm/i)).not.toBeInTheDocument();
  });

  it("exige confirmação antes de desconectar sessão ativa", async () => {
    vi.mocked(whatsAppSessionService.getSession).mockResolvedValue({
      status: "CONNECTED",
      phone: "+5564999990000",
    });
    vi.mocked(whatsAppSessionService.deleteSession).mockResolvedValue();

    render(<WhatsAppSessionCard />);

    fireEvent.click(await screen.findByRole("button", { name: "Desconectar" }));
    expect(whatsAppSessionService.deleteSession).not.toHaveBeenCalled();

    const confirmButtons = await screen.findAllByRole("button", { name: "Desconectar" });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => {
      expect(whatsAppSessionService.deleteSession).toHaveBeenCalledTimes(1);
    });
  });
});
