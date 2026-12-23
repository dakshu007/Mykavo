/**
 * Ask Kavo's playbooks: ready-made jobs, grouped by what the person came to
 * do. The first screen shows them as cards and typing "/" in the composer
 * searches the same list. When the person has a recent site, it is filled in.
 */

export type PlaybookGroup = "audit" | "rank" | "traffic" | "fix" | "write" | "client";

export const PLAYBOOK_GROUPS: readonly { id: PlaybookGroup; label: string }[] = [
  { id: "audit", label: "Audit" },
  { id: "rank", label: "Rank higher" },
  { id: "traffic", label: "Traffic" },
  { id: "fix", label: "Fix" },
  { id: "write", label: "Write" },
  { id: "client", label: "Clients" },
];

export interface SlashCommand {
  /** What follows the slash, e.g. "audit" for /audit. */
  id: string;
  group: PlaybookGroup;
  label: string;
  description: string;
  /** The prompt, written so the site goes at the very end. */
  prompt: string;
  /** Needs a conversation to work from: offered under "/" but not on the first screen. */
  needsThread?: boolean;
}

export const SLASH_COMMANDS: readonly SlashCommand[] = [
  {
    id: "audit",
    group: "audit",
    label: "Full audit",
    description: "SEO tags, indexing, redirects, tracking and scripts",
    prompt: "Audit this site and tell me what to fix first, most important first, with the evidence for each issue: ",
  },
  {
    id: "customer-view",
    group: "audit",
    label: "Check what customers see",
    description: "The right price, plan, offer and button link on a page",
    prompt: "Check what customers see on a page. Ask me which price, text or button to check, and what it should be. The site is ",
  },
  {
    id: "add-site",
    group: "audit",
    label: "Add a website",
    description: "Start monitoring it, run the first scan and sum it up",
    prompt: "Add this website to my MyKavo plan, run the first scan and tell me what you see: ",
  },
  {
    id: "robots",
    group: "audit",
    label: "Can Google crawl it?",
    description: "robots.txt, noindex, canonicals and sitemaps",
    prompt: "Can Google crawl and index this site? Check robots.txt, noindex tags, canonicals and the sitemap on ",
  },
  {
    id: "sitemap",
    group: "audit",
    label: "Sitemap check",
    description: "Every page counted, and the ones that should not be there",
    prompt: "Read the live sitemap. How many pages are in it, are any broken, redirected or noindexed, and is anything important missing? Check ",
  },
  {
    id: "roast",
    group: "audit",
    label: "Roast my homepage",
    description: "An honest, funny review, then how to fix it",
    prompt:
      "Roast this homepage. Be funny and honest, never mean, and base every joke on something you actually found on the live page. Then give me the three changes that would help it most, written out and ready to use: ",
  },
  {
    id: "launch",
    group: "audit",
    label: "Launch checklist",
    description: "Is this site ready to go live?",
    prompt:
      "I'm about to launch this site. Check everything that usually breaks at launch (leftover noindex, robots.txt, canonicals pointing to staging, redirects, titles, tracking, HTTPS) and give me a go or no-go verdict with a fix list for ",
  },
  {
    id: "compare",
    group: "audit",
    label: "Compare two pages",
    description: "Yours and a competitor's, side by side",
    prompt:
      "Compare these two pages side by side (titles, meta tags, headings, canonicals, structured data, scripts and page weight) in a table, and tell me what mine is missing: ",
  },
  {
    id: "keywords",
    group: "rank",
    label: "Find my quick wins",
    description: "Pages that already rank and what would move them up",
    prompt:
      "Look at the Google searches my site already shows up for and give me the quickest wins: which page, which search, and exactly what to change to move up. The site is ",
  },
  {
    id: "improve",
    group: "rank",
    label: "Improve one page",
    description: "Compare a page with every search it shows up for",
    prompt:
      "Compare this page with every Google search it shows up for, and write the changes that would move it up: title, description, headings, what to add, and internal links. The page is ",
  },
  {
    id: "clicks",
    group: "rank",
    label: "Earn the click",
    description: "Pages people see on Google but skip",
    prompt: "Find the pages people see on Google but don't click, and write a better title and description for each one on ",
  },
  {
    id: "blog-post",
    group: "rank",
    label: "Write a blog post",
    description: "Kavo picks the search, you approve, it writes the draft",
    prompt: "Find the best search for my next blog post and plan the post for me to approve, for ",
  },
  {
    id: "console",
    group: "traffic",
    label: "Search Console",
    description: "Clicks, searches, positions and pages from Google",
    prompt:
      "Show me my Google Search Console details: clicks, impressions, click rate and average position against the period before, my top searches and pages, what went up and down, and the three things to do next. The site is ",
  },
  {
    id: "traffic",
    group: "traffic",
    label: "Why did traffic drop?",
    description: "Match the drop to what changed",
    prompt:
      "My traffic dropped. Check what could have changed (indexing, robots.txt, canonicals, redirects, tracking) and tell me what to check first on ",
  },
  {
    id: "tracking",
    group: "traffic",
    label: "Tracking check",
    description: "Analytics, tag manager and pixels",
    prompt: "Are analytics, tag manager and ad pixels installed correctly, and firing only once? Check ",
  },
  {
    id: "redirects",
    group: "traffic",
    label: "Redirect check",
    description: "Chains, loops and http to https",
    prompt: "Check the redirects on this site: chains, loops, http to https and www handling. Show each hop for ",
  },
  {
    id: "ai-search",
    group: "traffic",
    label: "Ready for AI search?",
    description: "What ChatGPT and other AI crawlers can read",
    prompt:
      "Is this page easy for AI assistants and AI search crawlers to read and quote? Check robots.txt rules for AI crawlers, structured data, headings and how clearly the page answers a question. Be honest about what cannot be guaranteed. Check ",
  },
  {
    id: "fix",
    group: "fix",
    label: "Write the top fix",
    description: "Exact code or settings for the worst issue",
    prompt: "Find the most important issue on my site and write the exact fix: what to change, where it goes, and how I can confirm it worked. My site is ",
  },
  {
    id: "links",
    group: "fix",
    label: "Find broken links",
    description: "Every link on a page, opened and checked",
    prompt: "Open every link on this page and list the broken ones, with what each should point to instead: ",
  },
  {
    id: "heavy",
    group: "fix",
    label: "Why is it slow?",
    description: "Scripts, images and requests",
    prompt: "Which scripts, images and third-party tags make this page heavy, and what can I remove safely? Check ",
  },
  {
    id: "undo",
    group: "fix",
    label: "What changed and broke?",
    description: "Read recent changes and find the culprit",
    prompt:
      "Something on my site stopped working. Look at the most recent changes MyKavo detected, tell me which one is the likely cause and how to undo it safely. My site is ",
  },
  {
    id: "titles",
    group: "write",
    label: "Better titles",
    description: "Three title and description options",
    prompt:
      "Read this page and write three better title tags (under 60 characters) and three meta descriptions (under 155 characters), in a table with the length of each, and say which one you would pick and why: ",
  },
  {
    id: "schema",
    group: "write",
    label: "Structured data",
    description: "JSON-LD that matches the page",
    prompt:
      "Read this page and write valid JSON-LD structured data for it, using only facts that are visible on the page. Say where to paste it and how to test it: ",
  },
  {
    id: "faq",
    group: "write",
    label: "FAQ for this page",
    description: "Questions buyers really ask",
    prompt:
      "Read this page and write five short FAQ questions and answers a real customer would ask, using only what the page says. Mark anything I need to confirm: ",
  },
  {
    id: "client-email",
    group: "client",
    label: "Client update email",
    description: "What was checked, in plain words",
    prompt:
      "Audit this site, then write a short, friendly email I can send my client: what we checked, what needs attention, why it matters for their business and what happens next. No jargon. The site is ",
  },
  {
    id: "pitch",
    group: "client",
    label: "Win a new client",
    description: "Honest findings to open a conversation",
    prompt:
      "Audit this prospect's website and write a short, polite outreach note with the two or three most valuable things I could fix for them, each with the evidence. No scare tactics. Their site is ",
  },
  {
    id: "client-report",
    group: "client",
    label: "Report from this chat",
    description: "A plain-language summary to send a client",
    prompt:
      "Write a short client report from this conversation: what we checked, what was wrong, why it matters for the business, and what we are fixing next. No jargon.",
    needsThread: true,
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
  // Adding a website is about a new one, never the site already picked.
  if (!command.prompt.endsWith(" ") || command.id === "add-site") return command.prompt;
  return site ? `${command.prompt}${site}` : command.prompt;
}
