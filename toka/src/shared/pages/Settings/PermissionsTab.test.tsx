import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRef } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { PermissionsTab } from "./PermissionsTab";
import type { TabRef } from "./_shared";
import { settingsService } from "../../services/settings.service";
import { PERMISSION_CATALOG } from "../../../lib/permissions/catalog";

// P0.2 / A6 — a tela de Permissões não pode salvar quando a carga falhou.
//
// Antes: o estado iniciava em `DEFAULT_MATRIX` e a carga era
// `.catch(console.error)`. Uma falha transitória no GET + "Salvar" persistia a
// matriz inteira de defaults do frontend — que, com os catálogos divergentes
// (46 de 63 permissões), ESCALAVA privilégios: `cliente` ganhava
// `documents:write`/`contracts:read`, `operacoes` ganhava
// `settings:manage_general`, e o toast dizia "salvo com sucesso".
//
// Agora o save é recusado até a carga concluir com sucesso e o motivo fica
// visível.

vi.mock("../../services/settings.service", () => ({
  settingsService: { getPermissions: vi.fn(), updatePermissions: vi.fn() },
}));

vi.mock("../../context/AgentsContext", () => ({
  useAgentsContext: () => ({ refreshBrokers: vi.fn().mockResolvedValue(undefined) }),
}));

const serverMatrix = PERMISSION_CATALOG.map((p) => ({
  id: p.id,
  label: p.label,
  module: p.module,
  roles: { ...p.defaultRoles },
}));

function renderTab() {
  const ref = createRef<TabRef>();
  render(<PermissionsTab ref={ref} onChange={() => {}} />);
  return ref;
}

// O componente usa `useIsMobile` (matchMedia), que o jsdom não implementa.
beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
  vi.mocked(settingsService.getPermissions).mockReset();
  vi.mocked(settingsService.updatePermissions).mockReset().mockResolvedValue(undefined as never);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PermissionsTab — A6 (salvar só com a matriz carregada)", () => {
  it("recusa salvar quando o GET da matriz falha, e não chama a API", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(settingsService.getPermissions).mockRejectedValue(new Error("503 do core"));

    const ref = renderTab();

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Salvar está bloqueado");
    });

    await expect(ref.current!.save()).rejects.toThrow(/bloqueado|sobrescreveria/i);
    expect(settingsService.updatePermissions).not.toHaveBeenCalled();
  });

  it("salva normalmente quando a matriz carrega, enviando o catálogo completo", async () => {
    vi.mocked(settingsService.getPermissions).mockResolvedValue({
      defaultRole: "corretor",
      permissions: serverMatrix,
      customRoles: [],
    } as never);

    const ref = renderTab();

    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
    });

    await ref.current!.save();

    expect(settingsService.updatePermissions).toHaveBeenCalledTimes(1);
    const payload = vi.mocked(settingsService.updatePermissions).mock.calls[0][0] as {
      permissions: Array<{ id: string }>;
    };
    // O catálogo do frontend é GERADO do backend, então o payload cobre
    // exatamente os ids que o servidor conhece — nada é descartado.
    expect(payload.permissions.map((p) => p.id)).toEqual(PERMISSION_CATALOG.map((p) => p.id));
  });
});
