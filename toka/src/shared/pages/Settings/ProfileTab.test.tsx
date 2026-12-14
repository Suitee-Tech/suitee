import { act, createRef } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getRouletteConfig: vi.fn(),
  getMyBroker: vi.fn(),
  getById: vi.fn(),
  updateMyQualification: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  updateProfile: vi.fn(),
  refreshBrokers: vi.fn().mockResolvedValue(undefined),
  refreshUserData: vi.fn().mockResolvedValue(undefined),
  can: vi.fn(() => false),
  user: {
    id: "broker-user-1",
    fullname: "Cauã de Souza",
    email: "caua@cariri.com.br",
    phone: "11992827347",
    role: "user",
    functional_role: "corretor",
  },
}));

vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({
    user: mocks.user,
    refreshUserData: mocks.refreshUserData,
  }),
}));

vi.mock("../../context/AgentsContext", () => ({
  useAgentsContext: () => ({
    refreshBrokers: mocks.refreshBrokers,
  }),
}));

vi.mock("../../context/PermissionsContext", () => ({
  usePermissionsContext: () => ({
    can: mocks.can,
  }),
}));

vi.mock("../../services/lead.service", () => ({
  leadService: {
    getRouletteConfig: mocks.getRouletteConfig,
  },
}));

vi.mock("../../services/broker.service", () => ({
  brokerService: {
    getMyBroker: mocks.getMyBroker,
    getById: mocks.getById,
    updateMyQualification: mocks.updateMyQualification,
    update: mocks.update,
    create: mocks.create,
  },
}));

vi.mock("../../services/settings.service", () => ({
  settingsService: {
    updateProfile: mocks.updateProfile,
  },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { ProfileTab } from "./ProfileTab";
import type { TabRef } from "./_shared";

describe("ProfileTab — qualificação do corretor e CRECI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.can.mockReturnValue(false);
    mocks.refreshBrokers.mockResolvedValue(undefined);
    mocks.updateProfile.mockResolvedValue(undefined);
    mocks.updateMyQualification.mockResolvedValue({ data: { data: {} } });
  });

  it("carrega e persiste CRECI via /brokers/me e updateMyQualification mesmo quando getRouletteConfig falha com 403", async () => {
    mocks.getRouletteConfig.mockRejectedValue({ response: { status: 403 } });
    mocks.getMyBroker.mockResolvedValue({
      data: {
        data: {
          id: "broker-user-1",
          creci: "CRECI-SP 111111-F",
          phone: "",
          specialties: [],
          regions: [],
        },
      },
    });

    const ref = createRef<TabRef>();
    render(<ProfileTab ref={ref} onChange={vi.fn()} />);

    const creciInput = await screen.findByLabelText("CRECI");
    await waitFor(() => expect(creciInput).toHaveValue("CRECI-SP 111111-F"));

    fireEvent.change(creciInput, { target: { value: "CRECI-SP 222222-F" } });

    const inlineSave = await screen.findByRole("button", { name: "Salvar" });
    expect(inlineSave).toBeInTheDocument();

    await act(async () => {
      await ref.current?.save();
    });

    expect(mocks.updateMyQualification).toHaveBeenCalledWith(
      expect.objectContaining({
        creci: "CRECI-SP 222222-F",
        phone: "11992827347",
      }),
    );
  });

  it("permite salvar CRECI mesmo quando o corretor ainda não existe em /brokers/me (404)", async () => {
    mocks.getRouletteConfig.mockRejectedValue({ response: { status: 403 } });
    mocks.getMyBroker.mockRejectedValue({ response: { status: 404 } });
    mocks.getById.mockRejectedValue({ response: { status: 403 } });

    render(<ProfileTab onChange={vi.fn()} />);

    const creciInput = await screen.findByLabelText("CRECI");
    await waitFor(() => expect(creciInput).toHaveValue(""));

    fireEvent.change(creciInput, { target: { value: "CRECI-RJ 77777-F" } });

    const inlineSave = await screen.findByRole("button", { name: "Salvar" });
    fireEvent.click(inlineSave);

    await waitFor(() => {
      expect(mocks.updateMyQualification).toHaveBeenCalledWith(
        expect.objectContaining({
          creci: "CRECI-RJ 77777-F",
          phone: "11992827347",
        }),
      );
    });
  });

  it("não cria registro de corretor quando usuário sem registro em /brokers/me apenas salva telefone", async () => {
    mocks.can.mockReturnValue(true);
    mocks.getRouletteConfig.mockRejectedValue({ response: { status: 403 } });
    mocks.getMyBroker.mockRejectedValue({ response: { status: 404 } });
    mocks.getById.mockRejectedValue({ response: { status: 404 } });

    const ref = createRef<TabRef>();
    render(<ProfileTab ref={ref} onChange={vi.fn()} />);

    const phoneInput = await screen.findByLabelText("Telefone");
    await screen.findByLabelText("CRECI");

    fireEvent.change(phoneInput, { target: { value: "11988887777" } });

    await act(async () => {
      await ref.current?.save();
    });

    expect(mocks.updateProfile).toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.updateMyQualification).not.toHaveBeenCalled();
  });

  it("consulta /brokers/me?optional=1 sem disparar getById extra quando resposta retorna data null", async () => {
    mocks.getRouletteConfig.mockResolvedValue({});
    mocks.getMyBroker.mockResolvedValue({ data: { data: null } });

    render(<ProfileTab onChange={vi.fn()} />);

    const creciInput = await screen.findByLabelText("CRECI");
    await waitFor(() => expect(creciInput).toHaveValue(""));
    expect(mocks.getMyBroker).toHaveBeenCalledWith({ optional: true });
    expect(mocks.getById).not.toHaveBeenCalled();
  });
});
