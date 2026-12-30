/**
 * Editable wording for the automated emails (Admin > Automations).
 *
 * Each automated email has four editable parts - subject, heading, intro and
 * button - with these defaults as the single source of its wording. An
 * operator's saved text replaces a default; anything left empty falls back.
 *
 * Text is plain, never HTML: templates escape it, so an edit can change the
 * words but not inject markup. {placeholders} are filled per email.
 */

export interface EmailCopy {
  subject?: string | null;
  heading?: string | null;
  intro?: string | null;
  buttonLabel?: string | null;
}

export const AUTOMATION_KEYS = [
  "welcome",
  "first_website",
  "baseline_ready",
  "first_audit",
  "wordpress_connect",
  "day3_stats",
  "day3_setup",
  "day6_android",
  "day10_offer",
  "ask_kavo",
  "plugin_update",
  "app_update",
  "trial_ending",
  "trial_ended",
  "monitoring_paused",
  "trial_started",
  "inactive_clear_warning",
] as const;
export type AutomationKey = (typeof AUTOMATION_KEYS)[number];

export function isAutomationKey(v: unknown): v is AutomationKey {
  return typeof v === "string" && (AUTOMATION_KEYS as readonly string[]).includes(v);
}

/** Defaults. `buttonLabel: null` means the template picks it (see day3_stats). */
export const DEFAULT_COPY: Record<AutomationKey, { subject: string; heading: string; intro: string; buttonLabel: string | null }> = {
  welcome: {
    subject: "Welcome to MyKavo - start monitoring your website",
    heading: "Welcome, {firstName}",
    intro:
      "Your account is ready. MyKavo watches the websites you care about and tells you when something important changes or breaks - so you hear it from us rather than from a client.",
    buttonLabel: "Add your first website",
  },
  first_website: {
    subject: "Your MyKavo account is ready - add your first website",
    heading: "Add your first website",
    intro:
      "Hi {firstName}, your MyKavo account is set up, but it is not watching anything yet. Adding a website takes about a minute: paste the URL, pick the pages that matter, and MyKavo records a baseline. After that you hear from us only when something important changes, like:",
    buttonLabel: "Add your first website",
  },
  baseline_ready: {
    subject: "Baseline ready for {website} - MyKavo is now watching",
    heading: "{websiteName} has a baseline",
    intro:
      "MyKavo recorded the known-good state of {pages} on {website}. Every scan from now on is compared against it, and you hear from us when something important changes.",
    buttonLabel: "See the baseline",
  },
  first_audit: {
    subject: "Your first audit of {website}: health score {score}",
    heading: "{website} scored {score} out of 100",
    intro:
      "Hi {firstName}, while MyKavo set up monitoring for {website}, it also crawled {pages} and ran {checks} technical SEO checks. These are the issues worth fixing first. From now on MyKavo watches the pages you picked and tells you the day something important changes.",
    buttonLabel: "See the full audit",
  },
  wordpress_connect: {
    subject: "Finish connecting {site} to MyKavo",
    heading: "One click left to connect {site}",
    intro:
      "Hi {firstName}, you pressed Connect in the MyKavo WordPress plugin, but the connection was never approved, so the plugin can't show your site's changes yet. Finishing takes about 10 seconds:",
    buttonLabel: "Open MyKavo in WordPress",
  },
  day3_stats: {
    subject: "Your first days with MyKavo: {scans}, {changes} found",
    heading: "Here is what MyKavo saw",
    intro: "Hi {firstName}, MyKavo has been watching since you set it up.",
    buttonLabel: null,
  },
  day3_setup: {
    subject: "Your first MyKavo baseline takes 2 minutes",
    heading: "Your first baseline takes 2 minutes",
    intro: "Hi {firstName}, your account is ready, but MyKavo has nothing to watch yet. Here is all it takes:",
    buttonLabel: "Add your website",
  },
  day6_android: {
    subject: "Get your MyKavo alerts on your phone",
    heading: "Your alerts, on your phone",
    intro:
      "Hi {firstName}, a broken checkout at 2 AM should not wait until you open your laptop. The MyKavo Android app brings your monitoring with you:",
    buttonLabel: "Request the Android app",
  },
  day10_offer: {
    subject: "{percent}% off MyKavo Pro: ${price} a month for 8 websites",
    heading: "MyKavo Pro for ${price} a month",
    intro:
      "Hi {firstName}, you have been on MyKavo for {days} days. If one website checked once a week is not enough, Pro watches up to 8 websites every day - and for you it is {percent}% off: ${price} a month instead of ${regularPrice}.",
    buttonLabel: "Upgrade to Pro for ${price}",
  },
  ask_kavo: {
    subject: "What changed on {website}? Ask Kavo",
    heading: "Ask your website anything",
    intro:
      "Hi {firstName}, no reports to read. Ask Kavo in plain words. It checks {website} and tells you what it finds.",
    buttonLabel: "Ask what changed",
  },
  plugin_update: {
    subject: "MyKavo for WordPress {version} is out",
    heading: "MyKavo for WordPress {version} is ready",
    intro:
      "Hi {firstName}, a new version of the MyKavo plugin is out. Updating takes a few seconds: open Plugins in WordPress and click \"Update now\" next to MyKavo. Your connection, settings and history stay as they are.",
    buttonLabel: "Update in WordPress",
  },
  // Trial copy (trial_ending, trial_ended, trial_started): "14" is TRIAL_DAYS
  // and "3" is TRIAL_MAX_WEBSITES (packages/shared/src/plan-tier.ts); "8" is
  // paid Pro (apps/web/src/config/plans.ts). Keep them in step.
  trial_ending: {
    subject: "{days} left of your MyKavo Pro trial",
    heading: "Your Pro trial ends {date}",
    intro:
      "Hi {firstName}, your Pro trial ends on {date}. After that your account moves to the Free plan: one website, checked once a week. Your oldest monitored website stays monitored and any others are paused, not deleted. Pro is ${price} a month for daily checks, a check after every WordPress or Shopify update and up to 8 websites (your trial covers 3).",
    buttonLabel: "Keep Pro for ${price} a month",
  },
  trial_ended: {
    subject: "Your MyKavo Pro trial has ended",
    heading: "Your account has moved to the Free plan",
    intro:
      "Hi {firstName}, your 14-day Pro trial has ended. Your websites and baselines are all still here. From now on MyKavo checks your website once a week instead of every day.",
    buttonLabel: "Upgrade to Pro",
  },
  monitoring_paused: {
    subject: "We paused monitoring for {website}",
    heading: "Monitoring is paused for {website}",
    intro:
      "Hi {firstName}, nobody has opened MyKavo for a month, so we paused the checks on {website}. Your baseline is kept. Open MyKavo and monitoring starts again right away.",
    buttonLabel: "Resume monitoring",
  },
  // "7" is INACTIVE_WARNING_LEAD_DAYS (@mykavo/shared storage-retention.ts).
  inactive_clear_warning: {
    subject: "Log in within 7 days to keep your monitoring history",
    heading: "Your MyKavo history is cleared in 7 days",
    intro:
      "Hi {firstName}, nobody has opened MyKavo for {days} days, so monitoring for {website} is paused. On {date} we clear the stored screenshots and older scan history for your account. Your account, websites and settings stay, and when you come back MyKavo takes a fresh baseline by itself. To keep everything as it is, just log in before then.",
    buttonLabel: "Log in to keep my history",
  },
  trial_started: {
    subject: "Your MyKavo account now has a 14-day Pro trial",
    heading: "A 14-day Pro trial, on us",
    intro:
      "Hi {firstName}, you signed up for MyKavo before we had a trial, so we've added a 14-day Pro trial to your account: every Pro feature on up to 3 websites, no card needed.",
    buttonLabel: "Open your dashboard",
  },
  app_update: {
    subject: "MyKavo for Android {version} is ready",
    heading: "A new MyKavo app is ready",
    intro:
      "Hi {firstName}, version {version} of the MyKavo Android app is ready. Download it and install it over the one you have - you stay signed in, and your alerts keep coming.",
    buttonLabel: "Download version {version}",
  },
};

/** The placeholders each email understands, for the editor. */
export const PLACEHOLDERS: Record<AutomationKey, { token: string; meaning: string }[]> = {
  welcome: [{ token: "{firstName}", meaning: "first name (dropped when unknown)" }],
  first_website: [{ token: "{firstName}", meaning: "first name (dropped when unknown)" }],
  baseline_ready: [
    { token: "{website}", meaning: "the website's domain" },
    { token: "{websiteName}", meaning: "the website's name" },
    { token: "{pages}", meaning: 'pages captured, e.g. "5 pages"' },
  ],
  first_audit: [
    { token: "{firstName}", meaning: "first name (dropped when unknown)" },
    { token: "{website}", meaning: "the website's domain" },
    { token: "{score}", meaning: "health score out of 100" },
    { token: "{pages}", meaning: 'pages crawled, e.g. "42 pages"' },
    { token: "{checks}", meaning: "checks run per crawl, e.g. 98" },
  ],
  wordpress_connect: [
    { token: "{firstName}", meaning: "first name (dropped when unknown)" },
    { token: "{site}", meaning: "the WordPress site's domain" },
  ],
  day3_stats: [
    { token: "{firstName}", meaning: "first name (dropped when unknown)" },
    { token: "{scans}", meaning: 'scans so far, e.g. "3 scans"' },
    { token: "{changes}", meaning: 'changes found, e.g. "2 changes"' },
  ],
  day3_setup: [{ token: "{firstName}", meaning: "first name (dropped when unknown)" }],
  day6_android: [{ token: "{firstName}", meaning: "first name (dropped when unknown)" }],
  day10_offer: [
    { token: "{firstName}", meaning: "first name (dropped when unknown)" },
    { token: "{percent}", meaning: "discount, e.g. 15" },
    { token: "{price}", meaning: "discounted monthly price, e.g. 17" },
    { token: "{regularPrice}", meaning: "normal Pro price, e.g. 20" },
    { token: "{code}", meaning: "the discount code" },
    { token: "{days}", meaning: "days since signup when it is sent" },
  ],
  ask_kavo: [
    { token: "{firstName}", meaning: "first name (dropped when unknown)" },
    { token: "{website}", meaning: 'their website, or "your website"' },
    { token: "{changes}", meaning: 'changes waiting for review, e.g. "2 changes"' },
  ],
  plugin_update: [
    { token: "{firstName}", meaning: "first name (dropped when unknown)" },
    { token: "{version}", meaning: "the new version, e.g. 1.2.0" },
  ],
  trial_ending: [
    { token: "{firstName}", meaning: "first name (dropped when unknown)" },
    { token: "{days}", meaning: 'time left, e.g. "3 days"' },
    { token: "{date}", meaning: 'the day the trial ends, e.g. "Friday, October 24"' },
    { token: "{price}", meaning: "Pro's monthly price, e.g. 20" },
  ],
  trial_ended: [{ token: "{firstName}", meaning: "first name (dropped when unknown)" }],
  monitoring_paused: [
    { token: "{firstName}", meaning: "first name (dropped when unknown)" },
    { token: "{website}", meaning: 'the paused website, or e.g. "2 websites"' },
  ],
  app_update: [
    { token: "{firstName}", meaning: "first name (dropped when unknown)" },
    { token: "{version}", meaning: "the new version, e.g. 1.0.2" },
  ],
  inactive_clear_warning: [
    { token: "{firstName}", meaning: "first name (dropped when unknown)" },
    { token: "{website}", meaning: 'the paused website, or e.g. "2 websites"' },
    { token: "{days}", meaning: "days since anyone opened MyKavo, e.g. 53" },
    { token: "{date}", meaning: 'the day the history is cleared, e.g. "Friday, October 24"' },
  ],
  trial_started: [
    { token: "{firstName}", meaning: "first name (dropped when unknown)" },
    { token: "{date}", meaning: 'the day the trial ends, e.g. "Friday, October 24"' },
  ],
};

/**
 * Fill {placeholders}. An unknown first name removes the placeholder along
 * with the comma or space before it ("Hi {firstName}," -> "Hi,"), rather
 * than leaving "Hi ," or inventing a name. Unknown tokens are left as typed,
 * so a typo is visible in the preview instead of silently vanishing.
 */
export function fillPlaceholders(text: string, vars: Record<string, string>): string {
  let out = text;
  if (!vars.firstName) out = out.replace(/(,\s*|\s+)?\{firstName\}/g, "");
  return out.replace(/\{([a-zA-Z]+)\}/g, (m, k: string) => (k in vars ? vars[k] : m));
}

/** Resolve one part: the saved override if it has text, else the default. */
export function pick(override: string | null | undefined, fallback: string): string {
  return override && override.trim() ? override.trim() : fallback;
}

export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}
