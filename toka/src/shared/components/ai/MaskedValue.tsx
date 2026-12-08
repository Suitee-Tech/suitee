import React, { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { revealPII, type RevealablePII } from "../../services/ai.service";
import { isMaskedPiiDisplay, maskPiiText } from "../../utils/pii-mask";

type MaskedValueProps = {
  value: string;
  kind?: string;
  revealablePii?: RevealablePII[];
  conversationId?: string | null;
  className?: string;
};

export function findRevealableToken(value: string, list?: RevealablePII[]): RevealablePII | undefined {
  if (!value || !Array.isArray(list) || list.length === 0) return undefined;
  return list.find((item) => item.masked === value && (item.kind === "email" || item.kind === "phone"));
}

function hasEmbeddedRevealable(text: string, list?: RevealablePII[]): boolean {
  if (!text || !Array.isArray(list) || list.length === 0) return false;
  return list.some(
    (item) => item.masked && (item.kind === "email" || item.kind === "phone") && text.includes(item.masked),
  );
}

export function MaskedValue({ value, kind, revealablePii, conversationId, className }: MaskedValueProps) {
  const safeMasked = maskPiiText(value);
  const match = findRevealableToken(value, revealablePii) ?? findRevealableToken(safeMasked, revealablePii);
  const canReveal = Boolean(match && conversationId && (match.kind === "email" || match.kind === "phone"));

  const [revealedValue, setRevealedValue] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setRevealedValue(null);
    setRemainingSeconds(null);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [conversationId, value]);

  useEffect(() => {
    if (revealedValue === null) {
      setRemainingSeconds(null);
      return;
    }
    const intervalId = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev !== null && prev > 1 ? prev - 1 : prev));
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [revealedValue]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const handleToggleReveal = async () => {
    if (revealedValue !== null) {
      setRevealedValue(null);
      setRemainingSeconds(null);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    if (!match || !conversationId || loading) return;

    setLoading(true);
    try {
      const res = await revealPII(conversationId, match.token);
      setRevealedValue(res.value);
      const ttlSeconds = Math.max(5, Math.min(res.expires_in_seconds || 30, 60));
      setRemainingSeconds(ttlSeconds);
      const ttlMs = ttlSeconds * 1000;
      timerRef.current = window.setTimeout(() => {
        setRevealedValue(null);
        setRemainingSeconds(null);
        timerRef.current = null;
      }, ttlMs);
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } } | null)?.response?.status;
      if (status === 429) {
        toast.error("Limite de revelações por minuto atingido.");
      } else if (status === 403) {
        toast.error("Sem permissão para revelar este contato.");
      } else if (status === 404) {
        toast.error("Sessão expirada. Abra a ficha do registro para consultar.");
      } else {
        toast.error("Não foi possível revelar o contato.");
      }
    } finally {
      setLoading(false);
    }
  };

  if (canReveal) {
    return (
      <span
        className={`inline-flex max-w-full items-center gap-0.5 rounded-md border pl-1.5 pr-0.5 py-0 align-middle leading-snug transition-colors ${
          revealedValue !== null
            ? "border-status-warning/40 bg-status-warning/10"
            : "border-primary/25 bg-primary/5"
        } ${className ?? ""}`}
      >
        <span className={revealedValue ? "min-w-0 truncate text-xs font-medium text-foreground" : "font-mono text-xs text-muted-foreground"}>
          {revealedValue ?? safeMasked}
        </span>
        {revealedValue !== null && remainingSeconds !== null && (
          <span
            className="shrink-0 whitespace-nowrap text-caption tabular-nums text-muted-foreground"
            aria-label={`Oculta automaticamente em ${remainingSeconds} segundos`}
          >
            · {remainingSeconds}s
          </span>
        )}
        <button
          type="button"
          onClick={() => void handleToggleReveal()}
          disabled={loading}
          aria-label={revealedValue ? "Ocultar contato" : "Revelar contato"}
          title={revealedValue ? "Ocultar contato (oculta automaticamente em 30s)" : "Revelar contato (ação auditada por 30s)"}
          className="inline-flex h-6 w-6 min-h-[24px] min-w-[24px] shrink-0 items-center justify-center rounded text-primary hover:bg-primary/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : revealedValue ? (
            <EyeOff className="h-3.5 w-3.5" />
          ) : (
            <Eye className="h-3.5 w-3.5" />
          )}
        </button>
      </span>
    );
  }

  // Se for uma string composta contendo um ou mais trechos mascarados reveláveis, renderiza inline por trecho.
  if (conversationId && hasEmbeddedRevealable(safeMasked, revealablePii)) {
    return <span className={className}>{renderTextWithRevealables(safeMasked, revealablePii, conversationId)}</span>;
  }

  const showLock = isMaskedPiiDisplay(safeMasked) || kind === "always_masked";
  if (showLock) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 font-mono text-muted-foreground cursor-default ${className ?? ""}`}
        title="Dado protegido pela política LGPD no chat — consulte a ficha para ver completo"
      >
        <Lock className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
        <span>{safeMasked}</span>
      </span>
    );
  }

  return <span className={className}>{safeMasked}</span>;
}

/**
 * Substitui ocorrências de valores mascarados reveláveis dentro de texto Markdown
 * por controles <MaskedValue />, sem expor dados brutos ou tokens internos.
 */
export function renderTextWithRevealables(
  text: string,
  revealablePii?: RevealablePII[],
  conversationId?: string | null,
): React.ReactNode {
  const safeText = maskPiiText(text);
  if (!revealablePii || revealablePii.length === 0 || !conversationId) {
    return safeText;
  }

  const activeItems = revealablePii.filter(
    (item) => item.masked && (item.kind === "email" || item.kind === "phone") && safeText.includes(item.masked),
  );
  if (activeItems.length === 0) {
    return safeText;
  }

  const escaped = activeItems
    .map((item) => item.masked.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .sort((a, b) => b.length - a.length);
  const splitter = new RegExp(`(${escaped.join("|")})`, "g");
  const segments = safeText.split(splitter);
  if (segments.length <= 1) {
    return safeText;
  }

  return segments.map((seg, idx) => {
    const found = findRevealableToken(seg, activeItems);
    if (!found) {
      return <React.Fragment key={idx}>{seg}</React.Fragment>;
    }
    return (
      <MaskedValue
        key={`${idx}_${found.token}`}
        value={seg}
        kind={found.kind}
        revealablePii={activeItems}
        conversationId={conversationId}
      />
    );
  });
}

export function enhanceChildrenWithMaskedValues(
  children: React.ReactNode,
  revealablePii?: RevealablePII[],
  conversationId?: string | null,
): React.ReactNode {
  if (!children) return children;
  return React.Children.map(children, (child) => {
    if (typeof child === "string") {
      return renderTextWithRevealables(child, revealablePii, conversationId);
    }
    if (React.isValidElement<{ children?: React.ReactNode }>(child) && child.props?.children) {
      return React.cloneElement(child, {
        ...child.props,
        children: enhanceChildrenWithMaskedValues(child.props.children, revealablePii, conversationId),
      });
    }
    return child;
  });
}
