import { useCallback, useEffect, useRef, useState } from "react";
import { Crown, Sparkles } from "lucide-react";
import { clsx } from "clsx";
import { FluidGlass, type FluidGlassMotion } from "../ui/fluid-glass/FluidGlass";

/**
 * Marca da Suitee IA.
 *
 * Nos pontos principais (`fluid`), o único formato exibido é o `<FluidGlass />`
 * orgânico (`shape="blob"`) com fundo totalmente transparente e o glifo branco
 * preenchido (`text-white fill-current`), neutro em relação ao tema da conta,
 * para manter contraste e unidade sobre o vidro. Sem WebGL2 ou nas listas
 * de histórico (`fluid={false}`), mantém a silhueta orgânica leve em CSS.
 *
 * Puramente decorativa: `aria-hidden` sempre, porque quem carrega o nome
 * acessível é o botão/título que a contém.
 */
type MarkSize = "sm" | "md" | "lg" | "bubble";

const SIZE_CLASSES: Record<MarkSize, { frame: string; glyph: string; ring: string; fluidStage: string; parallax: number }> = {
  // 28px — navbar (mantém alinhamento aos botões da barra).
  sm: { frame: "h-7 w-7", glyph: "h-3.5 w-3.5", ring: "inset-[-2px]", fluidStage: "-inset-2", parallax: 1.1 },
  // 32px — avatar do assistente e indicador de digitação.
  md: { frame: "h-8 w-8", glyph: "h-4 w-4", ring: "inset-[-2px]", fluidStage: "-inset-2.5", parallax: 1.3 },
  // 36px — cabeçalho do chat.
  lg: { frame: "h-9 w-9", glyph: "h-4 w-4", ring: "inset-[-2px]", fluidStage: "-inset-2.5", parallax: 1.5 },
  // 56px — bolha flutuante principal no canto da tela.
  bubble: { frame: "h-14 w-14", glyph: "h-5 w-5", ring: "inset-[-3px]", fluidStage: "-inset-3.5", parallax: 2.4 },
};

const clampAngle = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

export interface GlyphMotionTrack {
  hoverEnergy: number;
  lookX: number;
  lookY: number;
}

/** Calcula o `transform` 3D do glifo acoplado à física do `<FluidGlass />`. */
export function stepGlyphTransform(
  track: GlyphMotionTrack,
  motion: FluidGlassMotion,
  options: { parallax: number; activeEnergy: boolean },
): string {
  if (motion.dt === 0 && !motion.hovered && motion.time === 0) {
    track.hoverEnergy = 0;
    track.lookX = 0;
    track.lookY = 0;
    return "";
  }

  const dt = Math.min(motion.dt || 1 / 60, 0.05);
  const hoverBlend = 1 - Math.exp(-dt * (motion.hovered ? 9.5 : 5.5));
  const lookBlend = 1 - Math.exp(-dt * (motion.hovered ? 12 : 6));
  track.hoverEnergy += ((motion.hovered ? 1 : 0) - track.hoverEnergy) * hoverBlend;
  track.lookX += (motion.pointerX - track.lookX) * lookBlend;
  track.lookY += (motion.pointerY - track.lookY) * lookBlend;

  const { parallax, activeEnergy } = options;
  const breatheWave = Math.sin(motion.time * (activeEnergy ? 2.6 : 1.45));
  const swayWave = Math.sin(motion.time * 1.15);

  // Paralaxe interna na lente: o ícone acompanha a bolha e reage ao cursor em 3D.
  const tx = motion.x * 0.85 + track.lookX * parallax * track.hoverEnergy;
  const ty =
    motion.y * 0.85 +
    track.lookY * parallax * track.hoverEnergy +
    Math.cos(motion.time * 1.35) * (activeEnergy ? 0.8 : 0.4);

  const rotX = clampAngle(-track.lookY * 14 * track.hoverEnergy - motion.tiltX * 26, 18);
  const rotY = clampAngle(track.lookX * 14 * track.hoverEnergy + motion.tiltY * 26, 18);
  const rotZ =
    swayWave * (activeEnergy ? 4.5 : 2.2) +
    (track.lookX * 9 + Math.sin(motion.time * 2.4) * 3.5) * track.hoverEnergy;

  const elastic = 1 + (motion.stretch - 1) * 0.28;
  const breatheScale = breatheWave * (activeEnergy ? 0.042 : 0.022);
  const hoverScale = track.hoverEnergy * 0.09;
  const scaleVal = motion.scale * elastic * (1 + breatheScale + hoverScale);

  return `perspective(140px) translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) rotateZ(${rotZ.toFixed(2)}deg) scale(${scaleVal.toFixed(4)})`;
}

export function SuiteeIntelligenceMark({
  size = "md",
  /** Núcleo respirando quando no modo CSS estático/histórico. */
  live = false,
  /** Anel externo no modo CSS quando `fluid` não está ativo. */
  pulse = "none",
  /** Realce suave no hover do container (`group`) no modo CSS. */
  overlay = false,
  /** Feixe de luz no hover no modo CSS. */
  shimmer = false,
  /** Perfil sem acesso à IA: a coroa substitui o brilho. */
  locked = false,
  /** "soft" ambiente (chat) · "prominent" destaque (navbar/bolha) quando `fluid` está desligado. */
  tone = "soft",
  /** Renderiza exclusivamente a lente orgânica 3D (`FluidGlass` blob) transparente com ícone branco preenchido. */
  fluid = false,
  className,
}: {
  size?: MarkSize;
  live?: boolean;
  pulse?: "none" | "hover" | "always";
  overlay?: boolean;
  shimmer?: boolean;
  locked?: boolean;
  tone?: "soft" | "prominent";
  fluid?: boolean;
  className?: string;
}) {
  const [webglReady, setWebglReady] = useState(false);
  const glyphMotionRef = useRef<HTMLSpanElement>(null);
  const motionTrackRef = useRef<GlyphMotionTrack>({ hoverEnergy: 0, lookX: 0, lookY: 0 });
  const dims = SIZE_CLASSES[size];
  const Glyph = locked ? Crown : Sparkles;
  const prominent = tone === "prominent";
  const interactive = pulse === "hover" || shimmer || prominent;
  const activeEnergy = live || pulse === "always";

  useEffect(() => {
    if (webglReady) return;
    motionTrackRef.current = { hoverEnergy: 0, lookX: 0, lookY: 0 };
    if (glyphMotionRef.current) glyphMotionRef.current.style.transform = "";
  }, [webglReady]);

  const handleFluidMotion = useCallback(
    (motion: FluidGlassMotion) => {
      const host = glyphMotionRef.current;
      if (!host) return;
      host.style.transform = stepGlyphTransform(motionTrackRef.current, motion, {
        parallax: dims.parallax,
        activeEnergy,
      });
    },
    [activeEnergy, dims.parallax],
  );

  if (fluid) {
    return (
      <span
        aria-hidden="true"
        data-testid="suitee-intelligence-mark"
        className={clsx(
          "ai-blob-shape relative isolate flex shrink-0 items-center justify-center overflow-visible bg-transparent",
          interactive && "transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none group-hover:scale-105",
          dims.frame,
          className,
        )}
      >
        {!webglReady && (
          <span className="ai-blob-shape motion-safe:animate-ai-blob absolute inset-0 border border-white/30 bg-status-ok/85 backdrop-blur-sm" />
        )}
        <span
          data-testid="suitee-intelligence-fluid-glass"
          className={clsx("pointer-events-none absolute z-10 overflow-visible", dims.fluidStage)}
        >
          <FluidGlass
            text=""
            shape="blob"
            size={260}
            refraction={1.3}
            dispersion={0.35}
            interaction="follow"
            color="#10b981"
            tint={0.58}
            reflection={0.8}
            shadow={0.22}
            shadowProjection={0.28}
            elevation={0.12}
            smoothness={0.75}
            wobble={0.34}
            spin={0.18}
            idleDrift={0.16}
            followRange={0.26}
            morphOnClick={false}
            idle
            className="pointer-events-none"
            onWebglStatus={setWebglReady}
            onMotion={handleFluidMotion}
          />
        </span>
        <span
          ref={glyphMotionRef}
          data-testid="suitee-intelligence-glyph-motion"
          className={clsx(
            "relative z-20 flex items-center justify-center will-change-transform",
            !webglReady &&
              interactive &&
              "transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none group-hover:scale-110 group-hover:rotate-6",
          )}
        >
          <Glyph
            strokeWidth={1.75}
            className={clsx(
              "text-white fill-current drop-shadow-[0_1px_3px_rgb(0_0_0_/_0.32)]",
              dims.glyph,
            )}
          />
        </span>
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      data-testid="suitee-intelligence-mark"
      className={clsx(
        "ai-blob-shape motion-safe:animate-ai-blob relative isolate flex shrink-0 items-center justify-center overflow-visible",
        interactive && "transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none group-hover:scale-105",
        prominent
          ? "bg-primary text-primary-foreground border border-primary-foreground/25 shadow-[0_6px_18px_-4px_color-mix(in_oklch,hsl(var(--primary))_48%,hsl(var(--status-info))_28%)]"
          : "bg-gradient-to-br from-primary/10 via-accent/20 to-secondary/10 text-primary border border-primary/20 shadow-sm",
        dims.frame,
        className,
      )}
    >
      {/* Halo orgânico permanente com gradiente em OKLCH: separa a marca sem competir com o resto da barra. */}
      {prominent && (
        <span className="ai-blob-shape ai-orb-aura motion-safe:animate-ai-blob absolute -inset-1.5 blur-md opacity-80 group-hover:scale-110 group-hover:opacity-100" />
      )}
      <span
        className={clsx(
          "ai-blob-shape motion-safe:animate-ai-blob absolute border transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
          prominent ? "border-primary-foreground/35" : "border-primary/30",
          dims.ring,
          pulse === "always" && "opacity-100 motion-safe:animate-ai-pulse",
          pulse === "hover" && "opacity-0 group-hover:opacity-100 motion-safe:group-hover:animate-ai-pulse",
        )}
      />
      {prominent ? (
        <>
          <span
            className={clsx(
              "ai-blob-shape ai-orb-gradient motion-safe:animate-ai-blob absolute inset-0",
              live && "motion-safe:animate-ai-gradient",
            )}
          />
          <span className="ai-blob-shape absolute inset-0 bg-gradient-to-b from-primary-foreground/30 via-primary-foreground/5 to-transparent" />
          {live && <span className="ai-blob-shape ai-orb-gradient absolute inset-0 opacity-70 motion-safe:animate-ai-core" />}
        </>
      ) : (
        <span
          className={clsx(
            "ai-blob-shape ai-orb-soft-surface motion-safe:animate-ai-blob absolute inset-0 border border-primary-foreground/35",
            live && "motion-safe:animate-ai-core",
          )}
        />
      )}
      {overlay && (
        <span className="ai-blob-shape absolute inset-0 z-10 bg-primary-foreground/15 opacity-0 transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:opacity-100" />
      )}
      {shimmer && (
        <span className="ai-blob-shape absolute inset-0 z-10 overflow-hidden">
          <span className="absolute -inset-y-2 -left-[120%] w-[72%] -skew-x-18 bg-gradient-to-r from-transparent via-primary-foreground/45 to-transparent transition-transform duration-900 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none group-hover:translate-x-[360%]" />
        </span>
      )}
      <Glyph
        className={clsx(
          "relative z-20 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          interactive && "group-hover:scale-110 group-hover:rotate-6",
          prominent ? "drop-shadow-[0_1px_2px_hsl(var(--foreground)/0.28)]" : "text-primary",
          dims.glyph,
        )}
      />
    </span>
  );
}
