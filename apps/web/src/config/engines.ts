import { AGENT_LIMITS } from "@mykavo/keyword-agent/pure";
import { formatLimit, getPlan, type PlanId } from "@/config/plans";
import { canUseFixes, creditsLine } from "@/lib/ask/limits";

/**
 * MyKavo is two products: Website Monitoring and the Site Engineer. Site
 * audits and the AI Blog Writer are features of the Site Engineer, never
 * products of their own. Every number comes from the limits the product
 * enforces, so the copy can't drift.
 */
export interface Engine {
  id: "monitoring" | "site";
  name: string;
  does: string;
  /** What is inside, in short lines. */
  parts: string[];
  href: string;
  link: string;
  /** What a plan includes, in a few words. */
  included: (plan: PlanId) => string;
}

function count(n: number, one: string): string {
  return `${formatLimit(n)} ${one}${n === 1 ? "" : "s"}`;
}

export const ENGINES: readonly Engine[] = [
  {
    id: "monitoring",
    name: "Website Monitoring",
    does: "Watches your important pages and tells you when something changes or breaks, with before and after.",
    parts: [
      "Visual, SEO, content, link and script changes",
      "Uptime and SSL certificate checks",
      "One alert per scan, ranked by severity",
      "On Pro and Agency, a check after every WordPress update",
    ],
    href: "/#categories",
    link: "What it watches",
    included: (id) => {
      const l = getPlan(id).limits;
      return `${count(l.websites, "website")}, checked ${l.scanFrequency === "DAILY" ? "daily" : "weekly"}`;
    },
  },
  {
    id: "site",
    name: "Site Engineer",
    does: "Ask Kavo what is wrong. It reads your site, code and hosting, finds the cause and prepares the fix.",
    parts: [
      "SEO audits of the whole site, ranked by what to fix first",
      "The cause, found in your code, hosting or CMS",
      "Fixes you approve before anything goes live",
      "AI Blog Writer, for the pages your site is missing",
    ],
    href: "/ask-kavo",
    link: "Meet the Site Engineer",
    included: (id) => {
      const l = getPlan(id).limits;
      const w = AGENT_LIMITS[id];
      return `${creditsLine(id)}, ${count(l.siteAuditsPerDay, "site audit")} a day, ${count(w.posts, "blog post")} a month${canUseFixes(id) ? ", fixes as pull requests" : ""}`;
    },
  },
];
