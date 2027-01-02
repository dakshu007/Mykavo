import { describe, expect, it } from "vitest";
import {
  offerPrice,
  AUTOMATION_KEYS,
  AUTOMATIONS,
  FLOW_EMAIL_KEYS,
  LIFECYCLE_KEYS,
  defaultSettings,
  lifecycleSendDays,
  matchesLegacySubject,
  renderAutomation,
  sampleAutomationData,
  settingsFromRows,
  validateSettings,
} from "./automations";
import { DAY10_OFFER_SUBJECT, isLifecycleSubject } from "./templates";

const APP = "https://mykavo.app";

describe("automation registry", () => {
  it("renders every automation with sample data, and defaults keep the shipped subjects", () => {
    const s = defaultSettings();
    for (const key of AUTOMATION_KEYS) {
      const mail = renderAutomation(sampleAutomationData(key, APP, "Ana Lopez"), s);
      expect(mail.subject.length).toBeGreaterThan(5);
      expect(mail.html).not.toMatch(/\{[a-zA-Z]+\}/);
      // Only emails that went out before the send log have legacy subjects.
      expect(matchesLegacySubject(key, mail.subject)).toBe(AUTOMATIONS[key].legacySubject !== null);
      // Optional mail and only optional mail carries an unsubscribe.
      expect(mail.html.includes("Unsubscribe from these emails")).toBe(AUTOMATIONS[key].unsubscribable);
      // Subjects only identify the lifecycle emails that predate the send log.
      const legacyLifecycle = (LIFECYCLE_KEYS as string[]).includes(key) && AUTOMATIONS[key].legacySubject !== null;
      expect(isLifecycleSubject(mail.subject)).toBe(legacyLifecycle);
    }
  });

  it("uses saved copy, filling placeholders and escaping HTML", () => {
    const s = defaultSettings();
    s.day6_android.copy = { subject: "Hey {firstName}, alerts <b>on the go</b>", intro: "Line one\n\nLine two" };
    const mail = renderAutomation(sampleAutomationData("day6_android", APP, "Ana Lopez"), s);
    expect(mail.subject).toBe("Hey Ana, alerts <b>on the go</b>");
    expect(mail.html).toContain("Line one");
    expect(mail.html).toContain("Line two");
    expect(mail.html).not.toContain("<b>on the go</b>");
  });

  it("drops an unknown first name cleanly", () => {
    const mail = renderAutomation(sampleAutomationData("day3_setup", APP, ""), defaultSettings());
    expect(mail.text.startsWith("Hi, your account is ready")).toBe(true);
    const welcome = renderAutomation(sampleAutomationData("welcome", APP, ""), defaultSettings());
    expect(welcome.html).toContain("Welcome to MyKavo");
  });

  it("previews the welcome email as a signup gets it, on Free with no trial", () => {
    const welcome = renderAutomation(sampleAutomationData("welcome", APP, "Ana"), defaultSettings());
    expect(welcome.html).toContain("Add a website");
    expect(`${welcome.subject}\n${welcome.html}\n${welcome.text}`.toLowerCase()).not.toContain("trial");
  });

  it("takes the offer code, percent, price and day from settings", () => {
    const s = defaultSettings();
    expect(renderAutomation(sampleAutomationData("day10_offer", APP, "Ana"), s).subject).toBe(DAY10_OFFER_SUBJECT);
    s.day10_offer = { ...s.day10_offer, offerCode: "PRO20", offerPercent: 20, sendOnDay: 12 };
    const mail = renderAutomation(sampleAutomationData("day10_offer", APP, "Ana"), s);
    expect(mail.subject).toBe("20% off MyKavo Pro: $16 a month for 8 websites");
    expect(mail.html).toContain("PRO20");
    expect(mail.text).toContain("12 days");
  });
});

describe("validateSettings", () => {
  it("accepts an edit and stores defaults as empty", () => {
    const r = validateSettings("day10_offer", { enabled: true, subject: "  New subject ", offerCode: "pro17", offerPercent: "15", sendOnDay: "10" }, defaultSettings());
    expect(r).toEqual({
      ok: true,
      settings: { enabled: true, copy: { subject: "New subject", heading: null, intro: null, buttonLabel: null }, sendOnDay: null, offerCode: null, offerPercent: null },
    });
  });

  it("rejects bad lengths, multi-line subjects, codes and percents", () => {
    const r = validateSettings("day10_offer", { subject: "a\nb", intro: "x".repeat(1300), offerCode: "no spaces", offerPercent: 80 }, defaultSettings());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["intro", "offerCode", "offerPercent", "subject"]);
  });

  it("keeps the send days in order", () => {
    const r = validateSettings("day6_android", { sendOnDay: 11 }, defaultSettings());
    expect(r.ok).toBe(false);
    const ok = validateSettings("day6_android", { sendOnDay: 7 }, defaultSettings());
    expect(ok.ok && ok.settings.sendOnDay).toBe(7);
  });

  it("ignores timing and offer fields on emails that have none", () => {
    const r = validateSettings("welcome", { sendOnDay: 99, offerCode: "!!", enabled: false }, defaultSettings());
    expect(r.ok && r.settings).toMatchObject({ enabled: false, sendOnDay: null, offerCode: null });
  });
});

describe("settingsFromRows", () => {
  it("fills defaults and ignores unknown keys", () => {
    const s = settingsFromRows([
      { key: "day6_android", enabled: false, subject: "S", heading: null, intro: null, buttonLabel: null, sendOnDay: 7, offerCode: "X", offerPercent: 9 },
      { key: "gone", enabled: false, subject: null, heading: null, intro: null, buttonLabel: null, sendOnDay: null, offerCode: null, offerPercent: null },
    ]);
    expect(s.day6_android).toMatchObject({ enabled: false, sendOnDay: 7, offerCode: null, offerPercent: null });
    expect(s.welcome.enabled).toBe(true);
    expect(lifecycleSendDays(s)).toEqual({ day3: 3, day6: 7, day10: 10 });
  });
});

describe("product update emails", () => {
  it("lists every outdated site with its own update link, and the changelog", () => {
    const mail = renderAutomation(sampleAutomationData("plugin_update", APP, "Ana Lopez"), defaultSettings());
    expect(mail.subject).toBe("MyKavo for WordPress 1.2.0 is out");
    expect(mail.html).toContain("northstar.example");
    expect(mail.html).toContain("https://northstar.example/wp-admin/plugins.php");
    expect(mail.html).toContain("Running 1.0.0");
    expect(mail.text).toContain("What's new:");
  });

  it("app update names the version in subject and button", () => {
    const mail = renderAutomation(sampleAutomationData("app_update", APP, "Ana Lopez"), defaultSettings());
    expect(mail.subject).toBe("MyKavo for Android 1.0.2 is ready");
    expect(mail.html).toContain("Download version 1.0.2");
    expect(mail.html).toContain("You have version 1.0.1.");
  });
});

describe("finish connecting WordPress", () => {
  const data = {
    name: "Ana Lopez",
    siteHost: "example.com",
    websiteName: null,
    pluginUrl: "https://example.com/wp-admin/admin.php?page=mykavo",
  };

  it("links to the plugin screen and explains adding the site when it is not monitored", () => {
    const mail = renderAutomation({ key: "wordpress_connect", data }, defaultSettings());
    expect(mail.subject).toBe("Finish connecting example.com to MyKavo");
    expect(mail.html).toContain(data.pluginUrl);
    expect(mail.text).toContain("asks you to add example.com first");
    expect(mail.text.startsWith("Hi Ana,")).toBe(true);
  });

  it("names the already-monitored website", () => {
    const mail = renderAutomation({ key: "wordpress_connect", data: { ...data, websiteName: "The Levi Family" } }, defaultSettings());
    expect(mail.text).toContain("The Levi Family is already selected");
  });

  it("is not offered to flows, which have no site to name", () => {
    expect(FLOW_EMAIL_KEYS).not.toContain("wordpress_connect");
  });
});

describe("offerPrice", () => {
  it("is what the card is charged, to the cent", () => {
    expect(offerPrice(20, 15)).toBe(17);
    expect(offerPrice(39, 15)).toBe(33.15);
  });
});
