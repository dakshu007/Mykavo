/**
 * Every operator tool in one list, grouped the way they are used. The admin
 * hub, the switcher on each admin screen and the search all read from here,
 * so a tool can never be in one place and missing from another.
 *
 * What a person may open comes from /api/mobile/me. That is a hint for the
 * interface only: every admin endpoint re-checks the allowlist itself.
 */

import type { MeResponse } from "./types";

type AdminFlags = NonNullable<MeResponse["admin"]>;

export type AdminToolId =
  | "command"
  | "infrastructure"
  | "users"
  | "tracking"
  | "app-requests"
  | "email-marketing"
  | "automations"
  | "blog";

export type AdminHref =
  | "/usage"
  | "/infrastructure"
  | "/users"
  | "/tracking"
  | "/app-requests"
  | "/email-marketing"
  | "/automations"
  | "/blog";

export interface AdminTool {
  id: AdminToolId;
  href: AdminHref;
  title: string;
  description: string;
  group: "Live" | "People" | "Growth";
  /** Extra words the search should match. */
  keywords: string;
  flag: keyof AdminFlags;
}

export const ADMIN_TOOLS: readonly AdminTool[] = [
  { id: "command", href: "/usage", title: "Command Center", description: "Money, scans, AI and email, live", group: "Live", keywords: "revenue mrr scanner worker wordpress push pulse ai pause plans paying", flag: "usage" },
  { id: "infrastructure", href: "/infrastructure", title: "Infrastructure", description: "How full the database, storage and services are", group: "Live", keywords: "usage limits supabase netlify r2 storage database bandwidth hosting capacity cost", flag: "usage" },
  { id: "users", href: "/users", title: "Users", description: "Who signed up, and who added a website", group: "People", keywords: "signups accounts customers emails activation", flag: "users" },
  { id: "tracking", href: "/tracking", title: "Tracking", description: "Who uses MyKavo where, and who is stuck", group: "People", keywords: "activity active channels android wordpress shopify chrome funnel onboarding", flag: "tracking" },
  { id: "app-requests", href: "/app-requests", title: "App requests", description: "Approve who gets the Android app", group: "People", keywords: "android apk download waiting approve decline", flag: "appRequests" },
  { id: "email-marketing", href: "/email-marketing", title: "Email marketing", description: "Campaign results, audiences and sending", group: "Growth", keywords: "brevo campaigns newsletter audience opens clicks", flag: "marketing" },
  { id: "automations", href: "/automations", title: "Automations", description: "Automatic emails and flows, on or off", group: "Growth", keywords: "flows sequences switches emails trial reminders", flag: "automations" },
  { id: "blog", href: "/blog", title: "Blog", description: "Publish and unpublish posts", group: "Growth", keywords: "posts articles seo schedule publish", flag: "blog" },
];

export const ADMIN_GROUPS = ["Live", "People", "Growth"] as const;

export function adminToolsFor(admin: MeResponse["admin"]): AdminTool[] {
  if (!admin) return [];
  return ADMIN_TOOLS.filter((tool) => admin[tool.flag] === true);
}

export function isAdmin(admin: MeResponse["admin"]): boolean {
  return adminToolsFor(admin).length > 0;
}

/** Tools whose title, description or keywords contain every typed word. */
export function searchTools<T extends Pick<AdminTool, "title" | "description" | "keywords">>(tools: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...tools];
  return tools.filter((tool) => {
    const text = `${tool.title} ${tool.description} ${tool.keywords}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
