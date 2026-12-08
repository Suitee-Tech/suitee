import type { SuiteeAction } from "../ActionCard";
import type { SuiteeCardsBlock } from "../ResultCards";

export const parseSuiteeActions = (
  content: string | undefined | null,
): { cleaned: string; actions: SuiteeAction[] } => {
  const actions: SuiteeAction[] = [];
  const safe = typeof content === "string" ? content : "";
  const re = /```suitee_action\s*([\s\S]*?)```/g;
  const cleaned = safe.replace(re, (full, jsonText) => {
    try {
      const parsed = JSON.parse(String(jsonText).trim());
      if (parsed && typeof parsed === "object" && typeof parsed.title === "string") {
        actions.push(parsed as SuiteeAction);
        return "";
      }
    } catch {
    }
    return full;
  });
  return { cleaned: cleaned.trim(), actions };
};

function strVal(v: unknown): string | undefined {
  if (typeof v === "string" && v.trim() !== "") return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

function normalizeCardItem(raw: unknown): SuiteeCardsBlock["items"][number] | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const title = strVal(obj.title) ?? strVal(obj.name) ?? "";
  if (!title) return null;

  const rawBadges = Array.isArray(obj.badges)
    ? obj.badges.map((b) => strVal(b)).filter((b): b is string => Boolean(b))
    : [strVal(obj.type), strVal(obj.status), strVal(obj.badge)].filter((b): b is string => Boolean(b));

  const rawMeta = Array.isArray(obj.metadata)
    ? (obj.metadata as SuiteeCardsBlock["items"][number]["metadata"])
    : undefined;
  const priceFallback = strVal(obj.price) ?? strVal(obj.valor) ?? strVal(obj.value);
  const metadata =
    rawMeta && rawMeta.length > 0
      ? rawMeta
      : priceFallback
        ? [{ kind: "currency" as const, value: priceFallback }]
        : undefined;

  return {
    ...(strVal(obj.key) ?? strVal(obj.id) ? { key: strVal(obj.key) ?? strVal(obj.id) } : {}),
    title,
    ...(strVal(obj.subtitle) ?? strVal(obj.neighborhood) ?? strVal(obj.city)
      ? { subtitle: strVal(obj.subtitle) ?? strVal(obj.neighborhood) ?? strVal(obj.city) }
      : {}),
    ...(rawBadges.length > 0 ? { badges: rawBadges } : {}),
    ...((strVal(obj.status_color) ?? strVal(obj.statusColor))
      ? { status_color: (strVal(obj.status_color) ?? strVal(obj.statusColor)) as SuiteeCardsBlock["items"][number]["status_color"] }
      : {}),
    ...((strVal(obj.open_path) ?? strVal(obj.openPath)) ? { open_path: strVal(obj.open_path) ?? strVal(obj.openPath) } : {}),
    ...(strVal(obj.copy) ? { copy: strVal(obj.copy) } : {}),
    ...((strVal(obj.action_prompt) ?? strVal(obj.actionPrompt))
      ? { action_prompt: strVal(obj.action_prompt) ?? strVal(obj.actionPrompt) }
      : {}),
    ...(metadata ? { metadata } : {}),
    ...(Array.isArray(obj.details) && obj.details.length > 0
      ? { details: obj.details as SuiteeCardsBlock["items"][number]["details"] }
      : {}),
  };
}

export const parseSuiteeCards = (
  content: string | undefined | null,
): { cleaned: string; blocks: SuiteeCardsBlock[] } => {
  const blocks: SuiteeCardsBlock[] = [];
  const safe = typeof content === "string" ? content : "";
  const re = /```suitee_cards\s*([\s\S]*?)```/g;
  const cleaned = safe.replace(re, (full, jsonText) => {
    try {
      const parsed = JSON.parse(String(jsonText).trim());
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && Array.isArray((parsed as Record<string, unknown>).items)) {
        const items = ((parsed as Record<string, unknown>).items as unknown[])
          .map(normalizeCardItem)
          .filter((i): i is SuiteeCardsBlock["items"][number] => Boolean(i));
        if (items.length > 0) {
          const title = strVal((parsed as Record<string, unknown>).title);
          blocks.push({ ...(title ? { title } : {}), items });
          return "";
        }
      }
      if (Array.isArray(parsed)) {
        const items = parsed.map(normalizeCardItem).filter((i): i is SuiteeCardsBlock["items"][number] => Boolean(i));
        if (items.length > 0) {
          blocks.push({ items });
          return "";
        }
      }
    } catch {
    }
    return full;
  });
  return { cleaned: cleaned.trim(), blocks };
};

export const getRenderableAssistantContent = (
  content: string | undefined | null,
  streaming?: boolean,
): string => {
  const safe = typeof content === "string" ? content : "";
  if (!streaming) return safe;
  const start = safe.indexOf("```suitee_");
  if (start < 0) return safe;
  const end = safe.indexOf("```", start + 3);
  if (end < 0) return safe.slice(0, start).trim();
  return safe;
};
