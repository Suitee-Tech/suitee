import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const customTwMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      // Utilitários de escala tipográfica definidos via @utility em styles/theme.css.
      // Sem registrá-los como font-size, o tailwind-merge os trata como text-color
      // e remove classes como text-primary-foreground / text-status-* dos botões.
      "font-size": [
        {
          text: [
            "display",
            "display-sm",
            "heading",
            "heading-sm",
            "body-lg",
            "body",
            "micro",
            "caption",
            "label",
            "title",
            "title-lg",
            "section",
          ],
        },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return customTwMerge(clsx(inputs));
}
