import { z } from "zod";

export const A2UI_PROTOCOL_VERSION = "1.0" as const;
export const SUITE_CATALOG_ID = "suitee.imob.v1" as const;

export const ALLOWED_A2UI_COMPONENTS = [
  "Column",
  "Row",
  "Card",
  "Tabs",
  "Modal",
  "List",
  "Divider",
  "Text",
  "Badge",
  "Button",
  "TextField",
  "CheckBox",
  "ChoicePicker",
  "DateTimeInput",
  "Slider",
  "SuiteeSensitiveField",
  "SuiteeMetricCard",
  "SuiteePropertyCard",
  "SuiteeChartCard",
] as const;

export const a2uiComponentSchema = z
  .object({
    id: z.string().min(1),
    component: z.enum(ALLOWED_A2UI_COMPONENTS),
    parentId: z.string().optional(),
    children: z.array(z.string()).optional(),
  })
  .catchall(z.unknown())
  .superRefine((comp, ctx) => {
    const rec = comp as Record<string, unknown>;
    if (comp.component === "SuiteeSensitiveField" && rec.value === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "SuiteeSensitiveField requer campo value.",
        path: ["value"],
      });
    }
    if (comp.component === "SuiteeMetricCard" && rec.value === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "SuiteeMetricCard requer campo value.",
        path: ["value"],
      });
    }
    if (comp.component === "Tabs" && !Array.isArray(rec.items)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Tabs requer lista items.",
        path: ["items"],
      });
    }
  });

export type A2UIComponentDef = z.infer<typeof a2uiComponentSchema>;

export const a2uiEnvelopeSchema = z
  .object({
    version: z.literal(A2UI_PROTOCOL_VERSION),
    catalogId: z.literal(SUITE_CATALOG_ID),
    surfaceId: z.string().min(1).max(80),
    createSurface: z
      .object({
        surfaceId: z.string().min(1),
        catalogId: z.literal(SUITE_CATALOG_ID),
        title: z.string().optional(),
      })
      .strict()
      .optional(),
    updateComponents: z
      .object({
        surfaceId: z.string().min(1),
        components: z.array(a2uiComponentSchema).min(1),
      })
      .strict()
      .optional(),
    updateDataModel: z
      .object({
        surfaceId: z.string().min(1),
        path: z.string().optional(),
        data: z.record(z.string(), z.unknown()),
      })
      .strict()
      .optional(),
    deleteSurface: z
      .object({
        surfaceId: z.string().min(1),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    (env) => Boolean(env.createSurface || env.updateComponents || env.updateDataModel || env.deleteSurface),
    { message: "Envelope A2UI precisa de ao menos uma operação de superfície." },
  );

export type A2UIEnvelope = z.infer<typeof a2uiEnvelopeSchema>;

export type A2UISurfaceState = {
  surfaceId: string;
  catalogId: string;
  title?: string;
  components: Record<string, A2UIComponentDef>;
  rootId: string;
  dataModel: Record<string, unknown>;
};

export type A2UIActionDispatch = {
  surfaceId: string;
  componentId: string;
  actionName: string;
  context: Record<string, unknown>;
};

export function parseA2UIEnvelope(input: unknown): A2UIEnvelope | null {
  const res = a2uiEnvelopeSchema.safeParse(input);
  return res.success ? res.data : null;
}

function splitPointerSegments(pointer?: string): string[] {
  if (!pointer || pointer === "/") return [];
  return pointer
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean)
    .map((seg) => seg.replace(/~1/g, "/").replace(/~0/g, "~"));
}

export function getByPointer(root: Record<string, unknown>, pointer?: string): unknown {
  const parts = splitPointerSegments(pointer);
  if (parts.length === 0) return root;
  let cur: unknown = root;
  for (const part of parts) {
    if (Array.isArray(cur) && /^\d+$/.test(part)) {
      cur = cur[Number(part)];
      continue;
    }
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function setByPointer(
  root: Record<string, unknown>,
  pointer: string,
  value: unknown,
): Record<string, unknown> {
  const parts = splitPointerSegments(pointer);
  if (parts.length === 0) {
    return value && typeof value === "object" && !Array.isArray(value)
      ? { ...(value as Record<string, unknown>) }
      : root;
  }
  const clone: Record<string, unknown> = { ...root };
  let cur: Record<string, unknown> = clone;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    const next = cur[key];
    cur[key] = next && typeof next === "object" && !Array.isArray(next) ? { ...(next as Record<string, unknown>) } : {};
    cur = cur[key] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]] = value;
  return clone;
}

export function resolveBinding(value: unknown, dataModel: Record<string, unknown>): unknown {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const rec = value as Record<string, unknown>;
    if (typeof rec["@path"] === "string") {
      return getByPointer(dataModel, rec["@path"]);
    }
  }
  return value;
}

export function isA2UIEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    if (localStorage.getItem("suitee.ai.a2ui") === "0") return false;
  } catch {
  }
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("a2ui") === "0") return false;
  } catch {
  }
  return true;
}

export function isA2UISpikeEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (localStorage.getItem("suitee.ai.a2uiSpike") === "1") return true;
  } catch {
  }
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get("a2ui_spike") === "1";
  } catch {
    return false;
  }
}
