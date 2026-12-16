import { describe, expect, it } from "vitest";
import { isCalloutKind, markCallouts, parseCalloutMarker } from "./ui-callouts";

type Node = { type: string; value?: string; children?: Node[]; data?: { hProperties?: Record<string, unknown> } };

const text = (value: string): Node => ({ type: "text", value });
const para = (...children: Node[]): Node => ({ type: "paragraph", children });
const quote = (...children: Node[]): Node => ({ type: "blockquote", children });
const root = (...children: Node[]): Node => ({ type: "root", children });

describe("parseCalloutMarker", () => {
  it("reads the four kinds, case-insensitive", () => {
    expect(parseCalloutMarker("[!CRITICAL] Down")).toEqual({ kind: "critical", rest: "Down" });
    expect(parseCalloutMarker("[!warning]\nCheck this")).toEqual({ kind: "warning", rest: "Check this" });
    expect(parseCalloutMarker("  [!Tip] x")?.kind).toBe("tip");
    expect(parseCalloutMarker("[!OK]")).toEqual({ kind: "ok", rest: "" });
  });

  it("ignores other tags and text that only mentions one", () => {
    expect(parseCalloutMarker("[!NOTE] hi")).toBeNull();
    expect(parseCalloutMarker("[!IMPORTANT] hi")).toBeNull();
    expect(parseCalloutMarker("See [!TIP] here")).toBeNull();
    expect(parseCalloutMarker("plain quote")).toBeNull();
  });

  it("knows its kinds", () => {
    expect(isCalloutKind("ok")).toBe(true);
    expect(isCalloutKind("note")).toBe(false);
    expect(isCalloutKind(3)).toBe(false);
  });
});

describe("markCallouts", () => {
  it("marks the blockquote and strips the marker", () => {
    const q = quote(para(text("[!WARNING]\nTwo analytics tags fire.")));
    markCallouts(root(q));
    expect(q.data?.hProperties?.dataCallout).toBe("warning");
    expect(q.children?.[0].children?.[0].value).toBe("Two analytics tags fire.");
  });

  it("drops a paragraph that held only the marker", () => {
    const q = quote(para(text("[!ok]")), para(text("All good.")));
    markCallouts(root(q));
    expect(q.data?.hProperties?.dataCallout).toBe("ok");
    expect(q.children).toHaveLength(1);
    expect(q.children?.[0].children?.[0].value).toBe("All good.");
  });

  it("drops a line break right after a lone marker", () => {
    const q = quote(para(text("[!TIP]"), { type: "break" }, text("Use a sitemap.")));
    markCallouts(root(q));
    expect(q.children?.[0].children).toEqual([text("Use a sitemap.")]);
  });

  it("keeps inline formatting after the marker", () => {
    const strong: Node = { type: "strong", children: [text("Canonical")] };
    const q = quote(para(text("[!CRITICAL] "), strong, text(" points to staging.")));
    markCallouts(root(q));
    expect(q.data?.hProperties?.dataCallout).toBe("critical");
    expect(q.children?.[0].children?.[0]).toEqual(strong);
  });

  it("leaves ordinary and unknown quotes alone, even nested ones", () => {
    const plain = quote(para(text("Just a quote")));
    const note = quote(para(text("[!NOTE] no")));
    const nested = quote(para(text("outer")), quote(para(text("[!TIP] inner"))));
    markCallouts(root(plain, note, nested));
    expect(plain.data).toBeUndefined();
    expect(note.data).toBeUndefined();
    expect(note.children?.[0].children?.[0].value).toBe("[!NOTE] no");
    expect(nested.data).toBeUndefined();
    expect(nested.children?.[1].data?.hProperties?.dataCallout).toBe("tip");
  });

  it("ignores a quote that starts with something other than text", () => {
    const q = quote(para({ type: "strong", children: [text("[!TIP]")] }));
    markCallouts(root(q));
    expect(q.data).toBeUndefined();
  });
});
