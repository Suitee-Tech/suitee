import { ExternalLink, Copy, Wand2 } from "lucide-react";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "../ui/card";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";

export type SuiteeCardItem = {
  key?: string;
  title: string;
  subtitle?: string;
  badges?: string[];
  open_path?: string;
  copy?: string;
  action_prompt?: string;
};

export type SuiteeCardsBlock = {
  title?: string;
  items: SuiteeCardItem[];
};

type Props = {
  block: SuiteeCardsBlock;
  onOpen: (path: string) => void;
  onCopy: (text: string) => void;
  onAction: (prompt: string) => void;
};

export function ResultCards({ block, onOpen, onCopy, onAction }: Props) {
  return (
    <div className="space-y-3">
      {block.title && <div className="text-xs text-muted-foreground">{block.title}</div>}
      <div className="space-y-2">
        {block.items.map((it, idx) => (
          <Card key={it.key || `${it.title}_${idx}`} className="border-border/60 bg-background/60">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{it.title}</CardTitle>
              {(it.subtitle || "").trim() !== "" && (
                <div className="text-xs text-muted-foreground mt-1">{it.subtitle}</div>
              )}
              {Array.isArray(it.badges) && it.badges.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {it.badges.map((b) => (
                    <Badge key={b} variant="outline" className="rounded-full">
                      {b}
                    </Badge>
                  ))}
                </div>
              )}
            </CardHeader>
            <CardContent className="pt-0" />
            <CardFooter className="gap-2">
              {it.open_path && (
                <Button size="sm" variant="outline" onClick={() => onOpen(it.open_path!)}>
                  <ExternalLink className="h-4 w-4" />
                  Abrir
                </Button>
              )}
              {it.copy && (
                <Button size="sm" variant="outline" onClick={() => onCopy(it.copy!)}>
                  <Copy className="h-4 w-4" />
                  Copiar
                </Button>
              )}
              {it.action_prompt && (
                <Button size="sm" onClick={() => onAction(it.action_prompt!)}>
                  <Wand2 className="h-4 w-4" />
                  Ação
                </Button>
              )}
            </CardFooter>
          </Card>
        ))}
      </div>
    </div>
  );
}

