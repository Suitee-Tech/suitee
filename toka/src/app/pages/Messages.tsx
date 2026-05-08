import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useLocation } from "react-router";
import {
  Search,
  Send,
  Paperclip,
  Smile,
  Phone,
  Video,
  Info,
  Plus,
  UserPlus,
  X,
  Trash2,
  Lock,
  Hash,
  Users,
  Building2,
  Briefcase,
  FileText,
  Key,
  Handshake,
  Reply,
  Pin,
  PinOff,
  MoreHorizontal,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ArrowDown,
  Image as ImageIcon,
  File as FileIcon,
  Mic,
  Star,
  BellOff,
  Bell,
  Archive,
  Edit3,
  Copy,
  MessageSquare,
  Loader2,
  AtSign,
  Shield,
  Eye,
  UserCircle,
  LayoutTemplate,
  ActivitySquare,
  AlertTriangle,
  Clock
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import {
  messageService,
  type Channel,
  type Message,
  type ChannelType,
  type Participant,
  type Reaction,
  type Attachment,
  type MessageTemplate,
} from "../services/message.service";
import { leadService } from "../services/lead.service";
import { brokerService } from "../services/broker.service";
import { settingsService, type CompanyMember } from "../services/settings.service";
import { useAuth } from "../context/AuthContext";
import { useCRM } from "../context/CRMContext";
import { toast } from "sonner";
import { useWsSubscription } from "../hooks/useWsSubscription";
import { getAccessToken, toGatewayUrl, withGatewayToken } from "../services/api";
import { getImgproxyUrl } from "../services/imgproxy";
import { DocumentViewerDialog } from "../components/DocumentViewerDialog";

import { getMediaUrl } from "../lib/media";
import { Avatar, AvatarImage, AvatarFallback } from "../components/ui/avatar";

// ── Constants ──

const CHANNEL_TYPE_META: Record<ChannelType, { icon: typeof Hash; label: string; color: string }> = {
  direct: { icon: MessageSquare, label: "Direto", color: "text-status-info bg-status-info-soft dark:bg-blue-900/30 dark:text-blue-400" },
  group: { icon: Users, label: "Grupo", color: "text-violet-600 bg-violet-50 dark:bg-violet-900/30 dark:text-violet-400" },
  support: { icon: Shield, label: "Suporte", color: "text-status-critical bg-status-critical-soft dark:bg-rose-900/30 dark:text-rose-400" },
  lead: { icon: UserCircle, label: "Lead", color: "text-status-warning bg-status-warning-soft dark:bg-amber-900/30 dark:text-amber-400" },
  deal: { icon: Briefcase, label: "Negócio", color: "text-status-ok bg-status-ok-soft dark:bg-emerald-900/30 dark:text-emerald-400" },
  property: { icon: Building2, label: "Imóvel", color: "text-sky-600 bg-sky-50 dark:bg-sky-900/30 dark:text-sky-400" },
  contract: { icon: FileText, label: "Contrato", color: "text-primary-600 bg-primary-50 dark:bg-primary-900/30 dark:text-primary-400" },
  team: { icon: Hash, label: "Equipe", color: "text-teal-600 bg-teal-50 dark:bg-teal-900/30 dark:text-teal-400" },
  partner: { icon: Handshake, label: "Parceiro", color: "text-orange-600 bg-orange-50 dark:bg-orange-900/30 dark:text-orange-400" },
};

const EMOJI_CATEGORIES = [
  { label: "Frequentes", emojis: ["👍", "❤️", "😂", "😮", "😢", "🙏", "🔥", "✅"] },
  { label: "Rostos", emojis: ["😀", "😃", "😄", "😁", "😆", "😅", "🤣", "😂", "🙂", "😉", "😊", "😇", "🥰", "😍", "🤩", "😘", "😗", "😚", "😋", "😛", "😜", "🤪", "😝", "🤑", "🤗", "🤭", "🤔", "🤐", "🤨", "😐", "😑", "😶", "😏", "😒", "🙄", "😬", "😮‍💨", "🤥", "😌", "😔", "😪", "🤤", "😴", "😷", "🤒", "🤕", "🤢", "🤮", "🤧", "🥵", "🥶", "🥴", "😵", "🤯", "😎", "🥸", "🤠", "😤", "😡", "🤬", "😈"] },
  { label: "Gestos", emojis: ["👋", "🤚", "🖐️", "✋", "🖖", "👌", "🤌", "🤏", "✌️", "🤞", "🤟", "🤘", "🤙", "👈", "👉", "👆", "👇", "☝️", "👍", "👎", "✊", "👊", "🤛", "🤜", "👏", "🙌", "👐", "🤲", "🤝", "🙏", "💪"] },
  { label: "Objetos", emojis: ["📎", "📁", "📂", "📄", "📃", "📋", "📌", "📍", "🔑", "🏠", "🏢", "🏗️", "💰", "💵", "💳", "📊", "📈", "📉", "📅", "📆", "🗓️", "📞", "📧", "💻", "🖨️", "⚖️", "🔒", "🔓"] },
  { label: "Símbolos", emojis: ["✅", "❌", "⚠️", "🚫", "❗", "❓", "💯", "🔥", "✨", "⭐", "🎉", "🎊", "🏆", "🥇", "💎", "🔔", "🔕", "📢", "💬", "💭", "🗨️", "♻️", "🆕", "🆗", "🔄", "⏰"] },
];

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥"];

function formatMessageTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function formatChannelTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const days = Math.floor(diff / 86400000);
  if (days === 0) return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (days === 1) return "Ontem";
  if (days < 7) return date.toLocaleDateString("pt-BR", { weekday: "short" });
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function formatDateSeparator(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const days = Math.floor(diff / 86400000);
  if (days === 0) return "Hoje";
  if (days === 1) return "Ontem";
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
}

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function highlightText(text: string, highlight: string) {
  if (!highlight.trim()) return <span>{text}</span>;
  const regex = new RegExp(`(${highlight})`, 'gi');
  const parts = text.split(regex);
  return (
    <span>
      {parts.map((part, i) =>
        regex.test(part) ? (
          <mark key={i} className="bg-yellow-200 dark:bg-yellow-800/50 text-foreground dark:text-yellow-100 rounded px-0.5">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </span>
  );
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

const AVATAR_COLORS = [
  "bg-primary-500", "bg-status-ok", "bg-status-warning", "bg-status-critical",
  "bg-sky-500", "bg-violet-500", "bg-teal-500", "bg-orange-500",
  "bg-pink-500", "bg-cyan-500",
];

function avatarColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = id.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

// ── Main Component ──

export function Messages() {
  const { user } = useAuth();
  const { leads, agents } = useCRM();
  const userId = user?.id || "";

  const [companyMembers, setCompanyMembers] = useState<CompanyMember[]>([]);

  useEffect(() => {
    const companyId = user?.current_company_id || user?.companies?.[0]?.id;
    if (companyId) {
      settingsService.listCompanyMembers(companyId)
        .then(members => setCompanyMembers(members || []))
        .catch(() => {});
    }
  }, [user?.current_company_id, user?.companies]);

  // Channel state
  const [channels, setChannels] = useState<Channel[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [channelSearch, setChannelSearch] = useState("");
  const [channelFilter, setChannelFilter] = useState<ChannelType | "all" | "archived">("all");

  // Message state
  const [messages, setMessages] = useState<Message[]>([]);
  const [messageText, setMessageText] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [messageSearch, setMessageSearch] = useState("");
   const [isSearchingMessages, setIsSearchingMessages] = useState(false);
   const [searchResults, setSearchResults] = useState<Message[]>([]);

   const [fetchedParticipants, setFetchedParticipants] = useState<Record<string, { name: string, avatar?: string }>>({});

   const knownUsersMap = useMemo(() => {
     const map = new Map<string, { name: string, avatar?: string }>();

     if (user) map.set(user.id, { name: user.firstname || "Você", avatar: user.avatar_url });
     map.set('aaa000000000000000000001', { name: 'Admin (Suporte)' });

     agents.forEach(a => map.set(a.id, { name: a.name, avatar: a.avatar }));
     leads.forEach(l => map.set(l.id, { name: l.name, avatar: (l as any).avatar }));
     companyMembers.forEach(m => map.set(m.account_id, { name: m.name, avatar: m.avatar_url }));
     
     Object.entries(fetchedParticipants).forEach(([id, data]) => {
       map.set(id, data);
     });

    channels.forEach(c => {
      // Add participants from the channel
      c.participants?.forEach(p => {
        const participant = typeof p === "string" ? { id: p, name: p } : p;
        if (!map.has(participant.id) || map.get(participant.id)?.name === participant.id) {
          if (participant.name && participant.name !== participant.id) {
            map.set(participant.id, { name: participant.name, avatar: (participant as any).avatar_url });
          }
        }
      });

      if (c.last_message) {
        if (!map.has(c.last_message.sender_id) || map.get(c.last_message.sender_id)?.name === c.last_message.sender_id) {
          map.set(c.last_message.sender_id, { name: c.last_message.sender_name, avatar: c.last_message.sender_avatar });
        }
      }
    });

    messages.forEach(m => {
      if (!map.has(m.sender_id) || map.get(m.sender_id)?.name === m.sender_id) {
        map.set(m.sender_id, { name: m.sender_name, avatar: m.sender_avatar });
      }
    });

    return map;
   }, [user, agents, leads, channels, messages, companyMembers, fetchedParticipants]);

  const resolveParticipantName = useCallback((id: string, name?: string) => {
    const known = knownUsersMap.get(id);
    if (known && known.name && known.name !== id) return known.name;

    // If a fallback name was provided and it doesn't look like a generated ID, use it
    if (name && name !== id && !name.includes(id) && !name.startsWith("aaa") && !name.startsWith("bbb") && !name.startsWith("ccc")) {
      return name;
    }

    return id.length > 8 ? id.substring(0, 8) : id;
  }, [knownUsersMap]);

  const resolveParticipantAvatar = useCallback((id: string, fallbackUrl?: string) => {
    const known = knownUsersMap.get(id);
    if (known && known.avatar) return known.avatar;

    return fallbackUrl;
  }, [knownUsersMap]);

  // UI state
  const [showDetails, setShowDetails] = useState(false);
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
  const [contextMenu, setContextMenu] = useState<{ msg: Message; x: number; y: number } | null>(null);
  const [viewer, setViewer] = useState<{ url: string; title?: string; contentType?: string | null } | null>(null);

  // Autocomplete state
  const [autocomplete, setAutocomplete] = useState<{ type: 'mention' | 'hashtag' | 'command' | null, query: string, position: number, results: any[] }>({ type: null, query: '', position: 0, results: [] });

  // New channel form
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelType, setNewChannelType] = useState<ChannelType>("group");
  const [newChannelDescription, setNewChannelDescription] = useState("");

  // Add participant
  const [isAddingParticipant, setIsAddingParticipant] = useState(false);
  const [participantSearch, setParticipantSearch] = useState("");
  const [participantResults, setParticipantResults] = useState<Array<{ id: string; name: string; type: string; avatar_url?: string }>>([]);
  const [isSearchingParticipants, setIsSearchingParticipants] = useState(false);

  // Refs
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeChannel = channels.find((c) => c.id === activeChannelId);

  // Auto-fetch missing participant names
  useEffect(() => {
    if (!activeChannel?.participants) return;
    
    activeChannel.participants.forEach(async (p) => {
      const pId = typeof p === "string" ? p : p.id;
      
      // If we already know the user, skip
      if (knownUsersMap.has(pId)) return;
      if (fetchedParticipants[pId]) return;
      
      // Prevent duplicate fetches by marking as loading
      setFetchedParticipants(prev => ({ ...prev, [pId]: { name: pId } }));
      
      try {
        // Try broker first
        const brokerResp = await brokerService.getById(pId);
        const b = brokerResp.data?.data || (brokerResp.data as any) || (brokerResp as any).data;
        if (b && b.name) {
          setFetchedParticipants(prev => ({ ...prev, [pId]: { name: b.name, avatar: b.avatar } }));
          return;
        }
      } catch (e) {
        // Not a broker, try lead
        try {
          const leadResp = await leadService.getById(pId);
          const l = (leadResp as any).data || leadResp;
          if (l && l.name) {
            setFetchedParticipants(prev => ({ ...prev, [pId]: { name: l.name, avatar: l.avatar } }));
          }
        } catch (err) {
          // Not found anywhere
        }
      }
    });
  }, [activeChannel?.participants, knownUsersMap]);

  const [typingUsers, setTypingUsers] = useState<Record<string, { userId: string; senderName: string; timeoutId: NodeJS.Timeout }>>({});

  const handleWsEvent = useCallback((event: any) => {
      if (event.type === 'new_message') {
        const msg = event.payload as Message;

        // Update channels list to reflect new message/unread count
        setChannels(prev => {
          const newChannels = [...prev];
          const chIndex = newChannels.findIndex(c => c.id === msg.channel_id);
          if (chIndex >= 0) {
            newChannels[chIndex].last_message = msg;
            newChannels[chIndex].updated_at = msg.sent_at;
            if (msg.channel_id !== activeChannelId && msg.sender_id !== userId) {
              newChannels[chIndex].unread_count = (newChannels[chIndex].unread_count || 0) + 1;
            }
          }
          return newChannels;
        });

        // Update current messages if the message is for the active channel
        if (msg.channel_id === activeChannelId) {
          setMessages(prev => {
            const filtered = prev.filter(m => !(m.id.startsWith('temp-') && m.content === msg.content));
            if (!filtered.find(m => m.id === msg.id)) {
              return [...filtered, msg];
            }
            return filtered;
          });

          if (msg.sender_id !== userId) {
            messageService.markRead(activeChannelId).catch(() => { });
          }

          // Clear typing indicator for this user
          setTypingUsers(prev => {
            const newTyping = { ...prev };
            if (newTyping[msg.sender_id]) {
              clearTimeout(newTyping[msg.sender_id].timeoutId);
              delete newTyping[msg.sender_id];
            }
            return newTyping;
          });
        }
      } else if (event.type === 'typing') {
        const { channel_id, user_id, sender_name } = event.payload;
        if (channel_id === activeChannelId && user_id !== userId) {
          setTypingUsers(prev => {
            // Clear existing timeout if any
            if (prev[user_id]) {
              clearTimeout(prev[user_id].timeoutId);
            }
            // Set new timeout to clear typing status after 3s
            const timeoutId = setTimeout(() => {
              setTypingUsers(current => {
                const updated = { ...current };
                delete updated[user_id];
                return updated;
              });
            }, 3000);

            return {
              ...prev,
              [user_id]: { userId: user_id, senderName: resolveParticipantName(user_id, sender_name), timeoutId }
            };
          });
        }
      } else if (event.type === 'reaction_added') {
        const { channel_id, message_id, emoji, user_id } = event.payload;
        if (channel_id === activeChannelId) {
          setMessages(prev => prev.map(m => {
            if (m.id === message_id) {
              const reactions = [...(m.reactions || [])];
              const existing = reactions.find(r => r.emoji === emoji);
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
          }));
        }
      } else if (event.type === 'reaction_removed') {
        const { channel_id, message_id, emoji, user_id } = event.payload;
        if (channel_id === activeChannelId) {
          setMessages(prev => prev.map(m => {
            if (m.id === message_id) {
              let reactions = [...(m.reactions || [])];
              const existing = reactions.find(r => r.emoji === emoji);
              if (existing) {
                existing.user_ids = existing.user_ids.filter(id => id !== user_id);
                if (existing.user_ids.length === 0) {
                  reactions = reactions.filter(r => r.emoji !== emoji);
                }
              }
              return { ...m, reactions };
            }
            return m;
          }));
        }
      } else if (event.type === 'channel_created') {
        const ch = event.payload as Channel;
        setChannels(prev => {
          if (!prev.find(c => c.id === ch.id)) {
            return [ch, ...prev];
          }
          return prev;
        });
      } else if (event.type === 'message_edited') {
        const { channel_id, message_id, content } = event.payload;
        if (channel_id === activeChannelId) {
          setMessages(prev => prev.map(m => m.id === message_id ? { ...m, content, is_edited: true } : m));
        }
      } else if (event.type === 'message_deleted') {
        const { channel_id, message_id } = event.payload;
        if (channel_id === activeChannelId) {
          setMessages(prev => prev.filter(m => m.id !== message_id));
        }
      } else if (event.type === 'channel_removed') {
        const { channel_id } = event.payload;
        setChannels(prev => prev.filter(c => c.id !== channel_id));
        if (channel_id === activeChannelId) {
          setActiveChannelId(null);
          setMessages([]);
        }
      } else if (event.type === 'channel_updated') {
        const { channel_id, status } = event.payload;
        if (status) {
          setChannels(prev => prev.map(c => c.id === channel_id ? { ...c, status } : c));
        }
      } else if (event.type === 'participant_added') {
        const { channel_id, participant_id } = event.payload;
        setChannels(prev => prev.map(c => {
          if (c.id === channel_id && !c.participants.includes(participant_id)) {
            return { ...c, participants: [...c.participants, participant_id] };
          }
          return c;
        }));
      } else if (event.type === 'participant_removed') {
        const { channel_id, participant_id } = event.payload;
        setChannels(prev => prev.map(c => {
          if (c.id === channel_id) {
            return { ...c, participants: c.participants.filter(p => p !== participant_id) };
          }
          return c;
        }));
      }
  }, [activeChannelId, resolveParticipantName, userId]);

  useWsSubscription("*", handleWsEvent);

  // ── Filtered channels ──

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
          c.last_message?.content.toLowerCase().includes(q)
      );
    }
    // Sort: pinned first, then by last activity
    return [...list].sort((a, b) => {
      if (a.is_pinned && !b.is_pinned) return -1;
      if (!a.is_pinned && b.is_pinned) return 1;
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    });
  }, [channels, channelFilter, channelSearch]);

  // ── Messages with date separators ──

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

  // ── Data fetching ──

  const fetchChannels = useCallback(async () => {
    try {
      const data = await messageService.listChannels();
      const mapped = (data || []).map(c => ({
        ...c,
        is_pinned: c.pinned_by?.includes(userId) || false,
        is_muted: c.muted_by?.includes(userId) || false,
      }));
      setChannels(mapped);
      return mapped;
    } catch {
      // silent
      return [];
    }
  }, [userId]);

  const fetchMessages = useCallback(async (channelId: string) => {
    try {
      const data = await messageService.getMessages(channelId, 100, 0);
      setMessages(prev => {
        // If we fetched messages for the currently active channel, use them.
        // It's possible the user clicked another channel while fetching,
        // but if we are manually calling fetchMessages, we want the result.
        return data?.messages || [];
      });
    } catch {
      // silent
    }
  }, []);

  const fetchMetrics = useCallback(async () => {
    try {
      const res = await messageService.getMetrics();
      setMetrics(res);
    } catch {
      // silent
    }
  }, []);

  // Initial load
  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);

    // Fetch channels and handle initial selection
    fetchChannels().then((loadedChannels) => {
      if (isMounted) {
        setIsLoading(false);
        // If we don't have an active channel but we loaded some channels, auto-select the first valid one
        if (!activeChannelId && loadedChannels.length > 0) {
          const firstActive = loadedChannels.find(c => c.status !== "archived" && c.status !== "closed");
          if (firstActive) {
            setActiveChannelId(firstActive.id);
          }
        }
      }
      // Buscar métricas logo após carregar os canais para aliviar concorrência
      fetchMetrics();
    }).catch(() => {
      if (isMounted) setIsLoading(false);
    });

    return () => {
      isMounted = false;
    };
  }, [fetchChannels, fetchMetrics]); // activeChannelId removed intentionally to avoid re-running

  const location = useLocation();

  // Parse query params to optionally auto-select a channel
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const channelIdFromUrl = params.get("channel");
    if (channelIdFromUrl) {
      setActiveChannelId(channelIdFromUrl);
    }
  }, [location.search]);

  // Handle active channel changing
  useEffect(() => {
    // Se não há um activeChannelId, não fazemos nada
    if (!activeChannelId) return;

    let isMounted = true;

    // Always fetch messages when channel changes to ensure we have the latest
    messageService.getMessages(activeChannelId, 100, 0)
      .then(data => {
        if (isMounted) {
          setMessages(data?.messages || []);
          // Use setTimeout to ensure DOM has updated with new messages before scrolling
          setTimeout(() => {
            messagesEndRef.current?.scrollIntoView({ behavior: "auto" });
          }, 50);
        }
      })
      .catch(() => { });

    messageService.markRead(activeChannelId).catch(() => { });

    return () => {
      isMounted = false;
    };
  }, [activeChannelId]);

  // Autocomplete Logic
  useEffect(() => {
    if (!messageText) {
      setAutocomplete({ type: null, query: '', position: 0, results: [] });
      return;
    }

    const cursorPosition = textareaRef.current?.selectionStart || messageText.length;
    const textBeforeCursor = messageText.slice(0, cursorPosition);

    // Check for triggers at the end of the text or after a space
    const mentionMatch = textBeforeCursor.match(/(?:^|\s)@(\w*)$/);
    const hashtagMatch = textBeforeCursor.match(/(?:^|\s)#(\w*)$/);
    const commandMatch = textBeforeCursor.match(/^(\/\w*)$/); // Commands only at the beginning

    let type: 'mention' | 'hashtag' | 'command' | null = null;
    let query = '';

    if (commandMatch) {
      type = 'command';
      query = commandMatch[1];
    } else if (mentionMatch) {
      type = 'mention';
      query = mentionMatch[1];
    } else if (hashtagMatch) {
      type = 'hashtag';
      query = hashtagMatch[1];
    }

    if (type) {
      // Mock fetch results based on type and query
      const fetchAutocomplete = async () => {
        try {
          // In a real app we'd call api.get(`/api/v1/autocomplete?type=${type}&query=${query}`)
          let results: any[] = [];
          if (type === 'command') {
            results = [
              { id: '/encerrar', name: '/encerrar', desc: 'Encerra o canal' },
              { id: '/arquivar', name: '/arquivar', desc: 'Arquiva o canal' },
              { id: '/ping', name: '/ping', desc: 'Testa conexão' },
            ].filter(c => c.name.startsWith(query));
          } else if (type === 'mention') {
            results = [
              { id: '1', name: 'João Corretor' },
              { id: '2', name: 'Maria Silva' },
              { id: '3', name: 'Carlos Admin' },
            ].filter(u => u.name.toLowerCase().includes(query.toLowerCase()));
          } else if (type === 'hashtag') {
            results = [
              { id: '1', name: 'urgente' },
              { id: '2', name: 'contrato' },
              { id: '3', name: 'proposta' },
            ].filter(h => h.name.toLowerCase().includes(query.toLowerCase()));
          }
          setAutocomplete({ type, query, position: cursorPosition, results });
        } catch (e) { }
      };
      fetchAutocomplete();
    } else {
      setAutocomplete({ type: null, query: '', position: 0, results: [] });
    }
  }, [messageText]);

  const handleAutocompleteSelect = (selectedId: string, selectedName: string) => {
    const { type, query } = autocomplete;
    if (!type) return;

    const cursorPosition = textareaRef.current?.selectionStart || messageText.length;
    const textBeforeCursor = messageText.slice(0, cursorPosition);
    const textAfterCursor = messageText.slice(cursorPosition);

    let replacement = '';
    let matchLength = 0;

    if (type === 'command') {
      replacement = selectedName + ' ';
      matchLength = query.length; // Commands start with /
    } else if (type === 'mention') {
      replacement = `@${selectedName.replace(/\s+/g, '_')} `;
      matchLength = query.length + 1; // +1 for the @
    } else if (type === 'hashtag') {
      replacement = `#${selectedName} `;
      matchLength = query.length + 1; // +1 for the #
    }

    const newTextBeforeCursor = textBeforeCursor.slice(0, -matchLength) + replacement;
    const newText = newTextBeforeCursor + textAfterCursor;

    setMessageText(newText);
    setAutocomplete({ type: null, query: '', position: 0, results: [] });

    // Set focus back and adjust cursor position
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        const newCursorPos = newTextBeforeCursor.length;
        textareaRef.current.setSelectionRange(newCursorPos, newCursorPos);
      }
    }, 0);
  };

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 160) + "px";
    }
  }, [messageText]);

  // Scroll to bottom on new messages
  useEffect(() => {
    if (!showScrollButton) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, showScrollButton]);

  // Close emoji picker / context menu on outside click
  useEffect(() => {
    const handler = () => {
      setShowEmojiPicker(false);
      setContextMenu(null);
    };
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, []);

  // Participant search debounce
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
              }))
            );
          }
        } catch { }
        try {
          const brokersResponse = await brokerService.getAll();
          const brokers = brokersResponse.data?.data || [];
          results.push(
            ...brokers
              .filter((b) => b.name.toLowerCase().includes(participantSearch.toLowerCase()))
              .slice(0, 5)
              .map((b) => ({ id: b.id, name: b.name, type: "Corretor", avatar_url: b.avatar }))
          );
        } catch { }
        setParticipantResults(results);
      } finally {
        setIsSearchingParticipants(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [participantSearch]);

  // ── Handlers ──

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

  // Load templates from backend (toca-comm)
  useEffect(() => {
    messageService.listTemplates()
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, []);

  const handleTemplateSelect = (template: any) => {
    setMessageText(template.content);
    setShowTemplates(false);
    textareaRef.current?.focus();
  };

  // Normaliza URLs de anexos para sempre apontarem para o Gateway (suporta portas internas/externas)
  const getAttachmentUrl = (url: string) => toGatewayUrl(url);
  const resolveAttachmentUrl = useCallback((att: Attachment) => {
    let rawUrl = att.url || "";
    if (activeChannelId && /toca-message-attachments/i.test(rawUrl)) {
      const clean = rawUrl.split("#")[0]?.split("?")[0] || rawUrl;
      const filename = clean.split("/").pop();
      if (filename) {
        rawUrl = `/api/v1/channels/${activeChannelId}/messages/attachments/${encodeURIComponent(filename)}/download`;
      }
    }
    return withGatewayToken(getAttachmentUrl(rawUrl), getAccessToken());
  }, [activeChannelId]);

  const openAttachment = useCallback((att: Attachment) => {
    setViewer({ url: resolveAttachmentUrl(att), title: att.name, contentType: att.type || null });
  }, [resolveAttachmentUrl]);

  const handleSendMessage = async () => {
    const text = messageText.trim();
    if (!text && attachments.length === 0) return;
    if (!activeChannelId) return;

    setIsSending(true);
    const tempText = messageText;
    const currentAttachments = [...attachments];

    setMessageText("");
    setAttachments([]);

    // Optimistic: add a temporary message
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
        // Upload all attachments first
        const uploadPromises = currentAttachments.map(file =>
          messageService.uploadAttachment(activeChannelId, file)
        );
        finalAttachments = await Promise.all(uploadPromises);
        setIsUploading(false);
      }

      const sentMsg = await messageService.sendMessage(activeChannelId, {
        content: text || (finalAttachments.length > 0 ? "Arquivo enviado" : ""),
        reply_to_id: replyTo?.id,
        content_type: finalAttachments.length > 0 ? "file" : "text",
        attachments: finalAttachments.length > 0 ? finalAttachments : undefined
      });
      // Replace optimistic message with the actual sent message
      setMessages((prev) => prev.map((m) => m.id === optimistic.id ? sentMsg : m));

      // Update channel list immediately
      setChannels(prev => {
        const newChannels = [...prev];
        const chIndex = newChannels.findIndex(c => c.id === activeChannelId);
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
      // Remove optimistic
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
    } finally {
      setIsSending(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setAttachments(prev => [...prev, ...Array.from(e.target.files!)]);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const removeAttachment = (index: number) => {
    setAttachments(prev => prev.filter((_, i) => i !== index));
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

  const handleDeleteMessage = async (msg: Message) => {
    if (!activeChannelId) return;
    try {
      await messageService.deleteMessage(activeChannelId, msg.id);
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      toast.success("Mensagem apagada");
    } catch {
      toast.error("Erro ao apagar mensagem");
    }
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
    } catch { }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    // Redirecionando a lógica antiga para a nova função que suporta múltiplos arquivos antes do envio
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

      // Optimistically add the new channel
      setChannels(prev => {
        if (!prev.find(c => c.id === newChannel.id)) {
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
    } catch { }
  };

  const handleToggleMuteChannel = async () => {
    if (!activeChannel) return;
    try {
      await messageService.toggleMuteChannel(activeChannel.id, !activeChannel.is_muted);
      await fetchChannels();
    } catch { }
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
      // The parameter activeChannelId was removed from here because 
      // we want a global search. If we pass activeChannelId, 
      // it only searches in the CURRENT channel.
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
    setReplyTo(msg);
    setEditingMessage(null);
    setContextMenu(null);
    textareaRef.current?.focus();
  };

  const startEdit = (msg: Message) => {
    setEditingMessage(msg);
    setMessageText(msg.content);
    setReplyTo(null);
    setContextMenu(null);
    textareaRef.current?.focus();
  };

  const copyMessage = (msg: Message) => {
    navigator.clipboard.writeText(msg.content);
    toast.success("Copiado!");
    setContextMenu(null);
  };

  const handleSelectChannel = (id: string) => {
    // Se estiver clicando no canal atual, não fazemos nada
    if (id === activeChannelId) return;

    // Set to new active channel
    setActiveChannelId(id);

    // We clear messages temporarily to avoid flashing previous chat
    // The useEffect will trigger fetchMessages right away
    setMessages([]);

    setReplyTo(null);
    setEditingMessage(null);
    setMessageText("");
    setShowScrollButton(false);
    setShowMetrics(false); // Fechar métricas ao abrir canal
  };

  // ── Channel type filter chips ──

  const channelTypeCounts = useMemo(() => {
    const counts: Record<string, number> = { all: channels.filter(c => c.status !== "archived" && c.status !== "closed").length };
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
    [channels]
  );

  // ── Render ──

  return (
    <div className="flex h-full bg-card overflow-hidden relative">
      {/* ═══════════════════════════════════════════════════ */}
      {/* LEFT SIDEBAR — Channel List */}
      {/* ═══════════════════════════════════════════════════ */}
      <div className={clsx(
        "w-full md:w-80 lg:w-[340px] flex-shrink-0 border-r border-border flex-col h-full bg-card transition-all",
        (activeChannelId || showMetrics || (hasSearched && messageSearch.trim())) ? "hidden md:flex" : "flex"
      )}>
        {/* Header */}
        <div className="flex-none px-4 pt-5 pb-3">
          <div className="flex justify-between items-center mb-4">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-foreground dark:text-white">Mensagens</h1>
              {totalUnread > 0 && (
                <span className="px-2 py-0.5 bg-primary-600 text-white text-[10px] font-bold rounded-full min-w-[20px] text-center">
                  {totalUnread > 99 ? "99+" : totalUnread}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setShowMetrics(!showMetrics)}
                className={clsx(
                  "p-2 rounded-xl transition-colors",
                  showMetrics
                    ? "bg-primary-600 text-white"
                    : "bg-muted text-muted-foreground hover:bg-primary-50 dark:hover:bg-slate-600 hover:text-primary-600"
                )}
                title="Métricas (Admin)"
              >
                <ActivitySquare className="w-4 h-4" />
              </button>
              <button
                onClick={() => setIsCreating(!isCreating)}
                className={clsx(
                  "p-2 rounded-xl transition-colors",
                  isCreating
                    ? "bg-primary-600 text-white"
                    : "bg-muted text-muted-foreground hover:bg-primary-50 dark:hover:bg-slate-600 hover:text-primary-600"
                )}
                title="Novo Canal"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Search Inputs */}
          <div className="flex flex-col gap-2 mb-3">
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Buscar conversas..."
                value={channelSearch}
                onChange={(e) => setChannelSearch(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-muted border-0 rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-primary-500 outline-none transition-all"
              />
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Buscar em todas mensagens..."
                value={messageSearch}
                onChange={(e) => setMessageSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    handleSearchMessages(messageSearch);
                  }
                }}
                className="w-full pl-9 pr-8 py-2 bg-muted border-0 rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-primary-500 outline-none transition-all"
              />
              {isSearchingMessages ? (
                <Loader2 className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-primary-500 animate-spin" />
              ) : messageSearch ? (
                <button
                  onClick={() => {
                    setMessageSearch("");
                    setSearchResults([]);
                    setHasSearched(false);
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-muted-foreground"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : null}
            </div>
            {hasSearched && !isSearchingMessages && messageSearch.trim() && (
              <div className="text-xs text-muted-foreground pl-1 mt-1 flex justify-between items-center">
                <span>{searchResults.length} resultados encontrados</span>
              </div>
            )}
          </div>

          {/* Filter chips */}
          <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
            {[
              { key: "all" as const, label: "Todos" },
              ...Object.entries(CHANNEL_TYPE_META)
                .filter(([key]) => channelTypeCounts[key as string] > 0)
                .map(([key, meta]) => ({ key: key as ChannelType, label: meta.label })),
              ...(channelTypeCounts["archived"] > 0 ? [{ key: "archived" as const, label: "Arquivados" }] : []),
            ].map(({ key, label }) => (
              <button
                key={key}
                onClick={() => setChannelFilter(key as ChannelType | "all" | "archived")}
                className={clsx(
                  "px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors border",
                  channelFilter === key
                    ? "bg-primary-600 text-white border-primary-600"
                    : "bg-card text-muted-foreground border-border hover:bg-muted dark:hover:bg-slate-700"
                )}
              >
                {label}
                {channelTypeCounts[key as string] !== undefined && channelTypeCounts[key as string] > 0 ? ` (${channelTypeCounts[key as string]})` : ""}
              </button>
            ))}
          </div>
        </div>

        {/* Create channel form */}
        <AnimatePresence>
          {isCreating && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden border-b border-border "
            >
              <div className="p-4 space-y-3 bg-muted /50">
                <input
                  type="text"
                  placeholder="Nome do canal"
                  value={newChannelName}
                  onChange={(e) => setNewChannelName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-card text-foreground focus:ring-2 focus:ring-primary-500 outline-none"
                  autoFocus
                />
                <input
                  type="text"
                  placeholder="Descrição (opcional)"
                  value={newChannelDescription}
                  onChange={(e) => setNewChannelDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-card text-foreground focus:ring-2 focus:ring-primary-500 outline-none"
                />
                <div className="grid grid-cols-3 gap-1.5">
                  {(Object.entries(CHANNEL_TYPE_META) as [ChannelType, typeof CHANNEL_TYPE_META[ChannelType]][]).map(
                    ([key, meta]) => {
                      const Icon = meta.icon;
                      return (
                        <button
                          key={key}
                          onClick={() => setNewChannelType(key)}
                          className={clsx(
                            "flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition-colors",
                            newChannelType === key
                              ? "bg-primary-600 text-white"
                              : "bg-card border border-border text-muted-foreground hover:border-primary-300"
                          )}
                        >
                          <Icon className="w-3 h-3" />
                          {meta.label}
                        </button>
                      );
                    }
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setIsCreating(false)}
                    className="flex-1 px-3 py-2 text-sm font-medium text-muted-foreground bg-card border border-border rounded-lg hover:bg-muted dark:hover:bg-slate-600"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleCreateChannel}
                    disabled={!newChannelName.trim()}
                    className="flex-1 px-3 py-2 text-sm font-bold text-white bg-primary-600 rounded-lg hover:bg-primary-700 disabled:opacity-50"
                  >
                    Criar Canal
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Channel list */}
        <div className="flex-1 overflow-y-auto">
          {isLoading && channels.length === 0 ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-6 h-6 text-primary-500 animate-spin" />
            </div>
          ) : filteredChannels.length === 0 ? (
            <div className="p-8 text-center">
              <MessageSquare className="w-10 h-10 text-muted-foreground/60 dark:text-muted-foreground mx-auto mb-3" />
              <p className="text-sm text-muted-foreground dark:text-muted-foreground font-medium">
                {channelSearch ? "Nenhuma conversa encontrada" : "Nenhum canal ainda"}
              </p>
              <p className="text-xs text-muted-foreground dark:text-muted-foreground mt-1">
                Clique em + para criar um novo canal
              </p>
            </div>
          ) : (
            filteredChannels.map((channel) => {
              const typeMeta = CHANNEL_TYPE_META[channel.type] || CHANNEL_TYPE_META.group;
              const TypeIcon = typeMeta.icon;
              const isActive = activeChannelId === channel.id;
              const hasUnread = (channel.unread_count || 0) > 0;

              return (
                <button
                  key={channel.id}
                  onClick={() => handleSelectChannel(channel.id)}
                  className={clsx(
                    "w-full text-left px-4 py-3.5 flex items-start gap-3 transition-all border-b border-border /50",
                    isActive
                      ? "bg-primary-50 dark:bg-primary-900/20 border-l-[3px] border-l-primary-600"
                      : "hover:bg-muted dark:hover:bg-slate-700/50 border-l-[3px] border-l-transparent"
                  )}
                >
                  {/* Avatar */}
                  <div className="relative flex-shrink-0">
                    {channel.type === "direct" ? (
                      <Avatar className="w-12 h-12">
                        {resolveParticipantAvatar(channel.name, channel.avatar_url) && (
                          <AvatarImage src={getMediaUrl(resolveParticipantAvatar(channel.name, channel.avatar_url)!)} alt="Avatar" />
                        )}
                        <AvatarFallback className={clsx("text-white font-bold text-sm", avatarColor(channel.id))}>
                          {getInitials(channel.type === 'direct' ? resolveParticipantName(channel.name, channel.name) : channel.name)}
                        </AvatarFallback>
                      </Avatar>
                    ) : (
                      <div className={clsx("w-12 h-12 rounded-full flex items-center justify-center text-white font-bold text-sm", avatarColor(channel.id))}>
                        <TypeIcon className="w-5 h-5" />
                      </div>
                    )}
                    {channel.is_pinned && (
                      <span className="absolute -top-1 -right-1 w-4 h-4 bg-amber-400 rounded-full flex items-center justify-center">
                        <Pin className="w-2.5 h-2.5 text-white" />
                      </span>
                    )}
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-baseline mb-0.5">
                      <h3
                        className={clsx(
                          "text-sm truncate pr-2",
                          hasUnread ? "font-bold text-foreground dark:text-white" : "font-semibold text-foreground "
                        )}
                      >
                        {channel.type === 'direct' ? resolveParticipantName(channel.name, channel.name) : channel.name}
                      </h3>
                      <span
                        className={clsx(
                          "text-[11px] whitespace-nowrap ml-2 flex-shrink-0",
                          hasUnread ? "text-primary-600 dark:text-primary-400 font-semibold" : "text-muted-foreground dark:text-muted-foreground"
                        )}
                      >
                        {channel.last_message ? formatChannelTime(channel.last_message.sent_at) : ""}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <p
                        className={clsx(
                          "text-[13px] truncate",
                          hasUnread ? "text-foreground font-medium" : "text-muted-foreground dark:text-muted-foreground"
                        )}
                      >
                        {channel.last_message ? (
                          <>
                            {channel.last_message.sender_id === userId && (
                              <CheckCheck className="w-3.5 h-3.5 inline mr-1 text-primary-500" />
                            )}
                            {channel.last_message.content}
                          </>
                        ) : (
                          <span className="italic text-muted-foreground">Sem mensagens</span>
                        )}
                      </p>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        {channel.is_muted && <BellOff className="w-3.5 h-3.5 text-muted-foreground" />}
                        {hasUnread && (
                          <span className="px-1.5 py-0.5 bg-primary-600 text-white text-[10px] font-bold rounded-full min-w-[18px] text-center">
                            {channel.unread_count! > 99 ? "99+" : channel.unread_count}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════ */}
      {/* MAIN AREA (Chat or Metrics) */}
      {/* ═══════════════════════════════════════════════════ */}
      {showMetrics ? (
        <div className="flex-1 flex flex-col min-w-0 bg-muted h-full overflow-y-auto">
          <div className="flex-none h-[68px] flex items-center justify-between px-4 md:px-6 border-b border-border bg-card ">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowMetrics(false)}
                className="md:hidden p-2 -ml-2 text-muted-foreground hover:bg-muted rounded-lg"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <h2 className="text-lg font-bold text-foreground dark:text-white flex items-center gap-2">
                <ActivitySquare className="w-5 h-5 text-primary-500" />
                Painel Administrativo do Chat
              </h2>
            </div>
            <button
              onClick={() => setShowMetrics(false)}
              className="p-2 text-muted-foreground hover:text-muted-foreground dark:hover:text-muted-foreground/60 rounded-lg hover:bg-muted dark:hover:bg-slate-700"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="p-6 max-w-5xl mx-auto w-full space-y-6">
            {/* KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-muted-foreground dark:text-muted-foreground">Total de Mensagens</h3>
                  <div className="p-2 bg-primary-50 dark:bg-primary-900/30 rounded-lg">
                    <MessageSquare className="w-4 h-4 text-primary-600 dark:text-primary-400" />
                  </div>
                </div>
                <div className="text-2xl font-bold text-foreground dark:text-white">
                  {metrics?.total_messages?.toLocaleString() || "0"}
                </div>
              </div>

              <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-muted-foreground dark:text-muted-foreground">Canais Ativos</h3>
                  <div className="p-2 bg-status-ok-soft dark:bg-emerald-900/30 rounded-lg">
                    <Hash className="w-4 h-4 text-status-ok dark:text-emerald-400" />
                  </div>
                </div>
                <div className="text-2xl font-bold text-foreground dark:text-white">
                  {metrics?.total_channels?.toLocaleString() || "0"}
                </div>
              </div>

              <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-muted-foreground dark:text-muted-foreground">Tempo Médio Resp.</h3>
                  <div className="p-2 bg-status-warning-soft dark:bg-amber-900/30 rounded-lg">
                    <Clock className="w-4 h-4 text-status-warning dark:text-amber-400" />
                  </div>
                </div>
                <div className="text-2xl font-bold text-foreground dark:text-white">
                  {metrics?.avg_response_time_minutes || "0"} <span className="text-sm font-medium text-muted-foreground">min</span>
                </div>
              </div>

              <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-muted-foreground dark:text-muted-foreground">Msgs Sinalizadas</h3>
                  <div className="p-2 bg-status-critical-soft dark:bg-rose-900/30 rounded-lg">
                    <AlertTriangle className="w-4 h-4 text-status-critical dark:text-rose-400" />
                  </div>
                </div>
                <div className="text-2xl font-bold text-status-critical dark:text-rose-400">
                  {metrics?.flagged_messages || "0"}
                </div>
              </div>
            </div>

            {/* Moderation section (mock) */}
            <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-border flex justify-between items-center bg-muted/50 /50">
                <h3 className="font-bold text-foreground dark:text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-status-critical" />
                  Fila de Moderação
                </h3>
                <span className="px-2 py-1 bg-status-critical-soft text-status-critical dark:bg-rose-900/30 dark:text-rose-400 text-[10px] font-bold rounded-md">
                  {metrics?.flagged_messages || 0} pendentes
                </span>
              </div>
              <div className="p-5">
                {metrics?.flagged_messages > 0 ? (
                  <div className="space-y-3">
                    {/* Mock flagged message */}
                    <div className="flex items-start gap-3 p-3 rounded-xl border border-status-critical/30 bg-status-critical-soft/50 dark:border-rose-900/30 dark:bg-rose-900/10">
                      <div className="w-8 h-8 rounded-full bg-muted flex-shrink-0 flex items-center justify-center text-xs font-bold">BR</div>
                      <div className="flex-1">
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-sm font-bold text-foreground dark:text-white">Bruno Silva</span>
                          <span className="text-xs text-muted-foreground">Há 5 min no canal "Negócio #123"</span>
                        </div>
                        <p className="text-sm text-foreground ">
                          Isso é uma <span className="bg-rose-200 dark:bg-rose-800 px-1 rounded">fraude</span>, não vou assinar!
                        </p>
                        <div className="flex gap-2 mt-3">
                          <button className="px-3 py-1.5 bg-rose-600 text-white text-xs font-medium rounded-lg hover:bg-rose-700">Apagar e Bloquear</button>
                          <button className="px-3 py-1.5 bg-card border border-border text-foreground text-xs font-medium rounded-lg hover:bg-muted">Ignorar</button>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-8">
                    <CheckCheck className="w-8 h-8 text-status-ok mx-auto mb-2" />
                    <p className="text-sm font-medium text-muted-foreground dark:text-muted-foreground">Nenhuma mensagem aguardando moderação</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : hasSearched && messageSearch.trim() ? (
        <div className="flex-1 flex flex-col min-w-0 bg-muted h-full overflow-y-auto">
          <div className="flex-none h-[68px] flex items-center justify-between px-4 md:px-6 border-b border-border bg-card ">
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setMessageSearch("");
                  setSearchResults([]);
                  setHasSearched(false);
                }}
                className="md:hidden p-2 -ml-2 text-muted-foreground hover:bg-muted rounded-lg"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <h2 className="text-lg font-bold text-foreground dark:text-white flex items-center gap-2">
                <Search className="w-5 h-5 text-primary-500" />
                Resultados da Busca
              </h2>
            </div>
            <button
              onClick={() => {
                setMessageSearch("");
                setSearchResults([]);
              }}
              className="p-2 text-muted-foreground hover:text-muted-foreground dark:hover:text-muted-foreground/60 rounded-lg hover:bg-muted dark:hover:bg-slate-700"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="p-6 max-w-3xl mx-auto w-full space-y-4">
            {isSearchingMessages ? (
              <div className="flex justify-center py-10">
                <Loader2 className="w-8 h-8 text-primary-500 animate-spin" />
              </div>
            ) : searchResults.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground">Nenhum resultado encontrado.</div>
            ) : (
              searchResults.map((msg) => (
                <div key={msg.id} className="bg-card p-5 rounded-2xl shadow-sm border border-border cursor-pointer hover:border-primary-300 hover:shadow-md transition-all" onClick={() => {
                  handleSelectChannel(msg.channel_id);
                  setMessageSearch("");
                  setSearchResults([]);
                }}>
                  <div className="flex justify-between items-center mb-4">
                    <span className="font-bold text-sm text-foreground dark:text-white capitalize flex items-center gap-1">
                      {highlightText(resolveParticipantName(msg.sender_id, msg.sender_name), messageSearch)}
                      {msg.is_pinned && <Pin className="w-3 h-3 text-status-warning" />}
                    </span>
                    <span className="text-xs text-muted-foreground font-medium">{new Date(msg.sent_at).toLocaleString()}</span>
                  </div>
                  <div className="text-sm text-foreground bg-yellow-50/50 dark:bg-yellow-900/10 p-3 rounded-lg border border-yellow-100 dark:border-yellow-900/30 whitespace-pre-wrap">
                    {highlightText(msg.content || "", messageSearch)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : activeChannel ? (
        <div className="flex-1 flex flex-col min-w-0 bg-muted h-full relative">
          {/* Chat Header */}
          <div className="flex-none h-[60px] sm:h-[68px] flex items-center justify-between px-2 sm:px-3 md:px-5 border-b border-border bg-card z-10">
            <div className="flex items-center gap-2 md:gap-3 min-w-0">
              <button
                onClick={() => setActiveChannelId(null)}
                className="md:hidden p-2 -ml-1 text-muted-foreground hover:bg-muted rounded-lg flex-shrink-0"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              {activeChannel.type === "direct" ? (
                <Avatar className="w-10 h-10 flex-shrink-0">
                  {resolveParticipantAvatar(activeChannel.name, activeChannel.avatar_url) && (
                    <AvatarImage src={getMediaUrl(resolveParticipantAvatar(activeChannel.name, activeChannel.avatar_url)!)} alt="Avatar" />
                  )}
                  <AvatarFallback className={clsx("text-white font-bold text-sm", avatarColor(activeChannel.id))}>
                    {getInitials(activeChannel.type === 'direct' ? resolveParticipantName(activeChannel.name, activeChannel.name) : activeChannel.name)}
                  </AvatarFallback>
                </Avatar>
              ) : (
                <div className={clsx("w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-sm flex-shrink-0", avatarColor(activeChannel.id))}>
                  {(() => {
                    const Icon = CHANNEL_TYPE_META[activeChannel.type]?.icon || Hash;
                    return <Icon className="w-5 h-5" />;
                  })()}
                </div>
              )}
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-foreground dark:text-white truncate">
                  {activeChannel.type === 'direct' ? resolveParticipantName(activeChannel.name, activeChannel.name) : activeChannel.name}
                </h2>
                <p className="text-xs text-muted-foreground dark:text-muted-foreground flex items-center gap-1.5 truncate">
                  <span
                    className={clsx(
                      "px-1.5 py-0.5 rounded text-[10px] font-semibold flex-shrink-0",
                      CHANNEL_TYPE_META[activeChannel.type]?.color || "text-muted-foreground bg-muted"
                    )}
                  >
                    {CHANNEL_TYPE_META[activeChannel.type]?.label || activeChannel.type}
                  </span>
                  <span className="text-muted-foreground/60 dark:text-muted-foreground flex-shrink-0">|</span>
                  <Users className="w-3 h-3 flex-shrink-0" />
                  <span className="truncate">
                    <span className="hidden sm:inline">{activeChannel.participants?.length || 1} participante(s)</span>
                    <span className="sm:hidden">{activeChannel.participants?.length || 1}</span>
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {/* Add Participant */}
              {isAddingParticipant ? (
                <div className="flex items-center gap-2 mr-1">
                  <div className="relative">
                    <input
                      type="text"
                      placeholder="Buscar por nome..."
                      value={participantSearch}
                      onChange={(e) => setParticipantSearch(e.target.value)}
                      className="px-3 py-1.5 text-sm border border-border rounded-lg bg-card text-foreground focus:ring-2 focus:ring-primary-500 outline-none w-52"
                      autoFocus
                    />
                    {participantSearch.trim() && (
                      <div className="absolute top-full right-0 mt-1 w-64 bg-card rounded-lg shadow-xl border border-border z-50 overflow-hidden">
                        {isSearchingParticipants ? (
                          <div className="p-3 text-center text-sm text-muted-foreground">
                            <Loader2 className="w-4 h-4 animate-spin mx-auto" />
                          </div>
                        ) : participantResults.length > 0 ? (
                          <ul className="max-h-60 overflow-y-auto">
                            {participantResults.map((r) => (
                              <li key={r.id}>
                                <button
                                  onClick={() => handleAddParticipant(r.id)}
                                  className="w-full text-left px-4 py-2.5 hover:bg-muted dark:hover:bg-slate-700 flex items-center gap-3 transition-colors"
                                >
                                  <Avatar className="w-8 h-8">
                                    {resolveParticipantAvatar(r.id, r.avatar_url) && (
                                      <AvatarImage src={getMediaUrl(resolveParticipantAvatar(r.id, r.avatar_url)!)} alt="Avatar" />
                                    )}
                                    <AvatarFallback className={clsx("text-white text-xs font-bold", avatarColor(r.id))}>
                                      {getInitials(r.name)}
                                    </AvatarFallback>
                                  </Avatar>
                                  <div>
                                    <div className="text-sm font-medium text-foreground dark:text-white">{r.name}</div>
                                    <div className="text-[11px] text-muted-foreground">{r.type}</div>
                                  </div>
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <div className="p-3 text-center text-sm text-muted-foreground">Nenhum resultado</div>
                        )}
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => { setIsAddingParticipant(false); setParticipantSearch(""); setParticipantResults([]); }}
                    className="p-1.5 text-muted-foreground hover:text-muted-foreground rounded"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setIsAddingParticipant(true)}
                  className="p-2 text-muted-foreground dark:text-muted-foreground hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-lg transition-colors"
                  title="Adicionar Participante"
                >
                  <UserPlus className="w-[18px] h-[18px]" />
                </button>
              )}
              <button className="hidden sm:flex p-1.5 sm:p-2 text-muted-foreground dark:text-muted-foreground hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-lg transition-colors" title="Chamada de voz">
                <Phone className="w-[18px] h-[18px]" />
              </button>
              <button className="hidden sm:flex p-1.5 sm:p-2 text-muted-foreground dark:text-muted-foreground hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-lg transition-colors" title="Chamada de vídeo">
                <Video className="w-[18px] h-[18px]" />
              </button>
              <div className="w-px h-5 bg-muted mx-0.5" />
              <button
                onClick={() => setShowDetails(!showDetails)}
                className={clsx(
                  "p-1.5 sm:p-2 rounded-lg transition-colors",
                  showDetails
                    ? "text-primary-600 bg-primary-50 dark:bg-primary-900/20"
                    : "text-muted-foreground dark:text-muted-foreground hover:text-muted-foreground dark:hover:text-muted-foreground hover:bg-muted dark:hover:bg-slate-700"
                )}
                title="Detalhes do Canal"
              >
                <Info className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>

          {/* Messages List */}
          <div
            ref={messagesContainerRef}
            onScroll={handleScroll}
            className="flex-1 overflow-y-auto overflow-x-hidden px-2 sm:px-4 md:px-6 py-4 space-y-1.5 md:space-y-2"
            style={{ backgroundImage: "radial-gradient(circle at 1px 1px, rgb(226 232 240 / 0.3) 1px, transparent 0)", backgroundSize: "24px 24px" }}
          >
            {messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center">
                <div className="w-16 h-16 rounded-2xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center mb-4">
                  <MessageSquare className="w-8 h-8 text-primary-400" />
                </div>
                <h3 className="text-sm font-bold text-foreground mb-1">Nenhuma mensagem ainda</h3>
                <p className="text-xs text-muted-foreground dark:text-muted-foreground max-w-[220px]">
                  Envie a primeira mensagem para iniciar a conversa neste canal
                </p>
              </div>
            ) : (
              messagesWithDates.map((item, idx) => {
                if (item.type === "date") {
                  return (
                    <div key={`date-${idx}`} className="flex items-center justify-center py-3">
                      <span className="px-3 py-1 bg-card text-[11px] font-semibold text-muted-foreground dark:text-muted-foreground rounded-full shadow-sm border border-border ">
                        {formatDateSeparator(item.date)}
                      </span>
                    </div>
                  );
                }

                const msg = item.msg;
                const isMe = msg.sender_id === userId;
                const isSystem = msg.content_type === "system";
                const isPinned = msg.is_pinned;

                if (isSystem) {
                  return (
                    <div key={msg.id} className="flex justify-center py-2">
                      <span className="px-3 py-1.5 bg-muted text-[11px] text-muted-foreground dark:text-muted-foreground rounded-full italic">
                        {msg.content}
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    key={msg.id}
                    className={clsx("flex flex-col group mb-1", isMe ? "items-end" : "items-start")}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenu({ msg, x: e.clientX, y: e.clientY });
                    }}
                  >
                    {/* Pinned indicator */}
                    {isPinned && (
                      <div className={clsx("flex items-center gap-1 text-[10px] text-status-warning dark:text-amber-400 font-medium mb-0.5 px-1", isMe ? "flex-row-reverse" : "")}>
                        <Pin className="w-3 h-3" /> Fixada
                      </div>
                    )}

                    <div className={clsx("flex items-end gap-1.5 sm:gap-2 max-w-[85%] sm:max-w-[75%] lg:max-w-[65%]", isMe ? "flex-row-reverse" : "")}>
                      {/* Avatar */}
                      {!isMe && (
                        <Avatar className="w-6 h-6 sm:w-8 sm:h-8 flex-shrink-0 mb-1" title={resolveParticipantName(msg.sender_id, msg.sender_name)}>
                          {resolveParticipantAvatar(msg.sender_id, (msg as any).sender_avatar_url) && (
                            <AvatarImage src={getMediaUrl(resolveParticipantAvatar(msg.sender_id, (msg as any).sender_avatar_url)!)} alt="Avatar" />
                          )}
                          <AvatarFallback className={clsx("text-white text-[11px] font-bold", avatarColor(msg.sender_id))}>
                            {getInitials(resolveParticipantName(msg.sender_id, msg.sender_name))}
                          </AvatarFallback>
                        </Avatar>
                      )}

                      <div className="relative">
                        {/* Reply preview */}
                        {msg.reply_to && (
                          <div
                            className={clsx(
                              "mx-1 mb-[-4px] pt-2 pb-3 px-3 rounded-t-xl text-[11px] border-l-2",
                              isMe
                                ? "bg-primary-700/50 text-primary-200 border-l-primary-300"
                                : "bg-muted text-muted-foreground dark:text-muted-foreground border-l-primary-400"
                            )}
                          >
                            <span className="font-semibold">{msg.reply_to.sender_name}</span>
                            <p className="truncate max-w-[250px]">{msg.reply_to.content}</p>
                          </div>
                        )}

                        {/* Bubble */}
                        <div
                          className={clsx(
                            "px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-2xl text-[13.5px] sm:text-[14px] leading-relaxed shadow-sm relative flow-root min-w-[60px]",
                            isMe
                              ? "bg-primary-600 text-white rounded-br-sm sm:rounded-br-md"
                              : "bg-card border border-border text-foreground rounded-bl-sm sm:rounded-bl-md"
                          )}
                        >
                          {/* Sender name */}
                          {!isMe && (
                            <div className="text-[11px] font-bold text-primary-600 dark:text-primary-400 mb-0.5 capitalize">
                              {resolveParticipantName(msg.sender_id, msg.sender_name)}
                            </div>
                          )}

                          {/* Attachments */}
                          {msg.attachments && msg.attachments.length > 0 && (
                            <div className="mb-2">
                              {msg.attachments.map((att, i) =>
                                att.type?.startsWith("image/") ? (
                                  <button
                                    key={i}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openAttachment(att);
                                    }}
                                    className="block rounded-lg overflow-hidden"
                                  >
                                    <img
                                      src={getImgproxyUrl(resolveAttachmentUrl(att), { width: 280, height: 200 })}
                                      alt={att.name}
                                      className="rounded-lg max-w-[280px] max-h-[200px] object-cover"
                                      loading="lazy"
                                      decoding="async"
                                    />
                                  </button>
                                ) : (
                                  <button
                                    key={i}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openAttachment(att);
                                    }}
                                    className={clsx(
                                      "flex items-center gap-2 px-3 py-2 rounded-lg text-xs",
                                      isMe ? "bg-primary-700/40" : "bg-muted "
                                    )}
                                  >
                                    <FileIcon className="w-4 h-4 flex-shrink-0" />
                                    <div className="min-w-0">
                                      <div className="font-medium truncate">{att.name}</div>
                                      <div className="text-[10px] opacity-70">{formatFileSize(att.size)}</div>
                                    </div>
                                  </button>
                                )
                              )}
                            </div>
                          )}

                          {/* Content */}
                          <span className="whitespace-pre-wrap break-words">{msg.content}</span>

                          {/* Time + read status */}
                          <span
                            className={clsx(
                              "inline-flex items-center gap-1 ml-2 text-[10px] float-right mt-1.5 relative top-1",
                              isMe ? "text-primary-200" : "text-muted-foreground dark:text-muted-foreground"
                            )}
                          >
                            {msg.is_edited && <span className="italic">editada</span>}
                            {formatMessageTime(msg.sent_at)}
                            {isMe && (
                              msg.read_by.length > 1 ? (
                                <CheckCheck className="w-3.5 h-3.5 text-sky-300" />
                              ) : (
                                <Check className="w-3.5 h-3.5" />
                              )
                            )}
                          </span>
                        </div>

                        {/* Reactions */}
                        {msg.reactions && msg.reactions.length > 0 && (
                          <div className={clsx("flex flex-wrap gap-1 mt-1", isMe ? "justify-end" : "justify-start")}>
                            {msg.reactions.map((r) => (
                              <button
                                key={r.emoji}
                                onClick={() => handleReaction(msg, r.emoji)}
                                className={clsx(
                                  "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border transition-colors",
                                  r.user_ids.includes(userId)
                                    ? "bg-primary-50 dark:bg-primary-900/30 border-primary-200 dark:border-primary-700 text-primary-600 dark:text-primary-400"
                                    : "bg-card border-border text-muted-foreground dark:text-muted-foreground hover:bg-muted dark:hover:bg-slate-700"
                                )}
                              >
                                {r.emoji} <span className="font-medium">{r.user_ids.length}</span>
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Quick actions on hover */}
                        <div
                          className={clsx(
                            "absolute top-0 opacity-0 group-hover:opacity-100 transition-opacity flex items-center bg-card rounded-lg shadow-md border border-border overflow-hidden",
                            isMe ? "left-0 -translate-x-full ml-[-8px]" : "right-0 translate-x-full mr-[-8px]"
                          )}
                        >
                          {QUICK_REACTIONS.slice(0, 3).map((emoji) => (
                            <button
                              key={emoji}
                              onClick={(e) => { e.stopPropagation(); handleReaction(msg, emoji); }}
                              className="p-1.5 hover:bg-muted dark:hover:bg-slate-700 text-sm transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                          <button
                            onClick={(e) => { e.stopPropagation(); startReply(msg); }}
                            className="p-1.5 hover:bg-muted dark:hover:bg-slate-700 text-muted-foreground transition-colors"
                            title="Responder"
                          >
                            <Reply className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = (e.target as HTMLElement).getBoundingClientRect();
                              setContextMenu({ msg, x: rect.left, y: rect.bottom });
                            }}
                            className="p-1.5 hover:bg-muted dark:hover:bg-slate-700 text-muted-foreground transition-colors"
                          >
                            <MoreHorizontal className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />

            {/* Typing Indicator */}
            {Object.keys(typingUsers).length > 0 && (
              <div className="flex items-center gap-2 px-3 sm:px-4 py-1">
                <div className="flex gap-1 items-center bg-card rounded-full px-3 py-1.5 shadow-sm border border-border ">
                  <div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                  <div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                  <div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
                <span className="text-xs text-muted-foreground font-medium">
                  {Object.values(typingUsers).map(u => u.senderName).join(', ')} {Object.keys(typingUsers).length > 1 ? 'estão digitando...' : 'está digitando...'}
                </span>
              </div>
            )}
          </div>

          {/* Scroll to bottom button */}
          <AnimatePresence>
            {showScrollButton && (
              <motion.button
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                onClick={scrollToBottom}
                className="absolute bottom-24 right-6 p-2.5 bg-card border border-border rounded-full shadow-lg text-muted-foreground hover:text-primary-600 transition-colors z-20"
              >
                <ArrowDown className="w-5 h-5" />
              </motion.button>
            )}
          </AnimatePresence>

          {/* Input Area */}
          <div className="flex-none px-2 sm:px-4 md:px-6 py-2 sm:py-3 bg-card border-t border-border">
            {activeChannel.status === "closed" || activeChannel.status === "archived" ? (
              <div className="flex items-center justify-center p-3 bg-muted border border-border rounded-xl text-muted-foreground dark:text-muted-foreground text-sm">
                <Lock className="w-4 h-4 mr-2" />
                {activeChannel.status === "closed" ? "Canal encerrado" : "Canal arquivado"}
              </div>
            ) : (
              <>
                {/* Reply / Edit preview */}
                <AnimatePresence>
                  {(replyTo || editingMessage) && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="flex items-center gap-3 px-3 py-2 mb-2 bg-muted rounded-lg border-l-[3px] border-l-primary-500">
                        {editingMessage ? (
                          <Edit3 className="w-4 h-4 text-primary-500 flex-shrink-0" />
                        ) : (
                          <Reply className="w-4 h-4 text-primary-500 flex-shrink-0" />
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="text-[11px] font-bold text-primary-600 dark:text-primary-400">
                            {editingMessage ? "Editando mensagem" : replyTo?.sender_name}
                          </div>
                          <div className="text-xs text-muted-foreground dark:text-muted-foreground truncate">
                            {editingMessage?.content || replyTo?.content}
                          </div>
                        </div>
                        <button
                          onClick={() => { setReplyTo(null); setEditingMessage(null); setMessageText(""); }}
                          className="p-1 text-muted-foreground hover:text-muted-foreground rounded"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Attachments preview */}
                <AnimatePresence>
                  {attachments.length > 0 && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden mb-2"
                    >
                      <div className="flex flex-wrap gap-2 px-1">
                        {attachments.map((file, idx) => (
                          <div key={idx} className="relative group flex items-center gap-2 px-3 py-2 bg-muted rounded-lg border border-border max-w-xs">
                            {file.type.startsWith("image/") ? (
                              <div className="w-8 h-8 rounded bg-muted overflow-hidden flex-shrink-0">
                                <img src={URL.createObjectURL(file)} alt="preview" className="w-full h-full object-cover" />
                              </div>
                            ) : (
                              <FileIcon className="w-5 h-5 text-primary-500 flex-shrink-0" />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-[11px] font-medium text-foreground truncate">{file.name}</p>
                              <p className="text-[10px] text-muted-foreground">{formatFileSize(file.size)}</p>
                            </div>
                            <button
                              onClick={() => removeAttachment(idx)}
                              className="p-1 rounded-full bg-muted dark:bg-slate-600 text-muted-foreground hover:text-status-critical opacity-0 group-hover:opacity-100 transition-opacity absolute -top-1.5 -right-1.5 shadow-sm"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Compose */}
                <div className="flex items-end gap-1 md:gap-2 bg-muted border border-border rounded-2xl px-2 py-1.5 focus-within:ring-2 focus-within:ring-primary-500 focus-within:border-transparent transition-all">
                  {/* File upload */}
                  <input type="file" multiple ref={fileInputRef} className="hidden" onChange={handleFileUpload} />
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="p-1.5 sm:p-2 text-muted-foreground dark:text-muted-foreground hover:text-primary-600 dark:hover:text-primary-400 flex-shrink-0 transition-colors"
                    title="Anexar arquivo"
                  >
                    <Paperclip className="w-5 h-5" />
                  </button>

                  {/* Textarea */}
                  {/* Autocomplete Popover */}
                  <AnimatePresence>
                    {autocomplete.type && autocomplete.results.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 10 }}
                        className="absolute bottom-full left-4 mb-2 bg-card rounded-xl shadow-xl border border-border w-64 max-h-60 overflow-y-auto z-50"
                      >
                        <div className="p-2 border-b border-border bg-muted /50">
                          <span className="text-xs font-semibold text-muted-foreground uppercase">
                            {autocomplete.type === 'mention' ? 'Mencionar Usuário' : autocomplete.type === 'hashtag' ? 'Tags Populares' : 'Comandos'}
                          </span>
                        </div>
                        <ul className="p-1">
                          {autocomplete.results.map((result) => (
                            <li key={result.id}>
                              <button
                                onClick={() => handleAutocompleteSelect(result.id, result.name)}
                                className="w-full text-left px-3 py-2 text-sm text-foreground hover:bg-primary-50 dark:hover:bg-slate-700 hover:text-primary-600 dark:hover:text-primary-400 rounded-lg flex items-center justify-between transition-colors"
                              >
                                <span className="font-medium">
                                  {autocomplete.type === 'mention' ? '@' : autocomplete.type === 'hashtag' ? '#' : ''}
                                  {result.name}
                                </span>
                                {result.desc && <span className="text-xs text-muted-foreground">{result.desc}</span>}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <textarea
                    ref={textareaRef}
                    rows={1}
                    placeholder="Digite sua mensagem..."
                    value={messageText}
                    onChange={(e) => {
                      setMessageText(e.target.value);
                      handleTyping();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        editingMessage ? handleEditMessage() : handleSendMessage();
                      }
                      if (e.key === "Escape") {
                        setReplyTo(null);
                        setEditingMessage(null);
                        setMessageText("");
                      }
                    }}
                    className="flex-1 bg-transparent border-0 focus:ring-0 resize-none py-2 px-1 text-sm text-foreground placeholder:text-muted-foreground dark:placeholder:text-muted-foreground outline-none"
                    style={{ minHeight: "40px", maxHeight: "160px" }}
                  />

                  <div className="w-px h-6 bg-border mx-1 self-center hidden md:block" />

                  {/* Templates Button */}
                  <div className="relative hidden md:block">
                    <button
                      onClick={() => setShowTemplates(!showTemplates)}
                      className={clsx(
                        "p-2 flex-shrink-0 transition-colors rounded-lg",
                        showTemplates ? "bg-primary-50 text-primary-600" : "text-muted-foreground dark:text-muted-foreground hover:text-muted-foreground dark:hover:text-muted-foreground"
                      )}
                      title="Templates de Mensagem"
                    >
                      <LayoutTemplate className="w-5 h-5" />
                    </button>

                    <AnimatePresence>
                      {showTemplates && (
                        <motion.div
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 8 }}
                          className="absolute bottom-full right-0 mb-2 w-[320px] bg-card border border-border shadow-2xl rounded-xl z-50 overflow-hidden"
                        >
                          <div className="px-3 py-2 border-b border-border bg-muted /50">
                            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Templates Rápidos</span>
                          </div>
                          <div className="max-h-[250px] overflow-y-auto p-2 space-y-1">
                            {templates.map(t => (
                              <button
                                key={t.id}
                                onClick={() => handleTemplateSelect(t)}
                                className="w-full text-left p-2 rounded-lg hover:bg-muted dark:hover:bg-slate-700 transition-colors"
                              >
                                <div className="text-sm font-medium text-foreground mb-0.5">{t.name}</div>
                                <div className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">{t.content}</div>
                              </button>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Emoji picker */}
                  <div className="relative" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={(e) => { e.stopPropagation(); setShowEmojiPicker(!showEmojiPicker); }}
                      className={clsx(
                        "p-2 flex-shrink-0 transition-colors",
                        showEmojiPicker ? "text-primary-600" : "text-muted-foreground dark:text-muted-foreground hover:text-muted-foreground dark:hover:text-muted-foreground"
                      )}
                    >
                      <Smile className="w-5 h-5" />
                    </button>

                    <AnimatePresence>
                      {showEmojiPicker && (
                        <motion.div
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 8 }}
                          className="absolute bottom-full right-0 mb-2 w-[320px] bg-card border border-border shadow-2xl rounded-2xl z-50 overflow-hidden"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {/* Category tabs */}
                          <div className="flex border-b border-border px-2 pt-2">
                            {EMOJI_CATEGORIES.map((cat, i) => (
                              <button
                                key={i}
                                onClick={() => setEmojiCategory(i)}
                                className={clsx(
                                  "px-2.5 py-1.5 text-[11px] font-semibold rounded-t-lg transition-colors",
                                  emojiCategory === i
                                    ? "bg-primary-50 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400"
                                    : "text-muted-foreground hover:text-foreground dark:hover:text-muted-foreground/60"
                                )}
                              >
                                {cat.label}
                              </button>
                            ))}
                          </div>
                          <div className="p-3 grid grid-cols-8 gap-1 max-h-[200px] overflow-y-auto">
                            {EMOJI_CATEGORIES[emojiCategory].emojis.map((emoji) => (
                              <button
                                key={emoji}
                                onClick={() => {
                                  setMessageText((prev) => prev + emoji);
                                  textareaRef.current?.focus();
                                }}
                                className="w-8 h-8 flex items-center justify-center text-lg hover:bg-muted dark:hover:bg-slate-700 rounded-lg transition-colors"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Send button */}
                  <button
                    onClick={editingMessage ? handleEditMessage : handleSendMessage}
                    disabled={!messageText.trim() || isSending}
                    className={clsx(
                      "p-2 sm:p-2.5 rounded-xl flex-shrink-0 shadow-sm transition-all",
                      messageText.trim()
                        ? "bg-primary-600 text-white hover:bg-primary-700"
                        : "bg-muted dark:bg-slate-600 text-muted-foreground dark:text-muted-foreground"
                    )}
                  >
                    {isSending ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : editingMessage ? (
                      <Check className="w-5 h-5" />
                    ) : (
                      <Send className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        /* Empty state — no channel selected */
        <div className="hidden md:flex flex-1 items-center justify-center bg-muted ">
          <div className="text-center max-w-sm">
            <div className="w-20 h-20 rounded-3xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center mx-auto mb-5">
              <MessageSquare className="w-10 h-10 text-primary-400" />
            </div>
            <h2 className="text-lg font-bold text-foreground dark:text-white mb-2">Central de Mensagens</h2>
            <p className="text-sm text-muted-foreground dark:text-muted-foreground mb-6 leading-relaxed">
              Canal de comunicação para transações imobiliárias. Conecte-se com leads, clientes, proprietários, corretores e parceiros.
            </p>
            <button
              onClick={() => setIsCreating(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm"
            >
              <Plus className="w-4 h-4" /> Iniciar Conversa
            </button>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════ */}
      {/* RIGHT SIDEBAR — Channel Details */}
      {/* ═══════════════════════════════════════════════════ */}
      <AnimatePresence>
        {activeChannel && showDetails && (
          <motion.div
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 320, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="absolute md:relative right-0 z-50 flex-shrink-0 border-l border-border bg-card flex flex-col h-full overflow-hidden shadow-2xl md:shadow-none"
            style={{ maxWidth: "100vw" }}
          >
            <div className="h-[68px] flex items-center justify-between px-5 border-b border-border ">
              <h3 className="font-bold text-foreground dark:text-white text-sm">Detalhes</h3>
              <button
                onClick={() => setShowDetails(false)}
                className="p-1.5 text-muted-foreground hover:text-muted-foreground dark:hover:text-muted-foreground/60 rounded-lg hover:bg-muted dark:hover:bg-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              {/* Channel info */}
              <div className="px-5 py-6 flex flex-col items-center text-center border-b border-border ">
                <div
                  className={clsx(
                    "w-20 h-20 rounded-2xl flex items-center justify-center text-white font-bold text-2xl mb-3",
                    avatarColor(activeChannel.id)
                  )}
                >
                  {activeChannel.type === "direct" ? (
                    resolveParticipantAvatar(activeChannel.name, activeChannel.avatar_url) ? (
                      <img src={getMediaUrl(resolveParticipantAvatar(activeChannel.name, activeChannel.avatar_url)!)} alt="Avatar" className="w-full h-full object-cover rounded-full shrink-0" />
                    ) : (
                      getInitials(resolveParticipantName(activeChannel.name, activeChannel.name))
                    )
                  ) : (() => { const I = CHANNEL_TYPE_META[activeChannel.type]?.icon || Hash; return <I className="w-8 h-8" />; })()}
                </div>
                <h4 className="text-base font-bold text-foreground dark:text-white">
                  {activeChannel.type === 'direct' ? resolveParticipantName(activeChannel.name, activeChannel.name) : activeChannel.name}
                </h4>
                {activeChannel.description && (
                  <p className="text-xs text-muted-foreground dark:text-muted-foreground mt-1">{activeChannel.description}</p>
                )}
                <div className="flex items-center gap-2 mt-3">
                  <span className={clsx("px-2 py-1 rounded-md text-[10px] font-semibold", CHANNEL_TYPE_META[activeChannel.type]?.color)}>
                    {CHANNEL_TYPE_META[activeChannel.type]?.label}
                  </span>
                  <span className={clsx(
                    "px-2 py-1 rounded-md text-[10px] font-semibold",
                    activeChannel.status === "open" ? "bg-status-ok-soft text-status-ok" : "bg-muted text-muted-foreground"
                  )}>
                    {activeChannel.status === "open" ? "Ativo" : activeChannel.status === "archived" ? "Arquivado" : "Encerrado"}
                  </span>
                </div>
              </div>

              {/* Quick actions */}
              <div className="px-5 py-4 border-b border-border grid grid-cols-3 gap-2">
                <button
                  onClick={handleToggleMuteChannel}
                  className="flex flex-col items-center gap-1.5 p-2 rounded-lg hover:bg-muted dark:hover:bg-slate-700 transition-colors"
                >
                  {activeChannel.is_muted ? <Bell className="w-4 h-4 text-muted-foreground" /> : <BellOff className="w-4 h-4 text-muted-foreground" />}
                  <span className="text-[10px] font-medium text-muted-foreground dark:text-muted-foreground">
                    {activeChannel.is_muted ? "Ativar" : "Silenciar"}
                  </span>
                </button>
                <button
                  onClick={handleTogglePinChannel}
                  className="flex flex-col items-center gap-1.5 p-2 rounded-lg hover:bg-muted dark:hover:bg-slate-700 transition-colors"
                >
                  {activeChannel.is_pinned ? <PinOff className="w-4 h-4 text-status-warning" /> : <Pin className="w-4 h-4 text-muted-foreground" />}
                  <span className="text-[10px] font-medium text-muted-foreground dark:text-muted-foreground">
                    {activeChannel.is_pinned ? "Desafixar" : "Fixar"}
                  </span>
                </button>
                <button
                  onClick={handleArchiveChannel}
                  className="flex flex-col items-center gap-1.5 p-2 rounded-lg hover:bg-muted dark:hover:bg-slate-700 transition-colors"
                >
                  <Archive className="w-4 h-4 text-muted-foreground" />
                  <span className="text-[10px] font-medium text-muted-foreground dark:text-muted-foreground">Arquivar</span>
                </button>
              </div>

              {/* Participants */}
              <div className="px-5 py-4">
                <h5 className="text-[11px] font-bold text-muted-foreground dark:text-muted-foreground uppercase tracking-wider mb-3">
                  Participantes ({activeChannel.participants?.length || 0})
                </h5>
                <div className="space-y-2">
                  {activeChannel.participants?.map((p) => {
                    const participant = typeof p === "string" ? { id: p, name: p, role: "member" as const, joined_at: "" } : p;
                    const pId = participant.id;
                    const fallbackName = typeof p === "string" ? pId : participant.name;
                    const pName = resolveParticipantName(pId, fallbackName);
                    const pRole = participant.role;
                    const pEntityType = (participant as Participant).entity_type;

                    return (
                      <div key={pId} className="flex items-center justify-between group py-1">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar className="w-9 h-9 flex-shrink-0">
                            {resolveParticipantAvatar(pId, (participant as any).avatar_url) && (
                              <AvatarImage src={getMediaUrl(resolveParticipantAvatar(pId, (participant as any).avatar_url)!)} alt="Avatar" />
                            )}
                            <AvatarFallback className={clsx("text-white text-xs font-bold", avatarColor(pId))}>
                              {getInitials(pName)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-foreground truncate">{pName}</div>
                            <div className="flex items-center gap-1.5">
                              {pRole === "admin" && (
                                <span className="text-[9px] font-bold text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/30 px-1.5 py-0.5 rounded">Admin</span>
                              )}
                              {pEntityType && (
                                <span className="text-[10px] text-muted-foreground dark:text-muted-foreground capitalize">{pEntityType}</span>
                              )}
                            </div>
                          </div>
                        </div>
                        {pId !== userId && activeChannel.status === "open" && (
                          <button
                            onClick={() => handleRemoveParticipant(pId)}
                            className="text-muted-foreground/60 hover:text-status-critical opacity-0 group-hover:opacity-100 transition-all p-1"
                            title="Remover"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Close channel */}
              {activeChannel.status === "open" && (
                <div className="px-5 py-4 border-t border-border ">
                  <button
                    onClick={handleCloseChannel}
                    className="w-full py-2.5 px-4 bg-status-critical-soft dark:bg-red-900/20 hover:bg-status-critical-soft dark:hover:bg-red-900/30 text-status-critical dark:text-red-400 text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2"
                  >
                    <Lock className="w-4 h-4" /> Encerrar Canal
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ═══════════════════════════════════════════════════ */}
      {/* CONTEXT MENU */}
      {/* ═══════════════════════════════════════════════════ */}
      <AnimatePresence>
        {contextMenu && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="fixed z-[100] bg-card border border-border rounded-xl shadow-2xl overflow-hidden min-w-[180px]"
            style={{ top: Math.min(contextMenu.y, window.innerHeight - 280), left: Math.min(contextMenu.x, window.innerWidth - 200) }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="py-1">
              <button
                onClick={() => startReply(contextMenu.msg)}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-foreground hover:bg-muted dark:hover:bg-slate-700 transition-colors"
              >
                <Reply className="w-4 h-4 text-muted-foreground" /> Responder
              </button>

              <div className="flex items-center gap-1 px-4 py-2 border-t border-b border-border ">
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    onClick={() => { handleReaction(contextMenu.msg, emoji); setContextMenu(null); }}
                    className="p-1.5 hover:bg-muted dark:hover:bg-slate-600 rounded-lg text-base transition-colors"
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              <button
                onClick={() => copyMessage(contextMenu.msg)}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-foreground hover:bg-muted dark:hover:bg-slate-700 transition-colors"
              >
                <Copy className="w-4 h-4 text-muted-foreground" /> Copiar
              </button>

              <button
                onClick={() => { handleTogglePin(contextMenu.msg); setContextMenu(null); }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-foreground hover:bg-muted dark:hover:bg-slate-700 transition-colors"
              >
                {contextMenu.msg.is_pinned ? <PinOff className="w-4 h-4 text-muted-foreground" /> : <Pin className="w-4 h-4 text-muted-foreground" />}
                {contextMenu.msg.is_pinned ? "Desafixar" : "Fixar"}
              </button>

              {contextMenu.msg.sender_id === userId && (
                <>
                  <button
                    onClick={() => startEdit(contextMenu.msg)}
                    className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-foreground hover:bg-muted dark:hover:bg-slate-700 transition-colors"
                  >
                    <Edit3 className="w-4 h-4 text-muted-foreground" /> Editar
                  </button>
                  <button
                    onClick={() => { handleDeleteMessage(contextMenu.msg); setContextMenu(null); }}
                    className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-status-critical dark:text-red-400 hover:bg-status-critical-soft dark:hover:bg-red-900/20 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" /> Apagar
                  </button>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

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
