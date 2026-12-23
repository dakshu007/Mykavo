/**
 * The plan beside the chat: the latest fix list Kavo wrote in this
 * conversation, and what to do next. Also the one step to begin with on the
 * first screen. Pure.
 */

import { isTicked, type AnswerTicks } from "@/lib/ask/ui-checklist";
import { fixItemsIn } from "@/lib/ask/ui-fixboard";
import type { Briefing } from "@/lib/ask/briefing";

export interface PlanItem {
  key: string;
  text: string;
  done: boolean;
}

export interface Plan {
  /** The answer the list is in. */
  answerIndex: number;
  items: PlanItem[];
  done: number;
  next: PlanItem | null;
}

/** The newest answer with a fix list, as a plan, or null when there is none. */
export function planFrom(
  messages: readonly { role: string; text: string; status?: string }[],
  ticks: Record<number, AnswerTicks>,
): Plan | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role !== "assistant" || m.status) continue;
    const seen = new Set<string>();
    const items = fixItemsIn(m.text)
      .filter((f) => !seen.has(f.key) && seen.add(f.key))
      .map((f) => ({ key: f.key, text: f.text, done: isTicked(ticks[i], f.key, f.fromAnswer) }));
    if (items.length === 0) continue;
    return { answerIndex: i, items, done: items.filter((f) => f.done).length, next: items.find((f) => !f.done) ?? null };
  }
  return null;
}

/** Splits "Fix the canonical: point it at /pricing" into its headline and the rest, when it reads that way. */
export function planParts(text: string): { title: string; detail: string | null } {
  const m = /^(.{8,70}?)(?::\s+|\.\s+)(\S.*)$/.exec(text);
  return m ? { title: m[1]!, detail: m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1) } : { title: text, detail: null };
}

export function planHelpPrompt(item: PlanItem): string {
  return `Help me do this one now, step by step, with the exact code or setting to use: ${item.text}`.slice(0, 3900);
}

export function planVerifyPrompt(plan: Plan): string {
  const done = plan.items.filter((i) => i.done).slice(0, 12);
  return `I've done these. Check the live site again now and tell me, one by one, which are really fixed:\n${done.map((i) => `- ${i.text}`).join("\n")}`.slice(0, 3900);
}

export interface StartStep {
  title: string;
  why: string;
  action: string;
  /** What pressing it does. */
  run: { kind: "prompt"; prompt: string } | { kind: "fixes" };
  /** The change it is about, so the person can say it was them instead. */
  change?: { id: string; title: string; host: string };
}

/**
 * The one thing worth doing first, from what is known about the person's
 * websites: a site that is down, then the worst open change, then fixes they
 * already have, then the search closest to winning, then a fresh audit.
 */
export function startStep(briefing: Briefing | null, openFixes: number): StartStep | null {
  if (!briefing || briefing.totalSites === 0) return null;
  const down = briefing.sites.find((s) => s.state === "down");
  if (down) {
    return {
      title: `${down.host} is down`,
      why: "Visitors cannot open it right now, so this comes before everything else.",
      action: "Find out why",
      run: { kind: "prompt", prompt: `MyKavo says ${down.host} is down. Check it now: is it reachable, what is wrong, and how do I get it back?` },
    };
  }
  const worst = briefing.sites.find((s) => s.state === "critical" && s.top) ?? briefing.sites.find((s) => s.state === "attention" && s.top);
  if (worst?.top) {
    return {
      title: worst.top.title,
      why: worst.state === "critical" ? `The most serious open change, on ${worst.host}.` : `The open change most worth a look, on ${worst.host}.`,
      action: "Find the cause",
      run: {
        kind: "prompt",
        prompt: `MyKavo detected "${worst.top.title}" on ${worst.host} (change id: ${worst.top.id}). Is it still a problem right now, what caused it, and how do I fix it or undo it?`,
      },
      change: { id: worst.top.id, title: worst.top.title, host: worst.host },
    };
  }
  if (openFixes > 0) {
    return {
      title: `Finish your ${openFixes === 1 ? "open fix" : `${openFixes} open fixes`}`,
      why: "Kavo already worked out what to do. Pick up where you left off.",
      action: "Open the fix board",
      run: { kind: "fixes" },
    };
  }
  const pick = briefing.keywords?.picks[0];
  if (pick) {
    return {
      title: `Win the search "${pick.query}"`,
      why: `You are at position ${Math.round(pick.position)}. One better page could move it up.`,
      action: "Show me how",
      run: { kind: "prompt", prompt: `My page ${pick.page} is at position ${Math.round(pick.position)} for "${pick.query}". Compare the page with that search and write the exact changes that would move it up.` },
    };
  }
  const site = briefing.sites[0];
  if (!site) return null;
  if (site.state === "waiting") {
    return {
      title: `Find out where ${site.host} stands`,
      why: "MyKavo has not scanned it yet. Kavo can look at the live site right now.",
      action: "Run a full audit",
      run: { kind: "prompt", prompt: `Audit ${site.host} and tell me what to fix or improve first, with the evidence for each point.` },
    };
  }
  return {
    title: "Everything looks healthy",
    why: `A good time to look for the next improvement on ${site.host}.`,
    action: "Run a full audit",
    run: { kind: "prompt", prompt: `Audit ${site.host} and tell me what to fix or improve first, with the evidence for each point.` },
  };
}
