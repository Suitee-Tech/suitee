import { useState } from "react";
import { Check, Copy, ExternalLink, Wand2 } from "lucide-react";
import type { RevealablePII } from "../../services/ai.service";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "../../ui/card";
import { cn } from "../../ui/utils";
import { normalizeAiPath } from "../../utils/aiPaths";
import { maskPiiText } from "../../utils/pii-mask";
import { MaskedValue } from "./MaskedValue";
import { formatAiDetailValuePtBR, translateFieldLabelPtBR, translateStatusTextPtBR } from "./components/chatConstants";

export type SuiteeCardItem = {
  key?: string;
  title: string;
  subtitle?: string;
  badges?: string[];
  status_color?: "green" | "yellow" | "red" | "gray";
  open_path?: string;
  copy?: string;
  action_prompt?: string;
  metadata?: Array<{ kind: "currency" | "date" | "phone" | "duration"; value: string }>;
  details?: Array<{ label: string; value: string }>;
};

export type SuiteeCardsBlock = {
  title?: string;
  items: SuiteeCardItem[];
};

type Props = {
  block: SuiteeCardsBlock;
  revealablePii?: RevealablePII[];
  conversationId?: string | null;
  onOpen: (path: string) => void;
  onCopy: (text: string) => Promise<boolean> | boolean | void;
  onAction: (prompt: string) => void;
};

const STATUS_BAR: Record<NonNullable<SuiteeCardItem["status_color"]>, string> = {
  green: "bg-status-ok",
  yellow: "bg-status-warning",
  red: "bg-status-critical",
  gray: "bg-muted-foreground/60",
};

function labelForMeta(kind: "currency" | "date" | "phone" | "duration" | string): string {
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

export function ResultCards({ block, revealablePii, conversationId, onOpen, onCopy, onAction }: Props) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      {block.title && <div className="text-xs font-medium text-muted-foreground">{maskPiiText(block.title)}</div>}
      <div className="space-y-2.5">
        {block.items.map((it, idx) => {
          const itemKey = it.key || `${it.title}_${idx}`;
          const isCopied = copiedKey === itemKey;
          return (
            <Card key={itemKey} className="relative overflow-hidden border-border bg-card shadow-token-sm gap-3 py-4">
              {it.status_color && (
                <span
                  aria-hidden="true"
                  className={cn("absolute inset-y-3 left-0 w-1 rounded-r-full", STATUS_BAR[it.status_color])}
                />
              )}
              <CardHeader className="px-4 py-0 pb-0">
                <CardTitle className="text-sm font-semibold text-foreground">{maskPiiText(it.title)}</CardTitle>
                {(it.subtitle || "").trim() !== "" && (
                  <div className="text-xs text-muted-foreground mt-0.5">{translateStatusTextPtBR(maskPiiText(it.subtitle!))}</div>
                )}
                {Array.isArray(it.badges) && it.badges.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {it.badges.map((b) => (
                      <Badge key={b} variant="neutral" className="rounded-full text-caption">
                        {translateStatusTextPtBR(maskPiiText(b))}
                      </Badge>
                    ))}
                  </div>
                )}
              </CardHeader>
              {(it.metadata?.length || it.details?.length) && (
                <CardContent className="px-4 py-0 space-y-2">
                  {it.metadata && it.metadata.length > 0 && (
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {it.metadata.slice(0, 4).map((m, i) => (
                        <span key={i} className="inline-flex items-center gap-1 text-caption text-muted-foreground">
                          <span className="text-foreground/75">{labelForMeta(m.kind)}: </span>
                          <MaskedValue
                            value={formatAiDetailValuePtBR(m.value)}
                            kind={m.kind}
                            revealablePii={revealablePii}
                            conversationId={conversationId}
                          />
                        </span>
                      ))}
                    </div>
                  )}
                  {it.details && it.details.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                      {it.details.slice(0, 6).map((d, i) => (
                        <div key={i} className="flex flex-wrap items-center justify-between gap-2 text-caption text-muted-foreground">
                          <span className="shrink-0 text-foreground/75">{translateFieldLabelPtBR(d.label)}</span>
                          <span className="min-w-0 max-w-full break-words">
                            <MaskedValue
                              value={formatAiDetailValuePtBR(d.value)}
                              revealablePii={revealablePii}
                              conversationId={conversationId}
                            />
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              )}
              {(it.open_path || it.copy || it.action_prompt) && (
                <CardFooter className="px-4 py-0 gap-2 flex-wrap">
                  {it.open_path && (
                    <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => onOpen(normalizeAiPath(it.open_path!))}>
                      <ExternalLink className="h-3.5 w-3.5" />
                      Abrir
                    </Button>
                  )}
                  {it.copy && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 gap-1.5 text-xs"
                      onClick={() => {
                        void Promise.resolve(onCopy(maskPiiText(it.copy!))).then((ok) => {
                          if (ok === false) return;
                          setCopiedKey(itemKey);
                          window.setTimeout(() => {
                            setCopiedKey((prev) => (prev === itemKey ? null : prev));
                          }, 1800);
                        });
                      }}
                    >
                      {isCopied ? <Check className="h-3.5 w-3.5 text-status-ok" /> : <Copy className="h-3.5 w-3.5" />}
                      {isCopied ? "Copiado" : "Copiar"}
                    </Button>
                  )}
                  {it.action_prompt && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-8 gap-1.5 text-xs"
                      title="Enviar análise detalhada no chat"
                      onClick={() => onAction(it.action_prompt!)}
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      Sugerir próximos passos
                    </Button>
                  )}
                </CardFooter>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
