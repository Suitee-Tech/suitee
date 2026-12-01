const INLINE_CLAUSE_RE = /([^\n])\s+(\d{1,2}\.\s+[A-ZÀ-Ú])/g;

/**
 * Normalizes plain or Markdown proposal notes for readable rendering:
 * - Preserves authentic Markdown blocks (lists, headings, bold, blockquotes).
 * - Splits unbroken inline numbered clauses ("... 1. Valor ... 2. Sinal ...")
 *   into separate lines so legacy plain-text proposals stop rendering as a wall.
 * - Preserves single line breaks cleanly using GFM breaks / paragraph spacing.
 */
export function normalizeProposalMarkdown(raw?: string | null): string {
  const source = (raw ?? "").replace(/\r\n?/g, "\n").trim();
  if (!source) return "";

  const withClauses = source.replace(INLINE_CLAUSE_RE, "$1\n\n$2");

  // Preserve intentional single newlines typed by operators without breaking
  // existing double newlines, headings, blockquotes, or list continuations.
  return withClauses
    .split("\n")
    .map((line, index, lines) => {
      const next = lines[index + 1];
      if (next === undefined) return line;
      if (line.trim() === "" || next.trim() === "") return line;
      if (/^\s*(?:#{1,6}\s|[-*+]\s|\d+\.\s|>\s)/.test(next)) return line;
      if (/^\s*#{1,6}\s/.test(line)) return line;
      return `${line}  `;
    })
    .join("\n");
}

function serializeHtmlNode(node: Node, orderedIndex?: number): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? "").replace(/\u00a0/g, " ");
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return "";
  }

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === "br") return "\n";

  const children = Array.from(el.childNodes);
  const inlineContent = () => children.map((child) => serializeHtmlNode(child)).join("");

  switch (tag) {
    case "strong":
    case "b": {
      const text = inlineContent().trim();
      return text ? `**${text}**` : "";
    }
    case "em":
    case "i": {
      const text = inlineContent().trim();
      return text ? `*${text}*` : "";
    }
    case "code": {
      const text = inlineContent().trim();
      return text ? `\`${text}\`` : "";
    }
    case "a": {
      const href = el.getAttribute("href")?.trim();
      const text = inlineContent().trim() || href || "";
      if (!href) return text;
      return `[${text}](${href})`;
    }
    case "h1":
    case "h2":
    case "h3":
    case "h4": {
      const text = inlineContent().trim();
      return text ? `\n\n### ${text}\n\n` : "";
    }
    case "blockquote": {
      const text = inlineContent().trim();
      if (!text) return "";
      const quoted = text
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n");
      return `\n\n${quoted}\n\n`;
    }
    case "ul": {
      const items = children
        .filter((child) => child.nodeType === Node.ELEMENT_NODE && (child as HTMLElement).tagName.toLowerCase() === "li")
        .map((li) => `- ${serializeHtmlNode(li).trim()}`)
        .filter((line) => line !== "-");
      return items.length ? `\n\n${items.join("\n")}\n\n` : "";
    }
    case "ol": {
      let counter = 0;
      const items = children
        .filter((child) => child.nodeType === Node.ELEMENT_NODE && (child as HTMLElement).tagName.toLowerCase() === "li")
        .map((li) => {
          counter += 1;
          return `${counter}. ${serializeHtmlNode(li, counter).trim()}`;
        })
        .filter((line) => !/^\d+\.$/.test(line));
      return items.length ? `\n\n${items.join("\n")}\n\n` : "";
    }
    case "li": {
      const content = inlineContent().trim();
      return orderedIndex !== undefined ? content : content;
    }
    case "p":
    case "div":
    case "section": {
      const text = inlineContent().trim();
      return text ? `\n\n${text}\n\n` : "\n";
    }
    default:
      return inlineContent();
  }
}

/**
 * Converts HTML pasted from Word / Google Docs / Notion into clean Markdown
 * so rich proposal clauses keep bold labels, headings and lists.
 */
export function htmlToProposalMarkdown(html: string): string {
  const trimmed = html.trim();
  if (!trimmed || typeof DOMParser === "undefined") return "";

  const doc = new DOMParser().parseFromString(trimmed, "text/html");
  const raw = Array.from(doc.body.childNodes)
    .map((node) => serializeHtmlNode(node))
    .join("");

  return raw
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
