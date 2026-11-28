// Funções puras e helpers internos do módulo de canais do portal.
// Sem dependências de React — testáveis de forma isolada.

import { getPortalParticipants } from '../utils/channelParticipants';
import type { Channel, UIMessage, Message } from './usePortalChannels.types';

/** Extrai o channel_id de um payload de evento WebSocket. */
export function channelIdOf(payload: unknown): string {
  if (typeof (payload as Record<string, unknown>)?.channel_id === 'string') {
    return (payload as Record<string, unknown>).channel_id as string;
  }
  const channel = (payload as Record<string, unknown>)?.channel;
  return typeof channel === 'object' && channel !== null && typeof (channel as Record<string, unknown>).id === 'string'
    ? ((channel as Record<string, unknown>).id as string)
    : '';
}

/** Normaliza um canal preenchendo is_pinned e is_muted com base no accountId. */
export function normalizePortalChannel(channel: Channel, accountId: string | null): Channel {
  return {
    ...channel,
    participants: getPortalParticipants(channel),
    is_pinned: Boolean(accountId && channel.pinned_by?.includes(accountId)),
    is_muted: Boolean(accountId && channel.muted_by?.includes(accountId)),
  };
}

/** Ordena canais: fixados primeiro, depois por data de atualização descendente. */
export function sortPortalChannels(channels: Channel[]): Channel[] {
  return [...channels].sort((a, b) => {
    if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
    const aTime = new Date(a.updated_at || a.last_message?.sent_at || 0).getTime();
    const bTime = new Date(b.updated_at || b.last_message?.sent_at || 0).getTime();
    return bTime - aTime;
  });
}

/** Aplica ou remove uma reação de emoji em uma lista de mensagens (imutável). */
export function applyPortalReaction(
  messages: UIMessage[],
  payload: { message_id?: string; emoji?: string; user_id?: string },
  action: 'add' | 'remove',
): UIMessage[] {
  const { message_id: messageId, emoji, user_id: userId } = payload;
  if (!messageId || !emoji || !userId) return messages;

  return messages.map((message) => {
    if (message.id !== messageId) return message;

    let reactions = (message.reactions || []).map((reaction) => ({
      ...reaction,
      user_ids: [...reaction.user_ids],
    }));
    const existing = reactions.find((reaction) => reaction.emoji === emoji);

    if (action === 'add') {
      if (existing && !existing.user_ids.includes(userId)) existing.user_ids.push(userId);
      if (!existing) reactions.push({ emoji, user_ids: [userId] });
    } else if (existing) {
      existing.user_ids = existing.user_ids.filter((id) => id !== userId);
      reactions = reactions.filter((reaction) => reaction.user_ids.length > 0);
    }

    return { ...message, reactions };
  });
}

/**
 * Mescla uma mensagem confirmada pelo HTTP na lista de mensagens.
 * Substitui a mensagem optimista (localId) ou uma cópia duplicada pelo ID persistido.
 */
export function mergeConfirmedMessage(
  messages: UIMessage[],
  incoming: Message,
  localId?: string,
): UIMessage[] {
  let inserted = false;
  // Realtime edits, reactions and reads may already be newer than this HTTP
  // response. Keep the persisted message's current state when it is present.
  const existing = messages.find((message) => message.id === incoming.id);
  const confirmed: UIMessage = { ...incoming, ...existing, _status: 'sent' };
  const merged = messages.flatMap((message) => {
    if (
      message.channel_id !== incoming.channel_id ||
      (message.id !== incoming.id && (!localId || message._local_id !== localId))
    ) return [message];

    // HTTP and WebSocket can confirm the same send in either order. Replace
    // the draft and any copy of the persisted ID together, preserving position.
    if (inserted) return [];
    inserted = true;
    return [confirmed];
  });
  return inserted ? merged : [...merged, confirmed];
}

/**
 * Mescla uma mensagem chegada via WebSocket na lista de mensagens.
 * Lida com deduplicação e substituição de mensagem optimista do próprio usuário.
 */
export function mergeRealtimeMessage(
  messages: UIMessage[],
  incoming: Message,
  accountId: string | null,
): UIMessage[] {
  if (messages.some((message) => message.id === incoming.id)) return messages;

  if (incoming.sender_id === accountId) {
    const optimisticIndex = messages.findIndex(
      (message) =>
        message._status === 'sending' &&
        message.sender_id === accountId &&
        message.channel_id === incoming.channel_id &&
        message.content === incoming.content,
    );
    if (optimisticIndex >= 0) {
      return messages.map((message, index) =>
        index === optimisticIndex ? { ...incoming, _status: 'sent' as const } : message,
      );
    }
  }

  return [...messages, { ...incoming, _status: 'sent' as const }];
}
