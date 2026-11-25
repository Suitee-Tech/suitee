import api from "./api";

export type WhatsAppSessionStatus =
  | "CONNECTED"
  | "DISCONNECTED"
  | "QR_REQUIRED"
  | "LOADING"
  | "NOT_CONNECTED"
  | "NOT_CONFIGURED";

export interface WhatsAppSessionState {
  status: WhatsAppSessionStatus;
  phone?: string;
  push_name?: string; // nome do perfil WhatsApp quando conectado
  qr_code?: string;   // base64 PNG, presente quando status = QR_REQUIRED
  session_id?: string;
  updated_at?: string;
  connected_at?: string; // timestamp ISO da última conexão bem-sucedida
  message?: string;
}

class WhatsAppSessionService {
  private readonly baseUrl = "/comm/whatsapp/session";

  async getSession(): Promise<WhatsAppSessionState> {
    const response = await api.get<{ data: WhatsAppSessionState }>(this.baseUrl);
    // O backend usa o envelope padrão {success, data, message, statusCode}
    return response.data?.data;
  }

  /**
   * Cria / reconecta a sessão OpenWA para o tenant autenticado.
   * O backend mapeia tenantID → sessionID no OpenWA.
   * Retorna 202 com qr_code quando o QR precisa ser escaneado.
   */
  async createSession(): Promise<WhatsAppSessionState> {
    const response = await api.post<{ data: WhatsAppSessionState }>(this.baseUrl);
    return response.data?.data;
  }

  /**
   * Desconecta e remove a sessão OpenWA do tenant.
   */
  async deleteSession(): Promise<void> {
    await api.delete(this.baseUrl);
  }
}

export const whatsAppSessionService = new WhatsAppSessionService();
