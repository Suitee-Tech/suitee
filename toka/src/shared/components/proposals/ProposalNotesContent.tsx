import { useMemo, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ChevronDown, ChevronUp } from "lucide-react";
import { clsx } from "clsx";
import { normalizeProposalMarkdown } from "./proposalNotes";
import { safeExternalUrl } from "../../utils/sanitizeHtmlUrl";

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h4 className="text-sm font-bold text-foreground mt-3 first:mt-0 mb-1.5">{children}</h4>
  ),
  h2: ({ children }) => (
    <h4 className="text-sm font-bold text-foreground mt-3 first:mt-0 mb-1.5">{children}</h4>
  ),
  h3: ({ children }) => (
    <h5 className="text-xs font-bold uppercase tracking-wide text-foreground mt-2.5 first:mt-0 mb-1">
      {children}
    </h5>
  ),
  p: ({ children }) => (
    <p className="text-xs sm:text-sm text-foreground/90 leading-relaxed mb-2 last:mb-0">{children}</p>
  ),
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  em: ({ children }) => <em className="italic text-foreground/85">{children}</em>,
  ul: ({ children }) => (
    <ul className="list-disc pl-5 space-y-1.5 my-2 first:mt-0 last:mb-0 text-xs sm:text-sm text-foreground/90 leading-relaxed">
      {children}
    </ul>
  ),
  ol: ({ children, start }) => (
    <ol
      start={start}
      className="list-decimal pl-5 space-y-1.5 my-2 first:mt-0 last:mb-0 text-xs sm:text-sm text-foreground/90 leading-relaxed"
    >
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-0.5">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-primary/50 pl-3 py-0.5 my-2 text-xs sm:text-sm text-muted-foreground bg-muted/40 rounded-r-md">
      {children}
    </blockquote>
  ),
  a: ({ href, children }) => {
    const safeHref = safeExternalUrl(href);
    if (!safeHref) return <span className="text-muted-foreground break-words">{children}</span>;
    return (
      <a
        href={safeHref}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary underline underline-offset-2 hover:text-primary/80 break-words"
      >
        {children}
      </a>
    );
  },
  hr: () => <hr className="border-border my-3" />,
};

export interface ProposalNotesContentProps {
  notes?: string | null;
  collapsible?: boolean;
  defaultExpanded?: boolean;
  collapseLength?: number;
  className?: string;
}

export function ProposalNotesContent({
  notes,
  collapsible = false,
  defaultExpanded = true,
  collapseLength = 320,
  className,
}: ProposalNotesContentProps) {
  const normalized = useMemo(() => normalizeProposalMarkdown(notes), [notes]);
  const isLong = collapsible && normalized.length > collapseLength;
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (!normalized) return null;

  const isCollapsed = isLong && !expanded;

  return (
    <div className={clsx("min-w-0", className)}>
      <div
        className={clsx(
          "relative break-words",
          isCollapsed && "max-h-28 overflow-hidden",
        )}
      >
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
          {normalized}
        </ReactMarkdown>
        {isCollapsed && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-card via-card/80 to-transparent"
          />
        )}
      </div>

      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer"
        >
          {expanded ? (
            <>
              Recolher condições <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            </>
          ) : (
            <>
              Ler condições completas <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            </>
          )}
        </button>
      )}
    </div>
  );
}
