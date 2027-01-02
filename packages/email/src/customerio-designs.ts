/**
 * What each designed Customer.io message is filled with. The designs hold the
 * standing text; this file supplies the reader's own facts, plus any wording
 * an operator saved in Admin > Automations, which wins over the design's.
 */

import { fillPlaceholders, firstNameOf, pick, type EmailCopy } from "./copy";
import type { CustomerIoDesign, CustomerIoMessageKey, CustomerIoValue } from "./customerio";
import type {
  AskKavoData,
  Day10OfferData,
  Day3StatsData,
  FlowCustomEmailData,
  WelcomeEmailData,
} from "./templates";

/** Subjects of the designed emails. The older ones in copy.ts belong to the plain backup versions. */
export const DESIGN_SUBJECTS = {
  welcome: "Welcome to MyKavo. Meet Kavo, your website watcher",
  first_website: "Your MyKavo account is ready. Add your first website",
  ask_kavo: "What changed on {website}? Ask Kavo",
  day3_stats: "Here is what Kavo saw so far",
  day3_setup: "Two minutes and Kavo starts watching",
  day6_android: "Get your MyKavo alerts on your phone",
  day10_offer: "{percent}% off MyKavo Pro",
} as const;

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function design(
  message: Exclude<CustomerIoMessageKey, "custom">,
  name: string,
  copy: EmailCopy,
  vars: Record<string, string>,
  data: Record<string, CustomerIoValue> = {},
): CustomerIoDesign {
  const all = { firstName: firstNameOf(name), ...vars };
  const saved = (text: string | null | undefined) => (text?.trim() ? fillPlaceholders(text.trim(), all) : undefined);
  return {
    message,
    subject: fillPlaceholders(pick(copy.subject, DESIGN_SUBJECTS[message]), all),
    data: {
      first_name: all.firstName || undefined,
      heading: saved(copy.heading),
      intro: saved(copy.intro),
      button: saved(copy.buttonLabel),
      ...data,
    },
  };
}

/** None while a Pro trial runs: only the plain version says when it ends. */
export function welcomeDesign(d: WelcomeEmailData, copy: EmailCopy): CustomerIoDesign | undefined {
  return d.trial ? undefined : design("welcome", d.name, copy, {});
}

export function nameOnlyDesign(
  message: "first_website" | "day3_setup" | "day6_android",
  name: string,
  copy: EmailCopy,
): CustomerIoDesign {
  return design(message, name, copy, {});
}

export function askKavoDesign(d: AskKavoData, copy: EmailCopy): CustomerIoDesign {
  const website = d.website ?? "your website";
  const changes = count(d.openChanges, "change");
  return design("ask_kavo", d.name, copy, { website, changes }, {
    website,
    changes_line: d.openChanges > 0 ? `${changes} on ${website}` : undefined,
  });
}

export function day3StatsDesign(d: Day3StatsData, copy: EmailCopy): CustomerIoDesign {
  const open = d.openChanges;
  const urgent = d.urgentChanges > 0 ? `, ${d.urgentChanges} of them urgent` : "";
  return design(
    "day3_stats",
    d.name,
    { ...copy, buttonLabel: pick(copy.buttonLabel, open > 0 ? "Review the changes" : "Open your dashboard") },
    { scans: count(d.scansCompleted, "scan"), changes: count(d.changesFound, "change") },
    {
      websites: d.websitesCount,
      pages: d.pagesMonitored,
      scans: d.scansCompleted,
      changes: d.changesFound,
      review_line: open > 0 ? `${count(open, "change")} ${open === 1 ? "is" : "are"} waiting for you${urgent}.` : undefined,
      button_url: open > 0 ? d.changesUrl : d.dashboardUrl,
    },
  );
}

export function day10OfferDesign(d: Day10OfferData, copy: EmailCopy, maxWebsites: number): CustomerIoDesign {
  const price = Number.isInteger(d.price) ? String(d.price) : d.price.toFixed(2);
  return design(
    "day10_offer",
    d.name,
    copy,
    { percent: String(d.percent), price, regularPrice: String(d.regularPrice), code: d.code, days: String(d.days) },
    { percent: d.percent, price, regular_price: String(d.regularPrice), code: d.code, max_websites: maxWebsites },
  );
}

/** An email written by hand in a flow. */
export function customDesign(d: FlowCustomEmailData): CustomerIoDesign {
  const vars = { firstName: firstNameOf(d.name) };
  const button = fillPlaceholders(d.buttonLabel, vars).trim();
  return {
    message: "custom",
    subject: fillPlaceholders(d.subject, vars),
    data: {
      heading: fillPlaceholders(d.heading, vars),
      paragraphs: fillPlaceholders(d.body, vars)
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean),
      button: button || undefined,
      button_url: button ? d.buttonUrl : undefined,
    },
  };
}
