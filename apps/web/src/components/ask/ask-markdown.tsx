"use client";

import { useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";

/**
 * Kavo's answers, rendered. Raw HTML stays escaped (react-markdown's
 * default), so nothing from a scanned website can inject markup. Links open
 * in a new tab without passing ranking credit; code blocks get a copy button,
 * since fixes are meant to be pasted.
 */

function CodeBlock({ children }: { children: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const text = extractText(children);
  const language = languageOf(children);
  return (
    <div className="group relative my-4">
      {language ? (
        <span className="pointer-events-none absolute left-4 top-2 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#9C9E93]">
          {language}
        </span>
      ) : null}
      <pre
        className={`overflow-x-auto rounded-xl border border-[#151515]/10 bg-[#151515] p-4 text-[13px] leading-6 text-[#E9EBDF] ${language ? "pt-8" : ""}`}
      >
        {children}
      </pre>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          } catch {
            // clipboard blocked: the code is selectable anyway
          }
        }}
        className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium text-[#E9EBDF] opacity-80 transition hover:bg-white/20 hover:opacity-100"
        aria-label="Copy code"
      >
        {copied ? <Check className="size-3" aria-hidden /> : <Copy className="size-3" aria-hidden />}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

/** "html" from the code element's "language-html" class, if it has one. */
function languageOf(node: React.ReactNode): string | null {
  const first = Array.isArray(node) ? node[0] : node;
  if (first && typeof first === "object" && "props" in first) {
    const cls = (first as { props: { className?: unknown } }).props.className;
    if (typeof cls === "string") {
      const m = /language-([\w+#-]{1,20})/.exec(cls);
      if (m) return m[1];
    }
  }
  return null;
}

function extractText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (node && typeof node === "object" && "props" in node) {
    return extractText((node as { props: { children?: React.ReactNode } }).props.children);
  }
  return "";
}

const components: Components = {
  h1: ({ children }) => <h2 className="mb-3 mt-6 text-[20px] font-semibold tracking-tight text-[#151515]">{children}</h2>,
  h2: ({ children }) => <h2 className="mb-3 mt-7 text-[18px] font-semibold tracking-tight text-[#151515]">{children}</h2>,
  h3: ({ children }) => <h3 className="mb-2 mt-5 text-[16px] font-semibold text-[#151515]">{children}</h3>,
  p: ({ children }) => <p className="my-3 leading-7">{children}</p>,
  ul: ({ children }) => <ul className="my-3 list-disc space-y-1.5 pl-6 marker:text-[#9C9E93]">{children}</ul>,
  ol: ({ children }) => <ol className="my-3 list-decimal space-y-2 pl-6 marker:font-semibold marker:text-[#151515]">{children}</ol>,
  li: ({ children }) => <li className="leading-7 [&>p]:my-1">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold text-[#151515]">{children}</strong>,
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="font-medium text-[#151515] underline decoration-[#FFD400] decoration-2 underline-offset-2 hover:decoration-[#151515]"
    >
      {children}
    </a>
  ),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  code: ({ className, children }) =>
    className ? (
      <code className={className}>{children}</code>
    ) : (
      <code className="rounded-md bg-[#151515]/[0.06] px-1.5 py-0.5 font-mono text-[0.88em] text-[#151515]">{children}</code>
    ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-xl border border-[#151515]/10">
      <table className="w-full border-collapse text-left text-[14px]">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b border-[#151515]/10 bg-[#F3F1E6] px-3 py-2 font-semibold">{children}</th>,
  td: ({ children }) => <td className="border-b border-[#151515]/5 px-3 py-2 align-top">{children}</td>,
  blockquote: ({ children }) => (
    <blockquote className="my-4 border-l-4 border-[#FFD400] bg-[#FFF8D6] px-4 py-2 text-[#3D3D36]">{children}</blockquote>
  ),
  hr: () => <hr className="my-6 border-[#151515]/10" />,
};

/** `streaming` shows a blinking caret after the last words while the answer arrives. */
export function AskMarkdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <div className={`ask-answer break-words text-[15px] text-[#2A2A25] ${streaming ? "ask-streaming" : ""}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
