import type { A2UISurfaceEnvelope } from "../../../services/ai.service";
import type { SuiteeCardsBlock } from "../ResultCards";
import { parseA2UIEnvelope, SUITE_CATALOG_ID, A2UI_PROTOCOL_VERSION, type A2UISurfaceState } from "./protocol";
import { applyEnvelopeToSurfaces } from "./useA2UISurfaces";

const A2UI_FENCE_RE = /```suitee_a2ui\s*([\s\S]*?)```/g;

function normalizeEnvelope(raw: unknown, fallbackSurfaceId: string): A2UISurfaceEnvelope | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = { ...(raw as Record<string, unknown>) };
  if (!obj.version) obj.version = A2UI_PROTOCOL_VERSION;
  if (!obj.catalogId) obj.catalogId = SUITE_CATALOG_ID;
  if (!obj.surfaceId || typeof obj.surfaceId !== "string") obj.surfaceId = fallbackSurfaceId;

  const sid = String(obj.surfaceId);
  if (obj.createSurface && typeof obj.createSurface === "object") {
    const cs = { ...(obj.createSurface as Record<string, unknown>) };
    if (!cs.surfaceId) cs.surfaceId = sid;
    if (!cs.catalogId) cs.catalogId = SUITE_CATALOG_ID;
    obj.createSurface = cs;
  }
  if (obj.updateComponents && typeof obj.updateComponents === "object") {
    const uc = { ...(obj.updateComponents as Record<string, unknown>) };
    if (!uc.surfaceId) uc.surfaceId = sid;
    obj.updateComponents = uc;
  }
  if (obj.updateDataModel && typeof obj.updateDataModel === "object") {
    const ud = { ...(obj.updateDataModel as Record<string, unknown>) };
    if (!ud.surfaceId) ud.surfaceId = sid;
    obj.updateDataModel = ud;
  }
  if (obj.deleteSurface && typeof obj.deleteSurface === "object") {
    const ds = { ...(obj.deleteSurface as Record<string, unknown>) };
    if (!ds.surfaceId) ds.surfaceId = sid;
    obj.deleteSurface = ds;
  }

  return parseA2UIEnvelope(obj) as A2UISurfaceEnvelope | null;
}

export function parseSuiteeA2UIFences(
  content: string | undefined | null,
  surfacePrefix = "inline",
): { cleaned: string; envelopes: A2UISurfaceEnvelope[] } {
  const safe = typeof content === "string" ? content : "";
  if (!safe || !safe.includes("```suitee_a2ui")) {
    return { cleaned: safe, envelopes: [] };
  }

  const envelopes: A2UISurfaceEnvelope[] = [];
  let idx = 0;

  const cleaned = safe.replace(A2UI_FENCE_RE, (full, jsonText) => {
    try {
      const parsed = JSON.parse(String(jsonText).trim());
      const fallbackId = `${surfacePrefix}-s${idx}`;
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const validated: A2UISurfaceEnvelope[] = [];
      for (const item of list) {
        const env = normalizeEnvelope(item, fallbackId);
        if (!env) {
          return full;
        }
        validated.push(env);
      }
      if (validated.length === 0) return full;
      envelopes.push(...validated);
      idx++;
      return "";
    } catch {
      return full;
    }
  });

  return { cleaned: cleaned.trim(), envelopes };
}

export function suiteeCardsToA2UIEnvelopes(
  surfaceId: string,
  block: SuiteeCardsBlock,
): A2UISurfaceEnvelope[] {
  if (!block || !Array.isArray(block.items) || block.items.length === 0) {
    return [];
  }

  const safeId = surfaceId.slice(0, 80) || "cards-surface";
  const childIds: string[] = [];
  const cardComponents: Array<Record<string, unknown>> = [];

  block.items.forEach((item, index) => {
    const cid = `item_${index}`;
    childIds.push(cid);
    cardComponents.push({
      id: cid,
      component: "SuiteePropertyCard",
      title: item.title,
      ...(item.subtitle ? { subtitle: item.subtitle } : {}),
      ...(Array.isArray(item.badges) && item.badges.length > 0 ? { badges: item.badges } : {}),
      ...(item.status_color ? { statusColor: item.status_color } : {}),
      ...(item.open_path ? { openPath: item.open_path } : {}),
      ...(item.copy ? { copy: item.copy } : {}),
      ...(item.action_prompt ? { actionPrompt: item.action_prompt } : {}),
      ...(Array.isArray(item.metadata) && item.metadata.length > 0 ? { metadata: item.metadata } : {}),
      ...(Array.isArray(item.details) && item.details.length > 0 ? { details: item.details } : {}),
    });
  });

  const rawEnvelopes: unknown[] = [
    {
      version: A2UI_PROTOCOL_VERSION,
      catalogId: SUITE_CATALOG_ID,
      surfaceId: safeId,
      createSurface: {
        surfaceId: safeId,
        catalogId: SUITE_CATALOG_ID,
        ...(block.title ? { title: block.title } : {}),
      },
    },
    {
      version: A2UI_PROTOCOL_VERSION,
      catalogId: SUITE_CATALOG_ID,
      surfaceId: safeId,
      updateComponents: {
        surfaceId: safeId,
        components: [
          { id: "root", component: "Column", children: ["items_list"] },
          { id: "items_list", component: "List", children: childIds },
          ...cardComponents,
        ],
      },
    },
  ];

  const valid: A2UISurfaceEnvelope[] = [];
  for (const raw of rawEnvelopes) {
    const parsed = parseA2UIEnvelope(raw);
    if (!parsed) return [];
    valid.push(parsed as A2UISurfaceEnvelope);
  }
  return valid;
}

export function buildA2UISurfacesFromEnvelopes(envelopes: A2UISurfaceEnvelope[]): A2UISurfaceState[] {
  if (!Array.isArray(envelopes) || envelopes.length === 0) return [];
  let state: Record<string, A2UISurfaceState> = {};
  for (const env of envelopes) {
    state = applyEnvelopeToSurfaces(state, env);
  }
  return Object.values(state);
}
