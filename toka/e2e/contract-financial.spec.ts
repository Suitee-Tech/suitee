import { test, expect } from '@playwright/test';
import { createTestUser, apiRequest, type TestUser } from './fixtures/api';

test.describe.serial('Contract Signing -> Financial Event Flow', () => {
  let user: TestUser;
  let dealId: string;
  let contractId: string;

  test.beforeAll(async ({ request }) => {
    user = await createTestUser(request);

    // Create a property
    const propRes = await apiRequest(request, 'POST', '/properties', user.token, {
      title: 'Contract E2E Property',
      property_type: 'house',
      listing_type: 'rent',
      status: 'available',
      publication_status: 'draft',
      condition: 'new',
      address: {
        street: 'Rua Contrato',
        number: '456',
        neighborhood: 'Centro',
        city: 'São Paulo',
        state: 'SP',
        zip_code: '01002-000',
      },
      pricing: {
        rent_price: { current_amount: 3000 },
      },
    });
    const propBody = await propRes.json();
    const propertyId = propBody.data?.id;

    // Create a lead (customer)
    const leadRes = await apiRequest(request, 'POST', '/leads', user.token, {
      name: 'Contract Lead E2E',
      email: `lead-contract-${Date.now()}@test.com`,
      phone: '11999999999',
      source: 'website',
      status: 'new',
      interest_type: 'rent',
    });
    const leadBody = await leadRes.json();
    const leadId = leadBody.data?.id;

    // Create a deal
    const dealRes = await apiRequest(request, 'POST', '/deals', user.token, {
      type: 'rent',
      property_id: propertyId,
      customer_id: leadId,
      lead_id: leadId,
      owner_id: user.accountId,
      broker_id: user.accountId,
      value: 3000,
    });
    const dealBody = await dealRes.json();
    dealId = dealBody.data?.id;
  });

  test('should create a contract for the deal', async ({ request }) => {
    const res = await apiRequest(request, 'POST', '/contracts', user.token, {
      deal_id: dealId,
      type: 'locacao',
      content: 'Cláusula 1: Lorem ipsum dolor sit amet...',
      start_date: new Date().toISOString(),
      end_date: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
      value: 3000,
      signatories: [
        {
          id: user.accountId,
          name: 'E2E Test User',
          email: user.email,
          role: 'locador',
        },
      ],
    });

    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    contractId = body.data?.id;
    expect(contractId).toBeDefined();
  });

  test('should sign the contract', async ({ request }) => {
    const res = await apiRequest(request, 'POST', `/contracts/${contractId}/sign`, user.token, {
      signatory_id: user.accountId,
      signature: 'E2E Test Signature',
    });

    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.data?.status).toBe('SIGNED');
  });

  test('should auto-provision the owner transfer (repasse) after signing', async ({ request }) => {
    // Wait for event propagation (RabbitMQ async):
    // toca-deal publishes deal.contract.signed -> toca-financial pipeline runs.
    await new Promise((resolve) => setTimeout(resolve, 3000));

    // For a RENT contract the pipeline provisions a first-month OwnerTransfer
    // (repasse) PENDING for manual baixa. Its presence is the canonical proof
    // that toca-financial actually consumed deal.contract.signed. (Charges are
    // NOT auto-generated in manual mode — only the rental_charge_config is — so
    // asserting a charge count here would be wrong.)
    const res = await apiRequest(
      request,
      'GET',
      `/transfers?contract_id=${contractId}`,
      user.token
    );
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    const transfers = (body.data || []).filter(
      (t: { contract_id?: string }) => t.contract_id === contractId
    );
    expect(transfers.length).toBeGreaterThan(0);
  });

  test('should provision the rental aggregate for the signed contract', async ({ request }) => {
    // The rental aggregate backs "Ver locação" navigation and is created by the
    // same contract.signed pipeline. Endpoint must resolve for the contract.
    const res = await apiRequest(
      request,
      'GET',
      `/rentals?contract_id=${contractId}`,
      user.token
    );
    expect(res.ok()).toBeTruthy();
  });
});
