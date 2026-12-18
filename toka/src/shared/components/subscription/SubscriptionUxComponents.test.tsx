import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { MemoryRouter } from "react-router";
import { dispatchPlanDeniedError } from "../../services/planDenied";
import type { PlatformSubscriptionAccess } from "../../services/platformSubscription.service";
import { UpgradePromptDialog } from "./UpgradePromptDialog";
import { PremiumFeatureBadge } from "./PremiumFeatureBadge";
import { PlanQuotaBadge } from "./PlanQuotaBadge";
import { CrossSellBanner } from "./CrossSellBanner";
import { SubscriptionStatusBanner } from "./SubscriptionStatusBanner";

let mockAccess: PlatformSubscriptionAccess | null = null;
let mockCanAdmin = true;

vi.mock("../../context/SubscriptionAccessContext", () => ({
  useSubscriptionAccess: () => ({
    access: mockAccess,
    isLoading: false,
    error: null,
    refresh: async () => {},
    hasFeature: (f: string) =>
      !mockAccess?.access_control_enabled || (mockAccess.entitled && mockAccess.features.includes(f)),
  }),
}));

vi.mock("../../context/AuthUserContext", () => ({
  useOptionalAuthUser: () => ({ permission: mockCanAdmin ? "admin" : "member" }),
}));

vi.mock("../../context/PermissionsContext", () => ({
  usePermissionsContext: () => ({
    functionalRole: mockCanAdmin ? "admin" : "corretor",
    baseRole: null,
    can: (p: string) => mockCanAdmin && p === "module:admin",
  }),
}));

const starterPlan = {
  tier: "starter",
  name: "Starter",
  amount_cents: 4900,
  cycle: "MONTHLY" as const,
  description: "Para organizar",
  limits: { leads: 200, properties: 500, users: 5 },
  contact_only: false,
  trial_days: 15,
};

const proPlan = {
  tier: "pro",
  name: "Pro",
  amount_cents: 9700,
  cycle: "MONTHLY" as const,
  description: "Escala",
  limits: { leads: 1000, properties: 3000, users: 20 },
  contact_only: false,
  trial_days: 15,
};

describe("Subscription UX components", () => {
  beforeEach(() => {
    mockCanAdmin = true;
    mockAccess = null;
  });

  it("UpgradePromptDialog opens on plan denial event and distinguishes admin vs member", () => {
    const { rerender } = render(
      <MemoryRouter>
        <UpgradePromptDialog />
      </MemoryRouter>,
    );

    act(() => {
      dispatchPlanDeniedError({
        response: {
          status: 403,
          data: {
            code: "plan_limit_reached",
            message: "Limite de leads do seu plano (200/200) atingido.",
            data: { resource: "leads", used: 200, limit: 200, plan_tier: "starter", upgrade_url: "/assinatura" },
          },
        },
      });
    });

    expect(screen.getByText(/Limite de leads do seu plano atingido/i)).toBeInTheDocument();
    expect(screen.getByText("200 / 200")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Conhecer planos/i })).toBeInTheDocument();

    mockCanAdmin = false;
    rerender(
      <MemoryRouter>
        <UpgradePromptDialog />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Apenas administradores da imobiliária/i)).toBeInTheDocument();
  });

  it("PremiumFeatureBadge highlights trial Pro usage and locked Starter state", () => {
    const inTenDays = new Date(Date.now() + 10 * 86_400_000).toISOString();
    mockAccess = {
      access_control_enabled: true,
      subscription_enabled: true,
      entitled: true,
      status: "TRIALING",
      plan: proPlan,
      features: ["reports", "crm"],
      trial_ends_at: inTenDays,
    };
    const { rerender } = render(<PremiumFeatureBadge feature="reports" />);
    expect(screen.getByText(/Recurso Pro · no seu teste grátis/i)).toBeInTheDocument();

    mockAccess = {
      access_control_enabled: true,
      subscription_enabled: true,
      entitled: true,
      status: "ACTIVE",
      plan: starterPlan,
      features: ["crm"],
    };
    rerender(<PremiumFeatureBadge feature="reports" />);
    expect(screen.getByText(/Plano Pro/i)).toBeInTheDocument();

    rerender(<PremiumFeatureBadge feature="custom_domain" />);
    expect(screen.getByText(/Plano Enterprise/i)).toBeInTheDocument();

    mockAccess = {
      access_control_enabled: true,
      subscription_enabled: true,
      entitled: true,
      status: "ACTIVE",
      plan: proPlan,
      features: ["reports", "crm"],
    };
    rerender(<PremiumFeatureBadge feature="reports" />);
    expect(screen.queryByText(/Plano Pro/i)).toBeNull();
  });

  it("UpgradePromptDialog identifies custom_domain as Enterprise", () => {
    render(
      <MemoryRouter>
        <UpgradePromptDialog />
      </MemoryRouter>,
    );

    act(() => {
      dispatchPlanDeniedError({
        response: {
          status: 403,
          data: {
            code: "plan_upgrade_required",
            message: "Domínio próprio disponível sob consulta no plano Enterprise.",
            data: { feature: "custom_domain", upgrade_url: "/assinatura" },
          },
        },
      });
    });

    expect(screen.getByText(/Domínio próprio disponível no plano Enterprise/i)).toBeInTheDocument();
    expect(screen.getByText("Plano Enterprise")).toBeInTheDocument();
  });

  it("PlanQuotaBadge appears when quota crosses threshold and turns critical at limit", () => {
    mockAccess = {
      access_control_enabled: true,
      subscription_enabled: true,
      entitled: true,
      status: "ACTIVE",
      plan: starterPlan,
      features: ["crm"],
      usage: { leads: 50, properties: 420, users: 5 },
    };
    const { rerender } = render(<PlanQuotaBadge resource="leads" />);
    expect(screen.queryByText(/leads/i)).toBeNull();

    rerender(<PlanQuotaBadge resource="properties" />);
    expect(screen.getByText(/420\/500 imóveis · Quase no limite/i)).toBeInTheDocument();

    rerender(<PlanQuotaBadge resource="users" />);
    expect(screen.getByText(/Limite de membros \(5\/5\) · Ampliar/i)).toBeInTheDocument();
  });

  it("CrossSellBanner frames Pro capabilities in trial and Starter", () => {
    mockAccess = {
      access_control_enabled: true,
      subscription_enabled: true,
      entitled: true,
      status: "TRIALING",
      plan: proPlan,
      features: ["finance", "reports"],
    };
    const { rerender } = render(
      <CrossSellBanner
        feature="reports"
        title="Relatórios Gerenciais & DRE"
        description="Acompanhe margem e DRE."
      />,
    );
    expect(screen.getByText(/Recurso Pro no teste grátis/i)).toBeInTheDocument();

    mockAccess = {
      ...mockAccess,
      status: "ACTIVE",
      plan: starterPlan,
      features: ["finance"],
    };
    rerender(
      <CrossSellBanner
        feature="reports"
        title="Relatórios Gerenciais & DRE"
        description="Acompanhe margem e DRE."
      />,
    );
    expect(screen.getByText(/Plano Pro/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Desbloquear no Pro/i })).toBeInTheDocument();
  });

  it("SubscriptionStatusBanner alerts on urgent trial (<3d) and expired states", () => {
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    mockAccess = {
      access_control_enabled: true,
      subscription_enabled: true,
      entitled: true,
      status: "TRIALING",
      plan: proPlan,
      features: ["crm"],
      trial_ends_at: tomorrow,
    };
    const { rerender } = render(<SubscriptionStatusBanner />);
    expect(screen.getByText(/Seu teste grátis completo/i)).toBeInTheDocument();

    mockAccess = {
      ...mockAccess,
      entitled: false,
      status: "EXPIRED",
      features: [],
    };
    rerender(<SubscriptionStatusBanner />);
    expect(screen.getByText(/somente leitura/i)).toBeInTheDocument();
  });
});
