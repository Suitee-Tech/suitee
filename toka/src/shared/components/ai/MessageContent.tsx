import React, { useContext, useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import { Link } from 'react-router';
import remarkGfm from 'remark-gfm';
import { JsonTable } from './JsonTable';
import { MarkdownTable } from './MarkdownTable';
import { enhanceChildrenWithMaskedValues, findRevealableToken, MaskedValue } from './MaskedValue';
import { A2UISurface } from './a2ui/A2UISurface';
import { buildA2UISurfacesFromEnvelopes, tryParseStrictA2UIPayload } from './a2ui/adapter';
import { translateStatusTextPtBR, translateStatusTokenPtBR } from './components/chatConstants';
import { normalizeAiPath } from '../../utils/aiPaths';
import { maskPiiText } from '../../utils/pii-mask';
import { safeExternalUrl } from '../../utils/sanitizeHtmlUrl';
import type { RevealablePII } from '../../services/ai.service';

type RevealContextValue = {
  revealablePii?: RevealablePII[];
  conversationId?: string | null;
};

const MessageRevealContext = React.createContext<RevealContextValue>({});
const REMARK_PLUGINS = [remarkGfm];
const MASKED_EMAIL_EXACT_RE = /^[A-Za-z0-9._%+-]*\*{3,}[A-Za-z0-9._%+-]*@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const MASKED_EMAIL_PROSE_RE = /[A-Za-z0-9._%+-]*\*{3,}[A-Za-z0-9._%+-]*@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

function extractTextFromChildren(children: React.ReactNode): string {
  let text = '';
  React.Children.forEach(children, (child) => {
    if (typeof child === 'string') {
      text += child;
    } else if (React.isValidElement(child)) {
      text += extractTextFromChildren((child.props as any)?.children);
    }
  });
  return text;
}

function isJsonArray(str: string): boolean {
  try {
    const parsed = JSON.parse(str.trim());
    return Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null;
  } catch {
    return false;
  }
}

/**
 * Evita que sequências mascaradas (`***.***.789-09`, `b***o@...`, `***5432`)
 * sejam interpretadas pelo parser Markdown como delimitadores `***`/`**` ou
 * quebradas por autolink `mailto:` de `remarkGfm`.
 */
function escapeMaskedStarsOutsideCode(segment: string): string {
  return segment
    .replace(/\*{4}/g, '\\*\\*\\*\\*')
    .replace(/\*{3}/g, '\\*\\*\\*');
}

function protectMaskedPiiForMarkdown(markdown: string, revealablePii?: RevealablePII[]): string {
  const revealables = (revealablePii ?? [])
    .map((item) => item.masked)
    .filter((m): m is string => Boolean(m && !m.includes('`')))
    .sort((a, b) => b.length - a.length);
  const revealRegex =
    revealables.length > 0
      ? new RegExp(
          revealables.map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
          'g',
        )
      : null;

  const wrapInlineMasked = (prose: string): string => {
    let wrapped = prose;
    if (revealRegex) {
      wrapped = wrapped.replace(revealRegex, (m) => `\`${m}\``);
    }
    return wrapped
      .split(/(`[^`]*`)/g)
      .map((sub, i) => {
        if (i % 2 === 1) return sub;
        const withMaskedEmails = sub.replace(MASKED_EMAIL_PROSE_RE, (m) => `\`${m}\``);
        return withMaskedEmails
          .split(/(`[^`]*`)/g)
          .map((leaf, j) => (j % 2 === 1 ? leaf : escapeMaskedStarsOutsideCode(leaf)))
          .join('');
      })
      .join('');
  };

  return markdown
    .split(/(```[\s\S]*?```|`[^`]*`)/g)
    .map((part, idx) => (idx % 2 === 1 ? part : wrapInlineMasked(part)))
    .join('');
}

function translateProseChildrenPtBR(children: React.ReactNode): React.ReactNode {
  return React.Children.map(children, (child) => {
    if (typeof child === 'string') {
      return translateStatusTextPtBR(child);
    }
    return child;
  });
}

function RevealableParagraph({ children }: { children?: React.ReactNode }) {
  const { revealablePii, conversationId } = useContext(MessageRevealContext);
  return (
    <p className="my-3 text-sm leading-relaxed text-foreground">
      {enhanceChildrenWithMaskedValues(translateProseChildrenPtBR(children), revealablePii, conversationId)}
    </p>
  );
}

function RevealableStrong({ children }: { children?: React.ReactNode }) {
  const { revealablePii, conversationId } = useContext(MessageRevealContext);
  return (
    <strong className="font-semibold text-foreground">
      {enhanceChildrenWithMaskedValues(translateProseChildrenPtBR(children), revealablePii, conversationId)}
    </strong>
  );
}

function RevealableTd({ children }: { children?: React.ReactNode }) {
  const { revealablePii, conversationId } = useContext(MessageRevealContext);
  return (
    <td className="border border-border/60 px-3 py-2 align-top break-words">
      {enhanceChildrenWithMaskedValues(translateProseChildrenPtBR(children), revealablePii, conversationId)}
    </td>
  );
}

function RevealableLi({ children }: { children?: React.ReactNode }) {
  const { revealablePii, conversationId } = useContext(MessageRevealContext);
  return (
    <li className="leading-relaxed">
      {enhanceChildrenWithMaskedValues(translateProseChildrenPtBR(children), revealablePii, conversationId)}
    </li>
  );
}

function RevealableCode({ children, className }: { children?: React.ReactNode; className?: string }) {
  const { revealablePii, conversationId } = useContext(MessageRevealContext);
  const rawText =
    typeof children === 'string'
      ? children
      : Array.isArray(children) && children.length === 1 && typeof children[0] === 'string'
        ? children[0]
        : null;

  if (!className && rawText && !rawText.includes('\n')) {
    const match = findRevealableToken(rawText, revealablePii);
    if (match) {
      return (
        <MaskedValue
          value={rawText}
          kind={match.kind}
          revealablePii={revealablePii}
          conversationId={conversationId}
        />
      );
    }
    if (MASKED_EMAIL_EXACT_RE.test(rawText)) {
      return <MaskedValue value={rawText} kind="always_masked" />;
    }
    const trimmedCode = rawText.trim();
    if (/^[A-Z][A-Z0-9_]{2,}$/.test(trimmedCode)) {
      const translatedCode = translateStatusTokenPtBR(trimmedCode);
      if (translatedCode !== trimmedCode) {
        return <code className="rounded bg-muted px-1 py-0.5 font-mono text-caption break-all">{translatedCode}</code>;
      }
    }
  }

  return <code className="rounded bg-muted px-1 py-0.5 font-mono text-caption break-all">{children}</code>;
}

const BLOCKED_CODE_LANGS = new Set([
  'python', 'py', 'python3',
  'bash', 'sh', 'zsh', 'shell', 'console',
  'powershell', 'ps1', 'pwsh', 'cmd', 'bat',
  'javascript', 'js', 'jsx', 'mjs', 'cjs',
  'typescript', 'ts', 'tsx',
  'sql', 'plsql', 'pgsql',
  'php', 'ruby', 'rb', 'go', 'golang',
  'java', 'kotlin', 'swift',
  'c', 'cpp', 'cc', 'cxx', 'csharp', 'cs',
  'rust', 'rs', 'perl', 'r', 'lua',
  'html', 'htm', 'xml', 'svg',
]);

function extractCodeLanguage(children: React.ReactNode): string {
  if (!React.isValidElement(children)) return '';
  const className = (children.props as { className?: unknown })?.className;
  if (typeof className !== 'string') return '';
  const match = className.match(/language-([a-zA-Z0-9_-]+)/);
  return match?.[1]?.toLowerCase() ?? '';
}

function RevealablePre({ children }: { children?: React.ReactNode }) {
  const { revealablePii, conversationId } = useContext(MessageRevealContext);
  const lang = extractCodeLanguage(children);
  if (lang && BLOCKED_CODE_LANGS.has(lang)) {
    return (
      <p className="my-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs italic text-muted-foreground">
        Bloco de código omitido por política de segurança.
      </p>
    );
  }
  const text = extractTextFromChildren(children).trim();
  if (text && isJsonArray(text)) {
    const strictEnvs = tryParseStrictA2UIPayload(text, "pre-inline");
    if (strictEnvs && strictEnvs.length > 0) {
      const surfaces = buildA2UISurfacesFromEnvelopes(strictEnvs);
      if (surfaces.length > 0) {
        return (
          <div className="space-y-3 my-2">
            {surfaces.map((surface) => (
              <A2UISurface
                key={surface.surfaceId}
                surface={surface}
                revealablePii={revealablePii}
                conversationId={conversationId}
                onUpdateData={() => {}}
                onAction={() => {}}
              />
            ))}
          </div>
        );
      }
    }
    return <JsonTable content={text} revealablePii={revealablePii} conversationId={conversationId} />;
  }
  return <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs leading-relaxed">{maskPiiText(text)}</pre>;
}

function RevealableAnchor({ href, children }: { href?: string; children?: React.ReactNode }) {
  const { revealablePii, conversationId } = useContext(MessageRevealContext);
  const normalized = typeof href === 'string' ? normalizeAiPath(href) : '';
  if (normalized.startsWith('/') && !normalized.startsWith('//')) {
    return (
      <Link to={normalized} className="font-medium text-primary underline underline-offset-2">
        {enhanceChildrenWithMaskedValues(children, revealablePii, conversationId)}
      </Link>
    );
  }
  const safeHref = safeExternalUrl(href);
  if (!safeHref) {
    return (
      <span className="font-medium text-muted-foreground">
        {enhanceChildrenWithMaskedValues(children, revealablePii, conversationId)}
      </span>
    );
  }
  return (
    <a href={safeHref} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">
      {enhanceChildrenWithMaskedValues(children, revealablePii, conversationId)}
    </a>
  );
}

function SafeMarkdownImage({ src, alt }: { src?: string; alt?: string }) {
  const normalized = typeof src === 'string' ? src.trim() : '';
  // Bloqueia imagens externas vindas do Markdown (previne tracking pixels e exfiltração por URL).
  if (normalized.startsWith('/') && !normalized.startsWith('//')) {
    return <img src={normalized} alt={alt ?? ''} loading="lazy" className="my-2 max-w-full rounded-lg border border-border" />;
  }
  return alt ? <span className="text-caption text-muted-foreground">[{alt}]</span> : null;
}

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => <h1 className="mb-2 mt-4 text-base font-bold text-foreground">{children}</h1>,
  h2: ({ children }) => <h2 className="mb-2 mt-4 text-sm font-bold text-foreground">{children}</h2>,
  h3: ({ children }) => <h3 className="mb-1.5 mt-3 text-sm font-semibold text-foreground">{children}</h3>,
  a: RevealableAnchor,
  img: SafeMarkdownImage,
  p: RevealableParagraph,
  strong: RevealableStrong,
  table: ({ children }) => <MarkdownTable>{children}</MarkdownTable>,
  th: ({ children }) => (
    <th className="break-words border border-border/60 bg-muted/30 px-3 py-2 text-left font-semibold">{children}</th>
  ),
  td: RevealableTd,
  code: RevealableCode,
  pre: RevealablePre,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5 text-sm">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5 text-sm">{children}</ol>,
  li: RevealableLi,
};

export function MessageContent({
  content,
  revealablePii,
  conversationId,
}: {
  content: string;
  revealablePii?: RevealablePII[];
  conversationId?: string | null;
}) {
  const safeMarkdown = useMemo(
    () => protectMaskedPiiForMarkdown(maskPiiText(content), revealablePii),
    [content, revealablePii],
  );
  const revealContextValue = useMemo(
    () => ({ revealablePii, conversationId }),
    [revealablePii, conversationId],
  );

  return (
    <MessageRevealContext.Provider value={revealContextValue}>
      <div className="prose prose-sm max-w-none break-words dark:prose-invert prose-a:text-primary prose-a:underline">
        <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={MARKDOWN_COMPONENTS}>
          {safeMarkdown}
        </ReactMarkdown>
      </div>
    </MessageRevealContext.Provider>
  );
}
