import { describe, expect, it } from "vitest";
import { scoreChange, type ChangeSignal } from "@mykavo/severity-engine";
import { groupedPages, learnedOf, learnedSentence } from "@mykavo/shared/change-groups";
import {
  dropEchoes,
  isKnown,
  isOver,
  learnFrom,
  selectAlerts,
  type AlertChange,
  type KnownChange,
  type PageAlerts,
  type PastChange,
} from "./alerts";

const change = (signal: ChangeSignal): AlertChange => scoreChange(signal)!;
const gtmGone = change({ kind: "script_removed", domain: "www.googletagmanager.com", service: "Google Tag Manager" });
const title = (current: string) => change({ kind: "title", previous: "Old", current });
const visual = (p: number) => change({ kind: "visual_diff", percentage: p });
const redesigned = change({ kind: "visual_diff", percentage: 45, redesign: true });

const page = (n: number, changes: AlertChange[]): PageAlerts => ({
  pageId: `p${n}`,
  url: `https://a.com/${n}`,
  baselineSnapshotId: `b${n}`,
  currentSnapshotId: `c${n}`,
  changes,
});
const known = (c: AlertChange, over: Partial<KnownChange> = {}): KnownChange => ({ ...c, ...over });
const past = (c: AlertChange, over: Partial<PastChange> = {}): PastChange => ({
  changeType: c.changeType,
  status: "RESOLVED",
  previousValue: c.previousValue,
  currentValue: c.currentValue,
  pageIds: ["p1"],
  baseline: "b1",
  scanId: `s${Math.random()}`,
  keep: false,
  ...over,
});
const select = (input: Partial<Parameters<typeof selectAlerts>[0]>) =>
  selectAlerts({ pages: [], known: new Map(), past: [], siteRedesigned: false, ...input });

describe("one page", () => {
  it("a redesign speaks for its text and look, not for a lost tag", () => {
    const left = dropEchoes([redesigned, change({ kind: "content_text" }), gtmGone]);
    expect(left.map((c) => c.changeType)).toEqual(["page_redesigned", "script_removed"]);
  });
});

describe("isKnown", () => {
  it("knows a drifting percentage, and reports it when it gets worse", () => {
    expect(isKnown(visual(7), [known(visual(12))])).toBe(true);
    expect(isKnown(visual(4), [known(visual(12))])).toBe(true); // it got better
    expect(isKnown(visual(25), [known(visual(12))])).toBe(false);
    expect(isKnown(visual(25), [known(redesigned)])).toBe(true);
  });
  it("knows a title only by its words", () => {
    expect(isKnown(title("New"), [known(title("New"))])).toBe(true);
    expect(isKnown(title("Newer"), [known(title("New"))])).toBe(false);
  });
  it("matches values longer than a grouped change keeps", () => {
    const long = title("x".repeat(900));
    const [stored] = select({ pages: [1, 2, 3].map((n) => page(n, [long])) });
    const row = groupedPages(stored.change.metadata)[0];
    expect(isKnown(long, [known(long, { currentValue: row.current })])).toBe(true);
  });
  it("tells one script from another, whatever name it was stored under", () => {
    const stripe = change({ kind: "script_removed", domain: "js.stripe.com", service: "Stripe" });
    const gtag = change({ kind: "script_removed", domain: "www.googletagmanager.com", service: "Google Analytics" });
    expect(isKnown(gtmGone, [known(stripe)])).toBe(false);
    expect(isKnown(gtag, [known(gtmGone)])).toBe(true);
  });
});

describe("grouping", () => {
  it("one tag missing from 15 pages is one HIGH alert that lists them", () => {
    const stored = select({ pages: Array.from({ length: 15 }, (_, i) => page(i, [gtmGone])) });
    expect(stored).toHaveLength(1);
    expect(stored[0].page).toBeNull();
    expect(stored[0].change.severity).toBe("HIGH");
    expect(stored[0].change.title).toContain("on 15 pages");
    expect(groupedPages(stored[0].change.metadata)).toHaveLength(15);
  });
  it("keeps two edited titles apart, and screenshots always", () => {
    const pages = [1, 2].map((n) => page(n, [title(`T${n}`)]));
    expect(select({ pages })).toHaveLength(2);
    expect(select({ pages: [1, 2, 3, 4].map((n) => page(n, [visual(9)])) })).toHaveLength(4);
  });
  it("takes the worst severity and does not claim one value for all", () => {
    const pages = [1, 2, 3].map((n) => page(n, [title(`T${n}`)]));
    const [stored] = select({ pages });
    expect(stored.change.title).toBe(`${title("T1").title} on 3 pages`);
    expect(stored.change.currentValue).toBeNull();
    expect(stored.change.previousValue).toBe("Old");
  });
  it("leaves out pages where it is already reported", () => {
    const stored = select({
      pages: [1, 2, 3].map((n) => page(n, [gtmGone])),
      known: new Map([["p1", [known(gtmGone)]], ["p2", [known(gtmGone)]]]),
    });
    expect(stored).toHaveLength(1);
    expect(stored[0].page?.pageId).toBe("p3");
  });
  it("puts redesigned pages under the site's own headline", () => {
    const stored = select({ pages: [page(1, [redesigned])], siteRedesigned: true });
    expect(stored[0].change).toMatchObject({ severity: "MEDIUM", notify: false });
  });
});

describe("learning", () => {
  it("quiets a tag that came and went twice, and says why", () => {
    const [stored] = select({ pages: [page(1, [gtmGone])], past: [past(gtmGone), past(gtmGone)] });
    expect(stored.change).toMatchObject({ severity: "LOW", notify: false });
    const learned = learnedOf(stored.change.metadata)!;
    expect(learned).toEqual({ reason: "comes_and_goes", times: 2, from: "HIGH" });
    expect(learnedSentence(learned)).toContain("come and gone twice before");
  });
  it("does not learn from another page, another script, or one time", () => {
    expect(learnFrom(gtmGone, ["p1"], [past(gtmGone)])).toBeNull();
    expect(learnFrom(gtmGone, ["p9"], [past(gtmGone), past(gtmGone)])).toBeNull();
    const stripe = change({ kind: "script_removed", domain: "js.stripe.com", service: "Stripe" });
    expect(learnFrom(stripe, ["p1"], [past(gtmGone), past(gtmGone)])).toBeNull();
  });
  it("counts an old alert repeated on every scan once", () => {
    const repeats = Array.from({ length: 9 }, () => past(title("New"), { status: "NEW" }));
    expect(learnFrom(title("New"), ["p1"], repeats)).toBeNull();
  });
  it("listens to Ignore and to three approvals", () => {
    expect(learnFrom(gtmGone, ["p1"], [past(gtmGone, { status: "IGNORED" })])?.reason).toBe("ignored");
    const approvals = [1, 2, 3].map(() => past(title("x"), { status: "APPROVED" }));
    expect(learnFrom(title("y"), ["p1"], approvals)?.reason).toBe("approved");
    expect(learnFrom(title("y"), ["p1"], approvals.slice(1))).toBeNull();
  });
  it("keeps alerting once someone said it matters", () => {
    expect(learnFrom(gtmGone, ["p1"], [past(gtmGone), past(gtmGone, { keep: true }), past(gtmGone)])).toBeNull();
    expect(learnFrom(gtmGone, ["p1"], [past(gtmGone), past(gtmGone, { status: "REVIEWED" })])).toBeNull();
  });
  it("never quiets what must not be missed", () => {
    const serious: ChangeSignal[] = [
      { kind: "http_status", previous: 200, current: 500 },
      { kind: "robots", previous: "index", current: "noindex" },
      { kind: "canonical", previous: "https://a.com/", current: "https://b.com/" },
      { kind: "title", previous: "Old", current: null },
    ];
    for (const c of serious.map(change)) {
      expect(learnFrom(c, ["p1"], Array.from({ length: 6 }, () => past(c, { status: "IGNORED" })))).toBeNull();
    }
  });
});

describe("isOver", () => {
  const down = change({ kind: "http_status", previous: 200, current: 500 });
  it("closes what is no longer there", () => {
    expect(isOver(known(gtmGone), [])).toBe(true);
    expect(isOver(known(down), [title("x")])).toBe(true);
  });
  it("keeps what is still there, also when it is only held back or drifting", () => {
    expect(isOver(known(gtmGone), [gtmGone])).toBe(false);
    expect(isOver(known(visual(12)), [visual(3)])).toBe(false);
    expect(isOver(known(redesigned), [visual(18)])).toBe(false);
  });
  it("concludes nothing from a page that is down or rebuilt", () => {
    expect(isOver(known(gtmGone), [down])).toBe(false);
    expect(isOver(known(title("x")), [redesigned])).toBe(false);
  });
  it("leaves things that happened, like a plugin update, for someone to look at", () => {
    const update = change({ kind: "platform_updates", components: [{ name: "Elementor", kind: "plugin", previous: "3.1", current: "3.2" }] });
    expect(isOver(known(update), [])).toBe(false);
  });
});
