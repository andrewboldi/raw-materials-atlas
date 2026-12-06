import { useEffect, useState, type ComponentProps } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { openExternal } from "../platform";
import { readKnowledgeSheet } from "../api";

interface Props {
  knowledgePath: string;
}

function extractBody(raw: string): string {
  const fmMatch = raw.match(/^---\s*\n[\s\S]*?\n---\s*\n([\s\S]*)$/);
  return fmMatch ? fmMatch[1] : raw;
}

export function KnowledgeSheet({ knowledgePath }: Props) {
  const [body, setBody] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setBody(null);
    setError(null);
    readKnowledgeSheet(knowledgePath)
      .then((raw) => {
        if (!cancelled) setBody(extractBody(raw));
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [knowledgePath]);

  if (error) return null;
  if (body === null) return <div className="text-xxs text-muted px-6 py-4">Loading sheet…</div>;
  if (!body.trim()) return null;

  return (
    <div className="px-6 py-4 border-b border-border">
      <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
        Knowledge Sheet
      </h3>
      <div className="prose prose-invert prose-sm max-w-none text-ink-dim">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ href, children }: ComponentProps<"a">) => (
              <button
                onClick={() => { if (href) openExternal(href); }}
                className="text-blue-400 hover:text-blue-300 hover:underline cursor-pointer"
              >
                {children}
              </button>
            ),
            table: ({ children }: ComponentProps<"table">) => (
              <table className="w-full text-sm border-collapse">{children}</table>
            ),
            th: ({ children }: ComponentProps<"th">) => (
              <th className="text-left px-2 py-1.5 text-xxs text-muted uppercase border-b border-border font-medium">
                {children}
              </th>
            ),
            td: ({ children }: ComponentProps<"td">) => (
              <td className="px-2 py-1 text-sm border-b border-border/50">{children}</td>
            ),
          }}
        >
          {body}
        </ReactMarkdown>
      </div>
    </div>
  );
}
