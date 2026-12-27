"use client";

import { Children, createContext, isValidElement, memo, useContext, useState } from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowRight, Check, Copy, PanelRight, Sparkles } from "lucide-react";
import { PixelIcon } from "@/components/ask/pixel-icon";
import { isCalloutKind, remarkCallouts, type CalloutKind } from "@/lib/ask/ui-callouts";
import { settleMarkdown, splitSections } from "@/lib/ask/ui-stream";
import { checklistKey, checklistProgress, isTicked, type AnswerTicks } from "@/lib/ask/ui-checklist";

/**
 * Kavo's answers, rendered. Raw HTML stays escaped (react-markdown's
 * default), so nothing from a scanned website can inject markup. Links open
 * in a new tab without passing ranking credit; code blocks get a copy button,
 * since fixes are meant to be pasted.
 *
 * Three extras: `> [!CRITICAL]`, `> [!WARNING]`, `> [!TIP]` and `> [!OK]`
 * blockquotes become finding cards, task lists (`- [ ] item`) become a fix
 * checklist the person can tick (kept on this device by the caller), and a
 * "Do this first" section becomes the one step that stands out.
 */

/** How a rendered answer's checklist reads and stores ticks. Without it, boxes are read-only. */
export interface ChecklistBinding {
  ticks: AnswerTicks | undefined;
  onToggle: (key: string, ticked: boolean) => void;
}

const ChecklistContext = createContext<ChecklistBinding | null>(null);
/** Asks Kavo to re-check a finished list; only offered on the latest answer. */
const VerifyContext = createContext<((question: string) => void) | null>(null);
/** Asks Kavo to help with one finding or step; only offered on the latest answer. */
const HelpContext = createContext<((question: string) => void) | null>(null);
/** The fix list is open in the plan beside the chat, so it is not shown twice. */
const DockedContext = createContext(false);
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
  const docked = useContext(DockedContext);
  return (
    <>
    {docked ? (
      <p className="my-4 hidden items-center gap-2 text-[14px] text-kv-mut xl:flex">
        <PanelRight className="size-4 shrink-0" aria-hidden />
        Your fix list is open on the right: {done} of {total} done.
      </p>
    ) : null}
    <div className={`relative my-5 overflow-hidden rounded-[20px] border border-kv-ink/10 bg-kv-card ${docked ? "xl:hidden" : ""}`}>
      <div className="flex items-center gap-3 px-4 pb-2 pt-3.5">
        <p className="text-[14px] font-semibold text-kv-ink" aria-live="polite">
          {all ? "All fixed" : "Fix list"} <span className="font-normal tabular-nums text-kv-mut">{done} of {total}</span>
        </p>
        <div className="ml-auto flex gap-[3px]" aria-hidden>
          {items.slice(0, 16).map((i) => (
            <span
              key={i.key}
              className={`h-1.5 w-3 rounded-full transition-colors duration-300 motion-reduce:transition-none ${isTicked(binding?.ticks, i.key, i.fromAnswer) ? "bg-[#12B76A]" : "bg-kv-ink/12"}`}
            />
          ))}
        </div>
      </div>
      <ul className="px-2 pb-2">{children}</ul>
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
    </>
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
        className={`flex cursor-pointer items-start gap-3 rounded-xl px-2.5 py-2 leading-6 transition-colors hover:bg-kv-ink/4 [&_p]:my-0 ${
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
      className="ask-tick mt-[3px]"
    />
  );
}

const CALLOUTS: Record<CalloutKind, { label: string; tone: string }> = {
  critical: { label: "Critical", tone: "text-kv-red" },
  warning: { label: "Needs a look", tone: "text-kv-amber" },
  tip: { label: "Good to know", tone: "text-kv-mut" },
  ok: { label: "Looks good", tone: "text-kv-green" },
};

/** The bold line a finding opens with, when it stands on its own; null when it is part of a sentence. */
function headlineOf(quote: HastNode | undefined): string | null {
  const p = quote?.children.find((c) => c.type === "element");
  if (!p || p.type !== "element" || p.tagName !== "p") return null;
  const parts = p.children.filter((c) => !(c.type === "text" && c.value.trim() === ""));
  const first = parts[0];
  if (!first || first.type !== "element" || first.tagName !== "strong") return null;
  const text = hastText(first).trim();
  const after = p.children.slice(p.children.indexOf(first) + 1).map((c) => (c.type === "element" && c.tagName === "br" ? "\n" : hastText(c))).join("");
  return text.length > 3 && (/[.!?:]$/.test(text) || after === "" || /^\s*\n/.test(after)) ? text : null;
}

/** One finding: what it is, how serious, and a way to act on it. */
function Callout({ kind, headline, summary, children }: { kind: CalloutKind; headline: boolean; summary: string; children: React.ReactNode }) {
  const c = CALLOUTS[kind];
  const onHelp = useContext(HelpContext);
  const canFix = onHelp && (kind === "critical" || kind === "warning");
  return (
    <div
      role="note"
      data-finding={kind}
      aria-label={c.label}
      className="my-4 flex gap-3.5 rounded-[20px] border border-kv-ink/10 bg-kv-card p-4 text-kv-text"
    >
      <PixelIcon kind={kind} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className={`text-[12.5px] font-medium leading-5 ${c.tone}`}>{c.label}</p>
        <div
          className={`[&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:my-2 [&_p]:leading-[25px] ${
            headline ? "[&>p:first-child>strong:first-child]:mb-0.5 [&>p:first-child>strong:first-child]:block [&>p:first-child>strong:first-child]:text-[16px] [&>p:first-child>strong:first-child]:leading-6" : ""
          }`}
        >
          {children}
        </div>
        {canFix ? (
          <button
            type="button"
            onClick={() => onHelp(`Help me fix this now, step by step, with the exact code or setting to change: ${summary}`.slice(0, 3900))}
            className="group/fix -ml-0.5 mt-2.5 inline-flex h-8 items-center gap-1.5 rounded-full border border-kv-ink/14 px-3 text-[13px] font-medium text-kv-ink transition-colors hover:border-kv-ink/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
          >
            Fix this with me
            <ArrowRight className="size-3.5 transition-transform group-hover/fix:translate-x-0.5 motion-reduce:transition-none" aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  );
}

const FIRST_STEP = /^#{1,4}\s+do this first\s*\n/i;

/** "Do this first": the one step that matters most, set apart from the rest. */
function FirstStep({ text }: { text: string }) {
  const onHelp = useContext(HelpContext);
  const body = text.replace(FIRST_STEP, "").trim();
  if (!body) return null;
  return (
    <section aria-label="Do this first" className="my-6 rounded-[22px] bg-kv-pale2 px-5 pb-5 pt-4">
      <h2 className="font-sans text-[13px] font-medium leading-5 text-kv-mut">Do this first</h2>
      <div className="[&>*:first-child]:mt-0.5 [&>*:last-child]:mb-0 [&>p:first-child]:text-[17px] [&>p:first-child]:leading-[26px] [&>p:first-child]:text-kv-ink">
        <Rendered text={body} />
      </div>
      {onHelp ? (
        <button
          type="button"
          onClick={() => onHelp(`Help me do the first step now, one small step at a time, with the exact code or setting to use: ${plain(body)}`.slice(0, 3900))}
          className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-full bg-[#FFD400] px-4 text-[13.5px] font-semibold text-[#151515] transition-transform active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
        >
          <Sparkles className="size-3.5" aria-hidden /> Do it with me
        </button>
      ) : null}
    </section>
  );
}

/** Markdown as one short line of plain words, for a question about it. */
function plain(text: string): string {
  return text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/[*_`>#]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
}

function CodeBlock({ children }: { children: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const text = extractText(children);
  const language = languageOf(children);
  return (
    <div className="group relative my-4 overflow-hidden rounded-2xl bg-kv-solid">
      <div className="flex items-center gap-2 border-b border-white/10 px-4 py-1.5">
        <span className="font-mono text-[11.5px] text-[#B5B6AA]">{language ?? "code"}</span>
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
      <pre tabIndex={0} className="overflow-x-auto rounded-b-xl p-4 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[#FFD400] text-[13px] leading-6 text-[#E9EBDF]" data-lenis-prevent>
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
  h2: ({ children }) => <h2 className="mb-2 mt-9 text-[20px] font-semibold leading-7 tracking-[-0.015em] text-kv-ink first:mt-1">{children}</h2>,
  h3: ({ children }) => <h3 className="mb-2 mt-6 text-[16px] font-semibold leading-6 text-kv-ink">{children}</h3>,
  h4: ({ children }) => <h4 className="mb-1.5 mt-5 text-[14.5px] font-semibold text-kv-ink">{children}</h4>,
  p: ({ children }) => <p className="my-3 leading-7">{children}</p>,
  ul: ({ node, className, children }) => {
    if (node && typeof className === "string" && className.includes("contains-task-list")) {
      return <TaskList items={taskItems(node)}>{children}</TaskList>;
    }
    return <ul className="my-3 list-disc space-y-1.5 pl-5 marker:text-kv-faint">{children}</ul>;
  },
  ol: ({ children, start }) => (
    <ol start={start} className="ask-steps my-4 space-y-2.5" style={{ counterReset: `ask-step ${(start ?? 1) - 1}` }}>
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
      <code className="rounded-[6px] bg-kv-ink/[0.07] px-[5px] py-[2px] font-mono text-[0.86em] text-kv-ink">
        {children}
      </code>
    ),
  table: ({ children }) => (
    <div className="my-5 overflow-x-auto" data-lenis-prevent>
      <table className="w-full border-collapse text-left text-[14px] [&_tr>*:first-child]:pl-0 [&_tr>*:last-child]:pr-0">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="whitespace-nowrap border-b border-kv-ink/20 px-3 pb-2 text-[12.5px] font-medium text-kv-mut">
      {children}
    </th>
  ),
  td: ({ children }) => <td className="border-b border-kv-ink/8 px-3 py-2.5 align-top leading-6">{children}</td>,
  blockquote: ({ node, children }) => {
    const kind = node?.properties?.dataCallout;
    if (isCalloutKind(kind)) {
      const headline = headlineOf(node);
      return (
        <Callout kind={kind} headline={headline !== null} summary={(node ? hastText(node) : "").replace(/\s+/g, " ").trim().slice(0, 600)}>
          {children}
        </Callout>
      );
    }
    return <blockquote className="my-4 rounded-2xl bg-kv-ink/4 px-4 py-1 text-kv-body">{children}</blockquote>;
  },
  hr: () => <hr className="my-7 border-kv-ink/10" />,
  // Answers never load pictures: an address written by a page or a file Kavo
  // read would be fetched the moment it shows, and could carry data away.
  img: ({ alt }) => (alt ? <span className="text-kv-mut">[{alt}]</span> : null),
};

const remarkPlugins = [remarkGfm, remarkCallouts];

/**
 * Parsing markdown is the expensive part of this page. Memoised on the text of
 * one section, so while an answer grows only its last section is parsed again;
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
 * `streaming` means the end of the text is still being written, so half-typed
 * markdown is tidied first. `checklist` makes task lists tickable.
 */
export function AskMarkdown({
  text,
  streaming = false,
  checklist,
  onVerify,
  onHelp,
  docked = false,
}: {
  text: string;
  streaming?: boolean;
  checklist?: ChecklistBinding;
  onVerify?: (question: string) => void;
  /** Offers "Fix this with me" and "Do it with me". */
  onHelp?: (question: string) => void;
  /** This answer's fix list is open in the plan beside the chat. */
  docked?: boolean;
}) {
  const sections = splitSections(streaming ? settleMarkdown(text) : text);
  return (
    <VerifyContext.Provider value={onVerify ?? null}>
      <HelpContext.Provider value={onHelp ?? null}>
        <DockedContext.Provider value={docked}>
          <ChecklistContext.Provider value={checklist ?? null}>
            <div className="ask-answer break-words text-[15px] text-kv-text">
              {sections.map((section, i) => (FIRST_STEP.test(section) ? <FirstStep key={i} text={section} /> : <Rendered key={i} text={section} />))}
            </div>
          </ChecklistContext.Provider>
        </DockedContext.Provider>
      </HelpContext.Provider>
    </VerifyContext.Provider>
  );
}
