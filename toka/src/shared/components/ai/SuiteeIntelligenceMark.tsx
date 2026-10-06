import { Crown, Sparkles } from "lucide-react";
import { clsx } from "clsx";

/**
 * Marca do Suitee Intelligence.
 *
 * O produto tinha quatro desenhos diferentes do MESMO símbolo (cabeçalho do
 * chat, avatar do assistente, indicador "digitando" e o ícone da navbar, que era
 * só um `Sparkles` solto) e cada tela nova reinventava o brilho. Aqui existe uma
 * única marca: núcleo circular com gradiente da paleta do tema, anel que pulsa
 * quando o assistente está trabalhando, respiro no núcleo quando está vivo e um
 * brilho que atravessa no hover. Tamanho e comportamento são props — a
 * identidade visual não muda entre navbar e chat.
 *
 * Puramente decorativa: `aria-hidden` sempre, porque quem carrega o nome
 * acessível é o botão/título que a contém.
 */
type MarkSize = "sm" | "md" | "lg";

const SIZE_CLASSES: Record<MarkSize, { frame: string; glyph: string; ring: string }> = {
  // 28px — navbar (mantém o rodapé de 40px do botão com `p-1.5`).
  sm: { frame: "h-7 w-7", glyph: "h-3.5 w-3.5", ring: "inset-[-2px]" },
  // 32px — avatar do assistente e indicador de digitação.
  md: { frame: "h-8 w-8", glyph: "h-4 w-4", ring: "inset-[-2px]" },
  // 36px — cabeçalho do chat.
  lg: { frame: "h-9 w-9", glyph: "h-4 w-4", ring: "inset-[-2px]" },
};

export function SuiteeIntelligenceMark({
  size = "md",
  /** Núcleo respirando: o assistente está vivo (aberto ou trabalhando). */
  live = false,
  /** Anel externo: "sempre" enquanto trabalha, "hover" onde o clique é a ação. */
  pulse = "none",
  /** Realce suave no hover do container (`group`). */
  overlay = false,
  /** Feixe de luz que atravessa no hover. */
  shimmer = false,
  /** Perfil sem acesso à IA: a coroa substitui o brilho, no mesmo quadro. */
  locked = false,
  className,
}: {
  size?: MarkSize;
  live?: boolean;
  pulse?: "none" | "hover" | "always";
  overlay?: boolean;
  shimmer?: boolean;
  locked?: boolean;
  className?: string;
}) {
  const dims = SIZE_CLASSES[size];
  const Glyph = locked ? Crown : Sparkles;

  return (
    <span
      aria-hidden="true"
      data-testid="suitee-intelligence-mark"
      className={clsx(
        "relative flex shrink-0 items-center justify-center rounded-full overflow-visible",
        "bg-gradient-to-br from-primary/10 via-accent/20 to-secondary/10 text-primary",
        "border border-primary/20 shadow-sm",
        dims.frame,
        className,
      )}
    >
      <span
        className={clsx(
          "absolute rounded-full border border-primary/30",
          dims.ring,
          pulse === "always" && "opacity-100 motion-safe:animate-ai-pulse",
          pulse === "hover" && "opacity-0 transition-opacity group-hover:opacity-100 motion-safe:group-hover:animate-ai-pulse",
        )}
      />
      <span
        className={clsx(
          "absolute inset-0 rounded-full bg-gradient-to-br from-primary/20 via-accent/30 to-secondary/20",
          live && "motion-safe:animate-ai-core",
        )}
      />
      {overlay && (
        <span className="absolute inset-0 z-10 rounded-full bg-white/40 opacity-0 transition-opacity group-hover:opacity-100 dark:bg-white/10" />
      )}
      {shimmer && (
        <span className="absolute inset-0 z-10 overflow-hidden rounded-full">
          <span className="absolute inset-y-0 -left-full w-1/2 bg-gradient-to-tr from-transparent via-white/50 to-transparent transition-transform duration-1000 group-hover:translate-x-[300%]" />
        </span>
      )}
      <Glyph
        className={clsx("relative z-20 drop-shadow-[0_0_6px_rgba(var(--primary),0.5)]", dims.glyph)}
      />
    </span>
  );
}
