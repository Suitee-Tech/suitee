import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  clearConversations,
  deleteConversation,
  listConversations,
  listMessages,
  type AIMessage,
  type Conversation,
} from "../../../services/ai.service";
import { maskPiiText } from "../../../utils/pii-mask";
import type { AIChatUser, ChatMessage } from "../types";

const MAX_PREVIEW_TARGETS = 8;
const PREVIEW_CONCURRENCY = 3;

function readStoredCompanyId(): string {
  try {
    return localStorage.getItem("current_company_id") || "";
  } catch {
    return "";
  }
}

export function formatConversationTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function sanitizeConversationPreview(raw: string): string {
  const starPlaceholder = "PIISTARSPLACEHOLDER";
  const cleaned = raw
    .replace(/```suitee_(cards|action|a2ui)[\s\S]*?```/g, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/```[\s\S]*$/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/(^|\s)#{1,6}(?=\s|$)/gm, "$1")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*\|?[\s:-]+(?:\|[\s:-]+)+\|?\s*$/gm, "")
    .replace(/\|/g, " ")
    .replace(/\*{3,}/g, starPlaceholder)
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/\*\*|__|~~|`/g, "")
    .replace(new RegExp(starPlaceholder, "g"), "***")
    .replace(/\s+/g, " ")
    .trim();
  const stripped = maskPiiText(cleaned);
  if (stripped.length <= 140) return stripped;
  return `${stripped.slice(0, 140).trim()}…`;
}

export function mapPersistedMessages(msgs: AIMessage[]): ChatMessage[] {
  const ui: ChatMessage[] = [];
  for (const m of msgs) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    if (m.role === "assistant" && !m.content) continue;
    ui.push({
      id: m.id,
      role: m.role,
      content: m.content,
      timestamp: new Date(m.created_at),
      status: "ok",
      revealablePii: m.revealable_pii,
      a2uiEnvelopes: m.a2ui_envelopes,
    });
  }
  return ui;
}

function readCachedHistory(storageKey: string): {
  conversations: Conversation[];
  previews: Record<string, string>;
} {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { conversations: [], previews: {} };
    const parsed = JSON.parse(raw) as {
      conversations?: Conversation[];
      previews?: Record<string, string>;
    };
    const safePreviews: Record<string, string> = {};
    if (parsed.previews && typeof parsed.previews === "object") {
      for (const [k, v] of Object.entries(parsed.previews)) {
        if (typeof v === "string") {
          safePreviews[k] = sanitizeConversationPreview(v);
        }
      }
    }
    return {
      conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
      previews: safePreviews,
    };
  } catch {
    return { conversations: [], previews: {} };
  }
}

interface UseAIChatHistoryOptions {
  open: boolean;
  user: AIChatUser;
  historyOpen: boolean;
  onHydratedMessages: (conversationId: string, messages: ChatMessage[]) => void;
  onConversationLoaded: (conversationId: string, messages: ChatMessage[]) => void;
  onResetConversation: () => void;
  canSkipHydration: () => boolean;
}

/**
 * Gerencia histórico de conversas, cache segmentado por tenant/usuário e pré-visualização sem waterfall N+1.
 */
export function useAIChatHistory({
  open,
  user,
  historyOpen,
  onHydratedMessages,
  onConversationLoaded,
  onResetConversation,
  canSkipHydration,
}: UseAIChatHistoryOptions) {
  const [storedCompanyId, setStoredCompanyId] = useState<string>(() => readStoredCompanyId());
  const companyId = user?.email ? (user.current_company_id || storedCompanyId || "no_tenant") : "no_tenant";
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [isHydratingInitial, setIsHydratingInitial] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationPreviews, setConversationPreviews] = useState<Record<string, string>>({});

  const userKey = user?.email || "anon";
  const scopeKey = `${companyId}:${userKey}`;
  const prevScopeKeyRef = useRef<string>(scopeKey);
  const currentConversationIdRef = useRef<string | null>(null);
  const conversationPreviewsRef = useRef<Record<string, string>>({});
  const hydratedCacheKeyRef = useRef<string | null>(null);
  const hydrationSeqRef = useRef(0);
  const previewSeqRef = useRef(0);

  useEffect(() => {
    const syncCompany = () => {
      setStoredCompanyId(readStoredCompanyId());
    };
    window.addEventListener("storage", syncCompany);
    window.addEventListener("company-changed", syncCompany);
    return () => {
      window.removeEventListener("storage", syncCompany);
      window.removeEventListener("company-changed", syncCompany);
    };
  }, []);

  const lastConversationStorageKey = useMemo(
    () => `suitee.ai.lastConversationId:${companyId}:${userKey}`,
    [companyId, userKey],
  );
  const historyCacheStorageKey = useMemo(
    () => `suitee.ai.historyCache:${companyId}:${userKey}`,
    [companyId, userKey],
  );

  useEffect(() => {
    currentConversationIdRef.current = currentConversationId;
  }, [currentConversationId]);

  useEffect(() => {
    conversationPreviewsRef.current = conversationPreviews;
  }, [conversationPreviews]);

  // Restaura cache local do tenant/usuário ativo e zera conversa em memória na troca/logout.
  useEffect(() => {
    if (prevScopeKeyRef.current !== scopeKey) {
      prevScopeKeyRef.current = scopeKey;
      hydrationSeqRef.current += 1;
      previewSeqRef.current += 1;
      setCurrentConversationId(null);
      currentConversationIdRef.current = null;
      onResetConversation();
    }
    hydratedCacheKeyRef.current = null;
    if (!user?.email || companyId === "no_tenant") {
      setConversations([]);
      setConversationPreviews({});
      return;
    }
    const cached = readCachedHistory(historyCacheStorageKey);
    setConversations(cached.conversations);
    setConversationPreviews(cached.previews);
    hydratedCacheKeyRef.current = historyCacheStorageKey;
  }, [historyCacheStorageKey, scopeKey, user?.email, companyId, onResetConversation]);

  useEffect(() => {
    if (hydratedCacheKeyRef.current !== historyCacheStorageKey) return;
    try {
      const safeConvs = conversations.map((c) => ({ ...c, title: maskPiiText(c.title) }));
      const safePreviews: Record<string, string> = {};
      for (const [id, text] of Object.entries(conversationPreviews)) {
        safePreviews[id] = maskPiiText(text);
      }
      localStorage.setItem(
        historyCacheStorageKey,
        JSON.stringify({ conversations: safeConvs, previews: safePreviews }),
      );
    } catch {
    }
  }, [conversations, conversationPreviews, historyCacheStorageKey]);

  useEffect(() => {
    try {
      if (currentConversationId) {
        localStorage.setItem(lastConversationStorageKey, currentConversationId);
      } else {
        localStorage.removeItem(lastConversationStorageKey);
      }
    } catch {
    }
  }, [currentConversationId, lastConversationStorageKey]);

  const refreshConversations = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const list = await listConversations(30);
      setConversations(list || []);
    } catch {
      setHistoryError("Não foi possível atualizar o histórico.");
      toast.error("Não foi possível atualizar o histórico");
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!historyOpen) return;
    void refreshConversations();
  }, [historyOpen, refreshConversations]);

  // Carrega previews limitando concorrência para evitar rajadas N+1.
  useEffect(() => {
    if (!historyOpen || conversations.length === 0) return;
    const seq = ++previewSeqRef.current;
    const targets = conversations
      .slice(0, MAX_PREVIEW_TARGETS)
      .map((c) => c.id)
      .filter((id) => !conversationPreviewsRef.current[id]);
    if (targets.length === 0) return;

    let cancelled = false;
    let cursor = 0;
    const results: Array<{ id: string; preview: string }> = [];

    const worker = async () => {
      while (!cancelled && cursor < targets.length) {
        const id = targets[cursor++];
        try {
          const msgs = (await listMessages(id, 200)) as AIMessage[];
          const last = [...msgs].reverse().find((m) => m.role === "assistant" || m.role === "user");
          results.push({ id, preview: sanitizeConversationPreview(last?.content || "") });
        } catch {
          results.push({ id, preview: "" });
        }
      }
    };

    void Promise.all(
      Array.from({ length: Math.min(PREVIEW_CONCURRENCY, targets.length) }, () => worker()),
    ).then(() => {
      if (cancelled || seq !== previewSeqRef.current) return;
      setConversationPreviews((prev) => {
        const next = { ...prev };
        for (const r of results) {
          if (r.preview) next[r.id] = r.preview;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [historyOpen, conversations]);

  useEffect(() => {
    if (!open) return;
    if (canSkipHydration()) return;

    const seq = ++hydrationSeqRef.current;
    let cancelled = false;
    setIsHydratingInitial(true);

    void (async () => {
      try {
        let conversationId = "";
        try {
          conversationId = localStorage.getItem(lastConversationStorageKey) || "";
        } catch {
          conversationId = "";
        }

        if (!conversationId) {
          const convs = await listConversations(1);
          const latest = convs?.[0];
          if (!latest) return;
          conversationId = latest.id;
        }

        const msgs = await listMessages(conversationId, 200);
        if (cancelled || seq !== hydrationSeqRef.current || canSkipHydration()) return;

        setCurrentConversationId(conversationId);
        currentConversationIdRef.current = conversationId;
        onHydratedMessages(conversationId, mapPersistedMessages(msgs));
      } catch {
        try {
          localStorage.removeItem(lastConversationStorageKey);
        } catch {
        }
      } finally {
        if (!cancelled && seq === hydrationSeqRef.current) {
          setIsHydratingInitial(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, lastConversationStorageKey, canSkipHydration, onHydratedMessages]);

  const loadConversation = useCallback(
    async (id: string) => {
      if (!id) return;
      setCurrentConversationId(id);
      currentConversationIdRef.current = id;
      setIsHydratingInitial(true);
      try {
        const msgs = await listMessages(id, 200);
        onConversationLoaded(id, mapPersistedMessages(msgs));
      } catch {
        toast.error("Não foi possível carregar a conversa");
      } finally {
        setIsHydratingInitial(false);
      }
    },
    [onConversationLoaded],
  );

  const removeConversation = useCallback(
    async (id: string) => {
      await deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      setConversationPreviews((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      toast.success("Conversa excluída");
      if (currentConversationIdRef.current === id) {
        setCurrentConversationId(null);
        currentConversationIdRef.current = null;
        onResetConversation();
      }
      await refreshConversations();
    },
    [onResetConversation, refreshConversations],
  );

  const wipeAllConversations = useCallback(async () => {
    await clearConversations();
    setConversations([]);
    setConversationPreviews({});
    try {
      localStorage.removeItem(historyCacheStorageKey);
    } catch {
    }
    setCurrentConversationId(null);
    currentConversationIdRef.current = null;
    toast.success("Histórico limpo");
    onResetConversation();
    await refreshConversations();
  }, [historyCacheStorageKey, onResetConversation, refreshConversations]);

  return {
    currentConversationId,
    currentConversationIdRef,
    setCurrentConversationId,
    historyLoading,
    historyError,
    isHydratingInitial,
    conversations,
    conversationPreviews,
    refreshConversations,
    loadConversation,
    removeConversation,
    wipeAllConversations,
  };
}
