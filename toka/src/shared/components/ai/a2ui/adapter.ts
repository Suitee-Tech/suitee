import type { A2UISurfaceEnvelope } from "../../../services/ai.service";
import type { SuiteeCardsBlock } from "../ResultCards";
import { parseA2UIEnvelope, SUITE_CATALOG_ID, A2UI_PROTOCOL_VERSION, type A2UISurfaceState } from "./protocol";
import { applyEnvelopeToSurfaces } from "./useA2UISurfaces";

const A2UI_FENCE_RE = /```suitee_a2ui\s*([\s\S]*?)```/g;

function normalizeMetricTone(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  switch (raw.trim().toLowerCase()) {
    case "ok":
    case "success":
    case "positive":
    case "green":
      return "ok";
    case "warning":
    case "warn":
    case "yellow":
      return "warning";
    case "critical":
    case "error":
    case "danger":
    case "red":
      return "critical";
    case "info":
    case "neutral":
    case "muted":
    case "default":
      return "info";
    default:
      return raw;
  }
}

function normalizeComponentDef(raw: Record<string, unknown>, idx: number): Record<string, unknown> {
  const comp: Record<string, unknown> = { ...raw };
  if (!comp.component && typeof comp.type === "string") {
    comp.component = comp.type;
  }
  if (comp.props && typeof comp.props === "object" && !Array.isArray(comp.props)) {
    Object.assign(comp, comp.props as Record<string, unknown>);
    delete comp.props;
  }
  delete comp.type;
  if (!comp.id || typeof comp.id !== "string") {
    comp.id = `comp_${idx}`;
  }
  if (comp.component === "SuiteeMetricCard") {
    if (!comp.label && comp.title) comp.label = comp.title;
    if (!comp.change && comp.subtitle) comp.change = comp.subtitle;
    const normTone = normalizeMetricTone(comp.tone);
    if (normTone) comp.tone = normTone;
    if (comp.value === undefined) comp.value = "—";
  }
  if (comp.component === "SuiteePropertyCard") {
    if (!comp.openPath && comp.open_path) comp.openPath = comp.open_path;
    if (!comp.statusColor && comp.status_color) comp.statusColor = comp.status_color;
    if (!comp.actionPrompt && comp.action_prompt) comp.actionPrompt = comp.action_prompt;
  }
  return comp;
}

function normalizeComponentList(rawComps: unknown[]): Array<Record<string, unknown>> {
  const components: Array<Record<string, unknown>> = [];
  const synthesized: Array<Record<string, unknown>> = [];

  for (let i = 0; i < rawComps.length; i++) {
    const raw = rawComps[i];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const comp = normalizeComponentDef(raw as Record<string, unknown>, i);
    const compId = String(comp.id);

    if (comp.component === "Tabs") {
      const rawTabs =
        Array.isArray(comp.items) && comp.items.length > 0
          ? comp.items
          : Array.isArray(comp.tabs)
            ? comp.tabs
            : [];
      if (rawTabs.length > 0) {
        const normItems: Array<Record<string, unknown>> = [];
        rawTabs.forEach((entry, tabIdx) => {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) return;
          const m = entry as Record<string, unknown>;
          const tabId =
            typeof m.id === "string" && m.id.trim() ? m.id.trim() : `tab_${tabIdx}`;
          const label =
            (typeof m.label === "string" && m.label.trim()) ||
            (typeof m.title === "string" && m.title.trim()) ||
            tabId;
          let child = typeof m.child === "string" && m.child.trim() ? m.child.trim() : "";
          if (!child && Array.isArray(m.children)) {
            const kids = m.children
              .filter((k): k is string => typeof k === "string" && k.trim() !== "")
              .map((k) => k.trim());
            if (kids.length === 1) {
              child = kids[0];
            } else if (kids.length > 1) {
              const colId = `${compId}_${tabId}_col`;
              synthesized.push({
                id: colId,
                component: "Column",
                children: kids,
              });
              child = colId;
            }
          }
          normItems.push({ id: tabId, label, child });
        });
        comp.items = normItems;
      }
      delete comp.tabs;
    }

    if (comp.component === "List" && !Array.isArray(comp.children) && Array.isArray(comp.items)) {
      const stringIds = comp.items.every((it) => typeof it === "string" && it.trim() !== "");
      if (stringIds && comp.items.length > 0) {
        comp.children = comp.items.map((it) => String(it).trim());
        delete comp.items;
      }
    }

    components.push(comp);
  }

  return [...components, ...synthesized];
}

function promoteShorthandEnvelopes(
  rawList: unknown[],
  fallbackSurfaceId: string,
  explicitTitle?: string,
): A2UISurfaceEnvelope[] | null {
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const obj = item as Record<string, unknown>;
    if (!obj.component && !obj.type) return null;
  }
  const components = normalizeComponentList(rawList);
  if (components.length === 0) return null;

  const hasRoot = components.some((c) => c.id === "root");
  if (!hasRoot) {
    const childIds = components.map((c) => String(c.id));
    const allMetrics = components.every((c) => c.component === "SuiteeMetricCard");
    components.unshift({
      id: "root",
      component: allMetrics && childIds.length > 1 && childIds.length <= 4 ? "Row" : "Column",
      children: childIds,
    });
  }

  const rawEnvelopes = [
    {
      version: A2UI_PROTOCOL_VERSION,
      catalogId: SUITE_CATALOG_ID,
      surfaceId: fallbackSurfaceId,
      createSurface: {
        surfaceId: fallbackSurfaceId,
        catalogId: SUITE_CATALOG_ID,
        ...(explicitTitle ? { title: explicitTitle } : {}),
      },
    },
    {
      version: A2UI_PROTOCOL_VERSION,
      catalogId: SUITE_CATALOG_ID,
      surfaceId: fallbackSurfaceId,
      updateComponents: { surfaceId: fallbackSurfaceId, components },
    },
  ];
  const valid: A2UISurfaceEnvelope[] = [];
  for (const raw of rawEnvelopes) {
    const env = parseA2UIEnvelope(raw);
    if (!env) return null;
    valid.push(env as A2UISurfaceEnvelope);
  }
  return valid;
}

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
    if (Array.isArray(uc.components)) {
      uc.components = normalizeComponentList(uc.components);
    }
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
      let envelopeFailed = false;
      for (const item of list) {
        const env = normalizeEnvelope(item, fallbackId);
        if (!env) {
          envelopeFailed = true;
          break;
        }
        validated.push(env);
      }
      if (!envelopeFailed && validated.length > 0) {
        envelopes.push(...validated);
        idx++;
        return "";
      }
      const shorthandObj =
        !Array.isArray(parsed) && parsed && typeof parsed === "object"
          ? (parsed as Record<string, unknown>)
          : null;
      const shorthandInput =
        shorthandObj && Array.isArray(shorthandObj.components)
          ? (shorthandObj.components as unknown[])
          : list;
      const explicitSid =
        shorthandObj && typeof shorthandObj.surfaceId === "string" && shorthandObj.surfaceId.trim()
          ? shorthandObj.surfaceId.trim()
          : fallbackId;
      const explicitTitle =
        shorthandObj && typeof shorthandObj.title === "string" && shorthandObj.title.trim()
          ? shorthandObj.title.trim()
          : undefined;
      const promoted = promoteShorthandEnvelopes(shorthandInput, explicitSid, explicitTitle);
      if (promoted && promoted.length > 0) {
        envelopes.push(...promoted);
        idx++;
        return "";
      }
      return full;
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
