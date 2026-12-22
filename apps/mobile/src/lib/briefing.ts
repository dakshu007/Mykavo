/**
 * Home's briefing: what happened on your websites, in a sentence or two, and
 * the few things worth opening first. Plain rules over the overview, no AI
 * and no credits, so it is instant and always says the same thing for the
 * same facts.
 */

import type { ChangeCategory, Severity } from "./theme";
import type { ChangeListItem, OverviewResponse } from "./types";

export interface BriefingPoint {
  key: string;
  title: string;
  detail: string;
  target: { kind: "change" | "website"; id: string };
}

export interface Briefing {
  greeting: string;
  summary: string;
  points: BriefingPoint[];
}

const RANK: Record<Severity, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, INFO: 4 };

/** Why it matters and what to do, by kind of change. */
const ADVICE: Record<ChangeCategory, string> = {
  AVAILABILITY: "Visitors may be hitting an error, so check this one first.",
  SEO: "Search engines read this, so make sure it was on purpose.",
  VISUAL: "Compare before and after to see if the new look is expected.",
  CONTENT: "Check that the wording is what you meant to publish.",
  LINKS: "Broken links send visitors to dead ends.",
  SCRIPT: "A missing or new script can stop tracking or payments.",
  PERFORMANCE: "A heavier or slower page can cost you visitors.",
  CONVERSION: "This can cost you leads until it is back.",
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function firstName(name: string | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/** Most serious first, then newest. */
export function byUrgency(a: ChangeListItem, b: ChangeListItem): number {
  return RANK[a.severity] - RANK[b.severity] || Date.parse(b.detectedAt) - Date.parse(a.detectedAt);
}

export const isImportant = (severity: Severity) => severity === "CRITICAL" || severity === "HIGH";

export function buildBriefing(overview: OverviewResponse, name: string | undefined): Briefing {
  const first = firstName(name);
  const greeting = first ? `Hey, ${first}!` : "Hey there!";
  const { websites, recentChanges, stats } = overview;

  if (websites.length === 0) {
    return {
      greeting,
      summary: "Add your first website and Kavo will find its pages, take a baseline and tell you the moment something changes.",
      points: [],
    };
  }

  const down = websites.filter((w) => w.health === "down");
  const open = stats.openChanges;
  const withOpen = websites.filter((w) => w.openChanges > 0).length;

  const points: BriefingPoint[] = [
    ...down.slice(0, 2).map((w) => ({
      key: `down:${w.id}`,
      title: `${w.name} looks down`,
      detail: "The last health check could not reach it. Open it to see when it started.",
      target: { kind: "website" as const, id: w.id },
    })),
    ...[...recentChanges].sort(byUrgency).map((c) => ({
      key: c.id,
      title: c.title,
      detail: `${c.websiteName}${c.pagePath ? `, ${c.pagePath}` : ""}. ${ADVICE[c.category]}`,
      target: { kind: "change" as const, id: c.id },
    })),
  ].slice(0, 3);

  let summary: string;
  if (open === 0) {
    summary =
      down.length > 0
        ? `${plural(down.length, "website")} ${down.length === 1 ? "looks" : "look"} down. No open changes otherwise.`
        : `All quiet. ${websites.length === 1 ? "Your website looks" : `Your ${websites.length} websites look`} stable and nothing needs you.`;
  } else {
    const where = websites.length === 1 ? "your website" : `${withOpen} of your ${websites.length} websites`;
    summary = `${plural(open, "change")} ${open === 1 ? "is" : "are"} waiting on ${where}.${
      points.length > 1 ? " Start with these." : ""
    }`;
  }
  return { greeting, summary, points };
}
