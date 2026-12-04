import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Contract } from "../../contracts/types";
import { ContractStatus } from "../../contracts/types";
import type { Property } from "../../data";
import type { Commission } from "../../services/commission.service";
import type { DealDTO } from "../../services/deal.service";
import type { Inspection } from "../../services/inspection.service";
import type { MaintenanceTicket } from "../../services/maintenance.service";
import type { OwnerHistoryEntryDTO, PriceHistoryEntryDTO } from "../../services/property.service";
import { PropertyContractsCard } from "./PropertyContractsCard";
import { PropertyMaintenanceInspectionsCard } from "./PropertyMaintenanceInspectionsCard";
import { PropertyOwnerBrokerHistoryCard } from "./PropertyOwnerBrokerHistoryCard";
import { PropertyPriceHistoryCard } from "./PropertyPriceHistoryCard";

describe("PropertyDetails integrated resource cards", () => {
  it("filters sale and rent contracts and triggers navigation", () => {
    const onNavigate = vi.fn();
    const contracts: Contract[] = [
      {
        id: "ct-sale",
        display_id: "CTR-V1",
        type: "venda",
        status: ContractStatus.SIGNED,
        content: "",
        signatories: [],
        start_date: "2026-05-01T00:00:00Z",
        customer_id: "lead-buyer",
        value: 520000,
        deal_id: "deal-sale",
        created_at: "2026-05-01T00:00:00Z",
        updated_at: "2026-05-01T00:00:00Z",
        tenant_id: "t1",
      },
      {
        id: "ct-rent",
        display_id: "CTR-L1",
        type: "locacao",
        status: ContractStatus.ACTIVE,
        content: "",
        signatories: [],
        start_date: "2026-02-01T00:00:00Z",
        end_date: "2028-02-01T00:00:00Z",
        customer_id: "lead-tenant",
        value: 3200,
        created_at: "2026-02-01T00:00:00Z",
        updated_at: "2026-02-01T00:00:00Z",
        tenant_id: "t1",
      },
    ];

    render(
      <PropertyContractsCard
        contracts={contracts}
        rentals={[]}
        deals={[]}
        canReadContracts
        canReadRentals
        canReadDeals
        loadingContracts={false}
        loadingRentals={false}
        loadingDeals={false}
        contractsError={false}
        rentalsError={false}
        dealsError={false}
        onRetryContracts={vi.fn()}
        onRetryRentals={vi.fn()}
        onRetryDeals={vi.fn()}
        resolveLeadName={(id) => (id === "lead-buyer" ? "Comprador Final" : "Inquilina Clara")}
        resolveBrokerName={(id) => id || ""}
        onNavigate={onNavigate}
      />,
    );

    expect(screen.getByText("CTR-V1")).toBeTruthy();
    expect(screen.getByText("CTR-L1")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Compra e Venda \(1\)/i }));
    expect(screen.getByText("CTR-V1")).toBeTruthy();
    expect(screen.queryByText("CTR-L1")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Abrir contrato/i }));
    expect(onNavigate).toHaveBeenCalledWith("/contratos/ct-sale");
  });

  it("renders maintenance tickets, costs, and inspection findings with navigation", () => {
    const onNavigate = vi.fn();
    const maintenances: MaintenanceTicket[] = [
      {
        id: "m1",
        tenant_id: "t1",
        type: "corretiva",
        category: "hidraulica",
        property_id: "p1",
        contract_id: "ct-1",
        property_title: "Apto",
        requester: "Inquilina Ana",
        profile: "inquilino",
        status: "Concluído",
        priority: "alta",
        description: "Reparo de vazamento na cozinha",
        actual_cost: 650,
        created_at: "2026-04-01T10:00:00Z",
        updated_at: "2026-04-02T10:00:00Z",
      },
    ];
    const inspections: Inspection[] = [
      {
        id: "i1",
        tenant_id: "t1",
        property_id: "p1",
        contract_id: "ct-1",
        type: "entry",
        scheduled_date: "2026-02-01T10:00:00Z",
        inspector_id: "b1",
        inspector_name: "Marcos Vistoriador",
        status: "Concluída",
        findings: [{ room: "Sala", description: "Pintura da parede norte", condition: "Bom estado" }],
        report_url: "https://example.test/laudo.pdf",
        created_at: "2026-02-01T09:00:00Z",
        updated_at: "2026-02-01T12:00:00Z",
      },
    ];

    render(
      <PropertyMaintenanceInspectionsCard
        maintenances={maintenances}
        inspections={inspections}
        canInspect
        loadingMaintenances={false}
        loadingInspections={false}
        maintenancesError={false}
        inspectionsError={false}
        onRetryMaintenances={vi.fn()}
        onRetryInspections={vi.fn()}
        resolveBrokerName={() => "Marcos"}
        onNavigate={onNavigate}
      />,
    );

    expect(screen.getByText(/Reparo de vazamento na cozinha/i)).toBeTruthy();
    expect(screen.getByText(/Marcos Vistoriador/i)).toBeTruthy();
    expect(screen.getByText(/Sala: Bom estado/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Laudo PDF/i }).getAttribute("href")).toBe("https://example.test/laudo.pdf");

    fireEvent.click(screen.getByRole("button", { name: /Módulo Vistorias/i }));
    expect(onNavigate).toHaveBeenCalledWith("/manutencao?tab=vistorias");
  });

  it("displays explicit price increases and reductions in the history card", () => {
    const history: PriceHistoryEntryDTO[] = [
      {
        id: "ph-1",
        property_id: "p1",
        price_kind: "sale",
        new_amount: 500000,
        delta_amount: 0,
        currency: "BRL",
        source: "create",
        recorded_at: "2026-01-01T10:00:00Z",
      },
      {
        id: "ph-2",
        property_id: "p1",
        price_kind: "sale",
        previous_amount: 500000,
        new_amount: 560000,
        delta_amount: 60000,
        delta_pct: 12,
        currency: "BRL",
        source: "update",
        changed_by_name: "Ana Gestora",
        recorded_at: "2026-02-01T10:00:00Z",
      },
      {
        id: "ph-3",
        property_id: "p1",
        price_kind: "sale",
        previous_amount: 560000,
        new_amount: 520000,
        delta_amount: -40000,
        delta_pct: -7.14,
        currency: "BRL",
        source: "update",
        changed_by_name: "Ana Gestora",
        recorded_at: "2026-03-01T10:00:00Z",
      },
    ];

    render(
      <PropertyPriceHistoryCard
        priceHistory={history}
        salePrice={520000}
        saleOriginalPrice={500000}
        loading={false}
        error={false}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByText(/Aumentos: \+R\$\s*60\.000 \(1\)/i)).toBeTruthy();
    expect(screen.getByText(/Reduções: -R\$\s*40\.000 \(1\)/i)).toBeTruthy();
    expect(screen.getByText(/\+R\$\s*60\.000 \(\+12,0%\)/i)).toBeTruthy();
    expect(screen.getByText(/-R\$\s*40\.000 \(-7,1%\)/i)).toBeTruthy();
  });

  it("shows previous and current owners plus brokers who closed the deal", () => {
    const onNavigate = vi.fn();
    const ownerHistory: OwnerHistoryEntryDTO[] = [
      {
        id: "oh-1",
        property_id: "p1",
        lead_id: "lead-old",
        owner_name: "Pedro Antigo",
        owner_type: "person",
        started_at: "2025-01-01T00:00:00Z",
        ended_at: "2026-04-01T00:00:00Z",
        is_current: false,
        reason: "sale_closed",
        deal_id: "deal-1",
        created_at: "2025-01-01T00:00:00Z",
      },
      {
        id: "oh-2",
        property_id: "p1",
        lead_id: "lead-new",
        owner_name: "Julia Atual",
        owner_type: "person",
        percentage: 100,
        started_at: "2026-04-01T00:00:00Z",
        is_current: true,
        reason: "sale_closed",
        deal_id: "deal-1",
        created_at: "2026-04-01T00:00:00Z",
      },
    ];

    const property: Pick<Property, "id" | "ownerId" | "owners" | "capturingBrokers"> = {
      id: "p1",
      ownerId: "lead-new",
      owners: [{ id: "lead-new", percentage: 100 }],
      capturingBrokers: [{ id: "b-cap", role: "captador", commissionPct: 30 }],
    };

    const deals: DealDTO[] = [
      {
        id: "deal-1",
        display_id: "NEG-99",
        type: "SALE",
        status: "CONVERTED",
        property_id: "p1",
        owner_id: "lead-old",
        customer_id: "lead-new",
        broker_id: "b-close",
        broker_participations: [{ broker_id: "b-close", role: "fechamento", percentage: 100 }],
        value: 520000,
        commission: 26000,
        created_at: "2026-03-15T00:00:00Z",
        updated_at: "2026-04-01T00:00:00Z",
        tenant_id: "t1",
      },
    ];

    const commissions: Commission[] = [
      {
        id: "c1",
        deal_id: "deal-1",
        broker_id: "b-close",
        role: "fechamento",
        percentage: 100,
        amount: 26000,
        currency: "BRL",
        status: "PAID",
        created_at: "2026-04-01T00:00:00Z",
        updated_at: "2026-04-01T00:00:00Z",
        tenant_id: "t1",
      },
    ];

    render(
      <PropertyOwnerBrokerHistoryCard
        ownerHistory={ownerHistory}
        property={property}
        deals={deals}
        commissions={commissions}
        canReadDeals
        canReadFinance
        loadingHistory={false}
        loadingDeals={false}
        historyError={false}
        onRetryHistory={vi.fn()}
        resolveLeadName={(id) => id || ""}
        resolveBrokerName={(id) => (id === "b-close" ? "Fernanda Fechamento" : "Lucas Captador")}
        onNavigate={onNavigate}
      />,
    );

    expect(screen.getByText("Julia Atual")).toBeTruthy();
    expect(screen.getByText("Pedro Antigo")).toBeTruthy();
    expect(screen.getByText("Fernanda Fechamento")).toBeTruthy();
    expect(screen.getByText("Lucas Captador")).toBeTruthy();
    expect(screen.getByText(/Comissão:\s*R\$\s*26\.000/i)).toBeTruthy();
  });

  it("renders LoadError instead of empty state when owner history or deals/commissions fail", () => {
    const onRetryHistory = vi.fn();
    const onRetryDeals = vi.fn();

    render(
      <PropertyOwnerBrokerHistoryCard
        ownerHistory={[]}
        property={{ id: "p1", ownerId: "lead-cur", owners: [{ id: "lead-cur", percentage: 100 }], capturingBrokers: [] }}
        deals={[]}
        commissions={[]}
        canReadDeals
        canReadFinance
        loadingHistory={false}
        loadingDeals={false}
        historyError
        dealsError
        onRetryHistory={onRetryHistory}
        onRetryDeals={onRetryDeals}
        resolveLeadName={() => "Owner Fallback"}
        resolveBrokerName={(id) => id || ""}
        onNavigate={vi.fn()}
      />,
    );

    expect(screen.getByText("Histórico completo de proprietários indisponível")).toBeTruthy();
    expect(screen.getByText("Não foi possível carregar os corretores envolvidos")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: /Tentar novamente/i })[1]);
    expect(onRetryDeals).toHaveBeenCalledTimes(1);
  });
});
