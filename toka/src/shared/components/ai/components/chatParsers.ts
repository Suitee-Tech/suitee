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

export const parseSuiteeCards = (
  content: string | undefined | null,
): { cleaned: string; blocks: SuiteeCardsBlock[] } => {
  const blocks: SuiteeCardsBlock[] = [];
  const safe = typeof content === "string" ? content : "";
  const re = /```suitee_cards\s*([\s\S]*?)```/g;
  const cleaned = safe.replace(re, (full, jsonText) => {
    try {
      const parsed = JSON.parse(String(jsonText).trim());
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.items)) {
        blocks.push(parsed as SuiteeCardsBlock);
        return "";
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
