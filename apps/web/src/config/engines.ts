import { AGENT_LIMITS } from "@mykavo/keyword-agent/pure";
import { formatLimit, getPlan, type PlanId } from "@/config/plans";
import { askQuotaFor } from "@/lib/ask/limits";

/**
 * MyKavo's four engines, as the pricing page and Ask Kavo describe them. Every
 * number comes from the limits the product enforces, so the copy can't drift.
 */
export interface Engine {
  id: "monitoring" | "writer" | "site" | "seo";
  name: string;
  does: string;
  href: string;
  link: string;
  /** What a plan includes, in a few words. */
  included: (plan: PlanId) => string;
}

export const ENGINES: readonly Engine[] = [
  {
    id: "monitoring",
    name: "Website Monitoring",
    does: "Watches your important pages and tells you when something changes or breaks, with before and after.",
    href: "/#categories",
    link: "What it watches",
    included: (id) => {
      const l = getPlan(id).limits;
      return `${formatLimit(l.websites)} ${l.websites === 1 ? "website" : "websites"}, checked ${l.scanFrequency === "DAILY" ? "daily" : "weekly"}`;
    },
  },
  {
    id: "seo",
    name: "SEO Engineer",
    does: "Crawls the whole site, ranks every issue by what it costs you, and checks again once you fix it.",
    href: "/site-audit",
    link: "What it checks",
    included: (id) => {
      const l = getPlan(id).limits;
      return `${formatLimit(l.siteAuditsPerDay)} ${l.siteAuditsPerDay === 1 ? "audit" : "audits"} a day, ${formatLimit(l.siteAuditPages)} pages each`;
    },
  },
  {
    id: "site",
    name: "Site Engineer",
    does: "Ask Kavo what is wrong. It reads your site, code and hosting, finds the cause and prepares the fix.",
    href: "/ask-kavo",
    link: "Meet Ask Kavo",
    included: (id) => {
      const q = askQuotaFor(id);
      return q.kind === "lifetime" ? `${q.questions} questions to start` : `${q.questions} questions a day, fixes as pull requests`;
    },
  },
  {
    id: "writer",
    name: "AI Blog Writer",
    does: "Finds the searches worth writing for and drafts the full post, ready for you to edit and publish.",
    href: "/ai-blog-writer",
    link: "See the writer",
    included: (id) => {
      const l = AGENT_LIMITS[id];
      return `${l.posts} ${l.posts === 1 ? "post" : "posts"} and ${l.reports} keyword ${l.reports === 1 ? "report" : "reports"} a month`;
    },
  },
];
