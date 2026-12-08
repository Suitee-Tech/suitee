import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

const mocks = vi.hoisted(() => ({
  isRecovering: false,
  isPortalAuthenticated: false,
}));

vi.mock("../../apps/portal/context/PortalAuthContext", () => ({
  usePortalAuth: () => ({
    isAuthenticated: mocks.isPortalAuthenticated,
    isLoading: false,
  }),
}));

vi.mock("../context/SessionRecoveryContext", () => ({
  useSessionRecovery: () => ({
    isRecovering: mocks.isRecovering,
  }),
}));

describe("Step 8 private downloads and PortalProtectedRoute", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("fetchPrivateContent envia X-Tenant-Id e repete uma vez após 401 com refresh", async () => {
    localStorage.setItem("current_company_id", "tenant-123");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(
        new Response(new Blob(["ok"], { type: "application/pdf" }), {
          status: 200,
          headers: { "content-type": "application/pdf" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const apiMod = await import("./api");
    apiMod.setAccessToken("expired-jwt");
    apiMod.default.defaults.adapter = async () =>
      ({
        data: { access_token: "fresh-jwt" },
        status: 200,
        statusText: "OK",
        headers: {},
        config: {},
      }) as any;

    const res = await apiMod.fetchPrivateContent("/api/v1/deals/d1/checklist/c1/download");
    expect(res.contentType).toBe("application/pdf");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
    const secondHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Record<string, string>;
    expect(firstHeaders["X-Tenant-Id"]).toBe("tenant-123");
    expect(firstHeaders.Authorization).toBe("Bearer expired-jwt");
    expect(secondHeaders.Authorization).toBe("Bearer fresh-jwt");
    expect(secondHeaders["X-Tenant-Id"]).toBe("tenant-123");
  });

  it("fetchPortalContent envia Authorization Bearer sem expor JWT na URL", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(new Blob(["pdf"], { type: "application/pdf" }), {
        status: 200,
        headers: { "content-type": "application/pdf" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const portalApiMod = await import("../../apps/portal/services/portal-api");
    const portalContentMod = await import("../../apps/portal/services/portal-content");
    portalApiMod.setPortalAccessToken("portal-jwt-secret");

    await portalContentMod.fetchPortalContent("/api/v1/client-portal/informes/inf-1/pdf");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0]!;
    expect(String(calledUrl)).not.toContain("token=");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer portal-jwt-secret");
    expect(init?.credentials).toBe("same-origin");
  });

  it("PortalProtectedRoute mantém página montada durante recuperação em segundo plano quando já autenticado", async () => {
    const { PortalProtectedRoute } = await import(
      "../../apps/portal/components/PortalProtectedRoute"
    );

    mocks.isPortalAuthenticated = true;
    mocks.isRecovering = true;

    render(
      <MemoryRouter initialEntries={["/portal/negocios"]}>
        <Routes>
          <Route element={<PortalProtectedRoute />}>
            <Route path="/portal/negocios" element={<div>Portal Form</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Portal Form")).toBeInTheDocument();
  });
});
