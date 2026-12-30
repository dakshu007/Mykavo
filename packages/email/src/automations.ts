/**
 * The automated emails, as the admin Automations page sees them: what each
 * one is, when it goes out, what an operator may change, and one renderer
 * shared by the preview, the "send me a test" button and the worker - so
 * what the preview shows is exactly what customers get.
 */

import {
  AUTOMATION_KEYS,
  DEFAULT_COPY,
  PLACEHOLDERS,
  isAutomationKey,
  type AutomationKey,
  type EmailCopy,
} from "./copy";
import {
  BASELINE_READY_SUBJECT_PREFIX,
  FIRST_AUDIT_SUBJECT_PREFIX,
  firstAuditEmail,
  type FirstAuditData,
  DAY10_OFFER_SUBJECT,
  DAY3_SETUP_SUBJECT,
  DAY3_STATS_SUBJECT_PREFIX,
  DAY6_ANDROID_SUBJECT,
  FIRST_WEBSITE_NUDGE_SUBJECT,
  appUpdateEmail,
  askKavoEmail,
  type AskKavoData,
  baselineReadyEmail,
  pluginUpdateEmail,
  day10OfferEmail,
  day3SetupEmail,
  day3StatsEmail,
  day6AndroidEmail,
  firstWebsiteNudgeEmail,
  welcomeEmail,
  wordpressConnectEmail,
  type BaselineReadyData,
  type Day10OfferData,
  type Day3SetupData,
  type Day3StatsData,
  type Day6AndroidData,
  type FirstWebsiteNudgeData,
  type AppUpdateData,
  type PluginUpdateData,
  type WelcomeEmailData,
  type WordPressConnectData,
  type TrialEndingData,
  type TrialEndedData,
  type MonitoringPausedData,
  type TrialStartedData,
  type InactiveClearWarningData,
  inactiveClearWarningEmail,
  trialEndingEmail,
  trialEndedEmail,
  trialStartedEmail,
  monitoringPausedEmail,
} from "./templates";
import type { CustomerIoDesign } from "./customerio";
import { askKavoDesign, day10OfferDesign, day3StatsDesign, nameOnlyDesign, welcomeDesign } from "./customerio-designs";

export { AUTOMATION_KEYS, DEFAULT_COPY, PLACEHOLDERS, isAutomationKey, type AutomationKey, type EmailCopy };

export interface AutomationMeta {
  key: AutomationKey;
  name: string;
  group: "Onboarding" | "Lifecycle series" | "Plan & monitoring" | "Product updates";
  /** When it goes out, in words. Lifecycle steps leave out the day: it is editable. */
  trigger: string;
  /** Carries an unsubscribe link (optional mail) or not (transactional). */
  unsubscribable: boolean;
  /** Lifecycle steps have an editable send day. */
  timing: { defaultDay: number } | null;
  /** The Pro offer has an editable code and percent. */
  offer: boolean;
  /**
   * How emails sent before the send log existed are recognised - their
   * default subject. Keeps a customised subject from re-sending to people
   * who already got the original.
   */
  legacySubject: { exact: string } | { prefix: string } | null;
}

export const AUTOMATIONS: Record<AutomationKey, AutomationMeta> = {
  welcome: {
    key: "welcome",
    name: "Welcome",
    group: "Onboarding",
    trigger: "Right after an account is created.",
    unsubscribable: false,
    timing: null,
    offer: false,
    legacySubject: { exact: DEFAULT_COPY.welcome.subject },
  },
  first_website: {
    key: "first_website",
    name: "Add your first website",
    group: "Onboarding",
    trigger: "Once, a day or more after signup, if the account has no website.",
    unsubscribable: false,
    timing: null,
    offer: false,
    legacySubject: { exact: FIRST_WEBSITE_NUDGE_SUBJECT },
  },
  baseline_ready: {
    key: "baseline_ready",
    name: "Baseline ready",
    group: "Onboarding",
    trigger: "Once per website, when its first baseline scan finishes.",
    unsubscribable: false,
    timing: null,
    offer: false,
    legacySubject: { prefix: BASELINE_READY_SUBJECT_PREFIX },
  },
  first_audit: {
    key: "first_audit",
    name: "First site audit",
    group: "Onboarding",
    trigger: "Once per website, when the automatic site audit after its first baseline finishes. Shows the score and the top issues.",
    unsubscribable: false,
    timing: null,
    offer: false,
    legacySubject: { prefix: FIRST_AUDIT_SUBJECT_PREFIX },
  },
  wordpress_connect: {
    key: "wordpress_connect",
    name: "Finish connecting WordPress",
    group: "Onboarding",
    trigger:
      "Once per account, an hour after someone pressed Connect in the WordPress plugin, if the site still is not connected.",
    unsubscribable: false,
    timing: null,
    offer: false,
    legacySubject: null,
  },
  day3_stats: {
    key: "day3_stats",
    name: "Your first days",
    group: "Lifecycle series",
    trigger: "To accounts that have a website: their real scan and change numbers.",
    unsubscribable: true,
    timing: { defaultDay: 3 },
    offer: false,
    legacySubject: { prefix: DAY3_STATS_SUBJECT_PREFIX },
  },
  day3_setup: {
    key: "day3_setup",
    name: "Finish setup",
    group: "Lifecycle series",
    trigger: "Instead of \"Your first days\", to accounts with no website yet.",
    unsubscribable: true,
    timing: null,
    offer: false,
    legacySubject: { exact: DAY3_SETUP_SUBJECT },
  },
  day6_android: {
    key: "day6_android",
    name: "Android app",
    group: "Lifecycle series",
    trigger: "To accounts with a website that have not requested the app.",
    unsubscribable: true,
    timing: { defaultDay: 6 },
    offer: false,
    legacySubject: { exact: DAY6_ANDROID_SUBJECT },
  },
  day10_offer: {
    key: "day10_offer",
    name: "Pro offer",
    group: "Lifecycle series",
    trigger: "To Free accounts with a website.",
    unsubscribable: true,
    timing: { defaultDay: 10 },
    offer: true,
    legacySubject: { exact: DAY10_OFFER_SUBJECT },
  },
  ask_kavo: {
    key: "ask_kavo",
    name: "Ask Kavo",
    group: "Lifecycle series",
    trigger: "When a flow sends it. Invites people to ask Kavo what changed and how to fix it.",
    unsubscribable: true,
    timing: null,
    offer: false,
    legacySubject: null,
  },
  plugin_update: {
    key: "plugin_update",
    name: "WordPress plugin update",
    group: "Product updates",
    trigger:
      "When a new version of the plugin appears on WordPress.org (checked hourly), once per version, to each person whose connected site runs an older one.",
    unsubscribable: true,
    timing: null,
    offer: false,
    legacySubject: null,
  },
  trial_ending: {
    key: "trial_ending",
    name: "Pro trial ending",
    group: "Plan & monitoring",
    trigger: "Once per trial, 3 days before a Pro trial ends, unless the workspace already pays.",
    unsubscribable: false,
    timing: null,
    offer: false,
    legacySubject: null,
  },
  trial_ended: {
    key: "trial_ended",
    name: "Pro trial ended",
    group: "Plan & monitoring",
    trigger: "Once per trial, when it ends without a paid plan. Names any websites paused for being over the Free limit.",
    unsubscribable: false,
    timing: null,
    offer: false,
    legacySubject: null,
  },
  monitoring_paused: {
    key: "monitoring_paused",
    name: "Monitoring paused",
    group: "Plan & monitoring",
    trigger:
      "When a Free workspace has not been opened for 30 days and its websites are paused. Opening MyKavo resumes them.",
    unsubscribable: false,
    timing: null,
    offer: false,
    legacySubject: null,
  },
  trial_started: {
    key: "trial_started",
    name: "Pro trial added",
    group: "Plan & monitoring",
    trigger:
      "Once, when MyKavo adds a 14-day Pro trial to an account that signed up before trials existed. Not sent for signup or self-started trials.",
    unsubscribable: false,
    timing: null,
    offer: false,
    legacySubject: null,
  },
  inactive_clear_warning: {
    key: "inactive_clear_warning",
    name: "History cleared soon",
    group: "Plan & monitoring",
    trigger:
      "Once per stretch of inactivity, when a Free workspace has not been opened for 53 days and still stores screenshots: they are cleared 7 days later. Skipped for anyone who unsubscribed.",
    unsubscribable: true,
    timing: null,
    offer: false,
    legacySubject: null,
  },
  app_update: {
    key: "app_update",
    name: "Android app update",
    group: "Product updates",
    trigger: "When you press Send in Update emails, once per version, to people on an older version of the app.",
    unsubscribable: true,
    timing: null,
    offer: false,
    legacySubject: null,
  },
};

/**
 * Built-in emails a flow may send. Product update emails are not among them:
 * they need a release and the person's outdated installs, which only the
 * update sender has. Nor is "finish connecting WordPress", which needs the
 * site somebody tried to connect.
 */
export const FLOW_EMAIL_KEYS: AutomationKey[] = AUTOMATION_KEYS.filter(
  (k) => AUTOMATIONS[k].group !== "Product updates" && AUTOMATIONS[k].group !== "Plan & monitoring" && k !== "wordpress_connect",
);

/** Keys whose emails count against the REMINDER budget and carry unsubscribe. */
export const LIFECYCLE_KEYS: AutomationKey[] = ["day3_stats", "day3_setup", "day6_android", "day10_offer", "ask_kavo"];

/**
 * Emails whose unsubscribe link is honoured. Welcome and "add your first
 * website" are sent without one through Resend, but their Customer.io designs
 * carry it, so a click there has to count too.
 */
export function honoursUnsubscribe(key: AutomationKey): boolean {
  return AUTOMATIONS[key].unsubscribable || key === "welcome" || key === "first_website";
}

export interface AutomationSettings {
  enabled: boolean;
  copy: EmailCopy;
  /** Lifecycle steps only; day3_setup follows day3_stats. */
  sendOnDay: number | null;
  offerCode: string | null;
  offerPercent: number | null;
}

export const DEFAULT_OFFER = { code: "PRO17", percent: 15 } as const;

export function defaultSettings(): Record<AutomationKey, AutomationSettings> {
  return Object.fromEntries(
    AUTOMATION_KEYS.map((k) => [k, { enabled: true, copy: {}, sendOnDay: null, offerCode: null, offerPercent: null }]),
  ) as Record<AutomationKey, AutomationSettings>;
}

/** The send day for a lifecycle step, saved or default. */
export function sendDay(key: "day3_stats" | "day6_android" | "day10_offer", s: AutomationSettings | undefined): number {
  return s?.sendOnDay ?? AUTOMATIONS[key].timing!.defaultDay;
}

/** Discounted Pro price for a percent, to the cent: what the card is charged. */
export function offerPrice(regularPrice: number, percent: number): number {
  return Math.round(regularPrice * (100 - percent)) / 100;
}

const LIMITS = { subject: 150, heading: 120, intro: 1200, buttonLabel: 40 };

export type SettingsInput = {
  enabled?: unknown;
  subject?: unknown;
  heading?: unknown;
  intro?: unknown;
  buttonLabel?: unknown;
  sendOnDay?: unknown;
  offerCode?: unknown;
  offerPercent?: unknown;
};

/**
 * Validate an edit for one automation against everyone's current settings
 * (the send days must stay in order: day 3 < day 6 < day 10).
 */
export function validateSettings(
  key: AutomationKey,
  input: SettingsInput,
  current: Record<AutomationKey, AutomationSettings>,
): { ok: true; settings: AutomationSettings } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const meta = AUTOMATIONS[key];
  const text = (field: keyof typeof LIMITS): string | null => {
    const v = input[field];
    if (v === undefined || v === null) return null;
    if (typeof v !== "string") {
      errors[field] = "Must be text.";
      return null;
    }
    const t = v.replace(/\r\n/g, "\n").trim();
    if (t.length > LIMITS[field]) errors[field] = `Keep it under ${LIMITS[field]} characters.`;
    if (field !== "intro" && t.includes("\n")) errors[field] = "One line only.";
    return t || null;
  };
  const copy: EmailCopy = { subject: text("subject"), heading: text("heading"), intro: text("intro"), buttonLabel: text("buttonLabel") };

  let sendOnDay: number | null = null;
  if (meta.timing && input.sendOnDay !== undefined && input.sendOnDay !== null && input.sendOnDay !== "") {
    const n = Number(input.sendOnDay);
    if (!Number.isInteger(n) || n < 1 || n > 30) errors.sendOnDay = "A whole number of days, 1 to 30.";
    else sendOnDay = n === meta.timing.defaultDay ? null : n;
    if (!errors.sendOnDay) {
      const days = {
        day3_stats: sendDay("day3_stats", current.day3_stats),
        day6_android: sendDay("day6_android", current.day6_android),
        day10_offer: sendDay("day10_offer", current.day10_offer),
        [key]: n,
      } as Record<"day3_stats" | "day6_android" | "day10_offer", number>;
      if (!(days.day3_stats < days.day6_android && days.day6_android < days.day10_offer)) {
        errors.sendOnDay = `Keep the order: day 3 email (${days.day3_stats}) before Android (${days.day6_android}) before the offer (${days.day10_offer}).`;
      }
    }
  }

  let offerCode: string | null = null;
  let offerPercent: number | null = null;
  if (meta.offer) {
    if (typeof input.offerCode === "string" && input.offerCode.trim()) {
      const c = input.offerCode.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{3,32}$/.test(c)) errors.offerCode = "3 to 32 letters, digits, - or _.";
      else offerCode = c === DEFAULT_OFFER.code ? null : c;
    }
    if (input.offerPercent !== undefined && input.offerPercent !== null && input.offerPercent !== "") {
      const n = Number(input.offerPercent);
      if (!Number.isInteger(n) || n < 5 || n > 50) errors.offerPercent = "A whole percent, 5 to 50.";
      else offerPercent = n === DEFAULT_OFFER.percent ? null : n;
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    settings: {
      enabled: input.enabled === undefined ? current[key].enabled : input.enabled === true,
      copy,
      sendOnDay,
      offerCode,
      offerPercent,
    },
  };
}

export type AutomationData =
  | { key: "welcome"; data: WelcomeEmailData }
  | { key: "first_website"; data: FirstWebsiteNudgeData }
  | { key: "baseline_ready"; data: BaselineReadyData }
  | { key: "first_audit"; data: FirstAuditData }
  | { key: "wordpress_connect"; data: WordPressConnectData }
  | { key: "day3_stats"; data: Day3StatsData }
  | { key: "day3_setup"; data: Day3SetupData }
  | { key: "day6_android"; data: Day6AndroidData }
  | { key: "day10_offer"; data: Omit<Day10OfferData, "code" | "percent" | "price" | "days"> }
  | { key: "ask_kavo"; data: AskKavoData }
  | { key: "plugin_update"; data: PluginUpdateData }
  | { key: "app_update"; data: AppUpdateData }
  | { key: "trial_ending"; data: TrialEndingData }
  | { key: "trial_ended"; data: TrialEndedData }
  | { key: "monitoring_paused"; data: MonitoringPausedData }
  | { key: "trial_started"; data: TrialStartedData }
  | { key: "inactive_clear_warning"; data: InactiveClearWarningData };

/**
 * Render an automation with its saved settings. The offer's code, percent,
 * price and send day come from settings, never from the caller, so the
 * preview and the real email cannot disagree about the deal.
 */
export function renderAutomation(
  input: AutomationData,
  settings: Record<AutomationKey, AutomationSettings>,
): { subject: string; html: string; text: string; customerio?: CustomerIoDesign } {
  const mail = renderPlain(input, settings);
  const customerio = renderDesign(input, settings);
  return customerio ? { ...mail, customerio } : mail;
}

/** Paid Pro's website limit (apps/web/src/config/plans.ts), as in the offer's own wording. */
const PRO_WEBSITES = 8;

function fullOffer(
  data: Extract<AutomationData, { key: "day10_offer" }>["data"],
  s: AutomationSettings | undefined,
): Day10OfferData {
  const percent = s?.offerPercent ?? DEFAULT_OFFER.percent;
  return {
    ...data,
    code: s?.offerCode ?? DEFAULT_OFFER.code,
    percent,
    price: offerPrice(data.regularPrice, percent),
    days: sendDay("day10_offer", s),
  };
}

/** The designed Customer.io version, for the emails that have one. */
function renderDesign(
  input: AutomationData,
  settings: Record<AutomationKey, AutomationSettings>,
): CustomerIoDesign | undefined {
  const copy = settings[input.key]?.copy ?? {};
  switch (input.key) {
    case "welcome":
      return welcomeDesign(input.data, copy);
    case "first_website":
    case "day3_setup":
    case "day6_android":
      return nameOnlyDesign(input.key, input.data.name, copy);
    case "day3_stats":
      return day3StatsDesign(input.data, copy);
    case "ask_kavo":
      return askKavoDesign(input.data, copy);
    case "day10_offer":
      return day10OfferDesign(fullOffer(input.data, settings.day10_offer), copy, PRO_WEBSITES);
    default:
      return undefined;
  }
}

/** The plain version: Resend, Brevo, and the backup when Customer.io refuses. */
function renderPlain(
  input: AutomationData,
  settings: Record<AutomationKey, AutomationSettings>,
): { subject: string; html: string; text: string } {
  const copy = settings[input.key]?.copy ?? {};
  switch (input.key) {
    case "welcome":
      return welcomeEmail(input.data, copy);
    case "first_website":
      return firstWebsiteNudgeEmail(input.data, copy);
    case "baseline_ready":
      return baselineReadyEmail(input.data, copy);
    case "first_audit":
      return firstAuditEmail(input.data, copy);
    case "wordpress_connect":
      return wordpressConnectEmail(input.data, copy);
    case "day3_stats":
      return day3StatsEmail(input.data, copy);
    case "day3_setup":
      return day3SetupEmail(input.data, copy);
    case "day6_android":
      return day6AndroidEmail(input.data, copy);
    case "ask_kavo":
      return askKavoEmail(input.data, copy);
    case "plugin_update":
      return pluginUpdateEmail(input.data, copy);
    case "app_update":
      return appUpdateEmail(input.data, copy);
    case "trial_ending":
      return trialEndingEmail(input.data, copy);
    case "trial_ended":
      return trialEndedEmail(input.data, copy);
    case "monitoring_paused":
      return monitoringPausedEmail(input.data, copy);
    case "trial_started":
      return trialStartedEmail(input.data, copy);
    case "inactive_clear_warning":
      return inactiveClearWarningEmail(input.data, copy);
    case "day10_offer":
      return day10OfferEmail(fullOffer(input.data, settings.day10_offer), copy);
  }
}

/** Believable sample data for the preview and test sends. */
export function sampleAutomationData(key: AutomationKey, appBase: string, name: string): AutomationData {
  const unsubscribeUrl = `${appBase}/unsubscribe?n=preview`;
  switch (key) {
    case "welcome":
      return {
        key,
        data: {
          name,
          addWebsiteUrl: `${appBase}/dashboard/websites/new`,
          alertsUrl: `${appBase}/dashboard/notifications`,
          docsUrl: `${appBase}/docs`,
          // New accounts start on the Free plan (no new trials since 13 Nov 2026), so no trial block.
          trial: null,
        },
      };
    case "first_website":
      return { key, data: { name, addWebsiteUrl: `${appBase}/dashboard/websites/new`, docsUrl: `${appBase}/docs` } };
    case "baseline_ready":
      return {
        key,
        data: {
          websiteName: "Northstar",
          websiteHost: "northstar.example",
          pagesScanned: 5,
          websiteUrl: `${appBase}/dashboard`,
          nextScan: "Monday, October 5",
          frequency: "Weekly",
          alertRecipients: ["you@example.com"],
          alertsUrl: `${appBase}/dashboard/notifications`,
        },
      };
    case "first_audit":
      return {
        key,
        data: {
          name,
          websiteHost: "northstar.example",
          pagesCrawled: 42,
          checkCount: 98,
          healthScore: 81,
          errorCount: 4,
          warningCount: 11,
          noticeCount: 6,
          issues: [
            {
              title: "Pages missing a meta description",
              severity: "WARNING",
              explain: "Google writes its own snippet, often from the wrong part of the page.",
              fix: "Add a unique description of 120 to 160 characters to each page.",
              count: 7,
              exampleUrl: "https://northstar.example/about",
            },
          ],
          auditUrl: `${appBase}/dashboard`,
        },
      };
    case "wordpress_connect":
      return {
        key,
        data: {
          name,
          siteHost: "northstar.example",
          websiteName: "Northstar",
          pluginUrl: "https://northstar.example/wp-admin/admin.php?page=mykavo",
        },
      };
    case "day3_stats":
      return {
        key,
        data: { name, websitesCount: 1, pagesMonitored: 5, scansCompleted: 3, changesFound: 2, openChanges: 2, urgentChanges: 1, dashboardUrl: `${appBase}/dashboard`, changesUrl: `${appBase}/dashboard/changes`, unsubscribeUrl },
      };
    case "day3_setup":
      return { key, data: { name, addWebsiteUrl: `${appBase}/dashboard/websites/new`, tutorialsUrl: `${appBase}/video-tutorials`, unsubscribeUrl } };
    case "day6_android":
      return { key, data: { name, androidUrl: `${appBase}/android-app`, alertEmail: "you@example.com", notificationsUrl: `${appBase}/dashboard/notifications`, unsubscribeUrl } };
    case "day10_offer":
      return { key, data: { name, regularPrice: 20, upgradeUrl: `${appBase}/dashboard/billing`, unsubscribeUrl } };
    case "ask_kavo":
      return { key, data: { name, website: "northstar.example", openChanges: 2, askUrl: "https://ask.mykavo.app", unsubscribeUrl } };
    case "plugin_update":
      return {
        key,
        data: {
          name,
          version: "1.2.0",
          notes: [
            "Redesigned MyKavo screen with one clear status panel.",
            "See which AI crawlers (ChatGPT, Claude, Perplexity) read your site.",
          ],
          sites: [{ label: "northstar.example", currentVersion: "1.0.0", pluginsUrl: "https://northstar.example/wp-admin/plugins.php" }],
          unsubscribeUrl,
        },
      };
    case "app_update":
      return {
        key,
        data: {
          name,
          version: "1.0.2",
          currentVersion: "1.0.1",
          notes: ["Faster start-up and smoother tabs."],
          downloadUrl: `${appBase}/dashboard/app`,
          unsubscribeUrl,
        },
      };
    case "trial_ending":
      return {
        key,
        data: {
          name,
          daysLeft: 3,
          endsOn: "Friday, October 24",
          price: 20,
          scans: 11,
          changes: 2,
          websites: 1,
          upgradeUrl: `${appBase}/dashboard/billing`,
          worst: { severity: "CRITICAL", title: "Page changed from index to noindex", page: "northstar.com/pricing" },
          free: { websites: 1, pages: 5, frequency: "once a week" },
        },
      };
    case "trial_ended":
      return { key, data: { name, pausedWebsites: ["Client shop"], trialWebsites: 3, upgradeUrl: `${appBase}/dashboard/billing` } };
    case "monitoring_paused":
      return { key, data: { name, websites: ["Northstar"], resumeUrl: `${appBase}/dashboard` } };
    case "trial_started":
      return { key, data: { name, endsOn: "Friday, October 24", maxWebsites: 3, dashboardUrl: `${appBase}/dashboard` } };
    case "inactive_clear_warning":
      return {
        key,
        data: {
          name,
          websites: ["Northstar"],
          daysInactive: 53,
          clearsOn: "Friday, October 24",
          loginUrl: `${appBase}/dashboard`,
          unsubscribeUrl,
        },
      };
  }
}

/** Whether a stored subject is a pre-send-log email of this automation. */
export function matchesLegacySubject(key: AutomationKey, subject: string): boolean {
  const l = AUTOMATIONS[key].legacySubject;
  if (!l) return false;
  return "exact" in l ? subject === l.exact : subject.startsWith(l.prefix);
}

/** One saved row of the email_automation table. */
export interface AutomationRow {
  key: string;
  enabled: boolean;
  subject: string | null;
  heading: string | null;
  intro: string | null;
  buttonLabel: string | null;
  sendOnDay: number | null;
  offerCode: string | null;
  offerPercent: number | null;
}

/**
 * Settings for every automation from the saved rows. A key with no row, or
 * a row for a key that no longer exists, falls back to / is ignored for the
 * defaults, so an empty table means "everything as shipped".
 */
export function settingsFromRows(rows: AutomationRow[]): Record<AutomationKey, AutomationSettings> {
  const out = defaultSettings();
  for (const r of rows) {
    if (!isAutomationKey(r.key)) continue;
    out[r.key] = {
      enabled: r.enabled,
      copy: { subject: r.subject, heading: r.heading, intro: r.intro, buttonLabel: r.buttonLabel },
      sendOnDay: AUTOMATIONS[r.key].timing ? r.sendOnDay : null,
      offerCode: AUTOMATIONS[r.key].offer ? r.offerCode : null,
      offerPercent: AUTOMATIONS[r.key].offer ? r.offerPercent : null,
    };
  }
  return out;
}

/** The lifecycle send days, for decideLifecycleStep in @mykavo/shared. */
export function lifecycleSendDays(s: Record<AutomationKey, AutomationSettings>): { day3: number; day6: number; day10: number } {
  return { day3: sendDay("day3_stats", s.day3_stats), day6: sendDay("day6_android", s.day6_android), day10: sendDay("day10_offer", s.day10_offer) };
}
