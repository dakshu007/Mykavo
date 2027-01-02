import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings, honoursUnsubscribe, renderAutomation, sampleAutomationData } from "./automations";
import { marketingProvider, sendMarketingEmail } from "./brevo";
import { AUTOMATION_KEYS } from "./copy";
import { CUSTOMERIO_MESSAGES, customerIoDeletePerson, customerIoUnsubscribe } from "./customerio";
import { askKavoDesign, customDesign, day3StatsDesign, welcomeDesign } from "./customerio-designs";

type Call = { url: string; method: string; body: Record<string, unknown>; headers: Headers };
let calls: Call[] = [];
let respond: (c: Call) => Response = () => Response.json({ delivery_id: "d1" });

const APP = "https://mykavo.app";
const mail = { to: ["Ana@Example.com"], subject: "Plain", html: "<p>plain</p>", text: "plain" };
const design = { message: "welcome" as const, subject: "Designed", data: { first_name: "Ana" } };

beforeEach(() => {
  calls = [];
  respond = () => Response.json({ delivery_id: "d1" });
  vi.stubEnv("CUSTOMERIO_API_TOKEN", "test-token");
  vi.stubEnv("CUSTOMERIO_WORKSPACE_ID", "42");
  vi.stubEnv("RESEND_API_KEY", "test-resend");
  vi.stubEnv("EMAIL_FROM", "MyKavo <hello@mykavo.app>");
  vi.stubEnv("MARKETING_EMAIL_PROVIDER", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: URL | string, init: RequestInit = {}) => {
    const c: Call = {
      url: String(url),
      method: init.method ?? "GET",
      body: init.body ? JSON.parse(String(init.body)) : {},
      headers: new Headers(init.headers),
    };
    calls.push(c);
    return respond(c);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("which provider sends", () => {
  const cio = { CUSTOMERIO_API_TOKEN: "t", CUSTOMERIO_WORKSPACE_ID: "1" };
  const brevo = { BREVO_API_KEY: "k", BREVO_SENDER_EMAIL: "a@b.co" };

  it("changes nothing until Customer.io has both values", () => {
    expect(marketingProvider({ ...brevo })).toBe("brevo");
    expect(marketingProvider({ ...brevo, CUSTOMERIO_API_TOKEN: "t" })).toBe("brevo");
    expect(marketingProvider({ ...brevo, ...cio })).toBe("customerio");
  });

  it("can be picked by hand, and a provider that is not set up is ignored", () => {
    expect(marketingProvider({ ...brevo, ...cio, MARKETING_EMAIL_PROVIDER: "resend" })).toBe("resend");
    expect(marketingProvider({ ...brevo, ...cio, MARKETING_EMAIL_PROVIDER: "brevo" })).toBe("brevo");
    expect(marketingProvider({ ...cio, MARKETING_EMAIL_PROVIDER: "brevo" })).toBe("customerio");
    expect(marketingProvider({ ...brevo, MARKETING_EMAIL_PROVIDER: "customerio" })).toBe("brevo");
  });
});

describe("sending", () => {
  it("names the designed message, passes the data, and never mails unsubscribed people", async () => {
    const r = await sendMarketingEmail({ ...mail, headers: { "List-Unsubscribe": "<https://x>" }, customerio: design });
    expect(r).toEqual({ ok: true, provider: "customerio", id: "d1" });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.customer.io/v1/send/email");
    expect(calls[0].headers.get("authorization")).toBe("Bearer test-token");
    expect(calls[0].headers.get("x-workspace-id")).toBe("42");
    expect(calls[0].body).toEqual({
      to: "Ana@Example.com",
      identifiers: { email: "ana@example.com" },
      subject: "Designed",
      transactional_message_id: CUSTOMERIO_MESSAGES.welcome,
      message_data: { first_name: "Ana", subject: "Designed" },
      headers: { "List-Unsubscribe": "<https://x>" },
      send_to_unsubscribed: false,
    });
  });

  it("sends an email without a design as it is", async () => {
    await sendMarketingEmail(mail);
    expect(calls[0].body).toMatchObject({ from: "MyKavo <hello@mykavo.app>", body: "<p>plain</p>", subject: "Plain" });
    expect(calls[0].body).not.toHaveProperty("transactional_message_id");
  });

  it("uses Resend's plain version when Customer.io clearly refuses", async () => {
    respond = (c) => (c.url.includes("customer.io") ? new Response("bad token", { status: 401 }) : Response.json({ id: "r1" }));
    const r = await sendMarketingEmail({ ...mail, customerio: design });
    expect(r).toEqual({ ok: true, provider: "resend", id: "r1" });
    expect(calls[1].body).toMatchObject({ subject: "Plain", html: "<p>plain</p>" });
    expect(calls[1].body).not.toHaveProperty("customerio");
  });

  it("uses Resend when the request never left", async () => {
    respond = (c) => {
      if (c.url.includes("customer.io")) throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } });
      return Response.json({ id: "r1" });
    };
    expect((await sendMarketingEmail({ ...mail, customerio: design })).provider).toBe("resend");
  });

  it.each([
    ["a timeout", () => { throw new DOMException("timed out", "TimeoutError"); }],
    ["a cut connection", () => { throw new TypeError("fetch failed", { cause: { code: "ECONNRESET" } }); }],
    ["a gateway error", () => new Response("", { status: 504 })],
  ])("never sends a second email after %s", async (_name, answer) => {
    respond = answer as () => Response;
    const r = await sendMarketingEmail({ ...mail, customerio: design });
    expect(calls).toHaveLength(1);
    expect(r).toMatchObject({ ok: true, provider: "customerio" });
    expect(r.error).toContain("not sent again");
  });

  it("never writes the address or the token to the log", async () => {
    respond = (c) => (c.url.includes("customer.io") ? new Response("no", { status: 422 }) : Response.json({ id: "r1" }));
    await sendMarketingEmail({ ...mail, customerio: design });
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).not.toMatch(/example\.com|test-token/i);
  });
});

describe("people", () => {
  it("deletes and unsubscribes by address, and does not mind a person who was never there", async () => {
    vi.stubEnv("CUSTOMERIO_SITE_ID", "site");
    vi.stubEnv("CUSTOMERIO_TRACK_API_KEY", "track");
    respond = () => new Response("", { status: 404 });
    await customerIoDeletePerson("Ana@Example.com");
    expect(calls[0]).toMatchObject({ method: "DELETE", url: "https://track.customer.io/api/v1/customers/ana%40example.com" });
    await expect(customerIoUnsubscribe("a@b.co")).rejects.toThrow("404");
    expect(calls[1].body).toEqual({ email: "a@b.co", unsubscribed: true });
  });
});

describe("designs", () => {
  it("covers exactly the emails that have one, and every one honours unsubscribe", () => {
    const designed = AUTOMATION_KEYS.filter((k) => renderAutomation(sampleAutomationData(k, APP, "Ana Lopez"), defaultSettings()).customerio);
    expect([...designed, "custom"].sort()).toEqual(Object.keys(CUSTOMERIO_MESSAGES).sort());
    for (const k of designed) {
      const d = renderAutomation(sampleAutomationData(k, APP, "Ana Lopez"), defaultSettings()).customerio!;
      expect(d.message).toBe(k);
      expect(JSON.stringify(d)).not.toMatch(/\{[a-zA-Z]+\}/);
      expect(d.subject).not.toMatch(/[\u2013\u2014]/);
      expect(honoursUnsubscribe(k)).toBe(true);
    }
    expect(honoursUnsubscribe("baseline_ready")).toBe(false);
  });

  it("lets saved wording win over the design's", () => {
    const s = defaultSettings();
    s.day6_android.copy = { subject: "Hey {firstName}", heading: "On the go" };
    const d = renderAutomation(sampleAutomationData("day6_android", APP, "Ana Lopez"), s).customerio!;
    expect(d.subject).toBe("Hey Ana");
    expect(d.data).toMatchObject({ first_name: "Ana", heading: "On the go", intro: undefined });
  });

  it("keeps the plain welcome while a Pro trial runs, because only it says when the trial ends", () => {
    const data = { name: "Ana", addWebsiteUrl: APP, alertsUrl: APP, docsUrl: APP };
    expect(welcomeDesign({ ...data, trial: { endsOn: "Friday", days: 30, maxWebsites: 8 } }, {})).toBeUndefined();
    expect(welcomeDesign({ ...data, trial: null }, {})?.message).toBe("welcome");
  });

  it("only mentions changes that are really waiting", () => {
    const base = { name: "", askUrl: APP, unsubscribeUrl: "" };
    expect(askKavoDesign({ ...base, website: "a.example", openChanges: 1 }, {}).data.changes_line).toBe("1 change on a.example");
    const none = askKavoDesign({ ...base, website: null, openChanges: 0 }, {});
    expect(none.data.changes_line).toBeUndefined();
    expect(none.subject).toBe("What changed on your website? Ask Kavo");

    const stats = sampleAutomationData("day3_stats", APP, "Ana");
    if (stats.key !== "day3_stats") throw new Error("wrong sample");
    expect(day3StatsDesign(stats.data, {}).data).toMatchObject({
      review_line: "2 changes are waiting for you, 1 of them urgent.",
      button_url: `${APP}/dashboard/changes`,
    });
    const quiet = day3StatsDesign({ ...stats.data, openChanges: 0, urgentChanges: 0 }, {}).data;
    expect(quiet.review_line).toBeUndefined();
    expect(quiet.button_url).toBe(`${APP}/dashboard`);
  });

  it("splits a hand-written flow email into paragraphs", () => {
    const d = customDesign({
      name: "Ana Lopez", subject: "Hi {firstName}", heading: "H", body: "One\n\nTwo {firstName}\n\n", buttonLabel: "", buttonUrl: APP, unsubscribeUrl: "",
    });
    expect(d).toEqual({
      message: "custom",
      subject: "Hi Ana",
      data: { heading: "H", paragraphs: ["One", "Two Ana"], button: undefined, button_url: undefined },
    });
  });
});
