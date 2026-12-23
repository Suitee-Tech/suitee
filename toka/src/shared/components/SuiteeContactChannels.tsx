import { useEffect, useRef, useState } from "react";
import { Check, Copy, Mail } from "lucide-react";
import { SUITEE_CONTACT_CHANNELS, buildMailtoHref } from "../config/contact";
import { cn } from "../ui/utils";

export interface SuiteeContactChannelsProps {
  /** "compact" fits sidebars (e.g. Central de Ajuda); "grid" fits full-width sections. */
  variant?: "compact" | "grid";
  className?: string;
}

export function SuiteeContactChannels({ variant = "grid", className }: SuiteeContactChannelsProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current != null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const copyEmail = (id: string, email: string) => {
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) return;
    void navigator.clipboard
      .writeText(email)
      .then(() => {
        setCopiedId(id);
        if (timerRef.current != null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopiedId(null), 2500);
      })
      .catch(() => undefined);
  };

  if (variant === "compact") {
    return (
      <section
        aria-label="Canais de atendimento"
        className={cn("rounded-xl border border-border bg-muted/40 p-3", className)}
      >
        <div className="flex items-center gap-2">
          <Mail className="h-4 w-4 shrink-0 text-primary" />
          <p className="text-sm font-medium text-foreground">Canais de atendimento</p>
        </div>
        <div className="mt-2.5 space-y-2.5">
          {SUITEE_CONTACT_CHANNELS.map((channel) => {
            const copied = copiedId === channel.id;
            return (
              <div key={channel.id} className="min-w-0">
                <p className="text-xs font-medium text-foreground">{channel.label}</p>
                <div className="mt-0.5 flex items-center gap-1.5">
                  <a
                    href={buildMailtoHref(channel.email, channel.defaultSubject)}
                    className="min-w-0 flex-1 break-all text-xs font-medium text-primary underline-offset-2 hover:underline"
                  >
                    {channel.email}
                  </a>
                  <button
                    type="button"
                    onClick={() => copyEmail(channel.id, channel.email)}
                    aria-label={copied ? `${channel.email} copiado` : `Copiar ${channel.email}`}
                    title={copied ? "Copiado" : "Copiar e-mail"}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Canais de atendimento"
      className={cn("rounded-xl border border-border bg-card p-6 shadow-sm", className)}
    >
      <div className="flex items-center gap-2">
        <Mail className="h-5 w-5 shrink-0 text-primary" />
        <h2 className="text-lg font-semibold text-foreground">Canais de atendimento</h2>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Fale diretamente com a equipe da Suitee por e-mail.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {SUITEE_CONTACT_CHANNELS.map((channel) => {
          const copied = copiedId === channel.id;
          return (
            <div
              key={channel.id}
              className="flex min-w-0 items-start justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3.5"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{channel.label}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{channel.description}</p>
                <a
                  href={buildMailtoHref(channel.email, channel.defaultSubject)}
                  className="mt-1.5 inline-block max-w-full break-all text-sm font-medium text-primary underline-offset-2 hover:underline"
                >
                  {channel.email}
                </a>
              </div>
              <button
                type="button"
                onClick={() => copyEmail(channel.id, channel.email)}
                aria-label={copied ? `${channel.email} copiado` : `Copiar ${channel.email}`}
                title={copied ? "Copiado" : "Copiar e-mail"}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {copied ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
