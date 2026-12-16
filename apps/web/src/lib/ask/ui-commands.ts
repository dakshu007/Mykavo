/**
 * Ask Kavo prompt library: typing "/" at the start of the composer opens
 * these quick commands. Each one inserts a ready-made prompt; when the
 * person has a recent site, it is filled in for them.
 */

export interface SlashCommand {
  /** What follows the slash, e.g. "audit" for /audit. */
  id: string;
  label: string;
  description: string;
  /** The prompt, written so the site goes at the very end. */
  prompt: string;
}

export const SLASH_COMMANDS: readonly SlashCommand[] = [
  {
    id: "audit",
    label: "Full audit",
    description: "SEO tags, indexing, redirects, tracking and scripts",
    prompt: "Audit this site and tell me what to fix first, most important first, with the evidence for each issue: ",
  },
  {
    id: "traffic",
    label: "Traffic drop",
    description: "Find what changed and what to check",
    prompt:
      "My traffic dropped. Check what could have changed (indexing, robots.txt, canonicals, redirects, tracking) and tell me what to check first on ",
  },
  {
    id: "robots",
    label: "Can Google crawl it?",
    description: "robots.txt, noindex, canonicals and sitemaps",
    prompt: "Can Google crawl and index this site? Check robots.txt, noindex tags, canonicals and the sitemap on ",
  },
  {
    id: "redirects",
    label: "Redirect check",
    description: "Chains, loops and http to https",
    prompt: "Check the redirects on this site: chains, loops, http to https and www handling. Show each hop for ",
  },
  {
    id: "tracking",
    label: "Tracking check",
    description: "Analytics, tag manager and pixels",
    prompt: "Are analytics, tag manager and ad pixels installed correctly, and firing only once? Check ",
  },
  {
    id: "fix",
    label: "Write the fix",
    description: "Exact code or settings for the top issue",
    prompt:
      "Take the most important issue you found and write the exact fix: the code or setting to change, where it goes, and how I can confirm it worked.",
  },
  {
    id: "client-report",
    label: "Client report",
    description: "A plain-language summary to send a client",
    prompt:
      "Write a short client report from this conversation: what we checked, what was wrong, why it matters for the business, and what we are fixing next. No jargon.",
  },
  {
    id: "compare",
    label: "Compare two pages",
    description: "Titles, tags, speed signals and scripts side by side",
    prompt: "Compare these two pages side by side (titles, meta tags, canonicals, scripts and page weight) and tell me what differs: ",
  },
];

/**
 * The commands matching what is typed, or null when the menu should be
 * closed: only while the composer holds a single "/word" with no spaces.
 */
export function matchSlashCommands(input: string, commands: readonly SlashCommand[] = SLASH_COMMANDS): SlashCommand[] | null {
  const m = /^\/([a-z-]*)$/i.exec(input);
  if (!m) return null;
  const q = m[1].toLowerCase();
  if (!q) return [...commands];
  const starts = commands.filter((c) => c.id.startsWith(q));
  const contains = commands.filter(
    (c) => !c.id.startsWith(q) && (c.id.includes(q) || c.label.toLowerCase().includes(q)),
  );
  return [...starts, ...contains];
}

/** The text a command puts in the composer. Prompts ending in a space take the site. */
export function applySlashCommand(command: SlashCommand, site?: string | null): string {
  if (!command.prompt.endsWith(" ")) return command.prompt;
  return site ? `${command.prompt}${site}` : command.prompt;
}
