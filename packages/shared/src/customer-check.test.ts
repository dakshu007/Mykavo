import { describe, expect, it } from "vitest";
import {
  allUnknown,
  canWatch,
  chargeable,
  customerCheckChargeId,
  customerChecksSchema,
  evaluateChecks,
  findPhrase,
  includesCustomerChecks,
  matchDestination,
  overallVerdict,
  selectorFor,
  type CustomerCheck,
  type PageView,
} from "./customer-check";

/** A tiny page: blocks stack, inline pieces sit side by side. */
type Node = string | { tag: string; cls?: string; id?: string; inline?: boolean; struck?: boolean; small?: boolean; gap?: number; href?: string | null; hidden?: boolean; name?: string; span?: boolean; kids: Node[] };
const el = (tag: string, props: Omit<Extract<Node, object>, "tag" | "kids">, ...kids: Node[]): Node => ({ tag, ...props, kids });
const div = (...kids: Node[]) => el("div", { cls: "x" }, ...kids);
const p = (...kids: Node[]) => el("p", { cls: "p" }, ...kids);
const h3 = (t: string) => el("h3", {}, t);
const span = (...kids: Node[]) => el("span", { inline: true }, ...kids);
const a = (label: string, href: string | null, more: { hidden?: boolean; name?: string } = {}) => el("a", { href, ...more }, label);

function page(...kids: Node[]): PageView {
  const view: PageView = { elements: [], texts: [], controls: [], truncated: false };
  let x = 0;
  let y = 0;
  const walk = (n: Exclude<Node, string>, parent: number, nth: number, col: number, st: { struck: boolean; small: boolean; hidden: boolean }) => {
    const e = view.elements.push({ p: parent, tag: n.tag, n: nth, c: col, ...(n.id ? { id: n.id } : {}), cls: n.cls ?? "", ...(n.span ? { span: 1 as const } : {}) }) - 1;
    if (!n.inline) {
      y += 30;
      x = 0;
    }
    x += n.gap ?? 0;
    const state = { struck: st.struck || !!n.struck, small: st.small || !!n.small, hidden: st.hidden || !!n.hidden };
    const text = (k: Node): string => (typeof k === "string" ? k : k.kids.map(text).join(""));
    if (n.href !== undefined) view.controls.push({ e, label: text(n), ...(n.name ? { name: n.name } : {}), visible: !state.hidden, href: n.href });
    const seen: Record<string, number> = {};
    n.kids.forEach((k, i) => {
      if (typeof k !== "string") return walk(k, e, (seen[k.tag] = (seen[k.tag] ?? 0) + 1), i, state);
      if (state.hidden) return;
      const w = k.length * 10;
      const h = state.small ? 10 : 20;
      view.texts.push({ e, t: k, x, y, h, ex: x + w, ey: y, eh: h, fs: h, ...(state.struck ? { struck: 1 as const } : {}) });
      x += w;
    });
    if (!n.inline) {
      y += 30;
      x = 0;
    }
  };
  walk({ tag: "body", kids }, -1, 1, 0, { struck: false, small: false, hidden: false });
  return view;
}

const SITE = "https://example.com/pricing";
const run = (view: PageView, check: CustomerCheck, followed = new Map<string, string | null>()) => evaluateChecks(view, [check], SITE, followed)[0]!;
const shows = (text: string, near?: string): CustomerCheck => ({ type: "text_visible", text, ...(near ? { near } : {}) });

const card = (name: string, price: Node, href: string | null = "/signup") => div(h3(name), div(price), a("Get started", href && new URL(href, SITE).href));
const pricing = (pro: Node = "$29") => page(el("h1", {}, "Pricing"), div(card("Starter", "$12"), card("Pro", pro), card("Agency", "$79")));

describe("a price next to its plan", () => {
  it("passes on the right plan and says what it saw", () => {
    expect(run(pricing(), shows("$29", "Pro"))).toMatchObject({ verdict: "pass", actual: "$29" });
  });
  it("fails when another plan has that price", () => {
    expect(run(pricing(), shows("$12", "Pro"))).toMatchObject({ verdict: "fail", actual: "Pro shows $29" });
  });
  it.each(["$290", "$29.99", "$299", "€29"])("fails on the near miss %s", (shown) => {
    const r = run(pricing(shown), shows("$29", "Pro"));
    expect(r.verdict).toBe("fail");
    expect(r.actual).toContain(shown);
  });
  it("reads a price split over several elements", () => {
    expect(run(pricing(div(span("$"), span("29"))), shows("$29", "Pro")).verdict).toBe("pass");
    // Small raised cents: $29.99, not $29 and not $2999.
    const cents = div(span("$29"), el("sup", { inline: true, small: true }, "99"));
    expect(run(pricing(cents), shows("$29", "Pro"))).toMatchObject({ verdict: "fail", actual: "Pro shows $29.99" });
    expect(run(pricing(cents), shows("$29.99", "Pro")).verdict).toBe("pass");
  });
  it("reads a footnote number as a footnote", () => {
    expect(run(pricing(div(span("$29"), el("sup", { inline: true, small: true }, "1"))), shows("$29", "Pro")).verdict).toBe("pass");
  });
  it("does not glue a price to the number beside it", () => {
    expect(run(pricing(div(span("$29"), el("span", { inline: true, gap: 12 }, "0 setup fee"))), shows("$29", "Pro")).verdict).toBe("pass");
  });
  it("does not accept a crossed out price", () => {
    const sale = div(el("s", { inline: true, struck: true }, "$29"), el("b", { inline: true, gap: 20 }, "$19"));
    expect(run(pricing(sale), shows("$29", "Pro"))).toMatchObject({ verdict: "fail", actual: "Pro shows $29 (crossed out), $19" });
    expect(run(pricing(sale), shows("$19", "Pro")).verdict).toBe("pass");
  });
  it("checks the billing period when one was given", () => {
    expect(run(pricing(div("$29", span(" /month"))), shows("$29/month", "Pro")).verdict).toBe("pass");
    expect(run(pricing(div("$29", span(" per year"))), shows("$29/month", "Pro"))).toMatchObject({ verdict: "fail", actual: "Pro shows $29 per year" });
    expect(run(pricing("$29"), shows("$29/month", "Pro")).verdict).toBe("unknown");
  });
  it("accepts 'Pro plan' and 'Most popular' but never 'Pro Max'", () => {
    const one = (name: string) => page(div(card("Starter", "$12"), card(name, "$29")));
    expect(run(one("Pro plan"), shows("$29", "Pro")).verdict).toBe("pass");
    expect(run(one("Pro Max"), shows("$29", "Pro")).verdict).toBe("unknown");
  });
  it("can't tell when names and prices are in separate rows", () => {
    const rows = page(div(div(h3("Starter"), h3("Pro")), div(p("$12"), p("$29"))));
    expect(run(rows, shows("$29", "Pro")).verdict).toBe("unknown");
    // A price that is nowhere on the page is still a certain fail.
    expect(run(rows, shows("$39", "Pro")).verdict).toBe("fail");
  });
  it("can't tell when the page gives the plan two prices", () => {
    const two = page(div(card("Starter", "$12"), card("Pro", "$29")), div(card("Starter", "$10"), card("Pro", "$39")));
    expect(run(two, shows("$29", "Pro")).verdict).toBe("unknown");
  });
  it("reads a comparison table by column and by row", () => {
    const row = (...cells: string[]) => el("tr", {}, ...cells.map((c, i) => el(i === 0 ? "th" : "td", {}, c)));
    const cols = page(el("table", {}, el("thead", {}, el("tr", {}, ...["Plan", "Starter", "Pro"].map((c) => el("th", {}, c)))), el("tbody", {}, row("Price", "$12", "$29"))));
    expect(run(cols, shows("$29", "Pro")).verdict).toBe("pass");
    expect(run(cols, shows("$12", "Pro"))).toMatchObject({ verdict: "fail", actual: "Pro shows $29" });
    const rows = page(el("table", {}, el("tbody", {}, row("Starter", "$12"), row("Pro", "$29"))));
    expect(run(rows, shows("$12", "Pro")).verdict).toBe("fail");
    expect(run(rows, shows("$29", "Pro")).verdict).toBe("pass");
  });
  it("says so when the plan is not on the page", () => {
    expect(run(pricing(), shows("$29", "Business"))).toMatchObject({ verdict: "unknown" });
  });
});

describe("text on the page", () => {
  const view = page(p("Start your free trial today"), p("Save 50% this week"), el("p", { struck: true }, "Summer sale"));
  it("matches whole words, in any case, across lines", () => {
    expect(run(view, shows("Free Trial")).verdict).toBe("pass");
    expect(run(view, shows("free tria"))).toMatchObject({ verdict: "fail", actual: "Not found on the page" });
    expect(run(view, shows("today save 50%")).verdict).toBe("pass");
  });
  it("does not find part of a number", () => {
    expect(findPhrase("Save 150% now", "50%")).toEqual([]);
    expect(findPhrase("only 29.99 left", "29")).toEqual([]);
    expect(findPhrase("1,290 users", "290 users")).toEqual([]);
  });
  it("treats quotes, spaces and dashes the same", () => {
    expect(run(page(p("We\u2019re\u00a0here 24\u20137")), shows("we're here 24-7")).verdict).toBe("pass");
    expect(run(page(p("今すぐ登録する")), shows("登録")).verdict).toBe("pass");
  });
  it("an expired offer must be gone, even crossed out", () => {
    const gone = (text: string): CustomerCheck => ({ type: "text_not_visible", text });
    expect(run(view, gone("Black Friday")).verdict).toBe("pass");
    expect(run(view, gone("Save 50%")).verdict).toBe("fail");
    expect(run(view, gone("Summer sale")).verdict).toBe("fail");
    expect(run(pricing(), gone("$29")).verdict).toBe("fail");
    expect(run(pricing("$290"), gone("$29")).verdict).toBe("pass");
  });
  it("never says missing about a page it could not read in full", () => {
    const cut = { ...view, truncated: true };
    expect(run(cut, shows("Refund policy")).verdict).toBe("unknown");
    expect(run(cut, { type: "text_not_visible", text: "Black Friday" }).verdict).toBe("unknown");
    expect(run(cut, { type: "button_visible", text: "Buy" }).verdict).toBe("unknown");
  });
});

describe("buttons and links", () => {
  const button = (text: string, near?: string): CustomerCheck => ({ type: "button_visible", text, ...(near ? { near } : {}) });
  const goes = (goes_to: string, near?: string, text = "Get started"): CustomerCheck => ({ type: "button_goes_to", text, goes_to, ...(near ? { near } : {}) });

  it("finds a button by its words or its accessible name", () => {
    const view = page(a("Start free trial →", null), a("", "https://example.com/cart", { name: "Open cart" }));
    expect(run(view, button("Start free trial")).verdict).toBe("pass");
    expect(run(view, button("open cart")).verdict).toBe("pass");
  });
  it("fails for a missing and for a hidden button, and says which", () => {
    const view = page(a("Buy now", "https://example.com/buy", { hidden: true }), a("Contact", "https://example.com/contact"));
    expect(run(view, button("Buy now"))).toMatchObject({ verdict: "fail", actual: "It is on the page, but hidden from visitors" });
    expect(run(view, button("Book a demo")).actual).toContain('"Contact"');
  });
  it("checks where the plan's own button goes", () => {
    const view = page(div(card("Starter", "$12", "/signup"), card("Pro", "$29", "/login")));
    expect(run(view, goes("/signup", "Pro"))).toMatchObject({ verdict: "unknown", follow: ["https://example.com/login"] });
    const followed = new Map([["https://example.com/login", "https://example.com/login"]]);
    expect(run(view, goes("/signup", "Pro"), followed)).toMatchObject({ verdict: "fail", actual: "https://example.com/login" });
    expect(run(view, goes("signup", "Starter")).verdict).toBe("pass");
    // Without a plan the two buttons disagree, so it asks instead of guessing.
    expect(run(view, goes("/signup"), followed).verdict).toBe("unknown");
  });
  it("follows redirects before it says no", () => {
    const view = page(a("Get started", "https://example.com/go/1"));
    expect(run(view, goes("/signup")).follow).toEqual(["https://example.com/go/1"]);
    expect(run(view, goes("/signup"), new Map([["https://example.com/go/1", "https://example.com/signup"]]))).toMatchObject({
      verdict: "pass",
      actual: "https://example.com/go/1, which forwards to https://example.com/signup",
    });
    expect(run(view, goes("/signup"), new Map([["https://example.com/go/1", null]])).verdict).toBe("unknown");
  });
  it("can't read where a button without a link goes", () => {
    for (const href of [null, "javascript:void(0)"]) expect(run(page(a("Get started", href)), goes("/signup")).verdict).toBe("unknown");
  });
  it("a missing button does not go anywhere", () => {
    expect(run(page(p("Hello")), goes("/signup")).verdict).toBe("fail");
  });
});

describe("destinations", () => {
  const at = (expected: string, actual: string) => matchDestination(expected, actual, SITE);
  it.each([
    ["https://example.com/signup", "https://www.example.com/signup/"],
    ["/signup", "https://example.com/signup?utm_source=x"],
    ["example.com/signup", "http://example.com/signup"],
    ["signup", "https://app.example.com/en/sign-up"],
    ["sign up", "https://example.com/signup.html"],
    ["/signup?plan=pro", "https://example.com/signup?ref=1&plan=pro"],
    ["mailto:hi@example.com", "mailto:hi@example.com"],
  ])("%s is %s", (e, g) => expect(at(e, g)).toBe("yes"));
  it.each([
    ["/signup", "https://example.com/signup-old"],
    ["/signup", "https://evil.test/signup"],
    ["/signup", "https://example.com/login"],
    ["signup", "https://example.com/register"],
    ["/signup?plan=pro", "https://example.com/signup?plan=starter"],
    ["https://example.com.evil.test/signup", "https://example.com/signup"],
    ["/pricing#faq", "https://example.com/pricing"],
  ])("%s is not %s", (e, g) => expect(at(e, g)).toBe("no"));
  it("a page name on another website needs the full address", () => expect(at("signup", "https://evil.test/signup")).toBe("elsewhere"));
});

describe("results, credits and limits", () => {
  const r = (...v: ("pass" | "fail" | "unknown")[]) => v.map((verdict) => ({ verdict }));
  it("could not check is never a pass, and is never charged", () => {
    expect(overallVerdict(r("pass", "unknown"))).toBe("unknown");
    expect(overallVerdict(r("pass", "fail", "unknown"))).toBe("fail");
    expect(overallVerdict([])).toBe("unknown");
    expect(chargeable(r("pass", "unknown"))).toBe(false);
    expect(chargeable(r("fail", "pass"))).toBe(true);
    expect(allUnknown([shows("$29")], "The page asked us to sign in.")[0]).toMatchObject({ verdict: "unknown", actual: "The page asked us to sign in." });
  });
  it("takes 1 to 5 complete checks", () => {
    const ok = (v: unknown) => customerChecksSchema.safeParse(v).success;
    expect(ok([])).toBe(false);
    expect(ok(Array(5).fill(shows("a")))).toBe(true);
    expect(ok(Array(6).fill(shows("a")))).toBe(false);
    expect(ok([{ type: "button_goes_to", text: "Buy" }])).toBe(false);
    expect(ok([{ type: "text_not_visible", text: "Sale", near: "Pro" }])).toBe(false);
    expect(ok([{ type: "click", text: "Buy" }])).toBe(false);
  });
  it("is on Pro and Agency", () => {
    expect(["free", "starter", "pro", "agency"].map(includesCustomerChecks)).toEqual([false, false, true, true]);
  });
  it("has one ledger id per run", () => {
    expect(customerCheckChargeId("a", 1)).toBe(customerCheckChargeId("a", 1));
    expect(customerCheckChargeId("a", 1)).not.toBe(customerCheckChargeId("a", 2));
  });
});

describe("a selector to keep watching", () => {
  it("starts at a lasting id, or the body", () => {
    const view = page(el("div", { id: "pricing" }, div(h3("Pro"), p("$29"))));
    const hit = run(view, shows("$29", "Pro"));
    expect(selectorFor(view, hit.element!)).toBe("#pricing > div:nth-of-type(1) > p:nth-of-type(1)");
    const generated = page(el("div", { id: "radix-12" }, p("$29")));
    expect(selectorFor(generated, run(generated, shows("$29")).element!)).toBe("body > div:nth-of-type(1) > p:nth-of-type(1)");
  });
  it("is not offered inside frames, or for text that should be gone", () => {
    const view = pricing();
    view.elements.forEach((e) => (e.deep = 1));
    expect(selectorFor(view, 3)).toBeNull();
    expect(canWatch("text_not_visible")).toBe(false);
    expect(canWatch("button_goes_to")).toBe(true);
  });
});
