"use client";

import { Children, createContext, isValidElement, useContext, useState } from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, CircleCheck, Copy, Lightbulb, ListChecks, OctagonAlert, TriangleAlert, type LucideIcon } from "lucide-react";
import { isCalloutKind, remarkCallouts, type CalloutKind } from "@/lib/ask/ui-callouts";
import { checklistKey, checklistProgress, isTicked, type AnswerTicks } from "@/lib/ask/ui-checklist";

/**
 * Kavo's answers, rendered. Raw HTML stays escaped (react-markdown's
 * default), so nothing from a scanned website can inject markup. Links open
 * in a new tab without passing ranking credit; code blocks get a copy button,
 * since fixes are meant to be pasted.
 *
 * Two extras: `> [!CRITICAL]`, `> [!WARNING]`, `> [!TIP]` and `> [!OK]`
 * blockquotes become callout cards, and task lists (`- [ ] item`) become a
 * fix checklist the person can tick (kept on this device by the caller).
 */

/** How a rendered answer's checklist reads and stores ticks. Without it, boxes are read-only. */
export interface ChecklistBinding {
  ticks: AnswerTicks | undefined;
  onToggle: (key: string, ticked: boolean) => void;
}

const ChecklistContext = createContext<ChecklistBinding | null>(null);
const ItemContext = createContext<{ key: string; fromAnswer: boolean } | null>(null);

type HastNode = NonNullable<ExtraProps["node"]>;
type HastChild = HastNode["children"][number];

function hastText(node: HastNode | HastChild): string {
  if (node.type === "text") return node.value;
  if ("children" in node) return node.children.map((c) => hastText(c as HastChild)).join("");
  return "";
}

function hasClass(node: HastNode | HastChild, name: string): boolean {
  if (node.type !== "element") return false;
  const cls: unknown = node.properties?.className;
  if (Array.isArray(cls)) return cls.includes(name);
  return typeof cls === "string" && cls.split(/\s+/).includes(name);
}

/** The checkbox gfm puts first in a task item, and whether the answer ticked it. */
function answerTicked(li: HastNode | HastChild): boolean {
  if (li.type !== "element") return false;
  const find = (n: HastChild): boolean | null => {
    if (n.type !== "element") return null;
    if (n.tagName === "input") return Boolean(n.properties?.checked);
    for (const c of n.children) {
      const r = find(c);
      if (r !== null) return r;
    }
    return null;
  };
  for (const c of li.children) {
    const r = find(c);
    if (r !== null) return r;
  }
  return false;
}

function taskItems(list: HastNode): { key: string; fromAnswer: boolean }[] {
  return list.children
    .filter((c) => hasClass(c, "task-list-item"))
    .map((li) => ({ key: checklistKey(hastText(li)), fromAnswer: answerTicked(li) }));
}

function TaskList({ items, children }: { items: { key: string; fromAnswer: boolean }[]; children: React.ReactNode }) {
  const binding = useContext(ChecklistContext);
  const { done, total } = checklistProgress(items, binding?.ticks);
  const all = total > 0 && done === total;
  return (
    <div className={`my-4 overflow-hidden rounded-xl border bg-white ${all ? "border-[#12B76A]/50" : "border-[#151515]/12"}`}>
      <div className="flex items-center gap-2 border-b border-[#151515]/8 bg-[#F7F5EC] px-3.5 py-2">
        <ListChecks className="size-4 shrink-0 text-[#151515]" aria-hidden />
        <p className="text-[12.5px] font-semibold text-[#151515]" aria-live="polite">
          {all ? `All ${total} fixed` : `${done} of ${total} fixed`}
        </p>
        <div className="ml-auto h-1.5 w-24 overflow-hidden rounded-full bg-[#151515]/10 sm:w-32" aria-hidden>
          <div
            className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${all ? "bg-[#12B76A]" : "bg-[#151515]"}`}
            style={{ width: `${total ? (done / total) * 100 : 0}%` }}
          />
        </div>
      </div>
      <ul className="divide-y divide-[#151515]/6">{children}</ul>
    </div>
  );
}

function TaskItem({ itemKey, fromAnswer, children }: { itemKey: string; fromAnswer: boolean; children: React.ReactNode }) {
  const binding = useContext(ChecklistContext);
  const ticked = isTicked(binding?.ticks, itemKey, fromAnswer);
  // The checkbox stays beside the text; everything else flows as one line of text.
  const all = Children.toArray(children);
  const at = all.findIndex((c) => isValidElement<{ type?: unknown }>(c) && c.props.type === "checkbox");
  const box = at >= 0 ? all[at] : null;
  const rest = at >= 0 ? [...all.slice(0, at), ...all.slice(at + 1)] : all;
  return (
    <li className="[&>p]:my-0">
      <label
        className={`flex cursor-pointer items-start gap-3 px-3.5 py-2.5 leading-6 transition hover:bg-[#FBFAF3] [&_p]:my-0 ${
          ticked ? "text-[#9C9E93] line-through decoration-[#9C9E93]/70 [&_a]:text-[#9C9E93] [&_code]:text-[#9C9E93] [&_strong]:text-[#9C9E93]" : ""
        } ${binding ? "" : "cursor-default"}`}
      >
        <ItemContext.Provider value={{ key: itemKey, fromAnswer }}>
          {box}
          <span className="min-w-0 flex-1">{rest}</span>
        </ItemContext.Provider>
      </label>
    </li>
  );
}

/** The checkbox gfm renders: interactive when the answer has a checklist binding. */
function TaskCheckbox() {
  const binding = useContext(ChecklistContext);
  const item = useContext(ItemContext);
  if (!item) return <input type="checkbox" disabled className="mr-1.5" />;
  const ticked = isTicked(binding?.ticks, item.key, item.fromAnswer);
  return (
    <input
      type="checkbox"
      checked={ticked}
      disabled={!binding}
      onChange={(e) => binding?.onToggle(item.key, e.target.checked)}
      className="mt-1 size-4 shrink-0 cursor-pointer accent-[#151515] disabled:cursor-default"
    />
  );
}

const CALLOUTS: Record<CalloutKind, { label: string; icon: LucideIcon; box: string; icon_: string; title: string }> = {
  critical: { label: "Critical", icon: OctagonAlert, box: "border-[#F04438]/35 bg-[#FFF1F0] before:bg-[#F04438]", icon_: "text-[#D92D20]", title: "text-[#B42318]" },
  warning: { label: "Warning", icon: TriangleAlert, box: "border-[#F79009]/40 bg-[#FFFAEB] before:bg-[#F79009]", icon_: "text-[#DC6803]", title: "text-[#B54708]" },
  tip: { label: "Tip", icon: Lightbulb, box: "border-[#2E90FA]/35 bg-[#EFF8FF] before:bg-[#2E90FA]", icon_: "text-[#1570EF]", title: "text-[#175CD3]" },
  ok: { label: "Looks good", icon: CircleCheck, box: "border-[#12B76A]/40 bg-[#ECFDF3] before:bg-[#12B76A]", icon_: "text-[#039855]", title: "text-[#05603A]" },
};

function Callout({ kind, children }: { kind: CalloutKind; children: React.ReactNode }) {
  const c = CALLOUTS[kind];
  return (
    <div
      role="note"
      aria-label={c.label}
      className={`relative my-4 overflow-hidden rounded-xl border py-3 pl-5 pr-4 text-[#2A2A25] before:absolute before:inset-y-0 before:left-0 before:w-1 ${c.box} [&>*:first-of-type]:mt-1 [&>*:last-child]:mb-0 [&_p]:my-1.5 [&_p]:leading-6`}
    >
      <p className={`!mt-0 flex items-center gap-1.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] ${c.title}`}>
        <c.icon className={`size-4 ${c.icon_}`} aria-hidden />
        {c.label}
      </p>
      {children}
    </div>
  );
}

function CodeBlock({ children }: { children: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const text = extractText(children);
  const language = languageOf(children);
  return (
    <div className="group relative my-4 overflow-hidden rounded-xl border border-[#151515] bg-[#151515]">
      <div className="flex items-center gap-2 border-b border-white/10 px-4 py-1.5">
        <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#9C9E93]">{language ?? "code"}</span>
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
          className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[#E9EBDF] transition hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-[#FFD400]"
          aria-label={copied ? "Copied" : "Copy code"}
        >
          {copied ? <Check className="size-3 text-[#FFD400]" aria-hidden /> : <Copy className="size-3" aria-hidden />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 text-[13px] leading-6 text-[#E9EBDF]" data-lenis-prevent>
        {children}
      </pre>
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
  h1: ({ children }) => <h2 className="mb-3 mt-7 text-[21px] font-semibold leading-7 tracking-tight text-[#151515] first:mt-1">{children}</h2>,
  h2: ({ children }) => (
    <h2 className="mb-3 mt-8 flex items-baseline gap-2 border-b border-[#151515]/8 pb-2 text-[18px] font-semibold leading-7 tracking-tight text-[#151515] first:mt-1">
      <span aria-hidden className="inline-block size-2 shrink-0 translate-y-[-2px] rounded-[2px] bg-[#FFD400] ring-1 ring-[#151515]" />
      <span className="min-w-0">{children}</span>
    </h2>
  ),
  h3: ({ children }) => <h3 className="mb-2 mt-6 text-[16px] font-semibold leading-6 text-[#151515]">{children}</h3>,
  h4: ({ children }) => <h4 className="mb-1.5 mt-5 text-[14.5px] font-semibold text-[#151515]">{children}</h4>,
  p: ({ children }) => <p className="my-3 leading-7">{children}</p>,
  ul: ({ node, className, children }) => {
    if (node && typeof className === "string" && className.includes("contains-task-list")) {
      return <TaskList items={taskItems(node)}>{children}</TaskList>;
    }
    return <ul className="my-3 list-disc space-y-1.5 pl-6 marker:text-[#B5B6AA]">{children}</ul>;
  },
  ol: ({ children, start }) => (
    <ol start={start} className="my-3 list-decimal space-y-2 pl-6 marker:font-semibold marker:text-[#151515]">
      {children}
    </ol>
  ),
  li: ({ node, className, children }) => {
    if (node && typeof className === "string" && className.includes("task-list-item")) {
      return (
        <TaskItem itemKey={checklistKey(hastText(node))} fromAnswer={answerTicked(node)}>
          {children}
        </TaskItem>
      );
    }
    return <li className="pl-1 leading-7 [&>p]:my-1">{children}</li>;
  },
  input: ({ type }) => (type === "checkbox" ? <TaskCheckbox /> : null),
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
      <code className="rounded-md border border-[#151515]/8 bg-[#151515]/[0.05] px-1.5 py-0.5 font-mono text-[0.86em] text-[#151515]">{children}</code>
    ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-xl border border-[#151515]/12 bg-white" data-lenis-prevent>
      <table className="w-full border-collapse text-left text-[13.5px] [&_tbody_tr:nth-child(even)]:bg-[#FBFAF3]">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="whitespace-nowrap border-b border-[#151515]/12 bg-[#F3F1E6] px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#3D3D36]">
      {children}
    </th>
  ),
  td: ({ children }) => <td className="border-b border-[#151515]/6 px-3 py-2 align-top leading-6">{children}</td>,
  blockquote: ({ node, children }) => {
    const kind = node?.properties?.dataCallout;
    if (isCalloutKind(kind)) return <Callout kind={kind}>{children}</Callout>;
    return <blockquote className="my-4 rounded-r-lg border-l-4 border-[#FFD400] bg-[#FFF8D6] px-4 py-2 text-[#3D3D36]">{children}</blockquote>;
  },
  hr: () => <hr className="my-7 border-[#151515]/10" />,
};

const remarkPlugins = [remarkGfm, remarkCallouts];

/**
 * `streaming` shows a blinking caret after the last words while the answer
 * arrives. `checklist` makes task lists tickable.
 */
export function AskMarkdown({ text, streaming = false, checklist }: { text: string; streaming?: boolean; checklist?: ChecklistBinding }) {
  return (
    <ChecklistContext.Provider value={checklist ?? null}>
      <div className={`ask-answer break-words text-[15px] text-[#2A2A25] ${streaming ? "ask-streaming" : ""}`}>
        <ReactMarkdown remarkPlugins={remarkPlugins} components={components}>
          {text}
        </ReactMarkdown>
      </div>
    </ChecklistContext.Provider>
  );
}
