import { useConfirmAction } from "../hooks/useConfirmAction";
import { useLongPress } from "../hooks/useLongPress";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useLocation } from "react-router";
import { MessageSquare, Plus } from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import {
  messageService,
  normalizeMessageChannel,
  getOtherChannelParticipant,
  type Channel,
  type Message,
  type ChannelType,
  type Attachment,
} from "../services/message.service";
import { leadService } from "../services/lead.service";
import { brokerService } from "../services/broker.service";
import { settingsService, type CompanyMember } from "../services/settings.service";
import { useAuth } from "../context/AuthContext";
import { useLeadsContext } from "../context/LeadsContext";
import { useAgentsContext } from "../context/AgentsContext";
import { toast } from "sonner";
import { useWsSubscription } from "../ws/useWsSubscription";
import { getAccessToken, toGatewayUrl, withGatewayToken } from "../services/api";
import { DocumentViewerDialog } from "../components/DocumentViewerDialog";
import { Button } from "../ui/button";

import { ChannelSidebar } from "./Messages/ChannelSidebar";
import { MetricsPanel, SearchResultsPanel } from "./Messages/StatusPanels";
import { ChatHeader } from "./Messages/components/ChatHeader";
import { MessageList } from "./Messages/components/MessageList";
import { MessageInput } from "./Messages/components/MessageInput";
import { ChannelDetailsPanel } from "./Messages/components/ChannelDetailsPanel";
import { MessageContextMenu } from "./Messages/components/MessageContextMenu";

export function Messages() {
  const { confirmAction, confirmationDialog } = useConfirmAction();
  const { user } = useAuth();
  const { leads } = useLeadsContext();
  const { agents } = useAgentsContext();
  const userId = user?.id || "";

  const [companyMembers, setCompanyMembers] = useState<CompanyMember[]>([]);

  const companyId = user?.current_company_id || user?.companies?.[0]?.id;
  useEffect(() => {
    let active = true;
    setCompanyMembers([]);
    if (companyId) {
      void settingsService.listCompanyMembers(companyId)
        .then(members => { if (active) setCompanyMembers(members || []); })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [companyId]);

  const [channels, setChannels] = useState<Channel[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [channelSearch, setChannelSearch] = useState("");
  const [channelFilter, setChannelFilter] = useState<ChannelType | "all" | "archived">("all");

  const [messages, setMessages] = useState<Message[]>([]);
  const [messageText, setMessageText] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [messageSearch, setMessageSearch] = useState("");
  const [isSearchingMessages, setIsSearchingMessages] = useState(false);
  const [searchResults, setSearchResults] = useState<Message[]>([]);

  const [fetchedParticipants, setFetchedParticipants] = useState<Record<string, { name: string; avatar?: string }>>({});

  const knownUsersMap = useMemo(() => {
    const map = new Map<string, { name: string; avatar?: string }>();

    if (user) map.set(user.id, { name: user.firstname || "Você", avatar: user.avatar_url });
    map.set("aaa000000000000000000001", { name: "Admin (Suporte)" });
    map.set("system", { name: "Sistema" });

    agents.forEach((a) => map.set(a.id, { name: a.name, avatar: a.avatar }));
    leads.forEach((l) => {
      map.set(l.id, { name: l.name, avatar: (l as any).avatar });
      const acct = (l as any).account_id as string | undefined;
      if (acct) map.set(acct, { name: l.name, avatar: (l as any).avatar });
    });
    companyMembers.forEach((m) => map.set(m.account_id, { name: m.name, avatar: m.avatar_url }));

    Object.entries(fetchedParticipants).forEach(([id, data]) => {
      map.set(id, data);
    });

    channels.forEach((c) => {
      c.participants?.forEach((p) => {
        const participant = typeof p === "string" ? { id: p, name: p, avatar_url: undefined } : p;
        const known = map.get(participant.id);
        if (participant.name && participant.name !== participant.id) {
          map.set(participant.id, { name: participant.name, avatar: participant.avatar_url || known?.avatar });
        } else if (participant.avatar_url && known) {
          map.set(participant.id, { ...known, avatar: participant.avatar_url });
        }
      });

      if (c.last_message) {
        if (!map.has(c.last_message.sender_id) || map.get(c.last_message.sender_id)?.name === c.last_message.sender_id) {
          map.set(c.last_message.sender_id, { name: c.last_message.sender_name, avatar: c.last_message.sender_avatar_url || c.last_message.sender_avatar });
        }
      }
    });

    messages.forEach((m) => {
      if (!map.has(m.sender_id) || map.get(m.sender_id)?.name === m.sender_id) {
        map.set(m.sender_id, { name: m.sender_name, avatar: m.sender_avatar_url || m.sender_avatar });
      }
    });

    return map;
  }, [user, agents, leads, channels, messages, companyMembers, fetchedParticipants]);

  const resolveParticipantName = useCallback(
    (id: string, name?: string) => {
      const known = knownUsersMap.get(id);
      if (known && known.name && known.name !== id) return known.name;

      if (name && name !== id && !name.includes(id) && !name.startsWith("aaa") && !name.startsWith("bbb") && !name.startsWith("ccc")) {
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

  const [showDetails, setShowDetails] = useState(false);
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const participantSearchRef = useRef<HTMLInputElement>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showMetrics, setShowMetrics] = useState(false);
  const [metrics, setMetrics] = useState<any>(null);
  const [templates, setTemplates] = useState<any[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [attachments, setAttachments] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [emojiCategory, setEmojiCategory] = useState(0);
  const [isCreating, setIsCreating] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [contextMenu, setContextMenu] = useState<Message | null>(null);
  const menuOpener = useRef<HTMLElement | null>(null);
  const menuFocusComposer = useRef(false);
  const longPressTarget = useRef<Message | null>(null);
  const longPress = useLongPress(() => {
    if (!longPressTarget.current) return;
    menuOpener.current = null;
    menuFocusComposer.current = false;
    setContextMenu(longPressTarget.current);
  });
  const [viewer, setViewer] = useState<{ url: string; title?: string; contentType?: string | null } | null>(null);

  const [autocomplete, setAutocomplete] = useState<{
    type: "mention" | "hashtag" | "command" | null;
    query: string;
    position: number;
    results: any[];
  }>({ type: null, query: "", position: 0, results: [] });

  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelType, setNewChannelType] = useState<ChannelType>("group");
  const [newChannelDescription, setNewChannelDescription] = useState("");

  const [isAddingParticipant, setIsAddingParticipant] = useState(false);
  useEffect(() => { if (isAddingParticipant) participantSearchRef.current?.focus(); }, [isAddingParticipant]);
  const [participantSearch, setParticipantSearch] = useState("");
  const [participantResults, setParticipantResults] = useState<Array<{ id: string; name: string; type: string; avatar_url?: string }>>([]);
  const [isSearchingParticipants, setIsSearchingParticipants] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeChannel = channels.find((c) => c.id === activeChannelId);

  useEffect(() => {
    if (!activeChannel?.participants) return;

    activeChannel.participants.forEach(async (p) => {
      const pId = typeof p === "string" ? p : p.id;
      if (knownUsersMap.has(pId)) return;
      if (fetchedParticipants[pId]) return;
      setFetchedParticipants((prev) => ({ ...prev, [pId]: { name: pId } }));

      try {
        const brokerResp = await brokerService.getById(pId);
        const b = brokerResp.data?.data || (brokerResp.data as any) || (brokerResp as any).data;
        if (b && b.name) {
          setFetchedParticipants((prev) => ({ ...prev, [pId]: { name: b.name, avatar: b.avatar } }));
          return;
        }
      } catch {
        try {
          const leadResp = await leadService.getById(pId);
          const l = (leadResp as any).data || leadResp;
          if (l && l.name) {
            setFetchedParticipants((prev) => ({ ...prev, [pId]: { name: l.name, avatar: l.avatar } }));
          }
        } catch {
        }
      }
    });
  }, [activeChannel?.participants, knownUsersMap, fetchedParticipants]);

  const activeChannelParticipant = activeChannel ? getOtherChannelParticipant(activeChannel, userId) : undefined;
  const activeChannelAvatar = activeChannelParticipant
    ? resolveParticipantAvatar(activeChannelParticipant.id, activeChannelParticipant.avatar_url)
    : activeChannel?.avatar_url;

  const [typingUsers, setTypingUsers] = useState<Record<string, { userId: string; senderName: string; timeoutId: NodeJS.Timeout }>>({});

  const activeChannelIdRef = useRef(activeChannelId);
  const resolveParticipantNameRef = useRef(resolveParticipantName);
  const lastMarkReadRef = useRef<{ channelId: string; time: number }>({ channelId: "", time: 0 });

  const throttledMarkRead = useCallback(
    (channelId: string) => {
      const now = Date.now();
      if (lastMarkReadRef.current.channelId === channelId && now - lastMarkReadRef.current.time < 3000) return;
      lastMarkReadRef.current = { channelId, time: now };
      messageService.markRead(channelId).catch(() => { });
    },
    [],
  );

  useEffect(() => {
    activeChannelIdRef.current = activeChannelId;
  }, [activeChannelId]);

  useEffect(() => {
    resolveParticipantNameRef.current = resolveParticipantName;
  }, [resolveParticipantName]);

  const channelDisplayName = useMemo(() => {
    if (!activeChannel) return "";
    if (activeChannel.type !== "direct") return activeChannel.name || "Conversa";
    const other = getOtherChannelParticipant(activeChannel, userId);
    if (other) return resolveParticipantName(other.id, other.name);
    return activeChannel.name || "Conversa";
  }, [activeChannel, userId, resolveParticipantName]);


  const handleWsEvent = useCallback(
    (event: any) => {
      const currentChannelId = activeChannelIdRef.current;
      const currentResolveName = resolveParticipantNameRef.current;

      if (event.type === "new_message") {
        const msg = event.payload as Message;

        setChannels((prev) => {
          const newChannels = [...prev];
          const chIndex = newChannels.findIndex((c) => c.id === msg.channel_id);
          if (chIndex >= 0) {
            newChannels[chIndex].last_message = msg;
            newChannels[chIndex].updated_at = msg.sent_at;
            if (msg.channel_id !== currentChannelId && msg.sender_id !== userId) {
              newChannels[chIndex].unread_count = (newChannels[chIndex].unread_count || 0) + 1;
            }
          } else {
            setTimeout(() => fetchChannels(), 500);
          }
          return newChannels;
        });

        if (msg.channel_id === currentChannelId) {
          setMessages((prev) => {
            const filtered = prev.filter((m) => !(m.id.startsWith("temp-") && m.content === msg.content));
            if (!filtered.find((m) => m.id === msg.id)) {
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
        const { channel_id, user_id, sender_name } = event.payload;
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
              [user_id]: { userId: user_id, senderName: currentResolveName(user_id, sender_name), timeoutId: newTimeoutId },
            };
          });
        }
      } else if (event.type === "reaction_added") {
        const { channel_id, message_id, emoji, user_id } = event.payload;
        if (channel_id === currentChannelId) {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id === message_id) {
                const reactions = [...(m.reactions || [])];
                const existing = reactions.find((r) => r.emoji === emoji);
                if (existing) {
                  if (!existing.user_ids.includes(user_id)) {
                    existing.user_ids.push(user_id);
                  }
                } else {
                  reactions.push({ emoji, user_ids: [user_id] });
                }
                return { ...m, reactions };
              }
              return m;
            }),
          );
        }
      } else if (event.type === "reaction_removed") {
        const { channel_id, message_id, emoji, user_id } = event.payload;
        if (channel_id === currentChannelId) {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id === message_id) {
                let reactions = [...(m.reactions || [])];
                const existing = reactions.find((r) => r.emoji === emoji);
                if (existing) {
                  existing.user_ids = existing.user_ids.filter((id) => id !== user_id);
                  if (existing.user_ids.length === 0) {
                    reactions = reactions.filter((r) => r.emoji !== emoji);
                  }
                }
                return { ...m, reactions };
              }
              return m;
            }),
          );
        }
      } else if (event.type === "messages_read") {
        const { channel_id, user_id } = event.payload;
        if (channel_id === currentChannelId && user_id) {
          setMessages((prev) =>
            prev.map((message) => ({
              ...message,
              read_by: (message.read_by || []).includes(user_id) ? message.read_by : [...(message.read_by || []), user_id],
            })),
          );
        }
      } else if (event.type === "message_pinned" || event.type === "message_unpinned") {
        const { channel_id, message_id } = event.payload;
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
        const ch = normalizeMessageChannel(event.payload as Channel);
        setChannels((prev) => {
          if (!prev.find((c) => c.id === ch.id)) {
            return [ch, ...prev];
          }
          return prev;
        });
        void messageService.getChannel(ch.id).then((channel) => {
          setChannels((current) => current.map((item) => item.id === channel.id ? { ...item, participants: channel.participants, participant_profiles: channel.participant_profiles } : item));
        }).catch(() => {});
      } else if (event.type === "message_edited") {
        const { channel_id, message_id, content } = event.payload;
        if (channel_id === currentChannelId) {
          setMessages((prev) => prev.map((m) => (m.id === message_id ? { ...m, content, is_edited: true } : m)));
        }
      } else if (event.type === "message_deleted") {
        const { channel_id, message_id } = event.payload;
        if (channel_id === currentChannelId) {
          setMessages((prev) => prev.filter((m) => m.id !== message_id));
        }
      } else if (event.type === "channel_removed") {
        const { channel_id } = event.payload;
        setChannels((prev) => prev.filter((c) => c.id !== channel_id));
        if (channel_id === currentChannelId) {
          setActiveChannelId(null);
          setMessages([]);
        }
      } else if (event.type === "channel_updated") {
        const { channel_id, status } = event.payload;
        if (status) {
          setChannels((prev) => prev.map((c) => (c.id === channel_id ? { ...c, status } : c)));
        }
      } else if (event.type === "participant_added") {
        const { channel_id, participant_id } = event.payload;
        setChannels((prev) =>
          prev.map((c) => {
            if (c.id === channel_id && !c.participants.some((p) => (typeof p === "string" ? p : p.id) === participant_id)) {
              return { ...c, participants: [...c.participants, { id: participant_id, name: participant_id, role: "member" as const, joined_at: "" }] };
            }
            return c;
          }),
        );
      } else if (event.type === "participant_removed") {
        const { channel_id, participant_id } = event.payload;
        setChannels((prev) =>
          prev.map((c) => {
            if (c.id === channel_id) {
              return { ...c, participants: c.participants.filter((p) => (typeof p === "string" ? p : p.id) !== participant_id) };
            }
            return c;
          }),
        );
      }
    },
    [userId, throttledMarkRead],
  );

  useWsSubscription("*", handleWsEvent);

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
      list = list.filter((c) => c.name.toLowerCase().includes(q) || c.participants.some((p) => resolveParticipantName(typeof p === "string" ? p : p.id, typeof p === "string" ? p : p.name).toLowerCase().includes(q)) || c.last_message?.content.toLowerCase().includes(q));
    }
    return [...list].sort((a, b) => {
      if (a.is_pinned && !b.is_pinned) return -1;
      if (!a.is_pinned && b.is_pinned) return 1;
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    });
  }, [channels, channelFilter, channelSearch, resolveParticipantName]);

  const messagesWithDates = useMemo(() => {
    const result: Array<{ type: "date"; date: string } | { type: "message"; msg: Message }> = [];
    let lastDate = "";
    for (const msg of messages) {
      const date = new Date(msg.sent_at).toDateString();
      if (date !== lastDate) {
        result.push({ type: "date", date: msg.sent_at });
        lastDate = date;
      }
      result.push({ type: "message", msg });
    }
    return result;
  }, [messages]);

  const fetchChannels = useCallback(
    async () => {
      try {
        const data = await messageService.listChannels();
        const mapped = (data || []).map((c) => ({
          ...c,
          is_pinned: c.pinned_by?.includes(userId) || false,
          is_muted: c.muted_by?.includes(userId) || false,
        }));
        setChannels(mapped);
        return mapped;
      } catch {
        return [];
      }
    },
    [userId],
  );

  const fetchMessages = useCallback(async (channelId: string) => {
    try {
      const data = await messageService.getMessages(channelId, 100, 0);
      setMessages(() => data?.messages || []);
    } catch {
    }
  }, []);

  const fetchMetrics = useCallback(async () => {
    try {
      const res = await messageService.getMetrics();
      setMetrics(res);
    } catch {
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);

    fetchChannels()
      .then((loadedChannels) => {
        if (isMounted) {
          setIsLoading(false);
          if (!activeChannelIdRef.current && loadedChannels.length > 0) {
            const firstActive = loadedChannels.find((c) => c.status !== "archived" && c.status !== "closed");
            if (firstActive) {
              setActiveChannelId(firstActive.id);
            }
          }
        }
        fetchMetrics();
      })
      .catch(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [fetchChannels, fetchMetrics]);

  const location = useLocation();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const channelIdFromUrl = params.get("channel");
    if (channelIdFromUrl) {
      setActiveChannelId(channelIdFromUrl);
    }
  }, [location.search]);

  useEffect(() => {
    if (!activeChannelId) return;

    let isMounted = true;

    messageService
      .getMessages(activeChannelId, 100, 0)
      .then((data) => {
        if (isMounted) {
          setMessages(data?.messages || []);
          setTimeout(() => {
            messagesEndRef.current?.scrollIntoView({ behavior: "auto" });
          }, 50);
        }
      })
      .catch(() => { });

    throttledMarkRead(activeChannelId);

    return () => {
      isMounted = false;
    };
  }, [activeChannelId, throttledMarkRead]);

  useEffect(() => {
    if (!messageText) {
      setAutocomplete({ type: null, query: "", position: 0, results: [] });
      return;
    }

    const cursorPosition = textareaRef.current?.selectionStart || messageText.length;
    const textBeforeCursor = messageText.slice(0, cursorPosition);

    const mentionMatch = textBeforeCursor.match(/(?:^|\s)@(\w*)$/);
    const hashtagMatch = textBeforeCursor.match(/(?:^|\s)#(\w*)$/);
    const commandMatch = textBeforeCursor.match(/^(\/\w*)$/);

    let type: "mention" | "hashtag" | "command" | null = null;
    let query = "";

    if (commandMatch) {
      type = "command";
      query = commandMatch[1];
    } else if (mentionMatch) {
      type = "mention";
      query = mentionMatch[1];
    } else if (hashtagMatch) {
      type = "hashtag";
      query = hashtagMatch[1];
    }

    if (type) {
      const fetchAutocomplete = async () => {
        try {
          let results: any[] = [];
          if (type === "command") {
            results = [
              { id: "/encerrar", name: "/encerrar", desc: "Encerra o canal" },
              { id: "/arquivar", name: "/arquivar", desc: "Arquiva o canal" },
              { id: "/ping", name: "/ping", desc: "Testa conexão" },
            ].filter((c) => c.name.startsWith(query));
          } else if (type === "mention") {
            results = [{ id: "1", name: "João Corretor" }, { id: "2", name: "Maria Silva" }, { id: "3", name: "Carlos Admin" }].filter((u) =>
              u.name.toLowerCase().includes(query.toLowerCase()),
            );
          } else if (type === "hashtag") {
            results = [{ id: "1", name: "urgente" }, { id: "2", name: "contrato" }, { id: "3", name: "proposta" }].filter((h) =>
              h.name.toLowerCase().includes(query.toLowerCase()),
            );
          }
          setAutocomplete({ type, query, position: cursorPosition, results });
        } catch {
        }
      };
      fetchAutocomplete();
    } else {
      setAutocomplete({ type: null, query: "", position: 0, results: [] });
    }
  }, [messageText]);

  const handleAutocompleteSelect = (selectedId: string, selectedName: string) => {
    const { type, query } = autocomplete;
    if (!type) return;

    const cursorPosition = textareaRef.current?.selectionStart || messageText.length;
    const textBeforeCursor = messageText.slice(0, cursorPosition);
    const textAfterCursor = messageText.slice(cursorPosition);

    let replacement = "";
    let matchLength = 0;

    if (type === "command") {
      replacement = selectedName + " ";
      matchLength = query.length;
    } else if (type === "mention") {
      replacement = `@${selectedName.replace(/\s+/g, "_")} `;
      matchLength = query.length + 1;
    } else if (type === "hashtag") {
      replacement = `#${selectedName} `;
      matchLength = query.length + 1;
    }

    const newTextBeforeCursor = textBeforeCursor.slice(0, -matchLength) + replacement;
    const newText = newTextBeforeCursor + textAfterCursor;

    setMessageText(newText);
    setAutocomplete({ type: null, query: "", position: 0, results: [] });

    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        const newCursorPos = newTextBeforeCursor.length;
        textareaRef.current.setSelectionRange(newCursorPos, newCursorPos);
      }
    }, 0);
  };

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 160) + "px";
    }
  }, [messageText]);

  useEffect(() => {
    if (!showScrollButton) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, showScrollButton]);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (!emojiPickerRef.current?.contains(event.target as Node)) setShowEmojiPicker(false);
    };
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, []);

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
        } catch {
        }
        try {
          const brokersResponse = await brokerService.getAll();
          const brokers = brokersResponse.data?.data || [];
          results.push(
            ...brokers
              .filter((b) => b.name.toLowerCase().includes(participantSearch.toLowerCase()))
              .slice(0, 5)
              .map((b) => ({ id: b.id, name: b.name, type: "Corretor", avatar_url: b.avatar })),
          );
        } catch {
        }
        setParticipantResults(results);
      } finally {
        setIsSearchingParticipants(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [participantSearch]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    setShowScrollButton(false);
  };

  const handleScroll = () => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 150;
    setShowScrollButton(!isNearBottom);
  };

  useEffect(() => {
    messageService.listTemplates().then(setTemplates).catch(() => setTemplates([]));
  }, []);

  const handleTemplateSelect = (template: any) => {
    setMessageText(template.content);
    setShowTemplates(false);
    textareaRef.current?.focus();
  };

  const getAttachmentUrl = (url: string) => toGatewayUrl(url);
  const resolveAttachmentUrl = useCallback(
    (att: Attachment) => {
      let rawUrl = att.url || "";
      if (activeChannelId && /toca-message-attachments/i.test(rawUrl)) {
        const clean = rawUrl.split("#")[0]?.split("?")[0] || rawUrl;
        const filename = clean.split("/").pop();
        if (filename) {
          rawUrl = `/api/v1/channels/${activeChannelId}/messages/attachments/${encodeURIComponent(filename)}/download`;
        }
      }
      return withGatewayToken(getAttachmentUrl(rawUrl), getAccessToken());
    },
    [activeChannelId],
  );

  const openAttachment = useCallback(
    (att: Attachment) => {
      setViewer({ url: resolveAttachmentUrl(att), title: att.name, contentType: att.type || null });
    },
    [resolveAttachmentUrl],
  );

  const handleSendMessage = async () => {
    const text = messageText.trim();
    if (!text && attachments.length === 0) return;
    if (!activeChannelId) return;

    setIsSending(true);
    const tempText = messageText;
    const currentAttachments = [...attachments];

    setMessageText("");
    setAttachments([]);

    const optimistic: Message = {
      id: `temp-${Date.now()}`,
      channel_id: activeChannelId,
      tenant_id: "",
      sender_id: userId,
      sender_name: user?.firstname || user?.email?.split("@")[0] || "Você",
      content: text || "Enviando arquivo...",
      content_type: currentAttachments.length > 0 ? "file" : "text",
      reply_to: replyTo ? { id: replyTo.id, sender_name: replyTo.sender_name, content: replyTo.content } : undefined,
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
        const uploadPromises = currentAttachments.map((file) => messageService.uploadAttachment(activeChannelId, file));
        finalAttachments = await Promise.all(uploadPromises);
        setIsUploading(false);
      }

      const sentMsg = await messageService.sendMessage(activeChannelId, {
        content: text || (finalAttachments.length > 0 ? "Arquivo enviado" : ""),
        reply_to_id: replyTo?.id,
        content_type: finalAttachments.length > 0 ? "file" : "text",
        attachments: finalAttachments.length > 0 ? finalAttachments : undefined,
      });
      setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? sentMsg : m)));

      setChannels((prev) => {
        const newChannels = [...prev];
        const chIndex = newChannels.findIndex((c) => c.id === activeChannelId);
        if (chIndex >= 0) {
          newChannels[chIndex].last_message = sentMsg;
          newChannels[chIndex].updated_at = sentMsg.sent_at;
        }
        return newChannels;
      });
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

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setAttachments((prev) => [...prev, ...Array.from(e.target.files!)]);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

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

  const handleDeleteMessage = (msg: Message) => {
    if (!activeChannelId) return;
    const channelId = activeChannelId;
    confirmAction("Apagar esta mensagem? Esta ação não pode ser desfeita.", async () => {
      try {
        await messageService.deleteMessage(channelId, msg.id);
        setContextMenu(null);
        setMessages(prev => prev.filter(message => message.id !== msg.id));
        toast.success("Mensagem apagada.");
      } catch (error) {
        toast.error("Não foi possível apagar a mensagem.");
        throw error;
      }
    }, { title: "Apagar mensagem", confirmLabel: "Apagar", variant: "danger" });
  };

  const handleTogglePin = async (msg: Message) => {
    if (!activeChannelId) return;
    try {
      if (msg.is_pinned) {
        await messageService.togglePinMessage(activeChannelId, msg.id, false);
      } else {
        await messageService.togglePinMessage(activeChannelId, msg.id, true);
      }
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
    } catch {
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    handleFileSelect(e);
  };

  const handleCreateChannel = async () => {
    if (!newChannelName.trim()) return;
    setIsLoading(true);
    try {
      const newChannel = await messageService.createChannel({
        name: newChannelName.trim(),
        type: newChannelType,
        description: newChannelDescription.trim() || undefined,
      });
      setNewChannelName("");
      setNewChannelDescription("");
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

  const handleAddParticipant = async (participantId: string) => {
    if (!activeChannelId) return;
    try {
      await messageService.addParticipant(activeChannelId, { participant_id: participantId });
      setParticipantSearch("");
      setParticipantResults([]);
      setIsAddingParticipant(false);
      await fetchChannels();
      toast.success("Participante adicionado!");
    } catch {
      toast.error("Erro ao adicionar participante");
    }
  };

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

  const handleTogglePinChannel = async () => {
    if (!activeChannel) return;
    try {
      await messageService.togglePinChannel(activeChannel.id, !activeChannel.is_pinned);
      await fetchChannels();
    } catch {
    }
  };

  const handleToggleMuteChannel = async () => {
    if (!activeChannel) return;
    try {
      await messageService.toggleMuteChannel(activeChannel.id, !activeChannel.is_muted);
      await fetchChannels();
    } catch {
    }
  };

  const handleArchiveChannel = async () => {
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

  const handleCloseChannel = async () => {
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

  const [hasSearched, setHasSearched] = useState(false);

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

  const handleTyping = () => {
    if (!activeChannelId) return;
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    messageService.sendTyping(activeChannelId);
    typingTimeoutRef.current = setTimeout(() => {
      typingTimeoutRef.current = null;
    }, 3000);
  };

  const startReply = (msg: Message) => {
    menuFocusComposer.current = true;
    setReplyTo(msg);
    setEditingMessage(null);
    setContextMenu(null);
    textareaRef.current?.focus();
  };

  const startEdit = (msg: Message) => {
    menuFocusComposer.current = true;
    setEditingMessage(msg);
    setMessageText(msg.content);
    setReplyTo(null);
    setContextMenu(null);
    textareaRef.current?.focus();
  };

  const copyMessage = async (msg: Message) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      toast.success("Mensagem copiada.");
      setContextMenu(null);
    } catch { toast.error("Não foi possível copiar a mensagem."); }
  };

  const handleSelectChannel = (id: string) => {
    if (id === activeChannelId) return;

    setActiveChannelId(id);
    setMessages([]);
    setReplyTo(null);
    setEditingMessage(null);
    setMessageText("");
    setShowScrollButton(false);
    setShowMetrics(false);
  };

  const channelTypeCounts = useMemo(() => {
    const counts: Record<string, number> = { all: channels.filter((c) => c.status !== "archived" && c.status !== "closed").length };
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

  const totalUnread = useMemo(() => channels.reduce((sum, c) => sum + (c.unread_count || 0), 0), [channels]);

  return (
    <div className="flex h-full bg-card overflow-hidden relative">
      <ChannelSidebar
        activeChannelId={activeChannelId}
        showMetrics={showMetrics}
        setShowMetrics={setShowMetrics}
        isCreating={isCreating}
        setIsCreating={setIsCreating}
        totalUnread={totalUnread}
        channelSearch={channelSearch}
        setChannelSearch={setChannelSearch}
        messageSearch={messageSearch}
        setMessageSearch={setMessageSearch}
        handleSearchMessages={handleSearchMessages}
        isSearchingMessages={isSearchingMessages}
        searchResults={searchResults}
        setSearchResults={setSearchResults}
        hasSearched={hasSearched}
        setHasSearched={setHasSearched}
        channelTypeCounts={channelTypeCounts}
        channelFilter={channelFilter}
        setChannelFilter={setChannelFilter}
        newChannelName={newChannelName}
        setNewChannelName={setNewChannelName}
        newChannelDescription={newChannelDescription}
        setNewChannelDescription={setNewChannelDescription}
        newChannelType={newChannelType}
        setNewChannelType={setNewChannelType}
        handleCreateChannel={handleCreateChannel}
        isLoading={isLoading}
        channels={channels}
        filteredChannels={filteredChannels}
        handleSelectChannel={handleSelectChannel}
        resolveParticipantAvatar={resolveParticipantAvatar}
        resolveParticipantName={resolveParticipantName}
        userId={userId}
      />
      {showMetrics ? (
        <MetricsPanel metrics={metrics} onClose={() => setShowMetrics(false)} />
      ) : hasSearched && messageSearch.trim() ? (
        <SearchResultsPanel
          messageSearch={messageSearch}
          setMessageSearch={setMessageSearch}
          searchResults={searchResults}
          setSearchResults={setSearchResults}
          setHasSearched={setHasSearched}
          isSearchingMessages={isSearchingMessages}
          handleSelectChannel={handleSelectChannel}
          resolveParticipantName={resolveParticipantName}
        />
      ) : activeChannel ? (
        <div className="flex-1 flex flex-col min-w-0 bg-muted h-full relative">
          <ChatHeader
            activeChannel={activeChannel}
            channelDisplayName={channelDisplayName}
            activeChannelAvatar={activeChannelAvatar}
            showDetails={showDetails}
            setShowDetails={setShowDetails}
            setActiveChannelId={setActiveChannelId}
            isAddingParticipant={isAddingParticipant}
            setIsAddingParticipant={setIsAddingParticipant}
            participantSearch={participantSearch}
            setParticipantSearch={setParticipantSearch}
            participantResults={participantResults}
            isSearchingParticipants={isSearchingParticipants}
            participantSearchRef={participantSearchRef}
            handleAddParticipant={handleAddParticipant}
            resolveParticipantAvatar={resolveParticipantAvatar}
            setParticipantResults={setParticipantResults}
          />

          <MessageList
            messages={messages}
            messagesWithDates={messagesWithDates}
            typingUsers={typingUsers}
            userId={userId}
            showScrollButton={showScrollButton}
            messagesEndRef={messagesEndRef}
            messagesContainerRef={messagesContainerRef}
            handleScroll={handleScroll}
            scrollToBottom={scrollToBottom}
            resolveParticipantName={resolveParticipantName}
            resolveParticipantAvatar={resolveParticipantAvatar}
            resolveAttachmentUrl={resolveAttachmentUrl}
            openAttachment={openAttachment}
            handleReaction={handleReaction}
            startReply={startReply}
            setContextMenu={setContextMenu}
            menuOpener={menuOpener}
            menuFocusComposer={menuFocusComposer}
            longPressTarget={longPressTarget}
            longPress={longPress}
          />

          <MessageInput
            activeChannel={activeChannel}
            messageText={messageText}
            setMessageText={setMessageText}
            replyTo={replyTo}
            setReplyTo={setReplyTo}
            editingMessage={editingMessage}
            setEditingMessage={setEditingMessage}
            attachments={attachments}
            removeAttachment={removeAttachment}
            isSending={isSending}
            showTemplates={showTemplates}
            setShowTemplates={setShowTemplates}
            templates={templates}
            handleTemplateSelect={handleTemplateSelect}
            showEmojiPicker={showEmojiPicker}
            setShowEmojiPicker={setShowEmojiPicker}
            emojiCategory={emojiCategory}
            setEmojiCategory={setEmojiCategory}
            autocomplete={autocomplete}
            handleAutocompleteSelect={handleAutocompleteSelect}
            handleTyping={handleTyping}
            handleSendMessage={handleSendMessage}
            handleEditMessage={handleEditMessage}
            handleFileUpload={handleFileUpload}
            textareaRef={textareaRef}
            fileInputRef={fileInputRef}
            emojiPickerRef={emojiPickerRef}
          />
        </div>
      ) : (
        <div className="hidden md:flex flex-1 items-center justify-center bg-muted ">
          <div className="text-center max-w-sm">
            <div className="w-20 h-20 rounded-3xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center mx-auto mb-5">
              <MessageSquare className="w-10 h-10 text-primary-400" />
            </div>
            <h2 className="text-lg font-bold text-foreground dark:text-white mb-2">Central de Mensagens</h2>
            <p className="text-sm text-muted-foreground mb-6 leading-relaxed">
              Canal de comunicação para transações imobiliárias. Conecte-se com leads, clientes, proprietários, corretores e parceiros.
            </p>
            <Button onClick={() => setIsCreating(true)}>
              <Plus className="w-4 h-4" /> Iniciar Conversa
            </Button>
          </div>
        </div>
      )}

      <AnimatePresence>
        {activeChannel && showDetails && (
          <ChannelDetailsPanel
            activeChannel={activeChannel}
            channelDisplayName={channelDisplayName}
            activeChannelAvatar={activeChannelAvatar}
            userId={userId}
            showDetails={showDetails}
            setShowDetails={setShowDetails}
            resolveParticipantName={resolveParticipantName}
            resolveParticipantAvatar={resolveParticipantAvatar}
            handleToggleMuteChannel={handleToggleMuteChannel}
            handleTogglePinChannel={handleTogglePinChannel}
            handleArchiveChannel={handleArchiveChannel}
            handleRemoveParticipant={handleRemoveParticipant}
            handleCloseChannel={handleCloseChannel}
          />
        )}
      </AnimatePresence>

      {contextMenu && (
        <MessageContextMenu
          contextMenu={contextMenu}
          userId={userId}
          textareaRef={textareaRef}
          menuOpener={menuOpener}
          menuFocusComposer={menuFocusComposer}
          onClose={() => setContextMenu(null)}
          onReply={startReply}
          onCopy={copyMessage}
          onTogglePin={handleTogglePin}
          onEdit={startEdit}
          onDelete={handleDeleteMessage}
          onReaction={handleReaction}
        />
      )}

      {confirmationDialog}
      {viewer && (
        <DocumentViewerDialog
          open={!!viewer}
          onOpenChange={(o) => !o && setViewer(null)}
          url={viewer.url}
          title={viewer.title}
          contentType={viewer.contentType}
        />
      )}
    </div>
  );
}
