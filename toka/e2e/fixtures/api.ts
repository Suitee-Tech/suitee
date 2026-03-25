import { APIRequestContext } from '@playwright/test';

const API_URL = process.env.E2E_API_URL || 'http://localhost:8080/api/v1';

export interface TestUser {
  email: string;
  password: string;
  token: string;
  companyId: string;
}

export async function createTestUser(request: APIRequestContext): Promise<TestUser> {
  const email = `e2e-${Date.now()}@test.com`;
  const password = 'Test@123456';

  // Register
  const registerRes = await request.post(`${API_URL}/auth/register`, {
    data: {
      firstname: 'E2E',
      lastname: 'Test User',
      email,
      password,
      confirm_password: password,
      type: 'individual'
    },
  });

  if (!registerRes.ok()) {
    throw new Error(`Registration failed: ${await registerRes.text()}`);
  }

  // Login
  const loginRes = await request.post(`${API_URL}/auth/login`, {
    data: { email, password },
  });

  if (!loginRes.ok()) {
    throw new Error(`Login failed: ${await loginRes.text()}`);
  }

  const loginData = await loginRes.json();
  const token = loginData.data?.access_token || loginData.access_token;

  // Create company
  const companyRes = await request.post(`${API_URL}/companies`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      name: `E2E Test Company ${Date.now()}`,
      tax_id: `${Date.now()}`.slice(-14).padStart(14, '0'),
      email: `company-${Date.now()}@test.com`,
      type: 'company',
    },
  });

  let companyId = '';
  if (companyRes.ok()) {
    const companyData = await companyRes.json();
    companyId = companyData.data?.id || '';
  }

  return { email, password, token, companyId };
}

export async function loginUser(
  request: APIRequestContext,
  email: string,
  password: string
): Promise<string> {
  const res = await request.post(`${API_URL}/auth/login`, {
    data: { email, password },
  });

  if (!res.ok()) {
    throw new Error(`Login failed: ${await res.text()}`);
  }

  const data = await res.json();
  return data.data?.access_token || data.access_token;
}

export async function apiRequest(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  token: string,
  data?: Record<string, unknown>
) {
  const options = {
    headers: { Authorization: `Bearer ${token}` },
    ...(data ? { data } : {}),
  };

  const res = await request[method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete'](
    `${API_URL}${path}`,
    options
  );

  return res;
}
