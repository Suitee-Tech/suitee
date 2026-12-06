import React, { useState } from "react";
import { ChevronDown, ChevronUp, Copy, ExternalLink, LayoutGrid, Sparkles, Wand2, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "../../../ui/card";
import { Badge } from "../../../ui/badge";
import { Button } from "../../../ui/button";
import { Checkbox } from "../../../ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "../../../ui/dialog";
import { Input } from "../../../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../../ui/select";
import { Separator } from "../../../ui/separator";
import { Slider } from "../../../ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../ui/tabs";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "../../../ui/chart";
import { normalizeAiPath } from "../../../utils/aiPaths";
import { maskPiiText } from "../../../utils/pii-mask";
import { MaskedValue } from "../MaskedValue";
import type { RevealablePII } from "../../../services/ai.service";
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

const METRIC_TONE_CLASSES: Record<string, string> = {
  ok: "border-l-status-ok text-status-ok",
  warning: "border-l-status-warning text-status-warning",
  critical: "border-l-status-critical text-status-critical",
  info: "border-l-status-info text-status-info",
};

const CARD_STATUS_BORDER: Record<string, string> = {
  green: "border-l-4 border-l-status-ok",
  yellow: "border-l-4 border-l-status-warning",
  red: "border-l-4 border-l-status-critical",
  gray: "border-l-4 border-l-muted-foreground",
};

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
      return "";
  }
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

export function A2UISurface({
  surface,
  conversationId,
  revealablePii,
  onUpdateData,
  onAction,
  onOpenPath,
  onDismiss,
}: A2UISurfaceProps) {
  const [modalOpenId, setModalOpenId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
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

      case "List":
        return <div className="space-y-2.5">{childNodes}</div>;

      case "Divider":
        return <Separator className="my-1" />;

      case "Card": {
        const title = typeof def.title === "string" ? String(resolveBinding(def.title, surface.dataModel) ?? "") : "";
        return (
          <Card className="border-border/60 bg-background/70 shadow-none">
            {title && (
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{title}</CardTitle>
              </CardHeader>
            )}
            <CardContent className="space-y-3 pt-2">{childNodes}</CardContent>
          </Card>
        );
      }

      case "Tabs": {
        const items = Array.isArray(def.items) ? (def.items as Array<Record<string, unknown>>) : [];
        if (items.length === 0) return null;
        const firstTab = String(items[0].id || "tab-0");
        return (
          <Tabs defaultValue={firstTab} className="w-full">
            <TabsList className="inline-flex w-full justify-start overflow-x-auto">
              {items.map((it, idx) => {
                const tabId = String(it.id || `tab-${idx}`);
                return (
                  <TabsTrigger key={tabId} value={tabId} className="shrink-0">
                    {String(it.label || tabId)}
                  </TabsTrigger>
                );
              })}
            </TabsList>
            {items.map((it, idx) => {
              const tabId = String(it.id || `tab-${idx}`);
              const childId = typeof it.child === "string" ? it.child : "";
              return (
                <TabsContent key={tabId} value={tabId} className="pt-2">
                  {childId ? renderNode(childId) : null}
                </TabsContent>
              );
            })}
          </Tabs>
        );
      }

      case "Modal": {
        const triggerLabel = typeof def.triggerLabel === "string" ? def.triggerLabel : "Visualizar";
        const modalTitle = typeof def.title === "string" ? def.title : "Detalhes";
        const bodyId = typeof def.child === "string" ? def.child : "";
        return (
          <Dialog open={modalOpenId === def.id} onOpenChange={(open) => setModalOpenId(open ? def.id : null)}>
            <DialogTrigger asChild>
              <Button type="button" size="sm" variant="outline">
                {triggerLabel}
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{modalTitle}</DialogTitle>
              </DialogHeader>
              {bodyId ? renderNode(bodyId) : childNodes}
            </DialogContent>
          </Dialog>
        );
      }

      case "Text": {
        const resolved = String(resolveBinding(def.text, surface.dataModel) ?? "");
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
        const rawBadge = String(resolveBinding(def.text, surface.dataModel) ?? "");
        const displayBadge = isSyntheticDemo && rawBadge.toLowerCase().includes("spike") ? "Demonstração" : rawBadge;
        return (
          <Badge variant="outline" className="rounded-full">
            {displayBadge}
          </Badge>
        );
      }

      case "Button": {
        const label = String(resolveBinding(def.label, surface.dataModel) ?? "Executar");
        const variantRaw = typeof def.variant === "string" ? def.variant : "default";
        const btnVariant =
          variantRaw === "outline" || variantRaw === "secondary" || variantRaw === "ghost" ? variantRaw : "default";
        const actionDef = (def.action ?? {}) as Record<string, unknown>;
        const actionName = typeof actionDef.name === "string" ? actionDef.name : "a2ui.action";
        const contextPath = typeof actionDef.contextPath === "string" ? actionDef.contextPath : undefined;
        const baseCtx =
          actionDef.context && typeof actionDef.context === "object"
            ? (actionDef.context as Record<string, unknown>)
            : {};
        const pathCtx = contextPath
          ? ((getByPointer(surface.dataModel, contextPath) as Record<string, unknown>) ?? {})
          : {};
        const resolvedCtx = { ...baseCtx, ...pathCtx };
        return (
          <Button
            type="button"
            size="sm"
            variant={btnVariant}
            onClick={() =>
              onAction({
                surfaceId: surface.surfaceId,
                componentId: def.id,
                actionName,
                context: resolvedCtx,
              })
            }
          >
            {label}
          </Button>
        );
      }

      case "TextField": {
        const label = typeof def.label === "string" ? def.label : def.id;
        const path = typeof def.valuePath === "string" ? def.valuePath : `/${def.id}`;
        const val = String(getByPointer(surface.dataModel, path) ?? "");
        return (
          <label className="block space-y-1">
            <span className="text-caption font-medium text-muted-foreground">{label}</span>
            <Input
              value={val}
              onChange={(e) => onUpdateData(surface.surfaceId, path, e.target.value)}
              className="h-9"
            />
          </label>
        );
      }

      case "DateTimeInput": {
        const label = typeof def.label === "string" ? def.label : def.id;
        const path = typeof def.valuePath === "string" ? def.valuePath : `/${def.id}`;
        const val = String(getByPointer(surface.dataModel, path) ?? "");
        return (
          <label className="block space-y-1">
            <span className="text-caption font-medium text-muted-foreground">{label}</span>
            <Input
              type="date"
              value={val}
              onChange={(e) => onUpdateData(surface.surfaceId, path, e.target.value)}
              className="h-9"
            />
          </label>
        );
      }

      case "CheckBox": {
        const label = typeof def.label === "string" ? def.label : def.id;
        const path = typeof def.valuePath === "string" ? def.valuePath : `/${def.id}`;
        const checked = Boolean(getByPointer(surface.dataModel, path));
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
        const label = typeof def.label === "string" ? def.label : def.id;
        const path = typeof def.valuePath === "string" ? def.valuePath : `/${def.id}`;
        const options = Array.isArray(def.options) ? (def.options as string[]) : [];
        const val = String(getByPointer(surface.dataModel, path) ?? "");
        return (
          <div className="space-y-1">
            <span className="text-caption font-medium text-muted-foreground">{label}</span>
            <Select value={val} onValueChange={(next) => onUpdateData(surface.surfaceId, path, next)}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {options.map((opt) => (
                  <SelectItem key={opt} value={opt}>
                    {opt}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        );
      }

      case "Slider": {
        const label = typeof def.label === "string" ? def.label : def.id;
        const path = typeof def.valuePath === "string" ? def.valuePath : `/${def.id}`;
        const min = typeof def.min === "number" ? def.min : 0;
        const max = typeof def.max === "number" ? def.max : 100;
        const step = typeof def.step === "number" ? def.step : 1;
        const raw = Number(getByPointer(surface.dataModel, path) ?? min);
        const current = Number.isFinite(raw) ? raw : min;
        return (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-caption">
              <span className="font-medium text-muted-foreground">{label}</span>
              <span className="font-semibold text-foreground">{current}</span>
            </div>
            <Slider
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
        const label = typeof def.label === "string" ? def.label : "Dado";
        const tier = typeof def.tier === "string" ? def.tier : "always_masked";
        const resolved = String(resolveBinding(def.value, surface.dataModel) ?? "");
        return (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border/50 bg-muted/20 px-3 py-2 text-xs">
            <span className="text-muted-foreground">{label}</span>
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
        const label = typeof def.label === "string" ? def.label : "";
        const value = String(resolveBinding(def.value, surface.dataModel) ?? "—");
        const tone = typeof def.tone === "string" ? def.tone : "info";
        const toneCls = METRIC_TONE_CLASSES[tone] ?? METRIC_TONE_CLASSES.info;
        return (
          <div className={`min-w-[115px] flex-1 rounded-xl border border-border/60 border-l-4 bg-background/80 p-2.5 shadow-xs ${toneCls}`}>
            <div className="text-caption text-muted-foreground">{label}</div>
            <div className="mt-0.5 text-base font-bold text-foreground tabular-nums">{value}</div>
          </div>
        );
      }

      case "SuiteePropertyCard": {
        const title = String(resolveBinding(def.title, surface.dataModel) ?? "Registro");
        const subtitle = def.subtitle ? String(resolveBinding(def.subtitle, surface.dataModel) ?? "") : "";
        const price = def.price ? String(resolveBinding(def.price, surface.dataModel) ?? "") : "";
        const statusColor = typeof def.statusColor === "string" ? def.statusColor : "";
        const badges = Array.isArray(def.badges) ? (def.badges as unknown[]).map(String).filter(Boolean) : [];
        const metadata = Array.isArray(def.metadata)
          ? (def.metadata as Array<{ kind?: string; value?: unknown }>)
          : [];
        const details = Array.isArray(def.details)
          ? (def.details as Array<{ label?: string; value?: unknown }>)
          : [];
        const openPath = typeof def.openPath === "string" ? def.openPath : "";
        const copyVal = typeof def.copy === "string" ? def.copy : "";
        const actionPrompt = typeof def.actionPrompt === "string" ? def.actionPrompt : "";

        return (
          <Card className={`border-border/60 bg-background/75 transition-colors hover:border-border ${CARD_STATUS_BORDER[statusColor] ?? ""}`}>
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <CardTitle className="text-sm font-semibold leading-snug text-foreground">
                    {maskPiiText(title)}
                  </CardTitle>
                  {(subtitle || price) && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      {maskPiiText(subtitle || price)}
                    </div>
                  )}
                </div>
              </div>
              {badges.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {badges.map((b) => (
                    <Badge key={b} variant="outline" className="rounded-full text-caption">
                      {b}
                    </Badge>
                  ))}
                </div>
              )}
            </CardHeader>

            {(metadata.length > 0 || details.length > 0) && (
              <CardContent className="space-y-2 pt-0">
                {metadata.length > 0 && (
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {metadata.slice(0, 4).map((m, idx) => {
                      const val = String(resolveBinding(m.value, surface.dataModel) ?? "");
                      const lbl = labelForMetaKind(String(m.kind ?? ""));
                      return (
                        <span key={idx} className="inline-flex items-center gap-1 text-caption text-muted-foreground">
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
                      const val = String(resolveBinding(d.value, surface.dataModel) ?? "");
                      return (
                        <div key={idx} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-caption text-muted-foreground">
                          <span className="shrink-0 text-foreground/75">{d.label}</span>
                          <span className="min-w-0 max-w-full break-all">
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

            {(openPath || copyVal || actionPrompt) && (
              <CardFooter className="flex-wrap gap-2 pt-0">
                {openPath && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1.5 px-2.5 text-caption"
                    onClick={() => {
                      const normalized = normalizeAiPath(openPath);
                      if (onOpenPath) {
                        onOpenPath(normalized);
                      } else {
                        onAction({
                          surfaceId: surface.surfaceId,
                          componentId: def.id,
                          actionName: "open_path",
                          context: { openPath: normalized },
                        });
                      }
                    }}
                  >
                    <ExternalLink className="h-3 w-3" />
                    Abrir ficha
                  </Button>
                )}
                {copyVal && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1.5 px-2 text-caption text-muted-foreground hover:text-foreground"
                    onClick={() =>
                      onAction({
                        surfaceId: surface.surfaceId,
                        componentId: def.id,
                        actionName: "copy",
                        context: { text: maskPiiText(copyVal) },
                      })
                    }
                  >
                    <Copy className="h-3 w-3" />
                    Copiar
                  </Button>
                )}
                {actionPrompt && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-7 gap-1.5 px-2.5 text-caption"
                    onClick={() =>
                      onAction({
                        surfaceId: surface.surfaceId,
                        componentId: def.id,
                        actionName: "send_prompt",
                        context: { prompt: actionPrompt },
                      })
                    }
                  >
                    <Wand2 className="h-3 w-3" />
                    Analisar
                  </Button>
                )}
              </CardFooter>
            )}
          </Card>
        );
      }

      case "SuiteeChartCard": {
        const title = typeof def.title === "string" ? def.title : "Indicadores";
        const dataPath = typeof def.dataPath === "string" ? def.dataPath : "/chart";
        const xKey = typeof def.xKey === "string" ? def.xKey : "label";
        const yKey = typeof def.yKey === "string" ? def.yKey : "value";
        const rowsRaw = getByPointer(surface.dataModel, dataPath);
        const rows = Array.isArray(rowsRaw) ? (rowsRaw as Array<Record<string, unknown>>) : [];
        const cfg: ChartConfig = {
          [yKey]: { label: title, color: "hsl(var(--primary))" },
        };
        return (
          <Card className="border-border/60 bg-background/80 shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-semibold text-muted-foreground">{title}</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              {rows.length === 0 ? (
                <div className="flex h-[120px] items-center justify-center text-caption text-muted-foreground">
                  Sem dados disponíveis para exibir no gráfico.
                </div>
              ) : (
                <ChartContainer config={cfg} className="h-[170px] w-full">
                  <BarChart data={rows}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey={xKey} tickLine={false} axisLine={false} />
                    <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={formatCompactChartTick} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar dataKey={yKey} fill={`var(--color-${yKey})`} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ChartContainer>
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
      className="rounded-2xl border border-primary/15 bg-card/95 p-3 shadow-xs space-y-2.5"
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
            {surface.title || "Painel interativo"}
          </span>
          {isSyntheticDemo && (
            <Badge variant="outline" className="rounded-full text-caption">
              Demonstração
            </Badge>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-muted-foreground hover:text-foreground"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expandir painel" : "Recolher painel"}
            title={collapsed ? "Expandir painel" : "Recolher painel"}
          >
            {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </Button>
          {onDismiss && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6 text-muted-foreground hover:text-foreground"
              onClick={() => onDismiss(surface.surfaceId)}
              aria-label="Fechar painel"
              title="Fechar painel"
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
