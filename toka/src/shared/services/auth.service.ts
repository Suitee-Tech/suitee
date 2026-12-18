import api, { refreshAdminAccessToken, setAccessToken } from './api';
import type { AxiosInstance } from 'axios';
import type { RetryableAxiosRequestConfig } from './httpClient';
import { clearAgentsCache } from '../lib/agentsCache';

export interface Company {
 id: string;
 name: string;
 legal_name?: string;
 tax_id: string;
 responsible_cpf?: string;
 municipality_code?: string;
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
 profile?: string;
 members?: Array<{ account_id: string, profile: string }>;
}

interface AccountResponse {
 id: string;
 type: string;
 company?: {
 id: string;
 name: string;
 legal_name?: string;
 tax_id: string;
 responsible_cpf?: string;
 municipality_code?: string;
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

const mapAccountToCompany = (acc: AccountResponse, profile: string): Company => {
 const c = acc.company!;
 return {
  id: acc.id,
  name: c.name,
  legal_name: c.legal_name,
  tax_id: c.tax_id,
  responsible_cpf: c.responsible_cpf,
  municipality_code: c.municipality_code,
  email: c.email,
  phone: c.phone,
  address: c.address,
  type: acc.type,
  is_active: c.is_active,
  profile,
  members: c.members,
 };
};

export interface User {
 id: string;
 email: string;
 firstname: string;
 lastname: string;
 fullname?: string;
 role: string;
 functional_role?: string;
 account_type?: string;
 permission?: string;
 avatar_url?: string;
 companies?: Company[];
 current_company_id?: string;
}

export type TwoFactorMethod = 'totp' | 'email' | 'recovery';

export interface LoginResponse {
 access_token?: string;
 refresh_token?: string;
 status?: 'authenticated' | 'mfa_required' | 'mfa_setup_required' | 'verification_required';
 mfa_required?: boolean;
 mfa_setup_required?: boolean;
 challenge_token?: string;
 setup_token?: string;
 preferred_method?: 'totp' | 'email';
 available_methods?: TwoFactorMethod[];
 masked_email?: string;
 reason?: string;
 company_id?: string;
 expires_in?: number;
}

export interface MFAStatus {
 enabled: boolean;
 method?: 'totp' | 'email' | '';
 has_totp: boolean;
 has_password?: boolean;
 email_verified: boolean;
 recovery_codes_remaining: number;
 enforced_by_company: boolean;
 enforcing_company_names?: string[];
}

export interface TOTPSetupInit {
 secret: string;
 otpauth_uri: string;
 issuer: string;
 account_name: string;
}

export interface Setup2FAConfirmResponse {
 enabled: boolean;
 method: 'totp' | 'email';
 recovery_codes?: string[];
 access_token?: string;
 is_portal?: boolean;
}

export interface RegisterResponse {
 access_token?: string;
 refresh_token?: string;
 requires_verification?: boolean;
 email?: string;
}

export interface VerifyEmailResponse extends Partial<LoginResponse> {
 verified?: boolean;
 email?: string;
}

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
  if (data?.access_token) {
    setAccessToken(data.access_token);
  }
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
 verification_code?: string;
 mfa_code?: string;
}

export const register = async (data: RegisterRequest): Promise<RegisterResponse> => {
  const response = await api.post<any>('/auth/register', data, {
    headers: { 'X-Auth-Version': 'legacy' },
  });
  const result = extractData<RegisterResponse>(response);
  if (result?.access_token) {
    setAccessToken(result.access_token);
  }
  return result;
};

export const verifyEmailCode = async (
  email: string,
  code: string,
  password?: string,
): Promise<VerifyEmailResponse> => {
  const response = await api.post<any>(
    '/auth/email/verify',
    {
      email,
      code,
      ...(password ? { password } : {}),
    },
    { headers: { 'X-Auth-Version': 'legacy' } },
  );
  const result = extractData<VerifyEmailResponse>(response);
  if (result?.access_token) {
    setAccessToken(result.access_token);
  }
  return result;
};

export const resendEmailVerification = async (email: string): Promise<void> => {
  await api.post('/auth/email/verify/resend', { email });
};

export const logout = async (): Promise<void> => {
  try {
    await api.post('/auth/logout-all', {});
  } catch {}
  setAccessToken(null);
  localStorage.removeItem('current_company_id');
  clearAgentsCache();
};

export const forgotPassword = async (email: string): Promise<void> => {
  await api.post('/auth/forgot-password', { email });
};

/**
 * Aplica a nova senha a partir da sessão de recuperação do link.
 *
 * A troca acontece no NOSSO backend (`POST /auth/reset-password`), que valida o
 * par access/refresh no provedor e usa a API admin para gravar a senha. O
 * navegador deixou de falar com o Supabase aqui — era o único uso do
 * supabase-js que sobrava, e portanto o único motivo para a URL e a anon key do
 * Supabase existirem em /env.js (um valor com cara de segredo visível para
 * qualquer usuário). Ver docs/deployment/hostinger.md § env.js.
 */
export const resetPasswordWithRecoverySession = async (
  accessToken: string,
  refreshToken: string,
  password: string,
  tokenHash?: string,
  expiresAt?: number,
  signature?: string,
): Promise<void> => {
  await api.post('/auth/reset-password', tokenHash
    ? { token_hash: tokenHash, exp: expiresAt, sig: signature, new_password: password }
    : { access_token: accessToken, refresh_token: refreshToken, new_password: password });
};

/**
 * O fragmento do link de recuperação (#access_token=...&type=recovery) é apagado
 * da URL pelo próprio cliente Supabase assim que o módulo carrega
 * (`detectSessionInUrl`). Lendo `window.location.hash` depois disso, a tela de
 * redefinição encontrava vazio e concluía "link inválido ou expirado" — mesmo
 * com o link correto, com a sessão já disponível.
 *
 * Por isso o fragmento é capturado UMA vez na carga do módulo, antes do cliente
 * processá-lo, e usado como fonte confiável.
 */
const recoveryHashSnapshot: string = (() => {
  if (typeof window === 'undefined') return '';
  const hash = window.location.hash || '';
  return hash.includes('type=recovery') &&
    (hash.includes('access_token') || hash.includes('token_hash'))
    ? hash
    : '';
})();

export type RecoverySession = {
  accessToken: string;
  refreshToken: string;
  /** Link próprio: o backend troca o hash por uma sessão no GoTrue. */
  tokenHash?: string;
  /** Validade assinada pelo backend (epoch seconds). */
  expiresAt?: number;
  signature?: string;
};

export const getRecoverySessionFromUrl = async (): Promise<RecoverySession | null> => {
  // Leitura pura do fragmento: o cliente Supabase saiu do navegador, então
  // ninguém mais limpa o hash antes desta leitura (era o motivo do fallback).
  // Preferência pelo instantâneo: o hash ao vivo já pode ter sido limpo.
  const hash = recoveryHashSnapshot || window.location.hash || '';
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const accessToken = params.get('access_token') || '';
  const refreshToken = params.get('refresh_token') || '';
  const tokenHash = params.get('token_hash') || '';
  const expiresAt = Number(params.get('exp') || 0);
  const signature = params.get('sig') || '';
  const type = params.get('type') || '';
  if (type === 'recovery' && tokenHash) {
    // Sem exp/sig o link foi adulterado ou é de um formato antigo: não
    // entregamos o formulário. O backend também rejeita.
    if (!expiresAt || !signature || expiresAt <= Math.floor(Date.now() / 1000)) return null;
    return { accessToken: '', refreshToken: '', tokenHash, expiresAt, signature };
  }
  if (type === 'recovery' && accessToken && refreshToken) {
    return { accessToken, refreshToken };
  }
  return null;
};

export const getInvitation = async (token: string): Promise<any> => {
  const response = await api.get(`/auth/invitations/${token}`);
  return extractData(response);
};

export const sendInvitationVerificationCode = async (token: string): Promise<void> => {
  await api.post(`/auth/invitations/${token}/send-code`, {});
};

export const acceptPublicInvitation = async (token: string, data?: Partial<RegisterRequest>): Promise<LoginResponse> => {
  const response = await api.post(`/auth/invitations/${token}/accept`, data || {}, {
    headers: { 'X-Auth-Version': 'legacy' },
  });
  const res = extractData<LoginResponse>(response);
  if (res?.access_token) {
    setAccessToken(res.access_token);
  }
  return res;
};

// ─── 2FA & Security Codes (shared across Panel via `api` and Portal via `portalApi`) ─

export const verifyLogin2FA = async (
  challengeToken: string,
  method: TwoFactorMethod,
  code: string,
  client: AxiosInstance = api,
): Promise<LoginResponse> => {
  const response = await client.post<any>(
    '/auth/2fa/verify',
    { challenge_token: challengeToken, method, code },
    { headers: { 'X-Auth-Version': 'legacy' } },
  );
  const data = extractData<LoginResponse>(response);
  if (client === api && data?.access_token) {
    setAccessToken(data.access_token);
  }
  return data;
};

export const send2FAChallengeEmailCode = async (
  token: string,
  isSetup = false,
  client: AxiosInstance = api,
): Promise<void> => {
  await client.post('/auth/2fa/email-code', isSetup ? { setup_token: token } : { challenge_token: token });
};

export const initSetupTOTPWithToken = async (setupToken: string, client: AxiosInstance = api): Promise<TOTPSetupInit> => {
  const response = await client.post<any>('/auth/2fa/setup/totp/init', { setup_token: setupToken });
  return extractData<TOTPSetupInit>(response);
};

export const confirmSetupTOTPWithToken = async (
  setupToken: string,
  code: string,
  deviceName?: string,
  client: AxiosInstance = api,
): Promise<Setup2FAConfirmResponse> => {
  const response = await client.post<any>('/auth/2fa/setup/totp/confirm', {
    setup_token: setupToken,
    code,
    device_name: deviceName,
  });
  const data = extractData<Setup2FAConfirmResponse>(response);
  if (client === api && data?.access_token) {
    setAccessToken(data.access_token);
  }
  return data;
};

export const requestSetupEmailWithToken = async (setupToken: string, client: AxiosInstance = api): Promise<void> => {
  await client.post('/auth/2fa/setup/email/request', { setup_token: setupToken });
};

export const confirmSetupEmailWithToken = async (
  setupToken: string,
  code: string,
  client: AxiosInstance = api,
): Promise<Setup2FAConfirmResponse> => {
  const response = await client.post<any>('/auth/2fa/setup/email/confirm', {
    setup_token: setupToken,
    code,
  });
  const data = extractData<Setup2FAConfirmResponse>(response);
  if (client === api && data?.access_token) {
    setAccessToken(data.access_token);
  }
  return data;
};

export const getMFAStatus = async (client: AxiosInstance = api): Promise<MFAStatus> => {
  const response = await client.get<any>('/auth/2fa/status');
  return extractData<MFAStatus>(response);
};

export const initAuthenticatedTOTPSetup = async (client: AxiosInstance = api): Promise<TOTPSetupInit> => {
  const response = await client.post<any>('/auth/2fa/totp/init', {});
  return extractData<TOTPSetupInit>(response);
};

export const confirmAuthenticatedTOTPSetup = async (
  code: string,
  deviceName?: string,
  client: AxiosInstance = api,
): Promise<Setup2FAConfirmResponse> => {
  const response = await client.post<any>('/auth/2fa/totp/confirm', { code, device_name: deviceName });
  return extractData<Setup2FAConfirmResponse>(response);
};

export const requestAuthenticatedEmail2FA = async (client: AxiosInstance = api): Promise<void> => {
  await client.post('/auth/2fa/email/request', {});
};

export const confirmAuthenticatedEmail2FA = async (
  code: string,
  client: AxiosInstance = api,
): Promise<Setup2FAConfirmResponse> => {
  const response = await client.post<any>('/auth/2fa/email/confirm', { code });
  return extractData<Setup2FAConfirmResponse>(response);
};

export const requestStepUpSecurityCode = async (client: AxiosInstance = api): Promise<void> => {
  await client.post('/auth/security-code/request', {});
};

export const regenerateRecoveryCodes = async (
  payload: { current_password?: string; security_code?: string },
  client: AxiosInstance = api,
): Promise<{ recovery_codes: string[] }> => {
  const response = await client.post<any>('/auth/2fa/recovery-codes/regenerate', payload);
  return extractData<{ recovery_codes: string[] }>(response);
};

export const disable2FA = async (
  payload: { current_password?: string; security_code?: string },
  client: AxiosInstance = api,
): Promise<void> => {
  await client.post('/auth/2fa/disable', payload);
};

export const getCurrentUser = async (): Promise<User> => {
 const response = await api.get<any>('/auth/me');
 return extractData<User>(response);
};

export const getUserCompanies = async (currentUserParam?: User): Promise<Company[]> => {
  const currentUser = currentUserParam || await api.get<any>('/auth/me').then(res => extractData<User>(res));
  const accounts = await tryGet<AccountResponse[] | any>(['/auth/companies']);

  if (!Array.isArray(accounts)) return [];

 return accounts
 .filter(acc => acc.type === 'company' && acc.company)
 .map(acc => {
 const member = acc.company?.members?.find((m: any) => m.account_id === currentUser?.id);
 const profile = member?.profile || (acc.company!.owner_id === currentUser?.id ? 'owner' : 'member');
 return mapAccountToCompany(acc, profile);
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
 const requestConfig: RetryableAxiosRequestConfig = {
 _ignoreDiagnosticStatuses: [409],
 };
 const response = await api.post<any>('/companies', data, requestConfig);
 const acc = extractData<AccountResponse>(response);

 if (acc.type === 'company' && acc.company) {
 return mapAccountToCompany(acc, 'owner');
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
 const profile = member?.profile || (acc.company.owner_id === currentUser.id ? 'owner' : 'member');
 return mapAccountToCompany(acc, profile);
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
      if (tokens?.access_token) {
        setAccessToken(tokens.access_token);
      }
      return tokens;
    } catch (error: any) {
      lastError = error;
      if (!shouldFallbackEndpoint(error)) throw error;
    }
  }
  throw lastError;
};

/**
 * Renova a sessão pelo cookie de refresh.
 *
 * Passa pelo single-flight de `sessionRefresh`: o boot do AuthProvider, o
 * interceptor do httpClient e o SessionRecoveryProvider podem chamar isto ao
 * mesmo tempo (volta do foco com token vencido, várias consultas em 401) — e
 * duas trocas concorrentes do mesmo refresh token fariam o provedor tratar
 * reuso como vazamento e derrubar a sessão.
 */
export const refreshTokenRequest = async (): Promise<LoginResponse> => {
  const access_token = await refreshAdminAccessToken();
  return { access_token };
};

export const requestOtp = async (contact: string, method: 'email' | 'whatsapp' = 'email'): Promise<void> => {
  await api.post('/auth/otp/request', { contact, method });
};

export const verifyOtp = async (contact: string, code: string): Promise<LoginResponse> => {
  const response = await api.post<any>('/auth/otp/verify', { contact, code });
  return extractData<LoginResponse>(response);
};

