import { ElementType, forwardRef, HTMLAttributes } from "react";
import { clsx } from "clsx";
import type { ElevationToken, RadiusToken } from "../../tokens/types";

/**
 * Generic surface primitive. Provides a single way to express
 * "card-shaped container" using design tokens. Use it whenever you would
 * otherwise write `<div className="bg-card border border-border rounded-2xl shadow-sm p-4">`
 * — that pattern repeats in dozens of files; Surface centralizes it.
 *
 * For named structural components (e.g. <Card>) keep using shadcn's `Card` —
 * Surface is the lower-level primitive used inside ad-hoc layouts.
 */

const RADIUS_CLASS: Record<RadiusToken, string> = {
  none: "rounded-none",
  xs: "rounded-xs",
  sm: "rounded-sm",
  md: "rounded-md",
  lg: "rounded-lg",
  xl: "rounded-xl",
  "2xl": "rounded-2xl",
  full: "rounded-full",
};

const ELEVATION_CLASS: Record<ElevationToken, string> = {
  none: "shadow-none",
  xs: "shadow-token-xs",
  sm: "shadow-token-sm",
  md: "shadow-token-md",
  lg: "shadow-token-lg",
  xl: "shadow-token-xl",
};

type Tone = "default" | "muted" | "popover";

const TONE_CLASS: Record<Tone, string> = {
  default: "bg-card text-card-foreground",
  muted: "bg-muted text-muted-foreground",
  popover: "bg-popover text-popover-foreground",
};

interface SurfaceProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
  /** Background + foreground pair. Defaults to `default` (card). */
  tone?: Tone;
  /** Border radius token. Defaults to `lg`. */
  radius?: RadiusToken;
  /** Drop shadow token. Defaults to `sm`. */
  elevation?: ElevationToken;
  /** Whether to draw the 1px border line. Defaults to true. */
  bordered?: boolean;
}

export const Surface = forwardRef<HTMLElement, SurfaceProps>(function Surface(
  { as: Component = "div", tone = "default", radius = "lg", elevation = "sm", bordered = true, className, ...rest },
  ref
) {
  return (
    <Component
      ref={ref as any}
      className={clsx(
        TONE_CLASS[tone],
        RADIUS_CLASS[radius],
        ELEVATION_CLASS[elevation],
        bordered && "border border-border",
        className
      )}
      {...rest}
    />
  );
});
