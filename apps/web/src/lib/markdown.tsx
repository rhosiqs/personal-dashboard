import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeHighlight from "rehype-highlight";

// Common inline and block HTML in Markdown is rendered (rehype-raw), then sanitised against an allowlist:
// GitHub's list plus <mark>, <u>, <small> and friends. No scripts, styles, event handlers, iframes or forms.
const EXTRA_TAGS = ["mark", "u", "small", "big", "abbr", "cite", "dfn", "center", "font", "figure", "figcaption", "caption", "time", "wbr", "col", "colgroup", "address"];
const schema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), ...EXTRA_TAGS],
  attributes: {
    ...defaultSchema.attributes,
    code: [...(defaultSchema.attributes?.code ?? []), ["className", /^language-./]],
    span: [...(defaultSchema.attributes?.span ?? []), ["className", /^hljs-./]],
  },
};

const safeHref = (href?: string) => (href && /^(https?:|mailto:|#)/i.test(href) ? href : undefined);

/** breaks: every line break in the source is a line break on screen (Sticky notes, so the rendered note
 *  has the same lines as the text being edited). */
type Props = { text: string; className?: string; onToggleTask?: (index: number) => void; breaks?: boolean };

export const Markdown = memo(function Markdown({ text, className, onToggleTask, breaks }: Props) {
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
        remarkPlugins={breaks ? [remarkGfm, remarkBreaks] : [remarkGfm]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, schema], [rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={components}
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
