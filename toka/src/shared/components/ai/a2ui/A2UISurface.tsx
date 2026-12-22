import React, { useId, useState } from "react";
import { Check, ChevronDown, ChevronUp, Copy, ExternalLink, LayoutGrid, Sparkles, Wand2, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import type { RevealablePII } from "../../../services/ai.service";
import { Badge } from "../../../ui/badge";
import { Button } from "../../../ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "../../../ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "../../../ui/chart";
import { Checkbox } from "../../../ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "../../../ui/dialog";
import { Input } from "../../../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../../ui/select";
import { Separator } from "../../../ui/separator";
import { Slider } from "../../../ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../ui/tabs";
import { MetricValue } from "../../../ui/metric-value";
import { normalizeAiPath } from "../../../utils/aiPaths";
import { maskPiiText } from "../../../utils/pii-mask";
import { MaskedValue } from "../MaskedValue";
import {
  formatAiDetailValuePtBR,
  translateFieldLabelPtBR,
  translateStatusTextPtBR,
  translateStatusTokenPtBR,
  translateUiButtonLabelPtBR,
} from "../components/chatConstants";
import {
  getByPointer,
  resolveBinding,
  type A2UIActionDispatch,
  type A2UISurfaceState,
} from "./protocol";

type A2UISurfaceProps = {
  surface: A2UISurfaceState;
  conversationId?: string | null;
  revealablePii?: RevealablePII[];
  onUpdateData: (surfaceId: string, path: string, value: unknown) => void;
  onAction: (action: A2UIActionDispatch) => void;
  onOpenPath?: (path: string) => void;
  onDismiss?: (surfaceId: string) => void;
};

const METRIC_TONE_BAR: Record<string, string> = {
  ok: "bg-status-ok",
  warning: "bg-status-warning",
  critical: "bg-status-critical",
  info: "bg-status-info",
};

const METRIC_TONE_TEXT: Record<string, string> = {
  ok: "text-status-ok",
  warning: "text-status-warning",
  critical: "text-status-critical",
  info: "text-status-info",
};

const CARD_STATUS_BAR: Record<string, string> = {
  green: "bg-status-ok",
  yellow: "bg-status-warning",
  red: "bg-status-critical",
  gray: "bg-muted-foreground/60",
};

function resolveBadgeVariant(text: string): "success" | "warning" | "pending" | "critical" | "info" | "neutral" {
  const low = text.toLowerCase();
  if (/priorit|quente|aprovad|pago|ativ|conclu|ok/.test(low)) return "success";
  if (/pendent|aguard|audit|anális/.test(low)) return "pending";
  if (/atras|atenç|vencid|alerta/.test(low)) return "warning";
  if (/cancel|crític|rejeit|inadimp/.test(low)) return "critical";
  if (/propost|lead|imóv|spike|demo/.test(low)) return "info";
  return "neutral";
}

function isSafeOpenPath(rawPath: string): string | null {
  const trimmed = rawPath.trim();
  if (!trimmed) return null;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return null;
  const normalized = normalizeAiPath(trimmed);
  if (!normalized.startsWith("/")) return null;
  return normalized;
}

function labelForMetaKind(kind: string): string {
  switch (kind) {
    case "currency":
      return "Valor";
    case "date":
      return "Data";
    case "phone":
      return "Telefone";
    case "duration":
      return "Duração";
    default:
      return kind ? translateFieldLabelPtBR(kind) : "";
  }
}

function resolveA2UIFieldLabel(rawLabel: unknown, fallbackId: string): string {
  if (typeof rawLabel === "string" && rawLabel.trim()) {
    const clean = maskPiiText(rawLabel.trim());
    const translated = translateFieldLabelPtBR(clean, clean);
    return translateStatusTextPtBR(translated);
  }
  return maskPiiText(translateFieldLabelPtBR(fallbackId));
}

function formatCompactChartTick(val: unknown): string {
  const num = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(num)) return String(val ?? "");
  if (Math.abs(num) >= 1000) {
    const scaled = num / 1000;
    return `${Number.isInteger(scaled) ? scaled : scaled.toFixed(1)}k`;
  }
  return String(num);
}

const CHART_PALETTE = [
  "hsl(var(--primary))",
  "hsl(var(--status-info))",
  "hsl(var(--status-ok))",
  "hsl(var(--status-warning))",
];

type NormalizedChoiceOption = {
  value: string;
  label: string;
};

function ensurePointerPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed.replace(/\./g, "/")}`;
}

function resolveA2UIFieldPath(def: Record<string, unknown>, fallbackId: string): string {
  for (const key of ["valuePath", "path", "dataPath", "bind", "name", "field", "key"] as const) {
    const candidate = def[key];
    if (typeof candidate === "string" && candidate.trim()) {
      return ensurePointerPath(candidate);
    }
  }
  if (def.value && typeof def.value === "object" && !Array.isArray(def.value)) {
    const ptr = (def.value as Record<string, unknown>)["@path"];
    if (typeof ptr === "string" && ptr.trim()) {
      return ensurePointerPath(ptr);
    }
  }
  return `/${fallbackId}`;
}

function resolveA2UIFieldValue(
  def: Record<string, unknown>,
  path: string,
  dataModel: Record<string, unknown>,
): unknown {
  const fromModel = getByPointer(dataModel, path);
  if (fromModel !== undefined) return fromModel;
  if (def.defaultValue !== undefined) return def.defaultValue;
  if (def.value !== undefined) {
    if (def.value && typeof def.value === "object" && !Array.isArray(def.value) && typeof (def.value as Record<string, unknown>)["@path"] === "string") {
      return resolveBinding(def.value, dataModel);
    }
    return def.value;
  }
  if (def.component === "CheckBox" && def.checked !== undefined) return def.checked;
  if (def.selected !== undefined) return def.selected;
  return undefined;
}

function normalizeChoiceOptions(def: Record<string, unknown>): NormalizedChoiceOption[] {
  const raw = Array.isArray(def.options)
    ? def.options
    : Array.isArray(def.items)
      ? def.items
      : Array.isArray(def.choices)
        ? def.choices
        : [];
  const out: NormalizedChoiceOption[] = [];
  for (const entry of raw) {
    if (typeof entry === "string" || typeof entry === "number") {
      const s = String(entry);
      out.push({
        value: s,
        label: translateStatusTokenPtBR(s) === s ? translateStatusTextPtBR(s) : translateStatusTokenPtBR(s),
      });
      continue;
    }
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const m = entry as Record<string, unknown>;
      const rawVal = m.value ?? m.id ?? m.key ?? m.label ?? m.title;
      if (rawVal === undefined || rawVal === null || String(rawVal).trim() === "") continue;
      const value = String(rawVal);
      const rawLbl = m.label ?? m.title ?? m.name ?? value;
      const lblStr = String(rawLbl);
      out.push({
        value,
        label: translateStatusTokenPtBR(lblStr) === lblStr ? translateStatusTextPtBR(lblStr) : translateStatusTokenPtBR(lblStr),
      });
    }
  }
  return out;
}

function resolveDeepBindings(node: unknown, dataModel: Record<string, unknown>): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => resolveDeepBindings(item, dataModel));
  }
  if (node && typeof node === "object") {
    const rec = node as Record<string, unknown>;
    if (Object.keys(rec).length === 1 && typeof rec["@path"] === "string") {
      return getByPointer(dataModel, rec["@path"]);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      out[k] = resolveDeepBindings(v, dataModel);
    }
    return out;
  }
  return node;
}

const INPUT_COMPONENT_TYPES = new Set(["TextField", "DateTimeInput", "CheckBox", "ChoicePicker", "Slider"]);
const FORM_SUBMIT_ACTION_NAMES = new Set([
  "confirm_action",
  "execute_action",
  "run_tool",
  "call_tool",
  "confirm",
  "submit",
  "save",
  "create",
  "send_prompt",
]);

function collectSurfaceInputValues(
  components: Record<string, Record<string, unknown>>,
  dataModel: Record<string, unknown>,
): Record<string, unknown> {
  const collected: Record<string, unknown> = {};
  for (const [cid, comp] of Object.entries(components)) {
    if (!INPUT_COMPONENT_TYPES.has(String(comp.component ?? ""))) continue;
    const path = resolveA2UIFieldPath(comp, cid);
    const val = resolveA2UIFieldValue(comp, path, dataModel);
    if (val === undefined) continue;
    const segs = path.replace(/^\/+/, "").split("/").filter(Boolean);
    const key = segs[segs.length - 1] || cid;
    collected[key] = val;
  }
  return collected;
}

function ChoicePickerField({
  label,
  val,
  options,
  onSelect,
}: {
  label: string;
  val: string;
  options: NormalizedChoiceOption[];
  onSelect: (next: string) => void;
}) {
  const fieldId = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={fieldId} className="block text-caption font-medium text-muted-foreground">
        {label}
      </label>
      <Select value={val} onValueChange={onSelect}>
        <SelectTrigger id={fieldId} className="h-9">
          <SelectValue placeholder="Selecione" />
        </SelectTrigger>
        <SelectContent>
          {options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function A2UISurface({
  surface,
  conversationId,
  revealablePii,
  onUpdateData,
  onAction,
  onOpenPath,
  onDismiss,
}: A2UISurfaceProps) {
  const [openModalIds, setOpenModalIds] = useState<Record<string, boolean>>({});
  const [collapsed, setCollapsed] = useState(false);
  const [copiedCompId, setCopiedCompId] = useState<string | null>(null);
  const visited = new Set<string>();
  const isSyntheticDemo = surface.surfaceId.startsWith("spike-");

  const renderNode = (id: string): React.ReactNode => {
    if (!id || visited.has(id)) return null;
    const def = surface.components[id];
    if (!def) return null;
    visited.add(id);

    const childrenIds = Array.isArray(def.children) ? def.children : [];
    const childNodes = childrenIds.map((cid) => <React.Fragment key={cid}>{renderNode(cid)}</React.Fragment>);

    switch (def.component) {
      case "Column":
        return <div className="flex flex-col gap-3">{childNodes}</div>;

      case "Row":
        return <div className="flex flex-wrap items-stretch gap-2">{childNodes}</div>;

      case "List": {
        const rawItems = Array.isArray(def.items) ? def.items : [];
        const structuredItems = rawItems.filter(
          (item): item is Record<string, unknown> =>
            Boolean(item && typeof item === "object" && !Array.isArray(item)),
        );
        return (
          <div className="space-y-2.5">
            {structuredItems.length > 0 && (
              <div className="divide-y divide-border/60 rounded-xl border border-border/70 bg-card/80">
                {structuredItems.map((item, idx) => {
                  const titleText = translateStatusTextPtBR(
                    maskPiiText(String(resolveBinding(item.title ?? item.label ?? `Item ${idx + 1}`, surface.dataModel) ?? "")),
                  );
                  const subtitleText = item.subtitle
                    ? translateStatusTextPtBR(maskPiiText(String(resolveBinding(item.subtitle, surface.dataModel) ?? "")))
                    : "";
                  const trailingRaw = item.trailing ?? item.value;
                  const trailingText =
                    trailingRaw !== undefined && trailingRaw !== null
                      ? formatAiDetailValuePtBR(maskPiiText(String(resolveBinding(trailingRaw, surface.dataModel) ?? "")))
                      : "";
                  return (
                    <div key={idx} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-foreground break-words">{titleText}</p>
                        {subtitleText && (
                          <p className="text-xs text-muted-foreground mt-0.5 break-words">{subtitleText}</p>
                        )}
                      </div>
                      {trailingText && (
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                          {trailingText}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {childNodes}
          </div>
        );
      }

      case "Divider":
        return <Separator className="my-1" />;

      case "Card": {
        const rawTitle = def.title !== undefined ? String(resolveBinding(def.title, surface.dataModel) ?? "") : "";
        const title = translateStatusTextPtBR(maskPiiText(rawTitle));
        return (
          <Card className="border-border bg-card shadow-token-sm gap-3 py-4">
            {title && (
              <CardHeader className="px-4 py-0 pb-0">
                <CardTitle className="text-sm font-semibold">{title}</CardTitle>
              </CardHeader>
            )}
            <CardContent className="px-4 py-0 space-y-3">{childNodes}</CardContent>
          </Card>
        );
      }

      case "Tabs": {
        const rawItems = Array.isArray(def.items)
          ? (def.items as Array<Record<string, unknown>>)
          : Array.isArray(def.tabs)
            ? (def.tabs as Array<Record<string, unknown>>)
            : [];
        if (rawItems.length === 0) return null;
        const firstTab = String(rawItems[0].id || "tab-0");
        return (
          <Tabs defaultValue={firstTab} className="w-full">
            <TabsList className="inline-flex w-full justify-start overflow-x-auto">
              {rawItems.map((it, idx) => {
                const tabId = String(it.id || `tab-${idx}`);
                const resolvedTabLabel = translateStatusTextPtBR(
                  maskPiiText(String(resolveBinding(it.label ?? it.title ?? tabId, surface.dataModel) ?? tabId)),
                );
                return (
                  <TabsTrigger key={tabId} value={tabId} className="shrink-0">
                    {resolvedTabLabel}
                  </TabsTrigger>
                );
              })}
            </TabsList>
            {rawItems.map((it, idx) => {
              const tabId = String(it.id || `tab-${idx}`);
              const childIds =
                typeof it.child === "string" && it.child
                  ? [it.child]
                  : Array.isArray(it.children)
                    ? it.children.filter((c): c is string => typeof c === "string" && Boolean(c))
                    : [];
              return (
                <TabsContent key={tabId} value={tabId} className="space-y-2.5 pt-2.5">
                  {childIds.length === 1
                    ? renderNode(childIds[0])
                    : childIds.map((cid) => <div key={cid}>{renderNode(cid)}</div>)}
                </TabsContent>
              );
            })}
          </Tabs>
        );
      }

      case "Modal": {
        const triggerLabel = translateUiButtonLabelPtBR(
          translateStatusTextPtBR(maskPiiText(String(resolveBinding(def.triggerLabel ?? "Visualizar", surface.dataModel) ?? "Visualizar"))),
        );
        const modalTitle = translateStatusTextPtBR(
          maskPiiText(String(resolveBinding(def.title ?? "Detalhes", surface.dataModel) ?? "Detalhes")),
        );
        const bodyId = typeof def.child === "string" ? def.child : "";
        return (
          <Dialog
            open={Boolean(openModalIds[def.id])}
            onOpenChange={(open) => setOpenModalIds((prev) => ({ ...prev, [def.id]: open }))}
          >
            <DialogTrigger asChild>
              <Button type="button" size="sm" variant="outline">
                {triggerLabel}
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{modalTitle}</DialogTitle>
                <DialogDescription className="sr-only">{modalTitle}</DialogDescription>
              </DialogHeader>
              {bodyId ? renderNode(bodyId) : childNodes}
            </DialogContent>
          </Dialog>
        );
      }

      case "Text": {
        const resolved = translateStatusTextPtBR(maskPiiText(String(resolveBinding(def.text, surface.dataModel) ?? "")));
        const variant = typeof def.variant === "string" ? def.variant : "body";
        const cls =
          variant === "subtitle"
            ? "text-sm font-semibold text-foreground"
            : variant === "caption"
              ? "text-caption text-muted-foreground"
              : "text-sm text-foreground";
        return <p className={cls}>{resolved}</p>;
      }

      case "Badge": {
        const rawBadge = translateStatusTextPtBR(maskPiiText(String(resolveBinding(def.text, surface.dataModel) ?? "")));
        const displayBadge = isSyntheticDemo && rawBadge.toLowerCase().includes("spike") ? "Demonstração" : rawBadge;
        return (
          <Badge variant={resolveBadgeVariant(displayBadge)} className="rounded-full text-caption">
            {displayBadge}
          </Badge>
        );
      }

      case "Button": {
        const label = translateUiButtonLabelPtBR(
          translateStatusTextPtBR(maskPiiText(String(resolveBinding(def.label ?? "Executar", surface.dataModel) ?? "Executar"))),
        );
        const actionDef = (def.action ?? {}) as Record<string, unknown>;
        const actionName = typeof actionDef.name === "string" ? actionDef.name : "a2ui.action";
        const variantRaw = typeof def.variant === "string" ? def.variant : "";
        const isNavAction = actionName.trim().toLowerCase() === "open_path";
        const btnVariant =
          variantRaw === "outline" || variantRaw === "secondary" || variantRaw === "ghost"
            ? variantRaw
            : variantRaw === "default"
              ? "default"
              : isNavAction
                ? "outline"
                : "default";
        const disabled = Boolean(resolveBinding(def.disabled, surface.dataModel));
        const contextPath = typeof actionDef.contextPath === "string" ? actionDef.contextPath : undefined;
        const baseCtxRaw =
          actionDef.context && typeof actionDef.context === "object"
            ? (resolveDeepBindings(actionDef.context, surface.dataModel) as Record<string, unknown>)
            : {};
        const pointerVal = contextPath ? getByPointer(surface.dataModel, contextPath) : undefined;
        const pathCtx = pointerVal && typeof pointerVal === "object" && !Array.isArray(pointerVal)
          ? (pointerVal as Record<string, unknown>)
          : {};
        const shouldMergeSurfaceInputs =
          !contextPath &&
          FORM_SUBMIT_ACTION_NAMES.has(actionName.trim().toLowerCase());
        const surfaceInputs = shouldMergeSurfaceInputs
          ? collectSurfaceInputValues(surface.components as Record<string, Record<string, unknown>>, surface.dataModel)
          : {};
        const resolvedCtx: Record<string, unknown> = { ...surfaceInputs, ...baseCtxRaw, ...pathCtx };
        const hasPointerData = Boolean(pointerVal && typeof pointerVal === "object");
        if (!hasPointerData && contextPath && typeof contextPath === "string") {
          resolvedCtx.contextPath = contextPath;
          if (contextPath.startsWith("/") && !resolvedCtx.openPath && !resolvedCtx.path) {
            resolvedCtx.openPath = contextPath;
          }
        }
        for (const k of ["openPath", "open_path", "path", "route", "url", "href", "prompt", "query", "text", "tool_name"] as const) {
          const v = actionDef[k] ?? def[k];
          if (typeof v === "string" && v.trim() && resolvedCtx[k] === undefined) {
            resolvedCtx[k] = v.trim();
          }
        }
        if (Object.keys(resolvedCtx).length === 0 && label) {
          resolvedCtx.label = label;
        }
        return (
          <Button
            type="button"
            size="sm"
            variant={btnVariant}
            disabled={disabled}
            className={isNavAction ? "h-8 gap-1.5 px-2.5 text-xs" : undefined}
            onClick={() =>
              onAction({
                surfaceId: surface.surfaceId,
                componentId: def.id,
                actionName,
                context: resolvedCtx,
              })
            }
          >
            {isNavAction && <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />}
            {label}
          </Button>
        );
      }

      case "TextField": {
        const label = resolveA2UIFieldLabel(resolveBinding(def.label ?? def.title ?? def.placeholder, surface.dataModel), def.id);
        const path = resolveA2UIFieldPath(def, def.id);
        const val = String(resolveA2UIFieldValue(def, path, surface.dataModel) ?? "");
        const placeholder = typeof def.placeholder === "string" ? def.placeholder : undefined;
        const rawType = typeof def.type === "string" ? def.type.toLowerCase() : typeof def.inputType === "string" ? def.inputType.toLowerCase() : "text";
        const inputType = ["email", "tel", "number", "url", "password", "text"].includes(rawType) ? rawType : "text";
        return (
          <label className="block space-y-1">
            <span className="text-caption font-medium text-muted-foreground">{label}</span>
            <Input
              type={inputType}
              placeholder={placeholder}
              value={val}
              onChange={(e) => onUpdateData(surface.surfaceId, path, e.target.value)}
              className="h-9"
            />
          </label>
        );
      }

      case "DateTimeInput": {
        const label = resolveA2UIFieldLabel(resolveBinding(def.label ?? def.title, surface.dataModel), def.id);
        const path = resolveA2UIFieldPath(def, def.id);
        const mode = typeof def.mode === "string" ? def.mode : "date";
        const inputType = mode === "datetime" ? "datetime-local" : mode === "time" ? "time" : "date";
        const val = String(resolveA2UIFieldValue(def, path, surface.dataModel) ?? "");
        return (
          <label className="block space-y-1">
            <span className="text-caption font-medium text-muted-foreground">{label}</span>
            <Input
              type={inputType}
              value={val}
              onChange={(e) => onUpdateData(surface.surfaceId, path, e.target.value)}
              className="h-9"
            />
          </label>
        );
      }

      case "CheckBox": {
        const label = resolveA2UIFieldLabel(resolveBinding(def.label ?? def.title, surface.dataModel), def.id);
        const path = resolveA2UIFieldPath(def, def.id);
        const checked = Boolean(resolveA2UIFieldValue(def, path, surface.dataModel));
        return (
          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <Checkbox
              checked={checked}
              onCheckedChange={(next) => onUpdateData(surface.surfaceId, path, Boolean(next))}
            />
            <span>{label}</span>
          </label>
        );
      }

      case "ChoicePicker": {
        const label = resolveA2UIFieldLabel(resolveBinding(def.label ?? def.title, surface.dataModel), def.id);
        const path = resolveA2UIFieldPath(def, def.id);
        const options = normalizeChoiceOptions(def);
        const val = String(resolveA2UIFieldValue(def, path, surface.dataModel) ?? "");
        return (
          <ChoicePickerField
            label={label}
            val={val}
            options={options}
            onSelect={(next) => onUpdateData(surface.surfaceId, path, next)}
          />
        );
      }

      case "Slider": {
        const label = resolveA2UIFieldLabel(resolveBinding(def.label ?? def.title, surface.dataModel), def.id);
        const path = resolveA2UIFieldPath(def, def.id);
        const min = typeof def.min === "number" ? def.min : 0;
        const max = typeof def.max === "number" ? def.max : 100;
        const step = typeof def.step === "number" ? def.step : 1;
        const raw = Number(resolveA2UIFieldValue(def, path, surface.dataModel) ?? min);
        const current = Number.isFinite(raw) ? raw : min;
        return (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-caption">
              <span className="font-medium text-muted-foreground">{label}</span>
              <span className="font-semibold text-foreground tabular-nums">{current}</span>
            </div>
            <Slider
              aria-label={label}
              value={[current]}
              min={min}
              max={max}
              step={step}
              onValueChange={(vals) => {
                if (typeof vals[0] === "number") onUpdateData(surface.surfaceId, path, vals[0]);
              }}
            />
          </div>
        );
      }

      case "SuiteeSensitiveField": {
        const label = resolveA2UIFieldLabel(resolveBinding(def.label ?? "Dado", surface.dataModel), def.id);
        const tier = typeof def.tier === "string" ? def.tier : "always_masked";
        const resolved = String(resolveBinding(def.value, surface.dataModel) ?? "");
        return (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs">
            <span className="text-muted-foreground shrink-0">{label}</span>
            <MaskedValue
              value={resolved}
              kind={tier}
              revealablePii={revealablePii}
              conversationId={conversationId}
            />
          </div>
        );
      }

      case "SuiteeMetricCard": {
        const label = translateStatusTextPtBR(maskPiiText(String(resolveBinding(def.label ?? def.title ?? "", surface.dataModel) ?? "")));
        const value = translateStatusTextPtBR(maskPiiText(String(resolveBinding(def.value, surface.dataModel) ?? "—")));
        const changeRaw = def.change ?? def.subtitle;
        const change = changeRaw ? translateStatusTextPtBR(maskPiiText(String(resolveBinding(changeRaw, surface.dataModel) ?? ""))) : "";
        const rawTone = typeof def.tone === "string" ? def.tone.trim().toLowerCase() : "info";
        const tone =
          rawTone === "success" || rawTone === "positive" || rawTone === "green"
            ? "ok"
            : rawTone === "error" || rawTone === "danger" || rawTone === "red"
              ? "critical"
              : rawTone === "warn" || rawTone === "yellow"
                ? "warning"
                : rawTone === "neutral" || rawTone === "muted"
                  ? "info"
                  : rawTone;
        const barCls = METRIC_TONE_BAR[tone] ?? METRIC_TONE_BAR.info;
        const textCls = METRIC_TONE_TEXT[tone] ?? METRIC_TONE_TEXT.info;
        return (
          <div className="relative min-w-[140px] flex-1 overflow-hidden rounded-xl border border-border bg-card py-2.5 pl-3.5 pr-3 shadow-token-xs">
            <span aria-hidden="true" className={`absolute inset-y-2 left-0 w-1 rounded-r-full ${barCls}`} />
            <div className="text-caption leading-snug text-muted-foreground">{label}</div>
            <MetricValue as="div" value={value} size="xs" wrapperClassName="mt-0.5" className={`leading-snug ${textCls}`} />
            {change && <div className="mt-0.5 text-caption text-muted-foreground">{change}</div>}
          </div>
        );
      }

      case "SuiteePropertyCard": {
        const title = maskPiiText(String(resolveBinding(def.title, surface.dataModel) ?? "Registro"));
        const subtitle = def.subtitle
          ? translateStatusTextPtBR(maskPiiText(String(resolveBinding(def.subtitle, surface.dataModel) ?? "")))
          : "";
        const price = def.price ? maskPiiText(String(resolveBinding(def.price, surface.dataModel) ?? "")) : "";
        const statusColor = typeof def.statusColor === "string" ? def.statusColor : "";
        const badges = Array.isArray(def.badges)
          ? (def.badges as unknown[]).map((b) => translateStatusTextPtBR(maskPiiText(String(b)))).filter(Boolean)
          : [];
        const metadata = Array.isArray(def.metadata)
          ? (def.metadata as Array<{ kind?: string; value?: unknown }>)
          : [];
        const details = Array.isArray(def.details)
          ? (def.details as Array<{ label?: string; value?: unknown }>)
          : [];
        const openPathRaw = def.openPath ? String(resolveBinding(def.openPath, surface.dataModel) ?? "") : "";
        const safeOpenPath = openPathRaw ? isSafeOpenPath(openPathRaw) : null;
        const copyVal = def.copy ? String(resolveBinding(def.copy, surface.dataModel) ?? "") : "";
        const actionPrompt = def.actionPrompt ? String(resolveBinding(def.actionPrompt, surface.dataModel) ?? "") : "";
        const isCopied = copiedCompId === def.id;

        return (
          <Card className="relative overflow-hidden border-border bg-card shadow-token-sm gap-3 py-4 transition-colors hover:border-border/80">
            {statusColor && CARD_STATUS_BAR[statusColor] && (
              <span
                aria-hidden="true"
                className={`absolute inset-y-3 left-0 w-1 rounded-r-full ${CARD_STATUS_BAR[statusColor]}`}
              />
            )}
            <CardHeader className="px-4 py-0 pb-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <CardTitle className="text-sm font-semibold leading-snug text-foreground">{title}</CardTitle>
                  {subtitle && <div className="mt-1 text-xs text-muted-foreground">{subtitle}</div>}
                  {price && (
                    <div className="mt-1 text-xs font-semibold text-foreground tabular-nums">{price}</div>
                  )}
                </div>
              </div>
              {badges.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {badges.map((b) => (
                    <Badge key={b} variant={resolveBadgeVariant(b)} className="rounded-full text-caption">
                      {b}
                    </Badge>
                  ))}
                </div>
              )}
            </CardHeader>

            {(metadata.length > 0 || details.length > 0) && (
              <CardContent className="px-4 py-0 space-y-2.5">
                {metadata.length > 0 && (
                  <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                    {metadata.slice(0, 4).map((m, idx) => {
                      const rawMeta = String(resolveBinding(m.value, surface.dataModel) ?? "");
                      const val =
                        m.kind === "phone" || m.kind === "email" || m.kind === "currency"
                          ? rawMeta
                          : formatAiDetailValuePtBR(rawMeta);
                      const lbl = labelForMetaKind(String(m.kind ?? ""));
                      return (
                        <span key={idx} className="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
                          {lbl && <span className="text-foreground/75">{lbl}:</span>}
                          <MaskedValue
                            value={val}
                            kind={m.kind}
                            revealablePii={revealablePii}
                            conversationId={conversationId}
                          />
                        </span>
                      );
                    })}
                  </div>
                )}

                {details.length > 0 && (
                  <div className="space-y-1.5">
                    {details.slice(0, 6).map((d, idx) => {
                      const val = formatAiDetailValuePtBR(String(resolveBinding(d.value, surface.dataModel) ?? ""));
                      return (
                        <div
                          key={idx}
                          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border/40 pb-1.5 text-caption text-muted-foreground last:border-0 last:pb-0"
                        >
                          <span className="shrink-0 font-medium text-foreground/75">{translateFieldLabelPtBR(d.label ?? "")}</span>
                          <span className="min-w-0 max-w-full text-right break-words">
                            <MaskedValue
                              value={val}
                              revealablePii={revealablePii}
                              conversationId={conversationId}
                            />
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            )}

            {(safeOpenPath || copyVal || actionPrompt) && (
              <CardFooter className="px-4 py-0 flex-wrap gap-2">
                {safeOpenPath && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5 px-2.5 text-xs"
                    onClick={() => {
                      if (onOpenPath) {
                        onOpenPath(safeOpenPath);
                      } else {
                        onAction({
                          surfaceId: surface.surfaceId,
                          componentId: def.id,
                          actionName: "open_path",
                          context: { openPath: safeOpenPath },
                        });
                      }
                    }}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Abrir ficha
                  </Button>
                )}
                {copyVal && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      setCopiedCompId(def.id);
                      window.setTimeout(() => {
                        setCopiedCompId((prev) => (prev === def.id ? null : prev));
                      }, 1800);
                      onAction({
                        surfaceId: surface.surfaceId,
                        componentId: def.id,
                        actionName: "copy",
                        context: { text: maskPiiText(copyVal), inlineFeedback: true },
                      });
                    }}
                  >
                    {isCopied ? <Check className="h-3.5 w-3.5 text-status-ok" /> : <Copy className="h-3.5 w-3.5" />}
                    {isCopied ? "Copiado" : "Copiar"}
                  </Button>
                )}
                {actionPrompt && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-8 gap-1.5 px-2.5 text-xs"
                    title="Enviar análise automática no chat"
                    onClick={() =>
                      onAction({
                        surfaceId: surface.surfaceId,
                        componentId: def.id,
                        actionName: "send_prompt",
                        context: { prompt: actionPrompt },
                      })
                    }
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    Analisar
                  </Button>
                )}
              </CardFooter>
            )}
          </Card>
        );
      }

      case "SuiteeChartCard": {
        const title = maskPiiText(String(resolveBinding(def.title ?? "Indicadores", surface.dataModel) ?? "Indicadores"));
        const dataPath = typeof def.dataPath === "string" ? def.dataPath : "/chart";
        const xKey = typeof def.xKey === "string" ? def.xKey : "label";
        const yKey = typeof def.yKey === "string" ? def.yKey : "value";
        const chartType = typeof def.chartType === "string" && def.chartType === "line" ? "line" : "bar";
        const rawSeries = Array.isArray(def.series)
          ? (def.series as Array<{ key?: string; label?: string; color?: string }>).filter((s) => typeof s.key === "string")
          : [];
        const series =
          rawSeries.length > 0
            ? rawSeries.map((s, idx) => ({
                key: s.key!,
                label: translateFieldLabelPtBR(s.key!, s.label),
                color: s.color || CHART_PALETTE[idx % CHART_PALETTE.length],
              }))
            : [{ key: yKey, label: title, color: CHART_PALETTE[0] }];

        const rowsRaw = getByPointer(surface.dataModel, dataPath);
        const rows = Array.isArray(rowsRaw) ? (rowsRaw as Array<Record<string, unknown>>) : [];
        const cfg: ChartConfig = {};
        for (const s of series) {
          cfg[s.key] = { label: s.label, color: s.color };
        }

        return (
          <Card className="border-border bg-card shadow-token-sm gap-3 py-4">
            <CardHeader className="px-4 py-0 pb-0">
              <CardTitle className="text-xs font-semibold text-muted-foreground">{title}</CardTitle>
            </CardHeader>
            <CardContent className="px-4 py-0">
              {rows.length === 0 ? (
                <div className="flex min-h-[56px] items-center justify-center rounded-lg border border-dashed border-border/70 bg-muted/20 px-3 py-3 text-center text-caption text-muted-foreground">
                  Sem dados disponíveis para exibir neste período.
                </div>
              ) : (
                <div role="img" aria-label={`Gráfico: ${title} (${rows.length} pontos)`}>
                  <ChartContainer config={cfg} className="aspect-auto h-[185px] w-full">
                    {chartType === "line" ? (
                      <LineChart data={rows}>
                        <CartesianGrid vertical={false} />
                        <XAxis dataKey={xKey} tickLine={false} axisLine={false} />
                        <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={formatCompactChartTick} />
                        <ChartTooltip content={<ChartTooltipContent />} />
                        {series.map((s) => (
                          <Line
                            key={s.key}
                            type="monotone"
                            dataKey={s.key}
                            stroke={`var(--color-${s.key})`}
                            strokeWidth={2}
                            dot={{ r: 3 }}
                          />
                        ))}
                      </LineChart>
                    ) : (
                      <BarChart data={rows}>
                        <CartesianGrid vertical={false} />
                        <XAxis dataKey={xKey} tickLine={false} axisLine={false} />
                        <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={formatCompactChartTick} />
                        <ChartTooltip content={<ChartTooltipContent />} />
                        {series.map((s) => (
                          <Bar key={s.key} dataKey={s.key} fill={`var(--color-${s.key})`} radius={[6, 6, 0, 0]} />
                        ))}
                      </BarChart>
                    )}
                  </ChartContainer>
                </div>
              )}
            </CardContent>
          </Card>
        );
      }

      default:
        return null;
    }
  };

  return (
    <div
      className="rounded-2xl border border-border bg-card p-3 shadow-token-sm space-y-2.5"
      data-a2ui-surface={surface.surfaceId}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {isSyntheticDemo ? (
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
          ) : (
            <LayoutGrid className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
          )}
          <span className="truncate text-caption font-semibold text-foreground">
            {translateStatusTextPtBR(surface.title || "Painel interativo")}
          </span>
          {isSyntheticDemo && (
            <Badge variant="info" className="rounded-full text-caption">
              Demonstração
            </Badge>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expandir bloco interativo" : "Recolher bloco interativo"}
            title={collapsed ? "Expandir bloco interativo" : "Recolher bloco interativo"}
          >
            {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </Button>
          {onDismiss && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-foreground"
              onClick={() => onDismiss(surface.surfaceId)}
              aria-label="Ocultar bloco interativo"
              title="Ocultar bloco interativo"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {!collapsed && renderNode(surface.rootId)}
    </div>
  );
}
