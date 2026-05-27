import api from './api';

export type GatewayMode = 'GATEWAY' | 'MANUAL';

export interface GatewayStatus {
 disabled: boolean;
 configured: boolean;
 mode: GatewayMode;
 message: string;
}

class GatewayStatusService {
 private readonly baseUrl = '/financial/gateway-status';

 async get(): Promise<GatewayStatus> {
 const response = await api.get<{ data: GatewayStatus }>(this.baseUrl);
 return response.data.data;
 }
}

export const gatewayStatusService = new GatewayStatusService();
