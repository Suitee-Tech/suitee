import api, { API_URL, getAccessToken, hasSessionHint, refreshAdminAccessToken } from './api';

export type Conversation = {
  id: string;
  tenant_id: string;
  account_id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

export type RevealablePII = {
  token: string;
  kind: 'email' | 'phone' | string;
  masked: string;
  target_entity?: string;
  target_id?: string;
};

export type RevealPIIResponse = {
  token: string;
  kind: string;
  value: string;
  masked: string;
  expires_in_seconds: number;
  target_entity?: string;
  target_id?: string;
};

export type A2UISurfaceEnvelope = {
  version: string;
  catalogId: string;
  surfaceId: string;
  createSurface?: {
    surfaceId: string;
    catalogId: string;
    title?: string;
  };
  updateComponents?: {
    surfaceId: string;
    components: Array<Record<string, unknown>>;
  };
  updateDataModel?: {
    surfaceId: string;
    path?: string;
    data: Record<string, unknown>;
  };
  deleteSurface?: {
    surfaceId: string;
  };
};

export type AIMessage = {
  id: string;
  tenant_id: string;
  conversation_id: string;
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_call_id?: string;
  tool_name?: string;
  revealable_pii?: RevealablePII[];
  a2ui_envelopes?: A2UISurfaceEnvelope[];
  created_at: string;
};

export type ToolEvent = {
  tool_name: string;
  tool_call_id: string;
  status: 'loading' | 'done';
  result_preview?: string;
};

export type MCPTool = {
  type: 'function';
  function: {
    name: string;
    description?: string;
    parameters: any;
  };
};

export type ToolsResponse = {
  mcp_connected: boolean;
  tools: MCPTool[];
  mcp_endpoint?: string;
  mcp_server_url_used?: string;
  error?: string;
};

export type ChatStreamEvent =
  | { type: 'message_start'; data: { conversation_id: string; mcp_connected?: boolean; tools_count?: number; build?: string } }
  | { type: 'message_delta'; data: { conversation_id: string; content: string } }
  | { type: 'tool_start'; data: { tool_name: string; tool_call_id: string } }
  | { type: 'tool_end'; data: { tool_call_id: string; result_preview: string; has_error?: boolean } }
  | { type: 'a2ui'; data: A2UISurfaceEnvelope }
  | {
      type: 'message';
      data: {
        conversation_id: string;
        content: string;
        revealable_pii?: RevealablePII[];
        a2ui_envelopes?: A2UISurfaceEnvelope[];
      };
    }
  | { type: 'done'; data: { conversation_id: string } }
  | { type: 'error'; data: { message: string; debug?: string } };

const getTenantId = (): string | null => {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('current_company_id');
};

const buildApiUrl = (path: string): string => {
  const base = new URL(API_URL, window.location.origin);
  const url = new URL(path.replace(/^\//, ''), base.toString().replace(/\/+$/, '') + '/');
  return url.toString();
};

const shouldDebugAI = (): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    if (localStorage.getItem('suitee.ai.debug') === '1') return true;
  } catch {
  }
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('ai_debug') === '1') return true;
  } catch {
  }
  return false;
};

const parseSSEBlock = (block: string, onEvent: (evt: ChatStreamEvent) => void) => {
  const lines = block.split(/\r?\n/);
  let eventType = '';
  const dataLines: string[] = [];
  for (const line of lines) {
    if (line.startsWith('event:')) eventType = line.slice('event:'.length).trim();
    if (line.startsWith('data:')) dataLines.push(line.slice('data:'.length).trim());
  }
  if (!eventType) return;
  const rawData = dataLines.join('\n');
  let parsed: any = {};
  if (rawData) {
    try {
      parsed = JSON.parse(rawData);
    } catch {
      parsed = {};
    }
  }
  onEvent({ type: eventType as any, data: parsed } as ChatStreamEvent);
};

async function streamAIRequest(
  payload: Record<string, unknown>,
  onEvent: (e: ChatStreamEvent) => void,
  signal?: AbortSignal,
  logTag = '/ai/chat',
): Promise<void> {
  const tenantId = getTenantId();
  const debugAI = shouldDebugAI();
  const url = buildApiUrl(debugAI ? '/ai/chat?debug=1' : '/ai/chat');

  const doFetch = (bearer: string | null) =>
    fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(tenantId ? { 'X-Tenant-Id': tenantId } : {}),
        ...(debugAI ? { 'X-Debug': '1' } : {}),
      },
      body: JSON.stringify(payload),
      signal,
    });

  let resp = await doFetch(getAccessToken());
  if (resp.status === 401 && hasSessionHint()) {
    try {
      const freshToken = await refreshAdminAccessToken();
      resp = await doFetch(freshToken);
    } catch {
      // Keep original 401 so caller reports auth failure consistently.
    }
  }

  if (!resp.ok || !resp.body) {
    const text = await resp.text().catch(() => '');
    console.error(`[Suitee Intelligence] ${logTag} non-2xx`, { status: resp.status });
    const erro = new Error(text || `HTTP ${resp.status}`) as Error & { status?: number };
    erro.status = resp.status;
    throw erro;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() || '';
    for (const part of parts) {
      if (part.trim()) parseSSEBlock(part, onEvent);
    }
  }
  if (buffer.trim()) parseSSEBlock(buffer, onEvent);
}

export const chatStream = async (
  conversationId: string | null,
  message: string,
  screenContext: any | undefined,
  onEvent: (e: ChatStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> =>
  streamAIRequest(
    { conversation_id: conversationId ?? undefined, message, screen_context: screenContext ?? undefined },
    onEvent,
    signal,
    '/ai/chat',
  );

export const confirmAction = async (
  conversationId: string,
  actionId: string,
  inputs: Record<string, any>,
  screenContext: any | undefined,
  onEvent: (e: ChatStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> =>
  streamAIRequest(
    {
      conversation_id: conversationId,
      confirm: { action_id: actionId, inputs },
      screen_context: screenContext ?? undefined,
    },
    onEvent,
    signal,
    '/ai/chat (confirm)',
  );

export const revealPII = async (conversationId: string, token: string): Promise<RevealPIIResponse> => {
  const r = await api.post(`ai/conversations/${conversationId}/pii/reveal`, { token });
  return r.data?.data ?? r.data;
};

export const listConversations = async (limit = 20): Promise<Conversation[]> => {
  const r = await api.get(`ai/conversations?limit=${limit}`);
  return r.data?.data ?? r.data;
};

export const listMessages = async (conversationId: string, limit = 200): Promise<AIMessage[]> => {
  const r = await api.get(`ai/conversations/${conversationId}/messages?limit=${limit}`);
  return r.data?.data ?? r.data;
};

export const deleteConversation = async (conversationId: string): Promise<void> => {
  await api.delete(`ai/conversations/${conversationId}`);
};

export const clearConversations = async (): Promise<{ deleted: number }> => {
  const r = await api.delete(`ai/conversations`);
  return r.data?.data ?? r.data;
};

export const checkAIHealth = async (): Promise<boolean> => {
  try {
    await api.get('ai/health');
    return true;
  } catch {
    return false;
  }
};

export const listTools = async (): Promise<ToolsResponse> => {
  const r = await api.get('ai/tools');
  return r.data?.data ?? r.data;
};

export const getSuggestions = async (
  screenLabel: string,
  screenPath?: string,
  entity?: string,
  entityId?: string,
): Promise<Array<{ label: string; prompt: string }>> => {
  const params = new URLSearchParams();
  params.set('screen_label', screenLabel || 'Tela atual');
  if (screenPath) params.set('screen_path', screenPath);
  if (entity) params.set('entity', entity);
  if (entityId) params.set('entity_id', entityId);
  const r = await api.get(`ai/suggestions?${params.toString()}`);
  const data = r.data?.data ?? r.data;
  return data?.suggestions ?? [];
};

export const fetchA2UISpikeDemo = async (scenario = 'overview'): Promise<A2UISurfaceEnvelope[]> => {
  const r = await api.get(`ai/a2ui/spike?scenario=${encodeURIComponent(scenario)}`);
  const data = r.data?.data ?? r.data;
  return Array.isArray(data?.envelopes) ? data.envelopes : [];
};
