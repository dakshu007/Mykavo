/**
 * The name a screen is reported under for MyKavo's own usage tracking
 * (which screens people use - never what is on them). Null for screens not
 * worth reporting, such as the sign-in screen.
 */
const EXACT: Record<string, string> = {
  "/": "Overview",
  "/ask": "Ask Kavo",
  "/websites": "Websites",
  "/changes": "Changes",
  "/scans": "Scans",
  "/usage": "Command Center",
  "/infrastructure": "Usage",
  "/writer": "AI Writer",
  "/settings": "Settings",
  "/kavo": "Kavo",
  "/admin": "Admin",
  "/tracking": "Tracking",
  "/automations": "Automations",
  "/email-marketing": "Email marketing",
  "/website/new": "Add website",
  "/app-requests": "App requests",
  "/blog": "Blog",
  "/search-console": "Search Console",
  "/users": "Users",
  "/licenses": "Licenses",
  "/delete-account": "Delete account",
};

const PREFIX: [string, string][] = [
  ["/website/", "Website detail"],
  ["/change/", "Change detail"],
  ["/scan/", "Scan detail"],
  ["/tracking/", "Tracked person"],
  ["/writer/post/", "AI post"],
  ["/writer/", "AI Writer website"],
];

export function screenName(pathname: string | null | undefined): string | null {
  if (!pathname) return null;
  const path = pathname.split("?")[0].replace(/\/+$/, "") || "/";
  if (path === "/login") return null;
  if (EXACT[path]) return EXACT[path];
  for (const [prefix, name] of PREFIX) if (path.startsWith(prefix)) return name;
  return null;
}
