// Hook extraído de Messages.tsx — contém toda a lógica de estado e side-effects
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useLocation } from "react-router";
import {
  messageService,
  normalizeMessageChannel,
  getOtherChannelParticipant,
  type Channel,
  type Message,
  type ChannelType,
  type Attachment,
  type MessageTemplate,
  type Metrics,
} from "../../services/message.service";
import { leadService } from "../../services/lead.service";
import { brokerService } from "../../services/broker.service";
import { settingsService, type CompanyMember } from "../../services/settings.service";
import { useAuth } from "../../context/AuthContext";
import { useOptionalDealsContext } from "../../context/DealsContext";
import { useLeadsContext } from "../../context/LeadsContext";
import { useAgentsContext } from "../../context/AgentsContext";
import { toast } from "sonner";
import { useWsSubscription } from "../../ws/useWsSubscription";
import type { WSEvent } from "../../ws/wsManager";
import { toGatewayUrl } from "../../services/api";
import { isAbortedError } from "../../lib/retry";
import { useConfirmAction } from "../../hooks/useConfirmAction";

export function useMessages() {
  const { confirmAction, confirmationDialog } = useConfirmAction();
  const { user } = useAuth();
  const dealsCtx = useOptionalDealsContext();
  const { leads } = useLeadsContext();
  const { agents } = useAgentsContext();
  const userId = user?.id || "";

  // ─── Membros da empresa ───────────────────────────────────────────────────
  const [companyMembers, setCompanyMembers] = useState<CompanyMember[]>([]);
  const companyId = user?.current_company_id || user?.companies?.[0]?.id;

  useEffect(() => {
    let active = true;
    setCompanyMembers([]);
    if (companyId) {
      void settingsService
        .listCompanyMembers(companyId)
        .then((members) => {
          if (active) setCompanyMembers(members || []);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [companyId]);

  // ─── Canais ───────────────────────────────────────────────────────────────
  const [channels, setChannels] = useState<Channel[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [channelSearch, setChannelSearch] = useState("");
  const [channelFilter, setChannelFilter] = useState<ChannelType | "all" | "archived">("all");

  // ─── Mensagens ────────────────────────────────────────────────────────────
  const [messages, setMessages] = useState<Message[]>([]);
  const [messageText, setMessageText] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [messageSearch, setMessageSearch] = useState("");
  const [isSearchingMessages, setIsSearchingMessages] = useState(false);
  const [searchResults, setSearchResults] = useState<Message[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  // ─── Participantes ────────────────────────────────────────────────────────
  const [fetchedParticipants, setFetchedParticipants] = useState<
    Record<string, { name: string; avatar?: string }>
  >({});

  // ─── Estado de criação de canal ───────────────────────────────────────────
  const [isCreating, setIsCreating] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelType, setNewChannelType] = useState<ChannelType>("group");
  const [newChannelDescription, setNewChannelDescription] = useState("");
  const [newExternalPhone, setNewExternalPhone] = useState("");

  // ─── Estado de busca de participantes ────────────────────────────────────
  const [participantSearch, setParticipantSearch] = useState("");
  const [participantResults, setParticipantResults] = useState<
    Array<{ id: string; name: string; type: string; avatar_url?: string }>
  >([]);
  const [isSearchingParticipants, setIsSearchingParticipants] = useState(false);

  // ─── Estado de carregamento / envio ──────────────────────────────────────
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [messagesError, setMessagesError] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [attachments, setAttachments] = useState<File[]>([]);

  // ─── Templates e métricas ─────────────────────────────────────────────────
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [showMetrics, setShowMetrics] = useState(false);

  // ─── Typing ───────────────────────────────────────────────────────────────
  const [typingUsers, setTypingUsers] = useState<
    Record<string, { userId: string; senderName: string; timeoutId: NodeJS.Timeout }>
  >({});

  // ─── Refs internos ────────────────────────────────────────────────────────
  const normalizedCompanyId = companyId || "";
  const companyIdRef = useRef(normalizedCompanyId);
  companyIdRef.current = normalizedCompanyId;
  const prevCompanyIdRef = useRef(normalizedCompanyId);
  const channelsSeqRef = useRef(0);
  const messagesSeqRef = useRef(0);
  const activeChannelIdRef = useRef(activeChannelId);
  const resolveParticipantNameRef = useRef<(id: string, name?: string) => string>(() => "");
  const lastMarkReadRef = useRef<{ channelId: string; time: number }>({ channelId: "", time: 0 });
  const attemptedParticipantIdsRef = useRef<Set<string>>(new Set());

  const isUsefulParticipantName = useCallback((name: string | undefined, id: string): name is string => {
    const trimmed = name?.trim();
    if (!trimmed || trimmed === id) return false;
    return !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
  }, []);

  useEffect(() => {
    activeChannelIdRef.current = activeChannelId;
  }, [activeChannelId]);

  // ─── Mapa de usuários conhecidos ──────────────────────────────────────────
  const knownUsersMap = useMemo(() => {
    const map = new Map<string, { name: string; avatar?: string }>();

    if (user) map.set(user.id, { name: user.firstname || "Você", avatar: user.avatar_url });
    map.set("aaa000000000000000000001", { name: "Admin (Suporte)" });
    map.set("system", { name: "Sistema" });

    agents.forEach((a) => map.set(a.id, { name: a.name, avatar: a.avatar }));
    leads.forEach((l) => {
      map.set(l.id, { name: l.name, avatar: l.avatar });
      const acct = l.accountId;
      if (acct) map.set(acct, { name: l.name, avatar: l.avatar });
    });
    companyMembers.forEach((m) => map.set(m.account_id, { name: m.name, avatar: m.avatar_url }));

    Object.entries(fetchedParticipants).forEach(([id, data]) => {
      map.set(id, data);
    });

    channels.forEach((c) => {
      c.participants?.forEach((p) => {
        const participant =
          typeof p === "string" ? { id: p, name: p, avatar_url: undefined } : p;
        const known = map.get(participant.id);
        if (participant.name && participant.name !== participant.id) {
          map.set(participant.id, {
            name: participant.name,
            avatar: participant.avatar_url || known?.avatar,
          });
        } else if (participant.avatar_url && known) {
          map.set(participant.id, { ...known, avatar: participant.avatar_url });
        }
      });

      if (c.last_message && isUsefulParticipantName(c.last_message.sender_name, c.last_message.sender_id)) {
        const existing = map.get(c.last_message.sender_id);
        if (!existing || !isUsefulParticipantName(existing.name, c.last_message.sender_id)) {
          map.set(c.last_message.sender_id, {
            name: c.last_message.sender_name.trim(),
            avatar: c.last_message.sender_avatar_url || c.last_message.sender_avatar,
          });
        }
      }
    });

    messages.forEach((m) => {
      if (isUsefulParticipantName(m.sender_name, m.sender_id)) {
        const existing = map.get(m.sender_id);
        if (!existing || !isUsefulParticipantName(existing.name, m.sender_id)) {
          map.set(m.sender_id, {
            name: m.sender_name.trim(),
            avatar: m.sender_avatar_url || m.sender_avatar,
          });
        }
      }
    });

    return map;
  }, [user, agents, leads, channels, messages, companyMembers, fetchedParticipants, isUsefulParticipantName]);

  const knownUsersMapRef = useRef(knownUsersMap);
  knownUsersMapRef.current = knownUsersMap;

  // ─── Resolvers de participante ────────────────────────────────────────────
  const resolveParticipantName = useCallback(
    (id: string, name?: string) => {
      const known = knownUsersMap.get(id);
      if (known && known.name && known.name !== id) return known.name;

      if (
        name &&
        name !== id &&
        !name.includes(id) &&
        !name.startsWith("aaa") &&
        !name.startsWith("bbb") &&
        !name.startsWith("ccc")
      ) {
        return name;
      }

      return id.length > 8 ? id.substring(0, 8) : id;
    },
    [knownUsersMap],
  );

  const resolveParticipantAvatar = useCallback(
    (id: string, fallbackUrl?: string) => {
      const known = knownUsersMap.get(id);
      if (known && known.avatar) return known.avatar;
      return fallbackUrl;
    },
    [knownUsersMap],
  );

  // Mantém ref atualizada para uso dentro de closures de WS
  useEffect(() => {
    resolveParticipantNameRef.current = resolveParticipantName;
  }, [resolveParticipantName]);

  // ─── throttledMarkRead ────────────────────────────────────────────────────
  const throttledMarkRead = useCallback((channelId: string) => {
    const now = Date.now();
    if (
      lastMarkReadRef.current.channelId === channelId &&
      now - lastMarkReadRef.current.time < 3000
    )
      return;
    lastMarkReadRef.current = { channelId, time: now };
    messageService.markRead(channelId).catch(() => {});
  }, []);

  // ─── fetchChannels / fetchMessages / fetchMetrics ─────────────────────────
  const fetchChannels = useCallback(async () => {
    const expectedCompanyId = normalizedCompanyId;
    const seq = ++channelsSeqRef.current;
    const load = async (retried = false): Promise<Channel[]> => {
      try {
        const data = await messageService.listChannels();
        if (companyIdRef.current !== expectedCompanyId || channelsSeqRef.current !== seq) {
          return [];
        }
        const mapped = (data || []).map((c) => ({
          ...c,
          is_pinned: c.pinned_by?.includes(userId) || false,
          is_muted: c.muted_by?.includes(userId) || false,
        }));
        setChannels(mapped);
        return mapped;
      } catch (err) {
        if (!retried && isAbortedError(err as { code?: string; name?: string; message?: string }) && companyIdRef.current === expectedCompanyId && channelsSeqRef.current === seq) {
          return load(true);
        }
        return [];
      }
    };
    return load();
  }, [userId, normalizedCompanyId]);

  const fetchMessages = useCallback(async (channelId: string) => {
    const expectedCompanyId = companyIdRef.current;
    const seq = ++messagesSeqRef.current;
    setMessagesError(false);
    setIsLoadingMessages(true);
    try {
      const data = await messageService.getMessages(channelId, 100, 0);
      if (
        companyIdRef.current !== expectedCompanyId ||
        messagesSeqRef.current !== seq ||
        activeChannelIdRef.current !== channelId
      ) {
        return;
      }
      setMessages(() => data?.messages || []);
      setMessagesError(false);
    } catch {
      if (companyIdRef.current === expectedCompanyId && activeChannelIdRef.current === channelId) {
        setMessagesError(true);
      }
    } finally {
      if (companyIdRef.current === expectedCompanyId && activeChannelIdRef.current === channelId) {
        setIsLoadingMessages(false);
      }
    }
  }, []);

  const fetchMetrics = useCallback(async () => {
    const expectedCompanyId = companyIdRef.current;
    try {
      const res = await messageService.getMetrics();
      if (companyIdRef.current !== expectedCompanyId) return;
      setMetrics(res);
    } catch {}
  }, []);

  useEffect(() => {
    if (prevCompanyIdRef.current === normalizedCompanyId) return;
    prevCompanyIdRef.current = normalizedCompanyId;
    channelsSeqRef.current += 1;
    messagesSeqRef.current += 1;
    activeChannelIdRef.current = null;
    lastMarkReadRef.current = { channelId: "", time: 0 };
    attemptedParticipantIdsRef.current.clear();

    setChannels([]);
    setActiveChannelId(null);
    setMessages([]);
    setMetrics(null);
    setSearchResults([]);
    setHasSearched(false);
    setMessageSearch("");
    setReplyTo(null);
    setEditingMessage(null);
    setAttachments([]);
    setFetchedParticipants({});
    setParticipantResults([]);
    setTypingUsers((prev) => {
      Object.values(prev).forEach((entry) => clearTimeout(entry.timeoutId));
      return {};
    });
  }, [normalizedCompanyId]);

  // ─── Carregamento inicial / por tenant ────────────────────────────────────
  useEffect(() => {
    let isMounted = true;
    const expectedCompanyId = normalizedCompanyId;
    setIsLoading(true);

    fetchChannels()
      .then((loadedChannels) => {
        if (isMounted && companyIdRef.current === expectedCompanyId) {
          setIsLoading(false);
          if (!activeChannelIdRef.current && loadedChannels.length > 0) {
            const firstActive = loadedChannels.find(
              (c) => c.status !== "archived" && c.status !== "closed",
            );
            if (firstActive) setActiveChannelId(firstActive.id);
          }
        }
        if (companyIdRef.current === expectedCompanyId) {
          void fetchMetrics();
        }
      })
      .catch(() => {
        if (isMounted && companyIdRef.current === expectedCompanyId) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [fetchChannels, fetchMetrics, normalizedCompanyId]);

  useEffect(() => {
    if (showMetrics) {
      void fetchMetrics();
    }
  }, [showMetrics, fetchMetrics]);

  // ─── Canal via URL ────────────────────────────────────────────────────────
  const location = useLocation();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const channelIdFromUrl = params.get("channel");
    if (channelIdFromUrl) setActiveChannelId(channelIdFromUrl);
  }, [location.search]);

  // ─── Carregar mensagens ao trocar de canal ────────────────────────────────
  // Ref para scroll — exposto como callback para a page controlar o DOM
  const onChannelLoadedRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!activeChannelId) {
      setIsLoadingMessages(false);
      setMessagesError(false);
      return;
    }

    let isMounted = true;
    const expectedCompanyId = normalizedCompanyId;
    setMessages([]);
    setMessagesError(false);
    setIsLoadingMessages(true);

    const loadChannelMessages = async (retried = false) => {
      try {
        const data = await messageService.getMessages(activeChannelId, 100, 0);
        if (
          isMounted &&
          companyIdRef.current === expectedCompanyId &&
          activeChannelIdRef.current === activeChannelId
        ) {
          setMessages(data?.messages || []);
          setMessagesError(false);
          setIsLoadingMessages(false);
          setTimeout(() => {
            onChannelLoadedRef.current?.();
          }, 50);
        }
      } catch (err) {
        if (!isMounted || companyIdRef.current !== expectedCompanyId || activeChannelIdRef.current !== activeChannelId) {
          return;
        }
        // Em aborts transitórios (ex.: redirecionamento/remount durante carregamento inicial),
        // tenta mais uma vez antes de reportar erro ao operador.
        if (!retried && isAbortedError(err as { code?: string; name?: string; message?: string })) {
          await loadChannelMessages(true);
          return;
        }
        setMessagesError(true);
        setIsLoadingMessages(false);
      }
    };

    void loadChannelMessages();
    throttledMarkRead(activeChannelId);

    return () => {
      isMounted = false;
    };
  }, [activeChannelId, normalizedCompanyId, throttledMarkRead]);

  // ─── Templates ────────────────────────────────────────────────────────────
  useEffect(() => {
    let active = true;
    const expectedCompanyId = normalizedCompanyId;
    messageService
      .listTemplates()
      .then((res) => {
        if (active && companyIdRef.current === expectedCompanyId) {
          setTemplates(res);
        }
      })
      .catch(() => {
        if (active && companyIdRef.current === expectedCompanyId) {
          setTemplates([]);
        }
      });
    return () => {
      active = false;
    };
  }, [normalizedCompanyId]);

  // ─── Busca de participantes (debounce) ────────────────────────────────────
  useEffect(() => {
    if (!participantSearch.trim()) {
      setParticipantResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearchingParticipants(true);
      try {
        const results: Array<{ id: string; name: string; type: string; avatar_url?: string }> = [];
        try {
          const leadsData = await leadService.getAll({ search: participantSearch, limit: 5 });
          if (leadsData?.data) {
            results.push(
              ...leadsData.data.map((l) => ({
                id: l.id,
                name: l.name,
                type: l.is_client ? "Cliente" : "Lead",
                avatar_url: l.avatar,
              })),
            );
          }
        } catch {}
        try {
          const brokersResponse = await brokerService.getAll();
          const brokers = brokersResponse.data?.data || [];
          results.push(
            ...brokers
              .filter((b) => b.name.toLowerCase().includes(participantSearch.toLowerCase()))
              .slice(0, 5)
              .map((b) => ({ id: b.id, name: b.name, type: "Corretor", avatar_url: b.avatar })),
          );
        } catch {}
        setParticipantResults(results);
      } finally {
        setIsSearchingParticipants(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [participantSearch]);

  // ─── Busca de broker/lead por participantId ───────────────────────────────
  const activeChannel = channels.find((c) => c.id === activeChannelId);

  useEffect(() => {
    if (!activeChannel?.participants) return;
    let cancelled = false;

    const fetchAll = async () => {
      for (const p of activeChannel.participants) {
        if (cancelled) return;
        const pId = typeof p === "string" ? p : p.id;
        if (!pId || knownUsersMapRef.current.has(pId) || attemptedParticipantIdsRef.current.has(pId)) {
          continue;
        }
        attemptedParticipantIdsRef.current.add(pId);

        let resolved = false;
        try {
          const brokerResp = await brokerService.getById(pId);
          if (cancelled) {
            attemptedParticipantIdsRef.current.delete(pId);
            return;
          }
          const b = brokerResp.data?.data;
          if (b?.name) {
            setFetchedParticipants((prev) => ({ ...prev, [pId]: { name: b.name, avatar: b.avatar } }));
            resolved = true;
          }
        } catch {
          if (cancelled) {
            attemptedParticipantIdsRef.current.delete(pId);
            return;
          }
        }
        if (resolved) continue;

        try {
          const lead = await leadService.getById(pId);
          if (cancelled) {
            attemptedParticipantIdsRef.current.delete(pId);
            return;
          }
          if (lead?.name) {
            setFetchedParticipants((prev) => ({
              ...prev,
              [pId]: { name: lead.name, avatar: (lead as unknown as Record<string, unknown>).avatar as string | undefined },
            }));
          }
        } catch {
          if (cancelled) {
            attemptedParticipantIdsRef.current.delete(pId);
          }
        }
      }
    };

    void fetchAll();
    return () => { cancelled = true; };
  }, [activeChannel?.participants]);

  // ─── Handler WebSocket ────────────────────────────────────────────────────
  const handleWsEvent = useCallback(
    (event: WSEvent) => {
      const currentChannelId = activeChannelIdRef.current;
      const currentResolveName = resolveParticipantNameRef.current;

      if (event.type === "new_message") {
        const msg = event.payload as unknown as Message;
        if (msg.tenant_id && companyIdRef.current && msg.tenant_id !== companyIdRef.current) {
          return;
        }

        setChannels((prev) => {
          const chIndex = prev.findIndex((c) => c.id === msg.channel_id);
          if (chIndex >= 0) {
            return prev.map((c, idx) =>
              idx === chIndex
                ? {
                    ...c,
                    last_message: msg,
                    updated_at: msg.sent_at,
                    unread_count:
                      msg.channel_id !== currentChannelId && msg.sender_id !== userId
                        ? (c.unread_count || 0) + 1
                        : c.unread_count,
                  }
                : c,
            );
          }
          setTimeout(() => void fetchChannels(), 500);
          return prev;
        });

        if (msg.channel_id === currentChannelId) {
          setMessages((prev) => {
            const matchIdx = prev.findIndex(
              (m) =>
                m.id.startsWith("temp-") &&
                m.sender_id === msg.sender_id &&
                (m.content === msg.content ||
                  (m.content === "Enviando arquivo..." &&
                    msg.sender_id === userId &&
                    (msg.content === "Arquivo enviado" ||
                      msg.content_type === "file" ||
                      (msg.attachments?.length ?? 0) > 0))),
            );
            const filtered = matchIdx >= 0 ? prev.filter((_, idx) => idx !== matchIdx) : prev;
            if (!filtered.some((m) => m.id === msg.id)) {
              return [...filtered, msg];
            }
            return filtered;
          });

          if (msg.sender_id !== userId) {
            throttledMarkRead(currentChannelId);
          }

          setTypingUsers((prev) => {
            const newTyping = { ...prev };
            if (newTyping[msg.sender_id]) {
              clearTimeout(newTyping[msg.sender_id].timeoutId);
              delete newTyping[msg.sender_id];
            }
            return newTyping;
          });
        }
      } else if (event.type === "typing") {
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        const channel_id = typeof payload.channel_id === "string" ? payload.channel_id : "";
        const user_id = typeof payload.user_id === "string" ? payload.user_id : "";
        const sender_name = typeof payload.sender_name === "string" ? payload.sender_name : "";
        if (channel_id === currentChannelId && user_id !== userId) {
          let newTimeoutId: NodeJS.Timeout;
          setTypingUsers((prev) => {
            if (prev[user_id]) {
              clearTimeout(prev[user_id].timeoutId);
            }
            newTimeoutId = setTimeout(() => {
              setTypingUsers((current) => {
                const updated = { ...current };
                delete updated[user_id];
                return updated;
              });
            }, 3000);

            return {
              ...prev,
              [user_id]: {
                userId: user_id,
                senderName: currentResolveName(user_id, sender_name),
                timeoutId: newTimeoutId,
              },
            };
          });
        }
      } else if (event.type === "reaction_added") {
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        const channel_id = typeof payload.channel_id === "string" ? payload.channel_id : "";
        const message_id = typeof payload.message_id === "string" ? payload.message_id : "";
        const emoji = typeof payload.emoji === "string" ? payload.emoji : "";
        const user_id = typeof payload.user_id === "string" ? payload.user_id : "";
        if (channel_id === currentChannelId) {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id === message_id) {
                const currentReactions = m.reactions || [];
                const idx = currentReactions.findIndex((r) => r.emoji === emoji);
                const reactions =
                  idx >= 0
                    ? currentReactions.map((r, i) =>
                        i === idx && !r.user_ids.includes(user_id)
                          ? { ...r, user_ids: [...r.user_ids, user_id] }
                          : r,
                      )
                    : [...currentReactions, { emoji, user_ids: [user_id] }];
                return { ...m, reactions };
              }
              return m;
            }),
          );
        }
      } else if (event.type === "reaction_removed") {
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        const channel_id = typeof payload.channel_id === "string" ? payload.channel_id : "";
        const message_id = typeof payload.message_id === "string" ? payload.message_id : "";
        const emoji = typeof payload.emoji === "string" ? payload.emoji : "";
        const user_id = typeof payload.user_id === "string" ? payload.user_id : "";
        if (channel_id === currentChannelId) {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id === message_id) {
                const reactions = (m.reactions || [])
                  .map((r) =>
                    r.emoji === emoji
                      ? { ...r, user_ids: r.user_ids.filter((id) => id !== user_id) }
                      : r,
                  )
                  .filter((r) => r.user_ids.length > 0);
                return { ...m, reactions };
              }
              return m;
            }),
          );
        }
      } else if (event.type === "messages_read") {
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        const channel_id = typeof payload.channel_id === "string" ? payload.channel_id : "";
        const user_id = typeof payload.user_id === "string" ? payload.user_id : "";
        if (channel_id === currentChannelId && user_id) {
          setMessages((prev) =>
            prev.map((message) => ({
              ...message,
              read_by: (message.read_by || []).includes(user_id)
                ? message.read_by
                : [...(message.read_by || []), user_id],
            })),
          );
        }
      } else if (event.type === "message_pinned" || event.type === "message_unpinned") {
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        const channel_id = typeof payload.channel_id === "string" ? payload.channel_id : "";
        const message_id = typeof payload.message_id === "string" ? payload.message_id : "";
        if (channel_id === currentChannelId) {
          setMessages((prev) =>
            prev.map((message) =>
              message.id === message_id
                ? { ...message, is_pinned: event.type === "message_pinned" }
                : message,
            ),
          );
        }
      } else if (event.type === "channel_created") {
        const ch = normalizeMessageChannel(event.payload as unknown as Channel);
        setChannels((prev) => {
          if (!prev.find((c) => c.id === ch.id)) {
            return [ch, ...prev];
          }
          return prev;
        });
        void messageService.getChannel(ch.id).then((channel) => {
          setChannels((current) =>
            current.map((item) =>
              item.id === channel.id
                ? {
                    ...item,
                    participants: channel.participants,
                    participant_profiles: channel.participant_profiles,
                  }
                : item,
            ),
          );
        }).catch(() => {});
      } else if (event.type === "message_edited") {
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        const channel_id = typeof payload.channel_id === "string" ? payload.channel_id : "";
        const message_id = typeof payload.message_id === "string" ? payload.message_id : "";
        const content = typeof payload.content === "string" ? payload.content : "";
        if (channel_id === currentChannelId) {
          setMessages((prev) =>
            prev.map((m) => (m.id === message_id ? { ...m, content, is_edited: true } : m)),
          );
        }
      } else if (event.type === "message_deleted") {
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        const channel_id = typeof payload.channel_id === "string" ? payload.channel_id : "";
        const message_id = typeof payload.message_id === "string" ? payload.message_id : "";
        if (channel_id === currentChannelId) {
          setMessages((prev) => prev.filter((m) => m.id !== message_id));
        }
      } else if (event.type === "channel_removed") {
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        const channel_id = typeof payload.channel_id === "string" ? payload.channel_id : "";
        setChannels((prev) => prev.filter((c) => c.id !== channel_id));
        if (channel_id === currentChannelId) {
          setActiveChannelId(null);
          setMessages([]);
        }
      } else if (event.type === "channel_updated") {
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        const channel_id = typeof payload.channel_id === "string" ? payload.channel_id : "";
        const status = typeof payload.status === "string" ? (payload.status as Channel["status"]) : undefined;
        if (status) {
          setChannels((prev) =>
            prev.map((c) => (c.id === channel_id ? { ...c, status } : c)),
          );
        }
      } else if (event.type === "whatsapp_session_changed") {
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        const rawStatus = typeof payload.status === "string" ? payload.status.trim().toUpperCase() : "";
        if (rawStatus) {
          setChannels((prev) =>
            prev.map((c) => (c.type === "whatsapp" ? { ...c, session_status: rawStatus } : c)),
          );
        }
      } else if (event.type === "participant_added") {
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        const channel_id = typeof payload.channel_id === "string" ? payload.channel_id : "";
        const participant_id = typeof payload.participant_id === "string" ? payload.participant_id : "";
        setChannels((prev) =>
          prev.map((c) => {
            if (
              c.id === channel_id &&
              !c.participants.some(
                (p) => (typeof p === "string" ? p : p.id) === participant_id,
              )
            ) {
              return {
                ...c,
                participants: [
                  ...c.participants,
                  { id: participant_id, name: participant_id, role: "member" as const, joined_at: "" },
                ],
              };
            }
            return c;
          }),
        );
      } else if (event.type === "participant_removed") {
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        const channel_id = typeof payload.channel_id === "string" ? payload.channel_id : "";
        const participant_id = typeof payload.participant_id === "string" ? payload.participant_id : "";
        setChannels((prev) =>
          prev.map((c) => {
            if (c.id === channel_id) {
              return {
                ...c,
                participants: c.participants.filter(
                  (p) => (typeof p === "string" ? p : p.id) !== participant_id,
                ),
              };
            }
            return c;
          }),
        );
      }
    },
    [userId, throttledMarkRead, fetchChannels],
  );

  useWsSubscription("*", handleWsEvent);

  const resolveChannelName = useCallback(
    (channel: Channel): string => {
      if (!channel) return "Conversa";
      if (channel.type === "direct") {
        const other = getOtherChannelParticipant(channel, userId);
        if (other) return resolveParticipantName(other.id, other.name);
        return channel.name || "Conversa";
      }
      const rawName = (channel.name || "").trim();
      const dealMatch = /^Negociação\s+([0-9a-f-]{8,})$/i.exec(rawName);
      const dealId = channel.entity_id || dealMatch?.[1] || "";
      if ((channel.type === "deal" || dealMatch) && dealId) {
        const dtoDeal = dealsCtx?.dealDTOs?.find((d) => d.id === dealId);
        const label = dtoDeal?.display_id;
        if (label) return `Negociação · ${label}`;
        if (dealMatch) return `Negociação #${dealId.slice(0, 8)}`;
      }
      return rawName || "Conversa";
    },
    [userId, resolveParticipantName, dealsCtx?.dealDTOs],
  );

  // ─── Canais filtrados ─────────────────────────────────────────────────────
  const filteredChannels = useMemo(() => {
    let list = channels;
    if (channelFilter === "archived") {
      list = list.filter((c) => c.status === "archived");
    } else {
      list = list.filter((c) => c.status !== "archived" && c.status !== "closed");
      if (channelFilter !== "all") {
        list = list.filter((c) => c.type === channelFilter);
      }
    }

    if (channelSearch.trim()) {
      const q = channelSearch.toLowerCase();
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          resolveChannelName(c).toLowerCase().includes(q) ||
          c.participants.some((p) =>
            resolveParticipantName(
              typeof p === "string" ? p : p.id,
              typeof p === "string" ? p : p.name,
            )
              .toLowerCase()
              .includes(q),
          ) ||
          c.last_message?.content.toLowerCase().includes(q),
      );
    }
    return [...list].sort((a, b) => {
      if (a.is_pinned && !b.is_pinned) return -1;
      if (!a.is_pinned && b.is_pinned) return 1;
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    });
  }, [channels, channelFilter, channelSearch, resolveChannelName, resolveParticipantName]);

  // ─── Dados derivados do canal ativo ──────────────────────────────────────
  const activeChannelParticipant = activeChannel
    ? getOtherChannelParticipant(activeChannel, userId)
    : undefined;

  const activeChannelAvatar = activeChannelParticipant
    ? resolveParticipantAvatar(activeChannelParticipant.id, activeChannelParticipant.avatar_url)
    : activeChannel?.avatar_url;

  const channelDisplayName = useMemo(() => {
    if (!activeChannel) return "";
    return resolveChannelName(activeChannel);
  }, [activeChannel, resolveChannelName]);

  const channelTypeCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: channels.filter((c) => c.status !== "archived" && c.status !== "closed").length,
    };
    let archivedCount = 0;
    for (const c of channels) {
      if (c.status === "archived") {
        archivedCount++;
      } else if (c.status !== "closed") {
        counts[c.type] = (counts[c.type] || 0) + 1;
      }
    }
    counts["archived"] = archivedCount;
    return counts;
  }, [channels]);

  const totalUnread = useMemo(
    () => channels.reduce((sum, c) => sum + (c.unread_count || 0), 0),
    [channels],
  );

  // ─── Attachment helpers ───────────────────────────────────────────────────
  const getAttachmentUrl = (url: string) => toGatewayUrl(url);

  const resolveAttachmentUrl = useCallback(
    (att: Attachment) => {
      let rawUrl = att.url || "";
      if (activeChannelId && /toca-message-attachments/i.test(rawUrl)) {
        const clean = rawUrl.split("#")[0]?.split("?")[0] || rawUrl;
        const filename = clean.split("/").pop();
        if (filename) {
          rawUrl = "/api/v1/channels/" + activeChannelId + "/messages/attachments/" + encodeURIComponent(filename) + "/download";
        }
      }
      return getAttachmentUrl(rawUrl);
    },
    [activeChannelId],
  );

  // ─── handleSelectChannel ─────────────────────────────────────────────────
  const handleSelectChannel = useCallback(
    (id: string) => {
      if (id === activeChannelId) return;
      setActiveChannelId(id);
      setMessages([]);
      setReplyTo(null);
      setEditingMessage(null);
      setMessageText("");
      setShowMetrics(false);
    },
    [activeChannelId],
  );

  // ─── handleCreateChannel ─────────────────────────────────────────────────
  const handleCreateChannel = async () => {
    if (!newChannelName.trim()) return;
    setIsLoading(true);
    try {
      const newChannel = await messageService.createChannel({
        name: newChannelName.trim(),
        type: newChannelType,
        description: newChannelDescription.trim() || undefined,
        external_phone: newChannelType === "whatsapp" && newExternalPhone.trim() ? newExternalPhone.trim() : undefined,
      });
      setNewChannelName("");
      setNewChannelDescription("");
      setNewExternalPhone("");
      setIsCreating(false);

      setChannels((prev) => {
        if (!prev.find((c) => c.id === newChannel.id)) {
          return [newChannel, ...prev];
        }
        return prev;
      });

      setActiveChannelId(newChannel.id);
      setMessages([]);
      toast.success("Canal criado!");
    } catch {
      toast.error("Erro ao criar canal");
    } finally {
      setIsLoading(false);
    }
  };

  // ─── handleSendMessage ────────────────────────────────────────────────────
  const handleSendMessage = async (scrollToBottom: () => void) => {
    const text = messageText.trim();
    if (!text && attachments.length === 0) return;
    if (!activeChannelId) return;

    setIsSending(true);
    const tempText = messageText;
    const currentAttachments = [...attachments];

    setMessageText("");
    setAttachments([]);

    const optimistic: Message = {
      id: "temp-" + Date.now(),
      channel_id: activeChannelId,
      tenant_id: "",
      sender_id: userId,
      sender_name: user?.firstname || user?.email?.split("@")[0] || "Você",
      content: text || "Enviando arquivo...",
      content_type: currentAttachments.length > 0 ? "file" : "text",
      reply_to: replyTo
        ? { id: replyTo.id, sender_name: replyTo.sender_name, content: replyTo.content }
        : undefined,
      sent_at: new Date().toISOString(),
      read_by: [userId],
    };
    setMessages((prev) => [...prev, optimistic]);
    setReplyTo(null);
    setEditingMessage(null);
    scrollToBottom();

    try {
      let finalAttachments: Attachment[] = [];
      if (currentAttachments.length > 0) {
        setIsUploading(true);
        const uploadPromises = currentAttachments.map((file) =>
          messageService.uploadAttachment(activeChannelId, file),
        );
        finalAttachments = await Promise.all(uploadPromises);
        setIsUploading(false);
      }

      const sentMsg = await messageService.sendMessage(activeChannelId, {
        content: text || (finalAttachments.length > 0 ? "Arquivo enviado" : ""),
        reply_to_id: replyTo?.id,
        content_type: finalAttachments.length > 0 ? "file" : "text",
        attachments: finalAttachments.length > 0 ? finalAttachments : undefined,
      });
      setMessages((prev) => {
        const alreadyPresent = prev.some((m) => m.id === sentMsg.id);
        if (alreadyPresent) {
          return prev.filter((m) => m.id !== optimistic.id);
        }
        return prev.map((m) => (m.id === optimistic.id ? sentMsg : m));
      });

      setChannels((prev) =>
        prev.map((c) =>
          c.id === activeChannelId ? { ...c, last_message: sentMsg, updated_at: sentMsg.sent_at } : c,
        ),
      );
    } catch {
      toast.error("Erro ao enviar mensagem");
      setMessageText(tempText);
      setAttachments(currentAttachments);
      setIsUploading(false);
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
    } finally {
      setIsSending(false);
    }
  };

  // ─── handleEditMessage ────────────────────────────────────────────────────
  const handleEditMessage = async () => {
    if (!editingMessage || !messageText.trim() || !activeChannelId) return;
    try {
      await messageService.editMessage(activeChannelId, editingMessage.id, messageText.trim());
      setEditingMessage(null);
      setMessageText("");
      fetchMessages(activeChannelId);
      toast.success("Mensagem editada");
    } catch {
      toast.error("Erro ao editar mensagem");
    }
  };

  // ─── handleDeleteMessage ──────────────────────────────────────────────────
  const handleDeleteMessage = useCallback(
    (msg: Message, setContextMenu: (m: Message | null) => void) => {
      if (!activeChannelId) return;
      const channelId = activeChannelId;
      confirmAction(
        "Apagar esta mensagem? Esta ação não pode ser desfeita.",
        async () => {
          try {
            await messageService.deleteMessage(channelId, msg.id);
            setContextMenu(null);
            setMessages((prev) => prev.filter((message) => message.id !== msg.id));
            toast.success("Mensagem apagada.");
          } catch (error) {
            toast.error("Não foi possível apagar a mensagem.");
            throw error;
          }
        },
        { title: "Apagar mensagem", confirmLabel: "Apagar", variant: "danger" },
      );
    },
    [activeChannelId, confirmAction],
  );

  // ─── handleSearchMessages ─────────────────────────────────────────────────
  const handleSearchMessages = useCallback(async (query: string) => {
    if (!query.trim()) {
      setSearchResults([]);
      setHasSearched(false);
      return;
    }
    setIsSearchingMessages(true);
    setHasSearched(true);
    try {
      const results = await messageService.searchMessages(query);
      setSearchResults(results);
    } catch {
      setSearchResults([]);
    } finally {
      setIsSearchingMessages(false);
    }
  }, []);

  // ─── handleAddParticipant ─────────────────────────────────────────────────
  const handleAddParticipant = async (participantId: string) => {
    if (!activeChannelId) return;
    try {
      await messageService.addParticipant(activeChannelId, { participant_id: participantId });
      setParticipantSearch("");
      setParticipantResults([]);
      await fetchChannels();
      toast.success("Participante adicionado!");
    } catch {
      toast.error("Erro ao adicionar participante");
    }
  };

  // ─── handleRemoveParticipant ──────────────────────────────────────────────
  const handleRemoveParticipant = async (participantId: string) => {
    if (!activeChannelId) return;
    try {
      await messageService.removeParticipant(activeChannelId, participantId);
      await fetchChannels();
      toast.success("Participante removido");
    } catch {
      toast.error("Erro ao remover participante");
    }
  };

  // ─── handleTogglePin/Mute/Archive/Close channel ───────────────────────────
  const handleTogglePinChannel = async () => {
    if (!activeChannel) return;
    try {
      await messageService.togglePinChannel(activeChannel.id, !activeChannel.is_pinned);
      await fetchChannels();
    } catch {}
  };

  const handleToggleMuteChannel = async () => {
    if (!activeChannel) return;
    try {
      await messageService.toggleMuteChannel(activeChannel.id, !activeChannel.is_muted);
      await fetchChannels();
    } catch {}
  };

  const handleArchiveChannel = async (setShowDetails: (v: boolean) => void) => {
    if (!activeChannel) return;
    try {
      await messageService.updateChannelStatus(activeChannel.id, "archived");
      setShowDetails(false);
      await fetchChannels();
      toast.success("Canal arquivado");
    } catch {
      toast.error("Erro ao arquivar canal");
    }
  };

  const handleCloseChannel = async (setShowDetails: (v: boolean) => void) => {
    if (!activeChannel) return;
    try {
      await messageService.updateChannelStatus(activeChannel.id, "closed");
      setShowDetails(false);
      await fetchChannels();
      toast.success("Canal encerrado");
    } catch {
      toast.error("Erro ao encerrar canal");
    }
  };

  // ─── handleTogglePin / handleReaction ─────────────────────────────────────
  const handleTogglePin = async (msg: Message) => {
    if (!activeChannelId) return;
    try {
      await messageService.togglePinMessage(activeChannelId, msg.id, !msg.is_pinned);
      fetchMessages(activeChannelId);
    } catch {
      toast.error("Erro ao fixar mensagem");
    }
  };

  const handleReaction = async (msg: Message, emoji: string) => {
    if (!activeChannelId) return;
    const existing = msg.reactions?.find((r) => r.emoji === emoji);
    try {
      if (existing?.user_ids.includes(userId)) {
        await messageService.removeReaction(activeChannelId, msg.id, emoji);
      } else {
        await messageService.addReaction(activeChannelId, msg.id, emoji);
      }
      fetchMessages(activeChannelId);
    } catch {}
  };

  return {
    // confirmação
    confirmationDialog,

    // usuário
    userId,

    // canais
    channels,
    filteredChannels,
    activeChannel,
    activeChannelId,
    setActiveChannelId,
    handleSelectChannel,
    channelFilter,
    setChannelFilter,
    channelSearch,
    setChannelSearch,
    channelTypeCounts,
    totalUnread,
    isCreating,
    setIsCreating,
    newChannelName,
    setNewChannelName,
    newChannelDescription,
    setNewChannelDescription,
    newChannelType,
    setNewChannelType,
    newExternalPhone,
    setNewExternalPhone,
    handleCreateChannel,
    isLoading,
    fetchChannels,

    // mensagens
    messages,
    isLoadingMessages,
    messagesError,
    isSending,
    messageText,
    setMessageText,
    replyTo,
    setReplyTo,
    editingMessage,
    setEditingMessage,
    messageSearch,
    setMessageSearch,
    isSearchingMessages,
    searchResults,
    setSearchResults,
    hasSearched,
    setHasSearched,
    handleSendMessage,
    handleEditMessage,
    handleDeleteMessage,
    handleSearchMessages,
    handleTogglePin,
    handleReaction,
    fetchMessages,

    // participantes
    resolveParticipantName,
    resolveParticipantAvatar,
    resolveChannelName,
    channelDisplayName,
    activeChannelAvatar,
    typingUsers,

    // participantes do canal
    participantSearch,
    setParticipantSearch,
    participantResults,
    setParticipantResults,
    isSearchingParticipants,
    handleAddParticipant,
    handleRemoveParticipant,

    // canal — ações
    handleTogglePinChannel,
    handleToggleMuteChannel,
    handleArchiveChannel,
    handleCloseChannel,

    // uploads
    isUploading,
    attachments,
    setAttachments,
    resolveAttachmentUrl,

    // templates e métricas
    templates,
    metrics,
    showMetrics,
    setShowMetrics,

    // callback de scroll pós-carregamento (a page registra via ref)
    onChannelLoadedRef,
  };
}
