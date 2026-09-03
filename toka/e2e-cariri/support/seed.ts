import { expect, type APIRequestContext } from '@playwright/test';
import { createTestUser, apiRequest, type TestUser } from '../../e2e/fixtures/api';

export { createTestUser, apiRequest, type TestUser };

export const API_URL = process.env.E2E_API_URL || 'http://localhost:8080/api/v1';

export async function expectOk(res: Awaited<ReturnType<typeof apiRequest>>, op: string) {
  if (!res.ok()) {
    throw new Error(`${op}: HTTP ${res.status()} ${await res.text()}`);
  }
}

export async function data<T>(res: Awaited<ReturnType<typeof apiRequest>>): Promise<T> {
  const body = (await res.json()) as { data?: T };
  return body.data as T;
}

/** Cria um corretor (broker) na carteira da imobiliária. */
export async function createBroker(
  request: APIRequestContext,
  token: string,
  broker: { id: string; name: string; role: string; email?: string },
) {
  const res = await apiRequest(request, 'POST', '/brokers', token, broker);
  await expectOk(res, 'create broker');
  return data<{ id: string }>(res);
}

/** Cria um lead (owner/buyer/tenant/guarantor). */
export async function createLead(
  request: APIRequestContext,
  token: string,
  lead: {
    name: string;
    email: string;
    phone: string;
    source: string;
    role?: string;
    status?: string;
    property_interest?: Record<string, unknown>;
    qualification?: Record<string, unknown>;
  },
) {
  const res = await apiRequest(request, 'POST', '/leads', token, lead);
  await expectOk(res, 'create lead');
  return data<{ id: string; role?: string }>(res);
}

/** Cria um imóvel no portfólio. */
export async function createProperty(
  request: APIRequestContext,
  token: string,
  property: Record<string, unknown>,
) {
  const res = await apiRequest(request, 'POST', '/properties', token, property);
  await expectOk(res, 'create property');
  return data<{ id: string }>(res);
}

/** Cria um negócio (deal) — venda ou locação. */
export async function createDeal(
  request: APIRequestContext,
  token: string,
  deal: Record<string, unknown>,
) {
  const res = await apiRequest(request, 'POST', '/deals', token, deal);
  await expectOk(res, 'create deal');
  return data<{ id: string }>(res);
}

/** Adiciona uma proposta a um negócio. */
export async function addProposal(
  request: APIRequestContext,
  token: string,
  dealId: string,
  proposal: { value: number; payment_method: string; installments?: number; down_payment?: number; notes?: string },
) {
  const res = await apiRequest(request, 'POST', `/deals/${dealId}/proposals`, token, proposal);
  await expectOk(res, 'add proposal');
  return data<{ id: string }>(res);
}

/** Define as participações de comissão (split) de um negócio. */
export async function setBrokerParticipations(
  request: APIRequestContext,
  token: string,
  dealId: string,
  participations: Array<{ broker_id: string; role: string; percentage: number; commission?: number }>,
) {
  const res = await apiRequest(request, 'PUT', `/deals/${dealId}/broker-participations`, token, { participations });
  await expectOk(res, 'set broker participations');
  return data<{ id: string }>(res);
}

/** Adiciona uma parte (partido) a um negócio. */
export async function addParty(
  request: APIRequestContext,
  token: string,
  dealId: string,
  party: Record<string, unknown>,
) {
  const res = await apiRequest(request, 'POST', `/deals/${dealId}/parties`, token, party);
  await expectOk(res, 'add party');
  return data<{ id: string }>(res);
}

/** Cria um contrato (locação ou venda). */
export async function createContract(
  request: APIRequestContext,
  token: string,
  contract: Record<string, unknown>,
) {
  const res = await apiRequest(request, 'POST', '/contracts', token, contract);
  await expectOk(res, 'create contract');
  return data<{ id: string }>(res);
}

/** Assina um contrato como um signatário. */
export async function signContract(
  request: APIRequestContext,
  token: string,
  contractId: string,
  signatory: { signatory_id: string; signature: string },
) {
  const res = await apiRequest(request, 'POST', `/contracts/${contractId}/sign`, token, signatory);
  await expectOk(res, 'sign contract');
  return data<{ id: string }>(res);
}

/** Cria a configuração de cobrança recorrente de locação. */
export async function createRentalChargeConfig(
  request: APIRequestContext,
  token: string,
  cfg: Record<string, unknown>,
) {
  const res = await apiRequest(request, 'POST', '/rental-charge-configs', token, cfg);
  await expectOk(res, 'create rental charge config');
  return data<{ config: { id: string } }>(res);
}

/** Define itens agregados (condomínio, iptu, admin_fee, seguro_fiança) de um config. */
export async function setBundledItems(
  request: APIRequestContext,
  token: string,
  configId: string,
  items: Array<{ key: string; description: string; amount_cents: number; enabled: boolean }>,
) {
  const res = await apiRequest(request, 'POST', `/rental-charge-configs/${configId}/bundled-items`, token, { items });
  await expectOk(res, 'set bundled items');
  return data<{ id: string }>(res);
}

/** Gera as cobranças recorrentes de um config de locação. */
export async function generateCharges(
  request: APIRequestContext,
  token: string,
  configId: string,
) {
  const res = await apiRequest(request, 'POST', `/rental-charge-configs/${configId}/generate-charges`, token, {});
  await expectOk(res, 'generate charges');
  return data<{ charges_created: number }>(res);
}

/** Cria uma cobrança manual (SALE, CONDOMINIO, IPTU, UTILITY, MAINTENANCE, OTHER). */
export async function createCharge(request: APIRequestContext, token: string, charge: Record<string, unknown>) {
  const res = await apiRequest(request, 'POST', '/charges', token, charge);
  await expectOk(res, 'create charge');
  return data<{ id: string }>(res);
}

/** Registra um pagamento para uma cobrança (requer Idempotency-Key). */
export async function payCharge(
  request: APIRequestContext,
  token: string,
  chargeId: string,
  payment: { payment_method: string; paid_amount: number },
  idempotencyKey: string,
) {
  const res = await request.post(`${API_URL}/charges/${chargeId}/pay`, {
    headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': idempotencyKey },
    data: payment,
  });
  await expectOk(res, 'pay charge');
  return data<{ id: string }>(res);
}

/** Cria uma comissão. */
export async function createCommission(request: APIRequestContext, token: string, commission: Record<string, unknown>) {
  const res = await apiRequest(request, 'POST', '/commissions', token, commission);
  await expectOk(res, 'create commission');
  return data<{ id: string }>(res);
}

/** Cria uma parceria (imobiliária parceira). */
export async function createPartnership(request: APIRequestContext, token: string, partnership: Record<string, unknown>) {
  const res = await apiRequest(request, 'POST', '/partnerships', token, partnership);
  await expectOk(res, 'create partnership');
  return data<{ id: string }>(res);
}
