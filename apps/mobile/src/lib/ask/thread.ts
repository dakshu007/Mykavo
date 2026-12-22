/**
 * Small pure helpers for the Ask Kavo thread, ported from the web
 * (apps/web/src/lib/ask/ui-thread.ts, ui-sites.ts, ui-models.ts and the
 * follow-ups in ask-message.tsx) so the app and the website word things the
 * same way.
 */

import type { AskMeta, ChatMessage, LocalMessage } from "./types";

/** A one-line title from the first question. */
export function titleOf(messages: readonly ChatMessage[]): string {
  const first = messages.find((m) => m.role === "user")?.text.replace(/\s+/g, " ").trim() ?? "";
  if (!first) return "New conversation";
  return first.length <= 60 ? first : `${first.slice(0, 57).trimEnd()}...`;
}

/** What is kept on the device: text, checks, proposals and thumbs, never in-progress status or errors. */
export function toLocal(messages: readonly ChatMessage[]): LocalMessage[] {
  return messages
    .filter((m) => m.role === "user" || m.text.trim() !== "" || (m.proposals?.length ?? 0) > 0)
    .map((m) =>
      m.role === "user"
        ? { role: "user", text: m.text }
        : {
            role: "assistant",
            text: m.text,
            checks: m.checks,
            ...(m.proposals?.length ? { proposals: m.proposals.map((p) => ({ ...p, live: undefined })) } : {}),
            ...(m.feedback ? { feedback: m.feedback } : {}),
            ...(m.stopped ? { stopped: true } : {}),
          },
    );
}

/** The history sent with a follow-up, used only if the server's 24-hour copy expired. */
export function historyFor(messages: readonly ChatMessage[]): { role: "user" | "assistant"; text: string }[] {
  return toLocal(messages)
    .slice(-80)
    .map((m) => ({ role: m.role, text: m.text.slice(0, 20_000) }));
}

/** Index of the last question, or -1. */
export function lastUserIndex(messages: readonly { role: string }[]): number {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user") return i;
  return -1;
}

/** The thread without its last question and everything after it. */
export function dropLastTurn<T extends { role: string }>(messages: readonly T[]): T[] {
  const i = lastUserIndex(messages);
  return i < 0 ? [...messages] : messages.slice(0, i);
}

/** File names and the like that look like domains but are not. */
const NOT_TLDS = new Set([
  "txt", "xml", "html", "htm", "php", "asp", "aspx", "js", "mjs", "ts", "tsx", "jsx", "css", "json",
  "png", "jpg", "jpeg", "gif", "svg", "webp", "pdf", "md", "csv", "zip", "map", "yml", "yaml", "env",
  "lock", "log", "ico",
]);

const HOST =
  /(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(?::\d{2,5})?(?=[\s/?#),;:!'"\]]|\.(?:\s|$)|$)/gi;

/** Hostnames in a piece of text, lowercased, without "www.", first seen first. */
export function extractDomains(text: string): string[] {
  const found: string[] = [];
  // An exec loop rather than matchAll: the same result on every JS engine
  // the app runs on, with a fresh regex so no lastIndex is shared.
  const pattern = new RegExp(HOST.source, HOST.flags);
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    if (match[0] === "") {
      pattern.lastIndex++;
      continue;
    }
    const start = match.index;
    const before = start > 0 ? text[start - 1] : "";
    if (before === "@" || /[\w.-]/.test(before)) continue;
    const host = match[1].toLowerCase().replace(/^www\./, "");
    const tld = host.slice(host.lastIndexOf(".") + 1);
    if (NOT_TLDS.has(tld)) continue;
    if (host === "e.g" || host.split(".").some((part) => part.length === 0)) continue;
    if (!found.includes(host)) found.push(host);
  }
  return found;
}

/** The site an answer is about: from its question, else the latest one named before it. */
export function siteFor(messages: readonly { role: string; text: string }[], answerIndex: number): string | null {
  for (let i = Math.min(answerIndex, messages.length) - 1; i >= 0; i--) {
    if (messages[i].role !== "user") continue;
    const [site] = extractDomains(messages[i].text);
    if (site) return site;
  }
  return null;
}

/** One-tap next steps under Kavo's latest answer (the web's wording). */
export const FOLLOW_UPS: readonly { label: string; question: string }[] = [
  {
    label: "Check my fix",
    question:
      "I've applied the fixes. Check the page again now and tell me which issues are fixed and which still need work.",
  },
  {
    label: "Explain it for my client",
    question:
      "Rewrite your findings as a short, friendly note I can send to my client: no jargon, what was wrong, why it matters for their business, and what we're doing about it.",
  },
  {
    label: "What should I fix first?",
    question:
      "Give me a prioritised to-do list from this conversation: the single most important fix first, with how long each will take.",
  },
];

/** Starting points on an empty chat. */
export const STARTERS: readonly { label: string; question: string }[] = [
  { label: "Audit my website", question: "Audit " },
  { label: "Why did my traffic drop?", question: "My traffic dropped. Find out why on " },
  { label: "Check my SEO tags", question: "Check the title, description, canonical and robots tags on " },
  { label: "Is my tracking working?", question: "Check that analytics and tag manager are installed correctly on " },
];

/**
 * The question "Ask Kavo about this" sends from a change, in the web's exact
 * wording (apps/web/src/app/dashboard/changes/[id]/page.tsx).
 */
export function changeQuestion(change: {
  id: string;
  title: string;
  websiteUrl: string | null;
  pagePath: string | null;
}): string {
  let host = "your website";
  if (change.websiteUrl) {
    const m = /^https?:\/\/([^/?#]+)/i.exec(change.websiteUrl.trim());
    host = m ? m[1] : change.websiteUrl;
  }
  return `Explain this change MyKavo detected on ${host}${change.pagePath ?? ""}: "${change.title}" (change id ${change.id}). What caused it, does it matter, and how do I fix it?`;
}

/** "Starter", "Pro" or "Agency" for a locked model; null when the free plan has it. */
export function planBadge(minPlan: string | undefined): string | null {
  switch (minPlan) {
    case "starter":
      return "Starter";
    case "pro":
      return "Pro";
    case "agency":
      return "Agency";
    default:
      return null;
  }
}

/** A short speed hint for a model, by family, so a new version keeps it. */
export function modelHint(id: string): string | null {
  const name = id.toLowerCase();
  if (name.includes("haiku")) return "Fastest";
  if (name.includes("sonnet")) return "Balanced";
  if (name.includes("opus")) return "Deepest";
  return null;
}

/** What is left to use, in words: AI credits, or questions on a server that still counts those. */
export function allowanceLabel(meta: Pick<AskMeta, "credits" | "questionsLeft" | "quota">): string {
  const c = meta.credits;
  if (!c) return quotaLabel(meta.questionsLeft, meta.quota);
  if (c.left <= 0) return c.kind === "monthly" ? "No credits left this month" : "No free credits left";
  const n = c.left < 10 ? String(Math.round(c.left * 10) / 10) : String(Math.round(c.left)).replace(/\B(?=(\d{3})+$)/g, ",");
  return `${n} ${n === "1" ? "credit" : "credits"} left`;
}

/** How many questions are left, in words. */
export function quotaLabel(left: number, quota: { kind: "lifetime" | "daily"; questions: number }): string {
  if (left <= 0) return quota.kind === "daily" ? "No questions left today" : "No free questions left";
  const noun = left === 1 ? "question" : "questions";
  return quota.kind === "daily" ? `${left} ${noun} left today` : `${left} free ${noun} left`;
}
