import { Share2 } from "lucide-react";
import { clsx } from "clsx";

/**
 * Onda 9 — selo compacto "Compartilhado por {empresa}".
 *
 * Renderizado em cards e telas de detalhe de imóveis/leads quando o
 * recurso veio de uma imobiliária parceira (campo `sharedFrom`). Deixa
 * explícita a procedência para o usuário não confundir com a carteira
 * própria.
 */
export function SharedBadge({
 companyName,
 className,
 size = "sm",
}: {
 companyName: string;
 className?: string;
 /** `sm` para cards; `md` para telas de detalhe. */
 size?: "sm" | "md";
}) {
 return (
 <span
 className={clsx(
 "inline-flex items-center gap-1 rounded-md font-bold uppercase tracking-wider",
 "bg-stage-contract/10 text-stage-contract border border-stage-contract/20",
 size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-xs",
 className,
 )}
 title={`Imóvel compartilhado por ${companyName}`}
 >
 <Share2 className={size === "sm" ? "w-3 h-3" : "w-3.5 h-3.5"} />
 <span className="truncate">Compartilhado por {companyName}</span>
 </span>
 );
}
