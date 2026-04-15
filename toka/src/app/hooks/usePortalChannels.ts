import { useState, useEffect, useCallback, useMemo } from 'react';
import portalApi, { getPortalAccessToken } from '../services/portal-api';
import { usePortalWebSocket } from './usePortalWebSocket';

// simple JWT decode
function parseJwt(token: string) {
  try {
    const base64Url = token.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch (e) {
    return null;
  }
}

export interface Channel {
  id: string;
  name: string;
  type: string;
  participants: string[];
  entity_id?: string;
  entity_type?: string;
  updated_at?: string;
}

export interface Message {
  id: string;
  channel_id: string;
  sender_id: string;
  sender_name: string;
  content: string;
  sent_at: string;
}

export function usePortalChannels() {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [activeChannel, setActiveChannel] = useState<Channel | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const { onMessage } = usePortalWebSocket();

  const myAccountId = useMemo(() => {
    const token = getPortalAccessToken();
    if (!token) return null;
    const payload = parseJwt(token);
    return payload?.account_id || null;
  }, []);

  const loadChannels = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await portalApi.get('/client-portal/channels');
      const list = res.data?.data || [];
      setChannels(list);
      if (list.length > 0 && !activeChannel) {
        setActiveChannel(list[0]);
      }
    } catch (error) {
      console.error('Failed to load channels:', error);
    } finally {
      setIsLoading(false);
    }
  }, [activeChannel]);

  const loadMessages = useCallback(async (channelId: string) => {
    try {
      const res = await portalApi.get(`/channels/${channelId}/messages`);
      setMessages(res.data?.data || []);
    } catch (error) {
      console.error('Failed to load messages:', error);
    }
  }, []);

  useEffect(() => {
    loadChannels();
  }, [loadChannels]);

  useEffect(() => {
    if (activeChannel) {
      loadMessages(activeChannel.id);
    }
  }, [activeChannel, loadMessages]);

  useEffect(() => {
    const unsubscribe = onMessage((type: string, payload: any) => {
      if (type === 'new_message' && payload) {
        const msg = payload;
        if (activeChannel && msg.channel_id === activeChannel.id) {
          setMessages((prev) => {
            if (prev.find((m) => m.id === msg.id)) return prev;
            return [...prev, msg];
          });
        }
      }
    });
    return unsubscribe;
  }, [activeChannel, onMessage]);

  const sendMessage = async (channelId: string, content: string) => {
    try {
      const res = await portalApi.post(`/channels/${channelId}/messages`, { content });
      const newMsg = res.data?.data;
      if (newMsg) {
        setMessages((prev) => {
          if (prev.find((m) => m.id === newMsg.id)) return prev;
          return [...prev, newMsg];
        });
      }
      return newMsg;
    } catch (error) {
      console.error('Failed to send message:', error);
      throw error;
    }
  };

  return {
    channels,
    activeChannel,
    setActiveChannel,
    messages,
    isLoading,
    sendMessage,
    myAccountId,
    refreshChannels: loadChannels,
    refreshMessages: () => activeChannel && loadMessages(activeChannel.id)
  };
}
