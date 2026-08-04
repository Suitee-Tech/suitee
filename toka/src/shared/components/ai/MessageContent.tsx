import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { JsonTable } from './JsonTable';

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

export function MessageContent({ content }: { content: string }) {
  return (
    <div className="prose prose-sm max-w-none dark:prose-invert prose-a:text-primary prose-a:underline break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          table: ({ children }) => (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">{children}</table>
            </div>
          ),
          th: ({ children }) => <th className="border border-border/60 bg-muted/30 px-3 py-2 text-left">{children}</th>,
          td: ({ children }) => <td className="border border-border/60 px-3 py-2 align-top">{children}</td>,
          code: ({ children }) => (
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs break-all">{children}</code>
          ),
          pre: ({ children }) => {
            const text = extractTextFromChildren(children).trim();
            if (text && isJsonArray(text)) {
              return <JsonTable content={text} />;
            }
            return (
              <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs leading-relaxed">{children}</pre>
            );
          },
          ul: ({ children }) => <ul className="list-disc pl-6">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-6">{children}</ol>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

