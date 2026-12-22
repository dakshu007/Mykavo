/**
 * What an answer found, read from its own text: how many callouts of each
 * kind, and whether it carries code or a fix list. Nothing is scored or
 * invented here; it only counts what Kavo wrote. Pure.
 */

import { CALLOUT_KINDS, type CalloutKind } from "@/lib/ask/ui-callouts";
import { extractDomains } from "@/lib/ask/ui-sites";

export interface Findings {
  counts: Record<CalloutKind, number>;
  total: number;
  hasCode: boolean;
  hasFixList: boolean;
}

/** The text without fenced code, where markdown markers mean nothing. */
export function withoutCode(text: string): string {
  return text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|$(?![\s\S]))/gm, "");
}

export function readFindings(text: string): Findings {
  const prose = withoutCode(text);
  const counts = Object.fromEntries(CALLOUT_KINDS.map((k) => [k, 0])) as Record<CalloutKind, number>;
  for (const m of prose.matchAll(/^\s{0,3}>\s*\[!(critical|warning|tip|ok)\]/gim)) counts[m[1].toLowerCase() as CalloutKind] += 1;
  return {
    counts,
    total: CALLOUT_KINDS.reduce((n, k) => n + counts[k], 0),
    hasCode: prose.length !== text.length,
    hasFixList: /^\s*[-*+]\s+\[[ xX]\]\s+\S/m.test(prose),
  };
}

export interface FollowUp {
  label: string;
  question: string;
}

/** The next questions that make sense after this answer, at most four, most useful first. */
export function followUpsFor(answer: { text: string; checks: readonly string[]; proposals?: readonly { kind: string }[] }): FollowUp[] {
  const f = readFindings(answer.text);
  const checked = answer.checks.length > 0;
  const out: FollowUp[] = [];
  const added = answer.checks.map((c) => /^Adding (\S+\.\S+) to MyKavo$/.exec(c)?.[1]).find(Boolean);
  const audited = answer.checks.some((c) => c === "Reading the site audit");
  if (added && !audited) {
    out.push({
      label: "Run a site audit",
      question: `Run a full site audit on ${added}, tell me what to fix first, and then let's fix the issues one by one.`,
    });
  }
  if (audited && f.total + (f.hasFixList ? 1 : 0) > 0 && !answer.proposals?.length) {
    out.push({
      label: "Fix the top issue",
      question: "Fix the most important issue from the audit now. When it is ready, tell me what comes next so we can go one by one.",
    });
  }
  if (answer.proposals?.some((p) => p.kind === "pull_request" || p.kind === "gitlab_merge_request")) {
    out.push({
      label: "Check the preview",
      question: "Find the deploy preview for the change you proposed, audit it, and tell me whether it is safe to merge.",
    });
  }
  if (f.hasFixList || f.counts.critical + f.counts.warning > 0) {
    out.push({
      label: "Check my fixes",
      question: "I've applied the fixes. Check the page again now and tell me which issues are fixed and which still need work.",
    });
    if (!f.hasCode) {
      out.push({
        label: "Write the exact fix",
        question: "Write the exact fix for the most important issue: the code or setting to change, where it goes, and how I can confirm it worked.",
      });
    }
  }
  if (f.hasCode) {
    out.push({
      label: "Where do I paste this?",
      question: "Walk me through exactly where to put that code, step by step, for the platform this site runs on. If you are not sure which platform it is, check first.",
    });
  }
  if (checked) {
    out.push({
      label: "Explain it for my client",
      question:
        "Rewrite your findings as a short, friendly note I can send to my client: no jargon, what was wrong, why it matters for their business, and what we're doing about it.",
    });
    if (!f.hasFixList) {
      out.push({
        label: "Make it a fix list",
        question: "Turn this into a fix list I can tick off, most important first, with roughly how long each will take.",
      });
    }
  } else {
    out.push({ label: "Explain it simply", question: "Explain that again in plain words, as if I had never built a website, with one everyday example." });
    if (extractDomains(answer.text).length === 0) {
      out.push({ label: "Check it on my site", question: "Check whether this applies to my website, and show me the evidence." });
    }
  }
  return out.slice(0, 4);
}

/** The same answer again, another way. Offered under the latest answer. */
export const REWRITES: readonly FollowUp[] = [
  { label: "Shorter", question: "Say that again in at most five short lines. Keep only what I need to act on." },
  { label: "In simpler words", question: "Explain that again in plain words, as if I had never built a website. Keep the exact steps." },
  { label: "More technical", question: "Give me the technical version: the evidence, the exact code, headers or settings, and how to verify each point." },
  { label: "As steps", question: "Turn that into numbered steps, one small action each, in the order I should do them." },
  { label: "As an email to my client", question: "Write that as a short, friendly email to my client: what was wrong, why it matters for their business, and what happens next. No jargon. Give me a subject line too." },
];

/** An answer as plain sentences, for reading aloud: no markup, code or bare links. */
export function toSpeech(text: string): string {
  return withoutCode(text)
    .replace(/^\s{0,3}>\s*\[!(critical|warning|tip|ok)\]\s*$/gim, (_, k: string) => (k.toLowerCase() === "ok" ? "Looks good:" : `${k[0].toUpperCase()}${k.slice(1).toLowerCase()}:`))
    .replace(/^\|?[\s:|-]+\|[\s:|-]*$/gm, "")
    .replace(/^\s{0,3}(?:>|#{1,6}|[-*+]\s+\[[ xX]\]|[-*+]|\d+\.)\s*/gm, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/(?:www\.)?([^\s/)]+)\S*/g, "$1")
    .replace(/\|/g, ", ")
    .replace(/[*_`~]+/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/** Sentences in pieces short enough for every browser's speech engine (long ones cut out in Chrome). */
export function speechChunks(text: string, max = 180): string[] {
  const chunks: string[] = [];
  for (const line of toSpeech(text).split("\n")) {
    let rest = line.trim();
    while (rest.length > max) {
      const window = rest.slice(0, max);
      const stop = Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! "));
      const at = stop > 40 ? stop + 1 : window.lastIndexOf(" ") > 40 ? window.lastIndexOf(" ") : max;
      chunks.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) chunks.push(rest);
  }
  return chunks;
}
