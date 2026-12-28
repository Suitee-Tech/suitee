import { useState, useEffect, useCallback, useRef } from 'react';
import { usePortalAuth } from '../context/PortalAuthContext';
import portalApi, { unwrapPortalData } from '../services/portal-api';
import { usePortalWebSocket } from './usePortalWebSocket';
import {
  channelIdOf,
  normalizePortalChannel,
  sortPortalChannels,
  applyPortalReaction,
  mergeConfirmedMessage,
  mergeRealtimeMessage,
} from './usePortalChannels.utils';

// Re-exporta os tipos públicos para que importadores existentes não precisem
// mudar seus caminhos de importação.
export type {
  PortalParticipant,
  PortalAttachment,
  PortalReaction,
  Channel,
  Message,
  MessageDeliveryStatus,
  RetryPayload,
  UIMessage,
} from './usePortalChannels.types';

// Re-exporta as funções puras (também usadas externamente em testes/contextos).
export { normalizePortalChannel, sortPortalChannels, applyPortalReaction } from './usePortalChannels.utils';

import type { Channel, Message, UIMessage, PortalAttachment, RetryPayload } from './usePortalChannels.types';

export function usePortalChannels() {
  const { user } = usePortalAuth();
  // /auth/me returns the same local account used as sender_id by the API.
  // An OTP token's Supabase subject can refer to a different account ID.
  const myAccountId = user?.id || null;
  const [channels, setChannels] = useState<Channel[]>([]);
  const [activeChannel, setActiveChannelState] = useState<Channel | null>(null);
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [isLoadingChannels, setIsLoadingChannels] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [channelsError, setChannelsError] = useState<unknown>(null);
  const [messagesError, setMessagesError] = useState<unknown>(null);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [brokerInfo, setBrokerInfo] = useState<{ name?: string; avatar?: string; leadId?: string; dealId?: string } | null>(null);
  const { onMessage, isConnected } = usePortalWebSocket();
  const channelsRef = useRef(channels);
  channelsRef.current = channels;
  const activeChannelIdRef = useRef<string | null>(null);
  const loadChannelsRequestRef = useRef(0);
  const loadMessagesRequestRef = useRef(0);
  const deletedMessageIdsRef = useRef(new Set<string>());
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const setActiveChannel = useCallback((channel: Channel | null) => {
    activeChannelIdRef.current = channel?.id || null;
    setActiveChannelState(channel);
    setTypingUsers({});
    if (channel) {
      setChannels((current) =>
        current.map((item) => (item.id === channel.id ? { ...item, unread_count: 0 } : item)),
      );
    }
  }, []);

  const loadChannels = useCallback(async () => {
    const requestId = ++loadChannelsRequestRef.current;
    try {
      setIsLoadingChannels(true);
      setChannelsError(null);
      const res = await portalApi.get('/channels/mine');
      const list = unwrapPortalData<Channel[]>(res) || [];
      const normalized = sortPortalChannels(
        (Array.isArray(list) ? list : []).map((channel) => normalizePortalChannel(channel, myAccountId)),
      );
      if (requestId !== loadChannelsRequestRef.current) return normalized;
      setChannels(normalized);
      setActiveChannelState((current) => {
        const currentChannel = current && normalized.find((channel) => channel.id === current.id);
        if (currentChannel) {
          activeChannelIdRef.current = currentChannel.id;
          return currentChannel;
        }

        const target = new URLSearchParams(window.location.search).get('channel');
        const next = (target && normalized.find((channel) => channel.id === target)) || normalized[0] || null;
        activeChannelIdRef.current = next?.id || null;
        return next;
      });
      return normalized;
    } catch (error) {
      if (requestId === loadChannelsRequestRef.current) setChannelsError(error);
      throw error;
    } finally {
      if (requestId === loadChannelsRequestRef.current) setIsLoadingChannels(false);
    }
  }, [myAccountId]);

  const loadMessages = useCallback(async (channelId: string) => {
    const requestId = ++loadMessagesRequestRef.current;
    try {
      setIsLoadingMessages(true);
      setMessagesError(null);
      const res = await portalApi.get('/channels/' + channelId + '/messages?limit=100&offset=0');
      const unwrapped = unwrapPortalData<Message[] | { messages?: Message[] }>(res);
      const list = Array.isArray(unwrapped) ? unwrapped : unwrapped?.messages || [];
      if (requestId !== loadMessagesRequestRef.current || activeChannelIdRef.current !== channelId) return;
      setMessages((Array.isArray(list) ? list : []).map((message) => ({ ...message, _status: 'sent' as const })));
    } catch (error) {
      if (requestId !== loadMessagesRequestRef.current) return;
      setMessagesError(error);
      setMessages([]);
      throw error;
    } finally {
      if (requestId === loadMessagesRequestRef.current) setIsLoadingMessages(false);
    }
  }, []);

  const markChannelRead = useCallback(async (channelId: string) => {
    try {
      await portalApi.post('/channels/' + channelId + '/read');
    } catch {
      // Leitura é uma melhoria de estado e não deve bloquear a conversa.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    import('../services/portal.service')
      .then(async ({ portalService }) => {
        try {
          const overview = await portalService.getOverview();
          const list = Array.isArray(overview) ? overview : [];
          const lead =
            list.find((item) => item?.broker_name && item?.id) ||
            list.find((item) => item?.broker_name) ||
            list[0];
          if (!cancelled && lead?.broker_name) {
            setBrokerInfo({
              name: lead.broker_name,
              avatar: lead.broker_avatar || undefined,
              leadId: lead.id || undefined,
            });
            return;
          }
        } catch {
          // Segue para fallback pelo negócio vinculado.
        }
        try {
          const deals = await portalService.getDeals();
          const list = Array.isArray(deals) ? (deals as Array<{ id?: string; broker_name?: string; broker_avatar?: string }>) : [];
          const dealWithBroker = list.find((item) => item?.broker_name && item?.id);
          if (!cancelled && dealWithBroker?.broker_name) {
            setBrokerInfo({
              name: dealWithBroker.broker_name,
              avatar: dealWithBroker.broker_avatar || undefined,
              dealId: dealWithBroker.id,
            });
          }
        } catch {
          // Best-effort: sem corretor disponível, mantém apenas os canais existentes.
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void loadChannels().catch(() => {});
  }, [loadChannels, isConnected]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState !== 'hidden') void loadChannels().catch(() => {}); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.clearInterval(timer);
    };
  }, [loadChannels]);

  useEffect(() => {
    activeChannelIdRef.current = activeChannel?.id || null;
    if (!activeChannel) {
      setMessages([]);
      return;
    }

    setMessages([]);
    void loadMessages(activeChannel.id).catch(() => {});
    void markChannelRead(activeChannel.id);
  }, [activeChannel?.id, loadMessages, markChannelRead]);

  useEffect(() => {
    const timers = typingTimersRef.current;
    return () => Object.values(timers).forEach(clearTimeout);
  }, []);

  useEffect(() => {
    return onMessage((type: string, payload: unknown) => {
      const currentChannelId = activeChannelIdRef.current;
      const eventChannelId = channelIdOf(payload);

      if (type === 'new_message' && payload) {
        const incoming = payload as Message;
        if (!channelsRef.current.some((channel) => channel.id === incoming.channel_id)) {
          void loadChannels().catch(() => {});
        }
        if (deletedMessageIdsRef.current.has(incoming.id)) return;
        setChannels((current) =>
          sortPortalChannels(
            current.map((channel) =>
              channel.id === incoming.channel_id
                ? {
                    ...channel,
                    last_message: incoming,
                    updated_at: incoming.sent_at,
                    unread_count:
                      incoming.channel_id !== currentChannelId && incoming.sender_id !== myAccountId
                        ? (channel.unread_count || 0) + 1
                        : channel.unread_count,
                  }
                : channel,
            ),
          ),
        );

        if (incoming.channel_id === currentChannelId) {
          setMessages((current) => mergeRealtimeMessage(current, incoming, myAccountId));
          if (incoming.sender_id !== myAccountId) void markChannelRead(incoming.channel_id);
          const timer = typingTimersRef.current[incoming.sender_id];
          if (timer) clearTimeout(timer);
          setTypingUsers((current) => {
            const next = { ...current };
            delete next[incoming.sender_id];
            return next;
          });
        }
        return;
      }

      if (type === 'typing' && eventChannelId === currentChannelId) {
        const p = payload as Record<string, unknown>;
        const userId = (p?.user_id || p?.sender_id) as string | undefined;
        if (!userId || userId === myAccountId) return;
        const existing = typingTimersRef.current[userId];
        if (existing) clearTimeout(existing);
        setTypingUsers((current) => ({ ...current, [userId]: (p?.sender_name as string) || 'A equipe' }));
        typingTimersRef.current[userId] = setTimeout(() => {
          setTypingUsers((current) => {
            const next = { ...current };
            delete next[userId];
            return next;
          });
          delete typingTimersRef.current[userId];
        }, 3000);
        return;
      }

      if ((type === 'reaction_added' || type === 'reaction_removed') && eventChannelId === currentChannelId) {
        const p = payload as { message_id?: string; emoji?: string; user_id?: string };
        setMessages((current) => applyPortalReaction(current, p, type === 'reaction_added' ? 'add' : 'remove'));
        return;
      }

      if (type === 'message_edited' && eventChannelId === currentChannelId) {
        const p = payload as { message_id?: string; content?: string };
        setMessages((current) =>
          current.map((message) =>
            message.id === p?.message_id
              ? { ...message, content: p.content ?? message.content, is_edited: true, edited_at: new Date().toISOString() }
              : message,
          ),
        );
        return;
      }

      if (type === 'message_deleted' && eventChannelId === currentChannelId) {
        const p = payload as { message_id?: string };
        if (p?.message_id) deletedMessageIdsRef.current.add(p.message_id);
        setMessages((current) => current.filter((message) => message.id !== p?.message_id));
        return;
      }

      if ((type === 'message_pinned' || type === 'message_unpinned') && eventChannelId === currentChannelId) {
        const p = payload as { message_id?: string };
        setMessages((current) =>
          current.map((message) =>
            message.id === p?.message_id
              ? { ...message, is_pinned: type === 'message_pinned' }
              : message,
          ),
        );
        return;
      }

      if (type === 'messages_read' && eventChannelId === currentChannelId) {
        const p = payload as { user_id?: string };
        if (!p?.user_id) return;
        setMessages((current) =>
          current.map((message) => ({
            ...message,
            read_by: message.read_by?.includes(p.user_id!)
              ? message.read_by
              : [...(message.read_by || []), p.user_id!],
          })),
        );
        return;
      }

      if (type === 'channel_created') {
        const p = payload as Channel & { id?: string };
        if (!p?.id) return;
        void loadChannels().catch(() => {});
        setChannels((current) => {
          if (current.some((channel) => channel.id === p.id)) return current;
          return sortPortalChannels([normalizePortalChannel(p as Channel, myAccountId), ...current]);
        });
        return;
      }

      if (type === 'channel_updated' && eventChannelId) {
        const p = payload as Partial<Channel>;
        setChannels((current) =>
          current.map((channel) =>
            channel.id === eventChannelId
              ? normalizePortalChannel({ ...channel, ...p }, myAccountId)
              : channel,
          ),
        );
        return;
      }

      if (type === 'channel_removed' && eventChannelId) {
        setChannels((current) => current.filter((channel) => channel.id !== eventChannelId));
        if (eventChannelId === currentChannelId) {
          setActiveChannel(null);
          setMessages([]);
        }
      }
    });
  }, [loadChannels, markChannelRead, myAccountId, onMessage, setActiveChannel]);

  const updateChannelPreview = useCallback((channelId: string, message: Message) => {
    setChannels((current) =>
      sortPortalChannels(
        current.map((channel) =>
          channel.id === channelId
            ? { ...channel, last_message: message, updated_at: message.sent_at }
            : channel,
        ),
      ),
    );
  }, []);

  const sendMessage = useCallback(
    async (
      channelId: string,
      content: string,
      replyTo?: Message | null,
      attachments?: PortalAttachment[],
    ) => {
      const normalizedContent = content.trim() || (attachments?.length ? 'Arquivo enviado' : '');
      if (!normalizedContent) return undefined;

      const localId = Date.now().toString(16) + '_' + Math.random().toString(16).slice(2);
      const payload: RetryPayload = {
        content: normalizedContent,
        reply_to_id: replyTo?.id,
        attachments: attachments?.length ? attachments : undefined,
        content_type: attachments?.length ? 'file' : 'text',
      };
      const optimistic: UIMessage = {
        id: localId,
        _local_id: localId,
        _status: 'sending',
        _retry_payload: payload,
        channel_id: channelId,
        sender_id: myAccountId || 'me',
        sender_name: 'Você',
        content: normalizedContent,
        content_type: payload.content_type,
        attachments: payload.attachments,
        reply_to_id: payload.reply_to_id,
        reply_to: replyTo
          ? { id: replyTo.id, sender_name: replyTo.sender_name, content: replyTo.content }
          : undefined,
        sent_at: new Date().toISOString(),
        read_by: myAccountId ? [myAccountId] : [],
      };
      setMessages((current) => [...current, optimistic]);

      try {
        const res = await portalApi.post('/channels/' + channelId + '/messages', payload);
        const newMessage = unwrapPortalData<Message>(res);
        if (newMessage && !deletedMessageIdsRef.current.has(newMessage.id)) {
          if (activeChannelIdRef.current === channelId) {
            setMessages((current) => mergeConfirmedMessage(current, newMessage, localId));
          }
          updateChannelPreview(channelId, newMessage);
        }
        return newMessage;
      } catch (error) {
        setMessages((current) =>
          current.map((message) =>
            message._local_id === localId ? { ...message, _status: 'failed' as const } : message,
          ),
        );
        throw error;
      }
    },
    [myAccountId, updateChannelPreview],
  );

  const retryMessage = useCallback(
    async (message: UIMessage) => {
      const channelId = message.channel_id;
      if (activeChannelIdRef.current !== channelId) return;
      const localId = message._local_id || message.id;
      const payload = message._retry_payload || {
        content: message.content,
        reply_to_id: message.reply_to_id,
        attachments: message.attachments,
        content_type: message.content_type,
      };
      setMessages((current) =>
        current.map((item) =>
          (item._local_id || item.id) === localId ? { ...item, _status: 'sending' as const } : item,
        ),
      );
      try {
        const res = await portalApi.post('/channels/' + channelId + '/messages', payload);
        const newMessage = unwrapPortalData<Message>(res);
        if (!newMessage) throw new Error('Resposta inválida ao reenviar mensagem');
        if (deletedMessageIdsRef.current.has(newMessage.id)) return newMessage;
        if (activeChannelIdRef.current === channelId) {
          setMessages((current) => mergeConfirmedMessage(current, newMessage, localId));
        }
        updateChannelPreview(channelId, newMessage);
        return newMessage;
      } catch (error) {
        setMessages((current) =>
          current.map((item) =>
            (item._local_id || item.id) === localId ? { ...item, _status: 'failed' as const } : item,
          ),
        );
        throw error;
      }
    },
    [updateChannelPreview],
  );

  const uploadAttachment = useCallback(async (channelId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await portalApi.post('/channels/' + channelId + '/messages/upload', form);
    return unwrapPortalData<PortalAttachment>(res);
  }, []);

  const addReaction = useCallback(async (channelId: string, messageId: string, emoji: string) => {
    await portalApi.post('/channels/' + channelId + '/messages/' + messageId + '/reactions', { emoji });
    setMessages((current) => applyPortalReaction(current, { message_id: messageId, emoji, user_id: myAccountId || 'me' }, 'add'));
  }, [myAccountId]);

  const removeReaction = useCallback(async (channelId: string, messageId: string, emoji: string) => {
    await portalApi.delete('/channels/' + channelId + '/messages/' + messageId + '/reactions/' + encodeURIComponent(emoji));
    setMessages((current) => applyPortalReaction(current, { message_id: messageId, emoji, user_id: myAccountId || 'me' }, 'remove'));
  }, [myAccountId]);

  const editMessage = useCallback(async (channelId: string, messageId: string, content: string) => {
    const res = await portalApi.patch('/channels/' + channelId + '/messages/' + messageId, { content });
    const edited = unwrapPortalData<Message>(res);
    setMessages((current) =>
      current.map((message) =>
        message.id === messageId
          ? { ...message, ...(edited || {}), content, is_edited: true, edited_at: edited?.edited_at || new Date().toISOString() }
          : message,
      ),
    );
    return edited;
  }, []);

  const deleteMessage = useCallback(async (channelId: string, messageId: string) => {
    await portalApi.delete('/channels/' + channelId + '/messages/' + messageId);
    deletedMessageIdsRef.current.add(messageId);
    setMessages((current) => current.filter((message) => message.id !== messageId));
  }, []);

  const togglePinMessage = useCallback(async (channelId: string, messageId: string, pinned: boolean) => {
    await portalApi.patch('/channels/' + channelId + '/messages/' + messageId + '/pin', { is_pinned: pinned });
    setMessages((current) =>
      current.map((message) => (message.id === messageId ? { ...message, is_pinned: pinned } : message)),
    );
  }, []);

  const togglePinChannel = useCallback(async (channelId: string, pinned: boolean) => {
    await portalApi.patch('/channels/' + channelId + '/pin', { is_pinned: pinned });
    setChannels((current) =>
      sortPortalChannels(
        current.map((channel) => (channel.id === channelId ? { ...channel, is_pinned: pinned } : channel)),
      ),
    );
    setActiveChannelState((current) => (current?.id === channelId ? { ...current, is_pinned: pinned } : current));
  }, []);

  const toggleMuteChannel = useCallback(async (channelId: string, muted: boolean) => {
    await portalApi.patch('/channels/' + channelId + '/mute', { is_muted: muted });
    setChannels((current) =>
      current.map((channel) => (channel.id === channelId ? { ...channel, is_muted: muted } : channel)),
    );
    setActiveChannelState((current) => (current?.id === channelId ? { ...current, is_muted: muted } : current));
  }, []);

  const sendTyping = useCallback(async (channelId: string) => {
    await portalApi.post('/channels/' + channelId + '/typing').catch(() => {});
  }, []);

  return {
    channels,
    activeChannel,
    setActiveChannel,
    messages,
    isLoading: isLoadingChannels || isLoadingMessages,
    isLoadingChannels,
    isLoadingMessages,
    channelsError,
    messagesError,
    error: channelsError || messagesError,
    sendMessage,
    retryMessage,
    uploadAttachment,
    addReaction,
    removeReaction,
    editMessage,
    deleteMessage,
    togglePinMessage,
    togglePinChannel,
    toggleMuteChannel,
    sendTyping,
    myAccountId,
    typingUsers,
    brokerInfo,
    isConnected,
    refreshChannels: loadChannels,
    refreshMessages: () => (activeChannel ? loadMessages(activeChannel.id) : Promise.resolve()),
  };
}
