// Tipos públicos e interfaces do módulo de canais do portal.
// Importados por componentes, hooks e testes sem depender do hook em si.

export interface PortalParticipant {
  id: string;
  name?: string;
  avatar_url?: string;
  role?: string;
}

export interface PortalAttachment {
  id?: string;
  name: string;
  url: string;
  type?: string;
  size?: number;
}

export interface PortalReaction {
  emoji: string;
  user_ids: string[];
}

export interface Channel {
  id: string;
  name: string;
  description?: string;
  type: string;
  status?: 'open' | 'archived' | 'closed';
  participants: Array<string | PortalParticipant>;
  participant_profiles?: PortalParticipant[];
  entity_id?: string;
  entity_type?: string;
  updated_at?: string;
  last_message?: Message;
  unread_count?: number;
  pinned_by?: string[];
  muted_by?: string[];
  is_pinned?: boolean;
  is_muted?: boolean;
}

export interface Message {
  id: string;
  channel_id: string;
  tenant_id?: string;
  sender_id: string;
  sender_name: string;
  sender_avatar_url?: string;
  sender_avatar?: string;
  content: string;
  content_type?: string;
  attachments?: PortalAttachment[];
  reply_to_id?: string;
  reply_to?: {
    id: string;
    sender_name: string;
    content: string;
  };
  reactions?: PortalReaction[];
  is_pinned?: boolean;
  is_edited?: boolean;
  sent_at: string;
  edited_at?: string;
  read_by?: string[];
}

export type MessageDeliveryStatus = 'sent' | 'sending' | 'failed';

export interface RetryPayload {
  content: string;
  reply_to_id?: string;
  attachments?: PortalAttachment[];
  content_type?: string;
}

export type UIMessage = Message & {
  _local_id?: string;
  _status?: MessageDeliveryStatus;
  _retry_payload?: RetryPayload;
};
