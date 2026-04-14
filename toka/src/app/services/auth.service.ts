import api, { setAccessToken } from './api';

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
 const response = await api.post<any>('/auth/login', { email, password });
 return extractData<LoginResponse>(response);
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
 const response = await api.post<any>('/auth/register', data);
 return extractData<RegisterResponse>(response);
};

export const logout = async (): Promise<void> => {
 try {
 await api.post('/auth/logout');
 } catch {
 // Best-effort: server may be unreachable
 }
 setAccessToken(null);
 localStorage.removeItem('current_company_id');
};

export const forgotPassword = async (email: string): Promise<void> => {
  await api.post('/auth/forgot-password', { email });
};

export const resetPassword = async (token: string, password: string): Promise<void> => {
  await api.post('/auth/reset-password', { token, new_password: password });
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
  const response = await api.post(`/auth/invitations/${token}/accept`, data || {});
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
  const accounts = await tryGet<AccountResponse[] | any>(['/auth/companies', '/users/me/companies']);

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
 return tryPost<LoginResponse>(['/auth/switch-context', '/auth/switch-company'], { company_id: companyId });
};

// Refresh token is sent automatically via HTTP-only cookie — no body needed.
export const refreshTokenRequest = async (): Promise<LoginResponse> => {
  const response = await api.post<any>('/auth/refresh', {});
  return extractData<LoginResponse>(response);
};

export const requestOtp = async (contact: string, method: 'email' | 'whatsapp' = 'email'): Promise<void> => {
  await api.post('/auth/otp/request', { contact, method });
};

export const verifyOtp = async (contact: string, code: string): Promise<LoginResponse> => {
  const response = await api.post<any>('/auth/otp/verify', { contact, code });
  return extractData<LoginResponse>(response);
};
