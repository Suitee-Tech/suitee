import type { A2UISurfaceEnvelope } from "../../../services/ai.service";
import type { SuiteeCardsBlock } from "../ResultCards";
import { parseA2UIEnvelope, SUITE_CATALOG_ID, A2UI_PROTOCOL_VERSION, type A2UISurfaceState } from "./protocol";
import { applyEnvelopeToSurfaces } from "./useA2UISurfaces";

const A2UI_FENCE_RE = /```(?:suitee_a2ui|a2ui)\s*([\s\S]*?)```/g;
const JSON_OR_BARE_FENCE_RE = /```(?:json)?[ \t]*\r?\n([\s\S]*?)```/g;
const CONTAINER_COMPONENT_TYPES = new Set(["Column", "Row", "Card", "List", "Tabs", "Modal"]);
const STRICT_CUSTOM_A2UI_COMPONENTS = new Set([
  "SuiteeMetricCard",
  "SuiteePropertyCard",
  "SuiteeChartCard",
  "SuiteeSensitiveField",
]);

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
  const propsObj =
    raw.props && typeof raw.props === "object" && !Array.isArray(raw.props)
      ? (raw.props as Record<string, unknown>)
      : null;
  const comp: Record<string, unknown> = propsObj ? { ...propsObj, ...raw } : { ...raw };
  delete comp.props;
  if (!comp.component) {
    const typeAlias = typeof comp.type === "string" ? comp.type : typeof comp.kind === "string" ? comp.kind : "";
    if (typeAlias) comp.component = typeAlias;
  }
  delete comp.type;
  delete comp.kind;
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
  if (comp.component === "Button") {
    if (!comp.label && (comp.title || comp.text)) {
      comp.label = comp.title || comp.text;
    }
    if (comp.action && typeof comp.action === "object" && !Array.isArray(comp.action)) {
      const act = { ...(comp.action as Record<string, unknown>) };
      if (typeof act.contextPath === "string" && act.contextPath.startsWith("/")) {
        const ctxObj =
          act.context && typeof act.context === "object" && !Array.isArray(act.context)
            ? { ...(act.context as Record<string, unknown>) }
            : {};
        if (!ctxObj.openPath && act.name === "open_path") {
          ctxObj.openPath = act.contextPath;
          delete act.contextPath;
        }
        act.context = ctxObj;
      }
      comp.action = act;
    }
  }
  if (comp.component === "Text" && !comp.text) {
    const txt = comp.content ?? comp.label ?? comp.value;
    if (typeof txt === "string" || typeof txt === "number") {
      comp.text = String(txt);
    }
  }
  if (comp.component === "SuiteePropertyCard") {
    if (!comp.openPath && comp.open_path) comp.openPath = comp.open_path;
    if (!comp.statusColor && comp.status_color) comp.statusColor = comp.status_color;
    if (!comp.actionPrompt && comp.action_prompt) comp.actionPrompt = comp.action_prompt;
  }
  if (
    comp.component === "TextField" ||
    comp.component === "DateTimeInput" ||
    comp.component === "CheckBox" ||
    comp.component === "ChoicePicker" ||
    comp.component === "Slider"
  ) {
    if (!comp.label && comp.title) comp.label = comp.title;
    if (typeof comp.valuePath !== "string" || !comp.valuePath.trim()) {
      const alias =
        typeof comp.path === "string" && comp.path.trim()
          ? comp.path
          : typeof comp.dataPath === "string" && comp.dataPath.trim()
            ? comp.dataPath
            : typeof comp.bind === "string" && comp.bind.trim()
              ? comp.bind
              : typeof comp.name === "string" && comp.name.trim()
                ? comp.name
                : typeof comp.field === "string" && comp.field.trim()
                  ? comp.field
                  : typeof comp.key === "string" && comp.key.trim()
                    ? comp.key
                    : comp.value && typeof comp.value === "object" && !Array.isArray(comp.value) && typeof (comp.value as Record<string, unknown>)["@path"] === "string"
                      ? String((comp.value as Record<string, unknown>)["@path"])
                      : "";
      if (alias.trim()) {
        comp.valuePath = alias.trim().startsWith("/") ? alias.trim() : `/${alias.trim().replace(/\./g, "/")}`;
      }
    }
    if (comp.component === "ChoicePicker" && !Array.isArray(comp.options)) {
      if (Array.isArray(comp.items)) comp.options = comp.items;
      else if (Array.isArray(comp.choices)) comp.options = comp.choices;
    }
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

function ensureRootContainerForComponents(
  components: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  if (components.length <= 1) return components;
  const hasRootOrContainer = components.some(
    (c) => c.id === "root" || CONTAINER_COMPONENT_TYPES.has(String(c.component ?? "")),
  );
  if (hasRootOrContainer) return components;
  const childIds = components.map((c) => String(c.id));
  const allMetrics = components.every((c) => c.component === "SuiteeMetricCard");
  return [
    {
      id: "root",
      component: allMetrics && childIds.length <= 4 ? "Row" : "Column",
      children: childIds,
    },
    ...components,
  ];
}

function normalizeFlatOpName(raw: unknown): "createSurface" | "updateComponents" | "updateDataModel" | "deleteSurface" | null {
  if (typeof raw !== "string") return null;
  switch (raw.trim().toLowerCase().replace(/[-_\s]+/g, "")) {
    case "createsurface":
      return "createSurface";
    case "updatecomponents":
      return "updateComponents";
    case "updatedatamodel":
      return "updateDataModel";
    case "deletesurface":
      return "deleteSurface";
    default:
      return null;
  }
}

function promoteFlatOperationEnvelopes(
  rawList: unknown[],
  fallbackSurfaceId: string,
): A2UISurfaceEnvelope[] | null {
  const hasFlat = rawList.some((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const obj = item as Record<string, unknown>;
    return Boolean(normalizeFlatOpName(obj.type ?? obj.op ?? obj.operation ?? obj.kind));
  });
  if (!hasFlat) return null;

  let resolvedSid = fallbackSurfaceId;
  const valid: A2UISurfaceEnvelope[] = [];

  for (const raw of rawList) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    if (obj.createSurface || obj.updateComponents || obj.updateDataModel || obj.deleteSurface) {
      const env = normalizeEnvelope(obj, resolvedSid);
      if (!env) return null;
      resolvedSid = env.surfaceId;
      valid.push(env);
      continue;
    }

    const op = normalizeFlatOpName(obj.type ?? obj.op ?? obj.operation ?? obj.kind);
    if (!op) return null;

    const rawSid = typeof obj.surfaceId === "string" && obj.surfaceId.trim()
      ? obj.surfaceId.trim()
      : typeof obj.surface_id === "string" && obj.surface_id.trim()
        ? obj.surface_id.trim()
        : resolvedSid;
    resolvedSid = rawSid;

    const version = typeof obj.version === "string" && obj.version.trim() ? obj.version.trim() : A2UI_PROTOCOL_VERSION;
    const catalogId =
      typeof obj.catalogId === "string" && obj.catalogId.trim()
        ? obj.catalogId.trim()
        : typeof obj.catalog_id === "string" && obj.catalog_id.trim()
          ? obj.catalog_id.trim()
          : SUITE_CATALOG_ID;

    if (op === "createSurface") {
      const title =
        typeof obj.title === "string" && obj.title.trim()
          ? obj.title.trim()
          : typeof obj.label === "string" && obj.label.trim()
            ? obj.label.trim()
            : undefined;
      const env = normalizeEnvelope(
        {
          version,
          catalogId,
          surfaceId: rawSid,
          createSurface: {
            surfaceId: rawSid,
            catalogId,
            ...(title ? { title } : {}),
          },
        },
        rawSid,
      );
      if (!env) return null;
      valid.push(env);

      if (Array.isArray(obj.components) && obj.components.length > 0) {
        const compEnv = normalizeEnvelope(
          {
            version,
            catalogId,
            surfaceId: rawSid,
            updateComponents: { surfaceId: rawSid, components: obj.components },
          },
          rawSid,
        );
        if (!compEnv) return null;
        valid.push(compEnv);
      }
      if (obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)) {
        const dataEnv = normalizeEnvelope(
          {
            version,
            catalogId,
            surfaceId: rawSid,
            updateDataModel: {
              surfaceId: rawSid,
              path: typeof obj.path === "string" ? obj.path : "/",
              data: obj.data,
            },
          },
          rawSid,
        );
        if (!dataEnv) return null;
        valid.push(dataEnv);
      }
    } else if (op === "updateComponents") {
      if (!Array.isArray(obj.components) || obj.components.length === 0) return null;
      const env = normalizeEnvelope(
        {
          version,
          catalogId,
          surfaceId: rawSid,
          updateComponents: { surfaceId: rawSid, components: obj.components },
        },
        rawSid,
      );
      if (!env) return null;
      valid.push(env);
    } else if (op === "updateDataModel") {
      const dataObj = obj.data ?? obj.model ?? obj.contents;
      if (!dataObj || typeof dataObj !== "object" || Array.isArray(dataObj)) return null;
      const env = normalizeEnvelope(
        {
          version,
          catalogId,
          surfaceId: rawSid,
          updateDataModel: {
            surfaceId: rawSid,
            ...(typeof obj.path === "string" && obj.path ? { path: obj.path } : {}),
            data: dataObj,
          },
        },
        rawSid,
      );
      if (!env) return null;
      valid.push(env);
    } else if (op === "deleteSurface") {
      const env = normalizeEnvelope(
        {
          version,
          catalogId,
          surfaceId: rawSid,
          deleteSurface: { surfaceId: rawSid },
        },
        rawSid,
      );
      if (!env) return null;
      valid.push(env);
    }
  }

  return valid.length > 0 ? valid : null;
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
      uc.components = ensureRootContainerForComponents(normalizeComponentList(uc.components));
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

export function tryParseStrictA2UIPayload(
  jsonText: string,
  fallbackSurfaceId = "inline-s0",
): A2UISurfaceEnvelope[] | null {
  try {
    const parsed = JSON.parse(String(jsonText).trim());
    const list = Array.isArray(parsed) ? parsed : [parsed];
    if (list.length === 0) return null;

    const looksStrict = list.some((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const obj = item as Record<string, unknown>;
      if (obj.createSurface || obj.updateComponents || obj.updateDataModel || obj.deleteSurface) {
        return true;
      }
      if (normalizeFlatOpName(obj.type ?? obj.op ?? obj.operation ?? obj.kind)) {
        return true;
      }
      const compName = String(obj.component ?? obj.type ?? obj.kind ?? "");
      return STRICT_CUSTOM_A2UI_COMPONENTS.has(compName);
    });
    if (!looksStrict) return null;

    return parseA2UIParsedPayload(parsed, fallbackSurfaceId);
  } catch {
    return null;
  }
}

function parseA2UIParsedPayload(parsed: unknown, fallbackId: string): A2UISurfaceEnvelope[] | null {
  const list = Array.isArray(parsed) ? parsed : [parsed];
  const flatPromoted = promoteFlatOperationEnvelopes(list, fallbackId);
  if (flatPromoted && flatPromoted.length > 0) {
    return flatPromoted;
  }

  const validated: A2UISurfaceEnvelope[] = [];
  let envelopeFailed = false;
  let currentSid = fallbackId;
  for (const item of list) {
    const env = normalizeEnvelope(item, currentSid);
    if (!env) {
      envelopeFailed = true;
      break;
    }
    currentSid = env.surfaceId;
    validated.push(env);
  }
  if (!envelopeFailed && validated.length > 0) {
    return validated;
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
  return promoted && promoted.length > 0 ? promoted : null;
}

export function parseSuiteeA2UIFences(
  content: string | undefined | null,
  surfacePrefix = "inline",
): { cleaned: string; envelopes: A2UISurfaceEnvelope[] } {
  const safe = typeof content === "string" ? content : "";
  if (!safe || !safe.includes("```")) {
    return { cleaned: safe, envelopes: [] };
  }

  const envelopes: A2UISurfaceEnvelope[] = [];
  let idx = 0;

  let cleaned = safe.replace(A2UI_FENCE_RE, (full, jsonText) => {
    try {
      const parsed = JSON.parse(String(jsonText).trim());
      const resolved = parseA2UIParsedPayload(parsed, `${surfacePrefix}-s${idx}`);
      if (resolved && resolved.length > 0) {
        envelopes.push(...resolved);
        idx++;
        return "";
      }
      return full;
    } catch {
      return full;
    }
  });

  cleaned = cleaned.replace(JSON_OR_BARE_FENCE_RE, (full, jsonText) => {
    const resolved = tryParseStrictA2UIPayload(String(jsonText), `${surfacePrefix}-s${idx}`);
    if (resolved && resolved.length > 0) {
      envelopes.push(...resolved);
      idx++;
      return "";
    }
    return full;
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
