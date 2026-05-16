import api, { setAccessToken } from './api';
import { supabase } from '../../lib/supabase';
import { clearAgentsCache } from '../lib/agentsCache';

export interface Company {
 id: string;
 name: string;
 legal_name?: string;
 tax_id: string;
 email: string;
 phone?: string;
 address?: {
 street: string;
 number: string;
 complement?: string;
 district: string;
 city: string;
 state: string;
 zip_code: string;
 };
 type: string;
 is_active: boolean;
 profile?: string; // Profile/Permission of the user in this company
 members?: Array<{ account_id: string, profile: string }>;
}

// Internal interface to match backend Account structure
interface AccountResponse {
 id: string;
 type: string;
 company?: {
 id: string;
 name: string;
 legal_name?: string;
 tax_id: string;
 email: string;
 phone?: string;
 address?: {
 street: string;
 number: string;
 complement?: string;
 district: string;
 city: string;
 state: string;
 zip_code: string;
 };
 type: string;
 is_active: boolean;
 owner_id?: string;
 members?: Array<{ account_id: string, profile: string }>;
 };
}

export interface User {
 id: string;
 email: string;
 firstname: string;
 lastname: string;
 fullname?: string;
 role: string; // base role (e.g., "user")
 functional_role?: string; // business role: admin, corretor, staff, cliente, etc.
 account_type?: string; // account type: individual or company
 permission?: string; // company access profile
 avatar_url?: string;
 companies?: Company[];
 current_company_id?: string;
}

export interface LoginResponse {
 access_token: string;
 refresh_token?: string; // Only present for legacy clients
}

export interface RegisterResponse {
 access_token: string;
 refresh_token?: string;
}

// Helper to extract data from API response which is wrapped in { data: ... }
const extractData = <T>(response: any): T => {
 return response.data?.data || response.data;
};

const shouldFallbackEndpoint = (error: any) => {
 const status = error?.response?.status;
 return status === 404 || status === 405;
};

const tryGet = async <T>(paths: string[]): Promise<T> => {
  let lastError: unknown;
  for (const path of paths) {
    try {
      const response = await api.get<any>(path);
      return extractData<T>(response);
    } catch (error: any) {
      lastError = error;
      const status = error?.response?.status;
      // If it's a 429, we should immediately fail and not try fallback endpoints
      // to avoid making the rate limiting even worse
      if (status === 429) {
        throw error;
      }
      if (!shouldFallbackEndpoint(error)) throw error;
    }
  }
  throw lastError;
};

const tryPost = async <T>(paths: string[], body: unknown): Promise<T> => {
 let lastError: unknown;
 for (const path of paths) {
 try {
 const response = await api.post<any>(path, body);
 return extractData<T>(response);
 } catch (error: any) {
 lastError = error;
 if (!shouldFallbackEndpoint(error)) throw error;
 }
 }
 throw lastError;
};

export const login = async (email: string, password: string): Promise<LoginResponse> => {
  const response = await api.post<any>('/auth/login', { email, password }, {
    headers: { 'X-Auth-Version': 'legacy' },
  });
  const data = extractData<LoginResponse>(response);
  setAccessToken(data.access_token);
  return data;
};

export interface RegisterRequest {
 email: string;
 password: string;
 confirm_password: string;
 type: 'individual' | 'company';
 firstname?: string;
 lastname?: string;
 company_name?: string;
 tax_id?: string;
 phone?: string;
 bio?: string;
 role?: string;
}

export const register = async (data: RegisterRequest): Promise<RegisterResponse> => {
  const response = await api.post<any>('/auth/register', data, {
    headers: { 'X-Auth-Version': 'legacy' },
  });
  const tokens = extractData<RegisterResponse>(response);
  setAccessToken(tokens.access_token);
  return tokens;
};

export const checkEmailAvailability = async (email: string): Promise<boolean> => {
  const response = await api.get<any>('/auth/check-email', { params: { email } });
  const data = extractData<{ available: boolean }>(response);
  return data.available;
};

export const checkPhoneAvailability = async (phone: string): Promise<boolean> => {
  const response = await api.get<any>('/auth/check-phone', { params: { phone } });
  const data = extractData<{ available: boolean }>(response);
  return data.available;
};

export const logout = async (): Promise<void> => {
  try {
    await api.post('/auth/logout-all', {});
  } catch {}
  setAccessToken(null);
  localStorage.removeItem('current_company_id');
  // Limpa caches de sessão (corretores etc.) para não vazar entre logins diferentes
  // ou entre tenants em ambientes compartilhados.
  clearAgentsCache();
};

export const forgotPassword = async (email: string): Promise<void> => {
  await api.post('/auth/forgot-password', { email });
};

export const resetPassword = async (token: string, password: string): Promise<void> => {
  await api.post('/auth/reset-password', { token, new_password: password, confirm_password: password });
};

export const resetPasswordWithRecoverySession = async (accessToken: string, refreshToken: string, password: string): Promise<void> => {
  const { error: sessionError } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
  if (sessionError) throw sessionError;
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
  await supabase.auth.signOut();
};

export const getRecoverySessionFromUrl = async (): Promise<{ accessToken: string; refreshToken: string } | null> => {
  const authAny = supabase.auth as any;
  if (typeof authAny.getSessionFromUrl === 'function') {
    const { data, error } = await authAny.getSessionFromUrl({ storeSession: false });
    if (error) throw error;
    const sess = data?.session;
    if (sess?.access_token && sess?.refresh_token) {
      return { accessToken: sess.access_token, refreshToken: sess.refresh_token };
    }
  }

  const hash = window.location.hash || '';
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const accessToken = params.get('access_token') || '';
  const refreshToken = params.get('refresh_token') || '';
  const type = params.get('type') || '';
  if (type === 'recovery' && accessToken && refreshToken) {
    return { accessToken, refreshToken };
  }
  return null;
};

export const verifyResetToken = async (token: string): Promise<boolean> => {
  try {
    await api.get(`/auth/reset-password/verify?token=${token}`);
    return true;
  } catch (error) {
    return false;
  }
};

export const getInvitation = async (token: string): Promise<any> => {
  const response = await api.get(`/auth/invitations/${token}`);
  return extractData(response);
};

export const acceptPublicInvitation = async (token: string, data?: Partial<RegisterRequest>): Promise<LoginResponse> => {
  const response = await api.post(`/auth/invitations/${token}/accept`, data || {}, {
    headers: { 'X-Auth-Version': 'legacy' },
  });
  return extractData<LoginResponse>(response);
};

export const getCurrentUser = async (): Promise<User> => {
 const response = await api.get<any>('/auth/me');
 return extractData<User>(response);
};

export const getUserCompanies = async (currentUserParam?: User): Promise<Company[]> => {
  // Se o usuário for passado por parâmetro, usamos ele; caso contrário, fazemos a requisição.
  // Isso evita fazer o request `/auth/me` duas vezes em paralelo, mitigando o erro 429 (Too Many Requests).
  const currentUser = currentUserParam || await api.get<any>('/auth/me').then(res => extractData<User>(res));
  const accounts = await tryGet<AccountResponse[] | any>(['/auth/companies']);

  if (!Array.isArray(accounts)) return [];

 return accounts
 .filter(acc => acc.type === 'company' && acc.company)
 .map(acc => {
 const member = acc.company?.members?.find((m: any) => m.account_id === currentUser?.id);
 return {
 id: acc.id,
 name: acc.company!.name,
 legal_name: acc.company!.legal_name,
 tax_id: acc.company!.tax_id,
 email: acc.company!.email,
 phone: acc.company!.phone,
 address: acc.company!.address,
 type: acc.type,
 is_active: acc.company!.is_active,
      profile: member?.profile || (acc.company!.owner_id === currentUser?.id ? 'owner' : 'member'),
      members: acc.company!.members,
    };
  });
};

export interface CreateCompanyRequest {
 name: string;
 legal_name: string;
 tax_id: string;
 email: string;
 phone: string;
 address: {
 street: string;
 number: string;
 complement?: string;
 district: string;
 city: string;
 state: string;
 zip_code: string;
 };
 type: string;
}

export const createCompany = async (data: CreateCompanyRequest): Promise<Company> => {
 const response = await api.post<any>('/companies', data);
 const acc = extractData<AccountResponse>(response);

 if (acc.type === 'company' && acc.company) {
 return {
 id: acc.id,
 name: acc.company.name,
 legal_name: acc.company.legal_name,
 tax_id: acc.company.tax_id,
 email: acc.company.email,
 phone: acc.company.phone,
 address: acc.company.address,
 type: acc.type,
      is_active: acc.company.is_active,
      profile: 'owner',
      members: acc.company.members,
    };
  }
 throw new Error("Invalid company response");
};

export const getCompany = async (id: string): Promise<Company> => {
 const [response, currentUser] = await Promise.all([
 api.get<any>(`/companies/${id}`),
 getCurrentUser(),
 ]);
 const acc = extractData<AccountResponse>(response);

 if (acc.type === 'company' && acc.company) {
 const member = acc.company.members?.find((m: any) => m.account_id === currentUser.id);
 return {
 id: acc.id,
 name: acc.company.name,
 legal_name: acc.company.legal_name,
 tax_id: acc.company.tax_id,
 email: acc.company.email,
 phone: acc.company.phone,
 address: acc.company.address,
 type: acc.type,
 is_active: acc.company.is_active,
    profile: member?.profile || (acc.company.owner_id === currentUser.id ? 'owner' : 'member'),
    members: acc.company.members,
  };
}
 throw new Error("Invalid company response");
};

export const switchContext = async (companyId: string): Promise<LoginResponse> => {
  const body = { company_id: companyId };
  const paths = ['/auth/switch-context', '/auth/switch-company'];
  let lastError: any;

  for (const path of paths) {
    try {
      const response = await api.post<any>(path, body, {
        headers: { 'X-Auth-Version': 'legacy' },
      });
      const tokens = extractData<LoginResponse>(response);
      setAccessToken(tokens.access_token);
      return tokens;
    } catch (error: any) {
      lastError = error;
      if (!shouldFallbackEndpoint(error)) throw error;
    }
  }
  throw lastError;
};

// Refresh token is sent automatically via HTTP-only cookie — no body needed.
export const refreshTokenRequest = async (): Promise<LoginResponse> => {
  const response = await api.post<any>('/auth/refresh', {});
  const data = extractData<LoginResponse>(response);
  setAccessToken(data.access_token);
  return data;
};

export const requestOtp = async (contact: string, method: 'email' | 'whatsapp' = 'email'): Promise<void> => {
  await api.post('/auth/otp/request', { contact, method });
};

export const verifyOtp = async (contact: string, code: string): Promise<LoginResponse> => {
  const response = await api.post<any>('/auth/otp/verify', { contact, code });
  return extractData<LoginResponse>(response);
};
