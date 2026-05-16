/**
 * Cache leve em sessionStorage para a lista de corretores ativos da empresa atual.
 *
 * O objetivo é permitir um warm start na página de Leads: enquanto a request real para
 * `GET /brokers` ainda está em voo (ou falha por blip de rede), o `LeadAssigneePicker` e
 * os cards do board/lista já podem mostrar os nomes/avatares dos corretores conhecidos.
 *
 * - Chave: `crm:agents:{companyId}` — escopada por empresa para evitar vazamento entre tenants.
 * - TTL: 24 horas. Cache expirado é ignorado, mas mantido em disco até a próxima escrita.
 * - Falha silenciosa: ambientes sem `sessionStorage` (SSR, modo privado) caem para no-op.
 */

import type { Agent } from "../context/CRMContext";

const TTL_MS = 24 * 60 * 60 * 1000; // 24h
const KEY_PREFIX = "crm:agents:";

interface CacheEntry {
  agents: Agent[];
  storedAt: number;
}

function key(companyId: string): string {
  return `${KEY_PREFIX}${companyId}`;
}

function safeStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function readAgentsCache(companyId: string): Agent[] | null {
  if (!companyId) return null;
  const storage = safeStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(key(companyId));
    if (!raw) return null;
    const entry = JSON.parse(raw) as CacheEntry;
    if (!entry || !Array.isArray(entry.agents)) return null;
    if (Date.now() - entry.storedAt > TTL_MS) return null;
    return entry.agents;
  } catch {
    return null;
  }
}

export function writeAgentsCache(companyId: string, agents: Agent[]): void {
  if (!companyId) return;
  const storage = safeStorage();
  if (!storage) return;
  try {
    const entry: CacheEntry = { agents, storedAt: Date.now() };
    storage.setItem(key(companyId), JSON.stringify(entry));
  } catch {
    // Quota excedida ou storage indisponível — ignora (cache é melhor-esforço).
  }
}

export function clearAgentsCache(companyId?: string): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    if (companyId) {
      storage.removeItem(key(companyId));
      return;
    }
    // Limpa todas as entradas do prefixo (útil em logout).
    const toRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(KEY_PREFIX)) toRemove.push(k);
    }
    for (const k of toRemove) storage.removeItem(k);
  } catch {
    // ignora
  }
}
