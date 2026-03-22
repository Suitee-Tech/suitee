import api from './api';

export interface Channel {
  id: string;
  tenant_id: string;
  name: string;
  type: 'direct' | 'group' | 'support' | 'lead' | 'deal';
  status?: 'open' | 'closed';
  participants: string[];
  entity_id?: string;
  entity_type?: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  last_message?: Message;
}

export interface Message {
  id: string;
  channel_id: string;
  tenant_id: string;
  sender_id: string;
  sender_name: string;
  content: string;
  content_type: string;
  sent_at: string;
  read_by: string[];
}

export interface CreateChannelDTO {
  name: string;
  type: string;
  participants?: string[];
  entity_id?: string;
  entity_type?: string;
}

export interface SendMessageDTO {
  content: string;
}

export interface AddParticipantDTO {
  participant_id: string;
}

export interface UpdateChannelStatusDTO {
  status: 'open' | 'closed';
}

class MessageService {
  private readonly baseUrl = '/channels';

  async listChannels(entityId?: string): Promise<Channel[]> {
    const url = entityId ? `${this.baseUrl}?entity_id=${entityId}` : this.baseUrl;
    const response = await api.get<{ data: Channel[] }>(url);
    return response.data?.data || [];
  }

  async getChannel(id: string): Promise<Channel> {
    const response = await api.get<{ data: Channel }>(`${this.baseUrl}/${id}`);
    return response.data?.data;
  }

  async createChannel(data: CreateChannelDTO): Promise<Channel> {
    const response = await api.post<{ data: Channel }>(this.baseUrl, data);
    return response.data?.data;
  }

  async getMessages(channelId: string, limit = 50, offset = 0): Promise<{ messages: Message[], total: number }> {
    const response = await api.get<{ data: { messages: Message[], total: number } }>(`${this.baseUrl}/${channelId}/messages?limit=${limit}&offset=${offset}`);
    return response.data?.data;
  }

  async sendMessage(channelId: string, data: SendMessageDTO): Promise<Message> {
    const response = await api.post<{ data: Message }>(`${this.baseUrl}/${channelId}/messages`, data);
    return response.data?.data;
  }

  async markRead(channelId: string): Promise<void> {
    await api.post(`${this.baseUrl}/${channelId}/read`);
  }

  async addParticipant(channelId: string, data: AddParticipantDTO): Promise<void> {
    await api.post(`${this.baseUrl}/${channelId}/participants`, data);
  }

  async removeParticipant(channelId: string, participantId: string): Promise<void> {
    await api.delete(`${this.baseUrl}/${channelId}/participants/${participantId}`);
  }

  async updateStatus(channelId: string, data: UpdateChannelStatusDTO): Promise<void> {
    await api.patch(`${this.baseUrl}/${channelId}/status`, data);
  }
}

export const messageService = new MessageService();
