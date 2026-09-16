import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContractStatus, type Contract, type SignatureEnvelope } from "../../../../shared/contracts/types";
import type { DealDTO } from "../../../../shared/services/deal.service";
import { ContractTab } from "./ContractTab";

const mocks = vi.hoisted(() => ({
  list: vi.fn(), regenerate: vi.fn(), create: vi.fn(), send: vi.fn(), envelope: vi.fn(),
  notify: vi.fn(), success: vi.fn(), configCreate: vi.fn(),
}));
vi.mock("../../../../shared/context/DealContractMutationsContext", () => ({ useDealContractMutationsContext: () => ({ createContractFromDeal: mocks.create }) }));
vi.mock("../../../../shared/context/DealsContext", () => ({ useDealsContext: () => ({ inviteSigner: vi.fn() }) }));
vi.mock("../../../../shared/context/AuthUserContext", () => ({ useAuthUser: () => ({ user: null }) }));
vi.mock("../../../../shared/context/DealChecklistsContext", () => ({ useDealChecklistsContext: () => ({ dealChecklists: {} }) }));
vi.mock("../../../../shared/ws/useWsSubscription", () => ({ useWsSubscription: vi.fn() }));
vi.mock("../../../../shared/services/contract.service", () => ({ contractService: { listByDeal: mocks.list, regenerate: mocks.regenerate, sendForSignature: mocks.send } }));
vi.mock("../../../../shared/services/signature.service", () => ({ signatureService: { getByContract: mocks.envelope } }));
vi.mock("../../../../shared/services/deal.service", () => ({ dealService: {} }));
vi.mock("../../../../shared/services/lead.service", () => ({ leadService: {} }));
vi.mock("../../../../shared/services/property.service", () => ({ propertyService: {} }));
vi.mock("../../../../shared/services/broker.service", () => ({ brokerService: {} }));
vi.mock("../../../../shared/services/template.service", () => ({ templateService: { list: async () => [{ id: "template-1", name: "Modelo de venda", content: "template", variables: [] }] } }));
vi.mock("../../../../shared/services/saleBillingPlan.service", () => ({ saleBillingPlanService: { getDraft: async () => ({ total_amount_cents: 100000, mode: "CASH" }) } }));
vi.mock("../../../../shared/services/rentalChargeConfig.service", () => ({ rentalChargeConfigService: { create: mocks.configCreate } }));
vi.mock("../../../../shared/services/tenantFinancialSettings.service", () => ({ tenantFinancialSettingsService: {} }));
vi.mock("../../../../shared/services/errorToast", () => ({ notifyApiError: mocks.notify }));
vi.mock("../../../../shared/services/api", () => ({ unwrapApiData: (v: unknown) => v }));
vi.mock("../../../../shared/config/flags", () => ({ flags: { multiPartyUI: false } }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: vi.fn(), warning: vi.fn() } }));
vi.mock("@superdoc-dev/react", () => ({ SuperDocEditor: () => <div>Editor da nova minuta</div> }));
vi.mock("../../../../shared/components/BillingPlanWizard", () => ({ BillingPlanWizard: () => null }));
vi.mock("./ContractSignatureSection", () => ({ ContractSignatureSection: () => null }));
vi.mock("../../../../shared/utils/contractVariableData", () => ({ buildContractVariableData: () => ({ buyer: "Cliente Teste" }) }));
vi.mock("../../../../shared/components/signature/SignedDocumentsSection", () => ({ SignedDocumentsSection: () => null }));
vi.mock("../../../../shared/components/signature/SendForSignatureModal", () => ({
  SendForSignatureModal: ({ open, onSubmit }: { open: boolean; onSubmit: (a: object, b: object) => void }) => open ? <button onClick={() => onSubmit({}, {})}>Confirmar envio</button> : null,
}));
vi.mock("../../../../shared/components/contract-editor/PreviewVariableForm", () => ({
  PreviewVariableForm: ({ autoFilledData, onConfirm }: { autoFilledData: object; onConfirm: (v: object) => void }) => <button onClick={() => onConfirm(autoFilledData)}>Confirmar dados</button>,
}));
vi.mock("../../../../shared/utils/docx", () => ({
  extractDocxTemplateVariables: () => [], fillDocxTemplate: () => "bmV3LWRvY3g=",
  base64ToFile: () => new File(["new-docx"], "contrato.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }),
}));

const draft: Contract = {
  id: "contract-1", deal_id: "deal-1", status: ContractStatus.PENDING_SIGNATURE,
  content: "old-docx", signatories: [{ id: "buyer-1", name: "Cliente Teste", email: "cliente@example.com", role: "comprador" }],
  type: "venda", start_date: "2026-09-09T00:00:00Z", created_at: "2026-09-09T00:00:00Z",
  updated_at: "2026-09-09T01:00:00Z", tenant_id: "tenant-1", signature_locked_at: "2026-09-09T01:00:00Z",
};
const failed: SignatureEnvelope = {
  id: "env-1", contract_id: draft.id, tenant_id: "tenant-1", environment: "production", status: "ERROR", signers: [],
  last_error: "E-mail do usuário da API não configurado.", created_at: "2026-09-09T00:00:00Z", updated_at: "2026-09-09T00:00:00Z",
};
const deal = {
  id: "deal-1", type: "SALE", status: "CONTRACT", value: 1000, parties: [], proposals: [],
  signers: [{ id: "buyer-1", name: "Cliente Teste", email: "cliente@example.com", role: "comprador", status: "PENDING" }],
} as unknown as DealDTO;

function mount() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><ContractTab dealDetails={deal} onRefresh={vi.fn()} onGoToTab={vi.fn()} /></MemoryRouter>
  </QueryClientProvider>);
}

async function prepare(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Regerar contrato" }));
  await user.click(screen.getByRole("button", { name: "Pré-visualizar Contrato" }));
  await user.click(screen.getByRole("button", { name: "Confirmar dados" }));
}

describe("ContractTab regeneration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.list.mockResolvedValue([draft]);
    mocks.envelope.mockResolvedValue(failed);
    mocks.regenerate.mockResolvedValue({ ...draft, status: ContractStatus.DRAFT, signature_locked_at: undefined, updated_at: "2026-09-09T02:00:00Z" });
    mocks.send.mockResolvedValue({ ...draft, updated_at: "2026-09-09T03:00:00Z" });
  });

  it("revises the existing contract and requires an explicit new send", async () => {
    const user = userEvent.setup(); mount();
    await prepare(user);
    await user.click(screen.getByRole("button", { name: "Salvar nova minuta" }));
    await waitFor(() => expect(mocks.regenerate).toHaveBeenCalledWith(draft.id, {
      content: expect.stringContaining("bmV3LWRvY3g="), signatories: draft.signatories, expected_updated_at: draft.updated_at,
    }));
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.configCreate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: "Enviar para Assinatura" }));
    await user.click(screen.getByRole("button", { name: "Confirmar envio" }));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith(draft.id, {}));
  });

  it("cancel keeps the original document without writes", async () => {
    const user = userEvent.setup(); mount();
    await prepare(user);
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByText("Minuta Gerada")).toBeInTheDocument();
    expect(mocks.regenerate).not.toHaveBeenCalled();
  });

  it("keeps the editor and original contract when saving fails", async () => {
    mocks.regenerate.mockRejectedValueOnce(new Error("conflict"));
    const user = userEvent.setup(); mount(); await prepare(user);
    await user.click(screen.getByRole("button", { name: "Salvar nova minuta" }));
    await waitFor(() => expect(mocks.notify).toHaveBeenCalled());
    expect(screen.getByText("Editor da nova minuta")).toBeInTheDocument();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it.each(["external", "signed", "unknown"])("blocks regeneration for %s state", async (state) => {
    if (state === "external") mocks.envelope.mockResolvedValue({ ...failed, external_envelope_id: "cs-1" });
    if (state === "signed") mocks.list.mockResolvedValue([{ ...draft, status: ContractStatus.SIGNED }]);
    if (state === "unknown") mocks.envelope.mockRejectedValue(new Error("network"));
    mount(); await screen.findByText("Minuta Gerada");
    await waitFor(() => expect(mocks.envelope).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Regerar contrato" })).not.toBeInTheDocument();
  });
});
