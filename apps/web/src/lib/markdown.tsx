import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeHighlight from "rehype-highlight";

// Raw HTML is never rendered (react-markdown ignores it without rehype-raw); sanitise the rest.
const schema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    code: [...(defaultSchema.attributes?.code ?? []), ["className", /^language-./]],
    span: [...(defaultSchema.attributes?.span ?? []), ["className", /^hljs-./]],
  },
};

const safeHref = (href?: string) => (href && /^(https?:|mailto:|#)/i.test(href) ? href : undefined);

type Props = { text: string; className?: string; onToggleTask?: (index: number) => void };

export const Markdown = memo(function Markdown({ text, className, onToggleTask }: Props) {
  let taskIndex = 0;
  const components: Components = {
    a: ({ href, children }) => (
      <a href={safeHref(href)} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{children}</a>
    ),
    input: ({ type, checked }) => {
      if (type !== "checkbox") return null;
      const i = taskIndex++;
      return (
        <input
          type="checkbox"
          checked={!!checked}
          disabled={!onToggleTask}
          aria-label={checked ? "Mark task not done" : "Mark task done"}
          onChange={() => onToggleTask?.(i)}
          onClick={(e) => e.stopPropagation()}
        />
      );
    },
  };
  return (
    <div className={`md ${className ?? ""}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeSanitize, schema], [rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={components}
        skipHtml
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});

/** Toggle the n-th GFM task-list checkbox in Markdown source. */
export function toggleTaskInSource(src: string, n: number): string {
  let i = 0;
  return src.replace(/^(\s*(?:[-*+]|\d+[.)])\s+\[)( |x|X)(\])/gm, (m, a, mark, b) => {
    if (i++ !== n) return m;
    return `${a}${mark === " " ? "x" : " "}${b}`;
  });
}
