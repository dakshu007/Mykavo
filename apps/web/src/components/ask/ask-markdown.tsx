"use client";

import { Children, createContext, isValidElement, memo, useContext, useDeferredValue, useState } from "react";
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
/** Asks Kavo to re-check a finished list; only offered on the latest answer. */
const VerifyContext = createContext<((question: string) => void) | null>(null);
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
  const onVerify = useContext(VerifyContext);
  // The little celebration plays when the last box is ticked, not when an old list is opened.
  const [wasDone, setWasDone] = useState(all);
  const [party, setParty] = useState(false);
  if (all !== wasDone) {
    setWasDone(all);
    setParty(all);
  }
  return (
    <div className={`relative my-4 overflow-hidden rounded-xl border bg-kv-card ${all ? "border-[#12B76A]/50" : "border-kv-ink/12"}`}>
      <div className="flex items-center gap-2 border-b border-kv-ink/8 bg-kv-side px-3.5 py-2">
        <ListChecks className="size-4 shrink-0 text-kv-ink" aria-hidden />
        <p className="text-[12.5px] font-semibold text-kv-ink" aria-live="polite">
          {all ? `All ${total} fixed` : `${done} of ${total} fixed`}
        </p>
        <div className="ml-auto h-1.5 w-24 overflow-hidden rounded-full bg-kv-ink/10 sm:w-32" aria-hidden>
          <div
            className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${all ? "bg-[#12B76A]" : "bg-kv-ink"}`}
            style={{ width: `${total ? (done / total) * 100 : 0}%` }}
          />
        </div>
      </div>
      <ul className="divide-y divide-kv-ink/6">{children}</ul>
      {all && onVerify ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-kv-ink/8 bg-kv-green-bg px-3.5 py-2.5 text-[13px] text-kv-green">
          <span className="font-semibold">Nice work. Want proof?</span>
          <button
            type="button"
            onClick={() =>
              onVerify(
                "I've applied every fix on that list. Check the live site again now and tell me, item by item, which are really fixed and which still need work.",
              )
            }
            className="ml-auto rounded-lg bg-kv-solid px-3 py-1.5 text-[12.5px] font-semibold text-[#FFD400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
          >
            Check them on the live site
          </button>
        </div>
      ) : null}
      {party ? (
        <span className="ask-party" aria-hidden onAnimationEnd={(e) => e.target === e.currentTarget.lastElementChild && setParty(false)}>
          {Array.from({ length: 18 }, (_, i) => (
            <i
              key={i}
              style={{
                left: `${4 + i * 5.4}%`,
                animationDelay: `${(i * 37) % 260}ms`,
                background: ["#FFD400", "#12B76A", "#2E90FA", "#F79009"][i % 4],
              }}
            />
          ))}
          <i className="ask-party-end" />
        </span>
      ) : null}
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
        className={`flex cursor-pointer items-start gap-3 px-3.5 py-2.5 leading-6 transition hover:bg-kv-bg [&_p]:my-0 ${
          ticked
            ? "text-kv-faint line-through decoration-kv-faint/70 [&_a]:text-kv-faint [&_code]:text-kv-faint [&_strong]:text-kv-faint"
            : ""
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
      className="mt-1 size-4 shrink-0 cursor-pointer accent-kv-ink disabled:cursor-default"
    />
  );
}

const CALLOUTS: Record<CalloutKind, { label: string; icon: LucideIcon; box: string; icon_: string; title: string }> = {
  critical: {
    label: "Critical",
    icon: OctagonAlert,
    box: "border-[#F04438]/35 bg-kv-red-bg before:bg-[#F04438]",
    icon_: "text-kv-red",
    title: "text-kv-red",
  },
  warning: {
    label: "Warning",
    icon: TriangleAlert,
    box: "border-[#F79009]/40 bg-kv-amber-bg before:bg-[#F79009]",
    icon_: "text-kv-amber",
    title: "text-kv-amber",
  },
  tip: {
    label: "Tip",
    icon: Lightbulb,
    box: "border-[#2E90FA]/35 bg-kv-blue-bg before:bg-[#2E90FA]",
    icon_: "text-kv-blue",
    title: "text-kv-blue",
  },
  ok: {
    label: "Looks good",
    icon: CircleCheck,
    box: "border-[#12B76A]/40 bg-kv-green-bg before:bg-[#12B76A]",
    icon_: "text-kv-green",
    title: "text-kv-green",
  },
};

function Callout({ kind, children }: { kind: CalloutKind; children: React.ReactNode }) {
  const c = CALLOUTS[kind];
  return (
    <div
      role="note"
      data-finding={kind}
      aria-label={c.label}
      className={`relative my-4 overflow-hidden rounded-xl border py-3 pl-5 pr-4 text-kv-text before:absolute before:inset-y-0 before:left-0 before:w-1 ${c.box} [&>*:first-of-type]:mt-1 [&>*:last-child]:mb-0 [&_p]:my-1.5 [&_p]:leading-6`}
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
    <div className="group relative my-4 overflow-hidden rounded-xl border border-kv-ink bg-kv-solid">
      <div className="flex items-center gap-2 border-b border-white/10 px-4 py-1.5">
        <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#B5B6AA]">{language ?? "code"}</span>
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
  h1: ({ children }) => <h2 className="mb-3 mt-7 text-[21px] font-semibold leading-7 tracking-tight text-kv-ink first:mt-1">{children}</h2>,
  h2: ({ children }) => (
    <h2 className="mb-3 mt-8 flex items-baseline gap-2 border-b border-kv-ink/8 pb-2 text-[18px] font-semibold leading-7 tracking-tight text-kv-ink first:mt-1">
      <span aria-hidden className="inline-block size-2 shrink-0 translate-y-[-2px] rounded-[2px] bg-[#FFD400] ring-1 ring-kv-ink" />
      <span className="min-w-0">{children}</span>
    </h2>
  ),
  h3: ({ children }) => <h3 className="mb-2 mt-6 text-[16px] font-semibold leading-6 text-kv-ink">{children}</h3>,
  h4: ({ children }) => <h4 className="mb-1.5 mt-5 text-[14.5px] font-semibold text-kv-ink">{children}</h4>,
  p: ({ children }) => <p className="my-3 leading-7">{children}</p>,
  ul: ({ node, className, children }) => {
    if (node && typeof className === "string" && className.includes("contains-task-list")) {
      return <TaskList items={taskItems(node)}>{children}</TaskList>;
    }
    return <ul className="my-3 list-disc space-y-1.5 pl-6 marker:text-[#B5B6AA]">{children}</ul>;
  },
  ol: ({ children, start }) => (
    <ol start={start} className="my-3 list-decimal space-y-2 pl-6 marker:font-semibold marker:text-kv-ink">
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
  strong: ({ children }) => <strong className="font-semibold text-kv-ink">{children}</strong>,
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="font-medium text-kv-ink underline decoration-[#FFD400] decoration-2 underline-offset-2 hover:decoration-kv-ink"
    >
      {children}
    </a>
  ),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  code: ({ className, children }) =>
    className ? (
      <code className={className}>{children}</code>
    ) : (
      <code className="rounded-md border border-kv-ink/8 bg-kv-ink/[0.05] px-1.5 py-0.5 font-mono text-[0.86em] text-kv-ink">
        {children}
      </code>
    ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-xl border border-kv-ink/12 bg-kv-card" data-lenis-prevent>
      <table className="w-full border-collapse text-left text-[13.5px] [&_tbody_tr:nth-child(even)]:bg-kv-bg">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="whitespace-nowrap border-b border-kv-ink/12 bg-kv-side px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-kv-body">
      {children}
    </th>
  ),
  td: ({ children }) => <td className="border-b border-kv-ink/6 px-3 py-2 align-top leading-6">{children}</td>,
  blockquote: ({ node, children }) => {
    const kind = node?.properties?.dataCallout;
    if (isCalloutKind(kind)) return <Callout kind={kind}>{children}</Callout>;
    return <blockquote className="my-4 rounded-r-lg border-l-4 border-[#FFD400] bg-kv-pale2 px-4 py-2 text-kv-body">{children}</blockquote>;
  },
  hr: () => <hr className="my-7 border-kv-ink/10" />,
};

const remarkPlugins = [remarkGfm, remarkCallouts];

/**
 * Parsing markdown is the expensive part of this page. Memoised on the text,
 * so an answer arriving at the bottom never re-parses the ones above it;
 * ticks and callbacks reach the lists through context instead of props.
 */
const Rendered = memo(function Rendered({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={remarkPlugins} components={components}>
      {text}
    </ReactMarkdown>
  );
});

/**
 * `streaming` shows a blinking caret after the last words while the answer
 * arrives. `checklist` makes task lists tickable.
 */
export function AskMarkdown({
  text,
  streaming = false,
  checklist,
  onVerify,
}: {
  text: string;
  streaming?: boolean;
  checklist?: ChecklistBinding;
  onVerify?: (question: string) => void;
}) {
  // While words pour in, typing and scrolling go first and the text catches up.
  const deferred = useDeferredValue(text);
  const shown = streaming ? deferred : text;
  return (
    <VerifyContext.Provider value={onVerify ?? null}>
      <ChecklistContext.Provider value={checklist ?? null}>
        <div className={`ask-answer break-words text-[15px] text-kv-text ${streaming ? "ask-streaming" : ""}`}>
          <Rendered text={shown} />
        </div>
      </ChecklistContext.Provider>
    </VerifyContext.Provider>
  );
}
