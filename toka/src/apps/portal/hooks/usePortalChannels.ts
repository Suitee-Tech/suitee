import { useState, useEffect, useCallback, useMemo } from 'react';
import portalApi, { getPortalAccessToken, unwrapPortalData } from '../services/portal-api';
import { usePortalWebSocket } from './usePortalWebSocket';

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
  last_message?: {
    id?: string; content?: string; sender_id?: string; sender_name?: string; sent_at?: string;
  };
}

export interface Message {
  id: string;
  channel_id: string;
  sender_id: string;
  sender_name: string;
  sender_avatar_url?: string;
  content: string;
  sent_at: string;
}

export type MessageDeliveryStatus = 'sent' | 'sending' | 'failed';

export type UIMessage = Message & {
  _local_id?: string;
  _status?: MessageDeliveryStatus;
};

export function usePortalChannels() {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [activeChannel, setActiveChannel] = useState<Channel | null>(null);
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [isLoadingChannels, setIsLoadingChannels] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [channelsError, setChannelsError] = useState<unknown>(null);
  const [messagesError, setMessagesError] = useState<unknown>(null);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [brokerInfo, setBrokerInfo] = useState<{ name?: string; avatar?: string } | null>(null);
  const { onMessage } = usePortalWebSocket();

  // Resolve o nome/label de um participante (ex. o corretor) a partir dos
  // canais carregados + nomes enviados nas mensagens.
  const participantNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const ch of channels) {
      for (const p of ch.participants || []) map.set(p, "Conselheiro");
    }
    return map;
  }, [channels]);

  function channel_idOf(payload: any): string {
  return typeof payload?.channel === 'object' && payload.channel?.id ? payload.channel.id : '';
}

const myAccountId = useMemo(() => {
    const token = getPortalAccessToken();
    if (!token) return null;
    const payload = parseJwt(token);
    // O token do cliente (OTP) não tem account_id top-level — usa o sub.
    return payload?.account_id || payload?.sub || null;
  }, []);

  const loadChannels = useCallback(async () => {
    try {
      setIsLoadingChannels(true);
      setChannelsError(null);
      const res = await portalApi.get('/client-portal/channels');
      const list = unwrapPortalData<Channel[]>(res) || [];
      const normalized = Array.isArray(list) ? list : [];
      setChannels(normalized);
      setActiveChannel((current) => {
        if (current && normalized.some((channel) => channel.id === current.id)) return current;
        // Prefere o canal indicado via ?channel= (abre a mesma conversa na
        // recarga) antes de cair no primeiro da lista.
        const target = new URLSearchParams(window.location.search).get("channel");
        if (target) {
          const t = normalized.find((c) => c.id === target);
          if (t) return t;
        }
        return normalized[0] || null;
      });
    } catch (error) {
      setChannelsError(error);
    } finally {
      setIsLoadingChannels(false);
    }
  }, []);

  const loadMessages = useCallback(async (channelId: string) => {
    try {
      setIsLoadingMessages(true);
      setMessagesError(null);
      setMessages([]);
      const res = await portalApi.get(`/channels/${channelId}/messages`);
      const unwrapped = unwrapPortalData<Message[] | { messages?: Message[] }>(res);
      // A API devolve { limit, messages } (não um array direto).
      const list = Array.isArray(unwrapped) ? unwrapped : (unwrapped?.messages || []);
      const normalized = (Array.isArray(list) ? list : []).map((m) => ({ ...m, _status: 'sent' as const }));
      setMessages(normalized);
    } catch (error) {
      setMessagesError(error);
      setMessages([]);
    } finally {
      setIsLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    import("../services/portal.service").then(({ portalService }) => {
      portalService.getOverview().then((ov) => {
        const l = ov?.[0];
        if (l?.broker_name) setBrokerInfo({ name: l.broker_name, avatar: l.broker_avatar || undefined });
      }).catch(() => {});
    }).catch(() => {});
  }, []);

  useEffect(() => {
    loadChannels();
  }, [loadChannels]);

  useEffect(() => {
    if (activeChannel) {
      loadMessages(activeChannel.id);
    }
  }, [activeChannel, loadMessages]);

  const markChannelRead = useCallback(async (channelId: string) => {
    try {
      await portalApi.post(`/channels/${channelId}/read`);
    } catch {
      // Marcar como lida é auxiliar à leitura e não deve bloquear o canal.
    }
  }, []);

  useEffect(() => {
    if (activeChannel) void markChannelRead(activeChannel.id);
  }, [activeChannel, markChannelRead]);

  useEffect(() => {
    const unsubscribe = onMessage((type: string, payload: any) => {
      if (type === 'new_message' && payload) {
        const msg = payload;
        if (activeChannel && msg.channel_id === activeChannel.id) {
          setMessages((prev) => {
            if (prev.find((m) => m.id === msg.id)) return prev;
            return [...prev, { ...msg, _status: 'sent' as const }];
          });
        }
      }
    });
    return unsubscribe;
  }, [activeChannel, onMessage]);

  // Indicador de "digitando..." (mesmo evento `typing` do painel).
  useEffect(() => {
    const unsubscribe = onMessage((type: string, payload: any) => {
      if (type === 'typing' && payload) {
        const chId = typeof payload.channel_id === 'string' ? payload.channel_id : channel_idOf(payload);
        if (activeChannel && chId === activeChannel.id) {
          const who = typeof payload.sender_id === 'string' ? payload.sender_id : '';
          if (who && who !== myAccountId) setTypingUsers((prev) => ({ ...prev, [who]: payload.sender_name || 'Digitando...' }));
        }
      }
    });
    return unsubscribe;
  }, [activeChannel, onMessage, myAccountId]);

  const sendMessage = async (channelId: string, content: string, replyTo?: { id?: string } | null, attachments?: Array<{ name: string; url: string; type?: string; size?: number }>) => {
    const localId = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const optimistic: UIMessage = {
      id: localId,
      _local_id: localId,
      _status: 'sending',
      channel_id: channelId,
      sender_id: myAccountId || 'me',
      sender_name: 'Você',
      content,
      sent_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    try {
      const res = await portalApi.post(`/channels/${channelId}/messages`, {
        content,
        reply_to_id: replyTo?.id || undefined,
        attachments: attachments && attachments.length > 0 ? attachments : undefined,
      });
      const newMsg = unwrapPortalData<Message>(res);
      if (newMsg) {
        setMessages((prev) => prev.map((m) => (m._local_id === localId ? { ...newMsg, _status: 'sent' as const } : m)));
      }
      return newMsg;
    } catch (error) {
      setMessages((prev) => prev.map((m) => (m._local_id === localId ? { ...m, _status: 'failed' as const } : m)));
      throw error;
    }
  };


  const uploadAttachment = useCallback(async (channelId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    const res = await portalApi.post(`/channels/${channelId}/messages/upload`, form, { headers: { "Content-Type": "multipart/form-data" } } as any);
    return unwrapPortalData<any>(res);
  }, []);

  const addReaction = useCallback(async (channelId: string, messageId: string, emoji: string, myId?: string) => {
    const res = await portalApi.post(`/channels/${channelId}/messages/${messageId}/reactions`, { emoji });
    setMessages((prev) => prev.map((m) => {
      if (m.id !== messageId) return m;
      const reactions = Array.isArray((m as any).reactions) ? [...(m as any).reactions] : [];
      const found = reactions.find((r: any) => r.emoji === emoji);
      if (found) { if (!(found.user_ids || []).includes(myId || "")) found.user_ids = [...(found.user_ids || []), myId || ""]; }
      else reactions.push({ emoji, user_ids: [myId || ""] });
      return { ...m, reactions };
    }));
    return unwrapPortalData(res);
  }, []);

  const removeReaction = useCallback(async (channelId: string, messageId: string, emoji: string, myId?: string) => {
    await portalApi.delete(`/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`);
    setMessages((prev) => prev.map((m) => {
      if (m.id !== messageId) return m;
      const reactions = (Array.isArray((m as any).reactions) ? [...(m as any).reactions] : []).map((r: any) => r.emoji === emoji ? { ...r, user_ids: (r.user_ids || []).filter((u: string) => u !== myId) } : r).filter((r: any) => (r.user_ids || []).length > 0) as any;
      return { ...m, reactions };
    }));
  }, []);

  const retryMessage = async (msg: UIMessage) => {
    if (!activeChannel) return;
    const localId = msg._local_id || msg.id;
    setMessages((prev) => prev.map((m) => (m._local_id === localId ? { ...m, _status: 'sending' as const } : m)));
    try {
      const res = await portalApi.post(`/channels/${activeChannel.id}/messages`, { content: msg.content });
      const newMsg = unwrapPortalData<Message>(res);
      if (newMsg) {
        setMessages((prev) => prev.map((m) => (m._local_id === localId ? { ...newMsg, _status: 'sent' as const } : m)));
      } else {
        setMessages((prev) => prev.map((m) => (m._local_id === localId ? { ...m, _status: 'failed' as const } : m)));
      }
    } catch (error) {
      setMessages((prev) => prev.map((m) => (m._local_id === localId ? { ...m, _status: 'failed' as const } : m)));
      throw error;
    }
  };

  return {
    channels,
    activeChannel,
    setActiveChannel,
    messages,
    isLoading: isLoadingChannels || isLoadingMessages,
    isLoadingChannels,
    isLoadingMessages,
    error: channelsError || messagesError,
    sendMessage,
    retryMessage,
    uploadAttachment,
    addReaction,
    removeReaction,
    myAccountId,
    typingUsers,
    brokerInfo,
    refreshChannels: loadChannels,
    refreshMessages: () => (activeChannel ? loadMessages(activeChannel.id) : Promise.resolve()),
  };
}
