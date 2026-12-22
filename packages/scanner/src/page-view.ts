/**
 * What a visitor can see on the page: the visible text with its position, and
 * the buttons and links. This only looks. It never clicks, types or submits.
 *
 * Runs inside the browser through page.evaluate, so it must be one
 * self-contained function. It reports; the rules in
 * @mykavo/shared/customer-check decide. Everything it returns is written by
 * the page and is untrusted.
 */

import type { Page } from "playwright";
import type { PageView } from "@mykavo/shared/customer-check";

const LIMITS = { elements: 40_000, texts: 12_000, controls: 3_000 };
/** Frames read besides the page itself (embedded pricing tables, booking widgets). */
const MAX_FRAMES = 8;

export function readPageInPage(limits: { elements: number; texts: number; controls: number }, ignored: string[]): PageView {
  const view: PageView = { elements: [], texts: [], controls: [], truncated: false };
  const known = new Map<Element, number>();
  const boxes = new Map<Element, { x1: number; y1: number; x2: number; y2: number } | null>();
  const faded = new Map<Element, boolean>();
  const deep = new Set<Element>();
  let visited = 0;

  // Scheduled scans take ignored elements out of the page first. Counting
  // positions without them keeps a selector from here valid there.
  const isIgnored = (el: Element): boolean =>
    ignored.some((selector) => {
      try {
        return el.matches(selector);
      } catch {
        return false;
      }
    });

  const parentOf = (el: Element): Element | null => {
    if (el.assignedSlot) return el.assignedSlot;
    if (el.parentElement) return el.parentElement;
    const root = el.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  };

  /** The element's number; parents are numbered before their children. */
  const indexOf = (el: Element): number => {
    const chain: Element[] = [];
    let at: Element | null = el;
    while (at && !known.has(at)) {
      chain.push(at);
      at = parentOf(at);
    }
    let parent = at ? known.get(at)! : -1;
    for (const e of chain.reverse()) {
      let n = 1;
      let c = 0;
      for (let s = e.previousElementSibling; s; s = s.previousElementSibling) {
        c++;
        if (s.tagName === e.tagName && !isIgnored(s)) n++;
      }
      const cell = e as HTMLTableCellElement;
      const index = view.elements.length;
      view.elements.push({
        p: parent,
        tag: e.tagName.toLowerCase(),
        n,
        c,
        ...(e.id ? { id: e.id.slice(0, 100) } : {}),
        ...(typeof e.className === "string" ? { cls: e.className.trim().slice(0, 300) } : {}),
        ...(deep.has(e) || isIgnored(e) || (parent >= 0 && view.elements[parent]!.deep) ? { deep: 1 as const } : {}),
        ...(cell.colSpan > 1 || cell.rowSpan > 1 ? { span: 1 as const } : {}),
      });
      known.set(e, index);
      parent = index;
    }
    return parent;
  };

  const isFaded = (el: Element): boolean => {
    const cached = faded.get(el);
    if (cached !== undefined) return cached;
    const parent = parentOf(el);
    const is = parseFloat(getComputedStyle(el).opacity || "1") < 0.05 || (parent !== null && isFaded(parent));
    faded.set(el, is);
    return is;
  };

  /** The part of the page this element's content can appear in; null when nothing of it can. */
  const clipOf = (el: Element): { x1: number; y1: number; x2: number; y2: number } | null => {
    const cached = boxes.get(el);
    if (cached !== undefined) return cached;
    const style = getComputedStyle(el);
    let box: { x1: number; y1: number; x2: number; y2: number } | null;
    // A fixed or absolute element is only clipped by what it is positioned in.
    let from: Element | null = parentOf(el);
    if (style.position === "fixed") from = null;
    else if (style.position === "absolute") {
      while (from) {
        const s = getComputedStyle(from);
        if (s.position !== "static" || s.transform !== "none") break;
        from = parentOf(from);
      }
    }
    box = from ? clipOf(from) : { x1: 0, y1: 0, x2: 1e7, y2: 1e7 };
    // Opacity hides everything inside, wherever it is positioned.
    if (isFaded(el)) box = null;
    const hides = (v: string) => v === "hidden" || v === "clip";
    if (box && el !== document.documentElement && el !== document.body && (hides(style.overflowX) || hides(style.overflowY))) {
      const r = el.getBoundingClientRect();
      box = {
        x1: hides(style.overflowX) ? Math.max(box.x1, r.left + scrollX) : box.x1,
        x2: hides(style.overflowX) ? Math.min(box.x2, r.right + scrollX) : box.x2,
        y1: hides(style.overflowY) ? Math.max(box.y1, r.top + scrollY) : box.y1,
        y2: hides(style.overflowY) ? Math.min(box.y2, r.bottom + scrollY) : box.y2,
      };
    }
    boxes.set(el, box);
    return box;
  };

  const checkable = (el: Element): boolean => {
    const h = el as Element & { checkVisibility?: (o: object) => boolean };
    if (h.checkVisibility) return h.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: false });
    const s = getComputedStyle(el);
    return s.display !== "none" && s.visibility === "visible";
  };

  const seen = (el: Element, rects: ArrayLike<DOMRect>): DOMRect[] => {
    const clip = clipOf(el);
    if (!clip) return [];
    return Array.from(rects).filter((r) => {
      const w = Math.min(r.right + scrollX, clip.x2) - Math.max(r.left + scrollX, clip.x1);
      const h = Math.min(r.bottom + scrollY, clip.y2) - Math.max(r.top + scrollY, clip.y1);
      // Screen reader text is kept in a one pixel box: not something a visitor sees.
      return w >= 2 && h >= 2;
    });
  };

  const struck = (el: Element): boolean => {
    for (let at: Element | null = el; at; at = parentOf(at)) {
      if (/^(S|DEL|STRIKE)$/.test(at.tagName) || getComputedStyle(at).textDecorationLine.includes("line-through")) return true;
      if (getComputedStyle(at).display !== "inline") return false;
    }
    return false;
  };

  /** Plain words a stylesheet adds before or after an element, such as a "$" in front of a price. */
  const added = (el: Element, which: "::before" | "::after"): string => {
    const s = getComputedStyle(el, which);
    const m = /^"((?:[^"\\]|\\.)*)"$/.exec(s.content);
    if (!m || s.display === "none" || s.visibility !== "visible" || s.position === "absolute" || s.position === "fixed") return "";
    return m[1]!.replace(/\\(.)/g, "$1").slice(0, 40);
  };

  const push = (el: Element, t: string, first: DOMRect, last: DOMRect) => {
    if (view.texts.length >= limits.texts) {
      view.truncated = true;
      return;
    }
    view.texts.push({
      e: indexOf(el),
      t: t.slice(0, 5_000),
      x: first.left + scrollX,
      y: first.top + scrollY,
      h: first.height,
      ex: last.right + scrollX,
      ey: last.top + scrollY,
      eh: last.height,
      fs: parseFloat(getComputedStyle(el).fontSize) || 16,
      ...(struck(el) ? { struck: 1 as const } : {}),
    });
  };

  const readText = (node: Text, el: Element) => {
    if (!node.data.trim() || !checkable(el)) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = seen(el, range.getClientRects());
    if (rects.length === 0) return;
    const before = node.previousSibling ? "" : added(el, "::before");
    const after = node.nextSibling ? "" : added(el, "::after");
    // Rendered letters: "text-transform: uppercase" changes nothing that matters here.
    push(el, before + node.data + after, rects[0]!, rects[rects.length - 1]!);
  };

  const words = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 200);

  const readControl = (el: Element) => {
    if (view.controls.length >= limits.controls) {
      view.truncated = true;
      return;
    }
    const link = el.closest("a[href], area[href]");
    const input = el as HTMLInputElement;
    const html = el as HTMLElement;
    const label = el.tagName === "INPUT" ? input.value || (input.type === "submit" ? "Submit" : "") : ((html.innerText as string | undefined) ?? "").replace(/\s+/g, " ").trim() || words(el);
    const labelledBy = (el.getAttribute("aria-labelledby") ?? "")
      .split(/\s+/)
      .map((id) => (id ? document.getElementById(id) : null))
      .map((e) => (e ? words(e) : ""))
      .join(" ")
      .trim();
    const image = el.querySelector("img[alt], svg[aria-label], svg > title");
    const name = el.getAttribute("aria-label") || labelledBy || image?.getAttribute("alt") || image?.getAttribute("aria-label") || (image ? words(image) : "") || el.getAttribute("title") || "";
    if (!label && !name) return;
    let href: string | null = null;
    const raw = link?.getAttribute("href");
    if (raw != null && raw.trim() !== "" && raw.trim() !== "#") {
      try {
        href = new URL(raw, document.baseURI).href.slice(0, 2_048);
      } catch {
        href = null;
      }
    }
    view.controls.push({
      e: indexOf(el),
      label: label.slice(0, 200),
      ...(name.trim() ? { name: name.trim().slice(0, 200) } : {}),
      visible: checkable(el) && seen(el, [el, ...Array.from(el.children)].flatMap((k) => Array.from(k.getClientRects()))).length > 0,
      href,
    });
  };

  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD|SVG|OPTION|TEXTAREA|OBJECT|IFRAME|CANVAS|VIDEO|AUDIO)$/i;
  const CONTROL = 'a, area, button, summary, [role="button"], [role="link"], input[type="submit"], input[type="button"], input[type="image"]';

  const walk = (root: ParentNode & Node, host: Element) => {
    for (const node of Array.from(root.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) {
        readText(node as Text, host);
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = node as Element;
      if (++visited > limits.elements) {
        view.truncated = true;
        return;
      }
      if (SKIP.test(el.tagName)) continue;
      if (el.matches(CONTROL)) readControl(el);
      if (el.tagName === "SLOT") {
        const assigned = (el as HTMLSlotElement).assignedNodes();
        if (assigned.length > 0) {
          for (const n of assigned) {
            if (n.nodeType === Node.TEXT_NODE) readText(n as Text, el);
            else if (n instanceof Element && !SKIP.test(n.tagName)) {
              if (n.matches(CONTROL)) readControl(n);
              walk(n.shadowRoot ?? n, n);
            }
          }
          continue;
        }
      }
      if (el.shadowRoot) {
        for (const k of Array.from(el.shadowRoot.children)) deep.add(k);
        walk(el.shadowRoot, el);
      } else walk(el, el);
    }
  };
  if (document.body) walk(document.body, document.body);
  return view;
}

/** Scroll down and back up once: many pages only load or reveal content as it comes into view. */
function scrollThroughInPage(): Promise<void> {
  return new Promise((done) => {
    const step = Math.max(400, innerHeight * 0.8);
    let at = 0;
    let steps = 0;
    const next = () => {
      at += step;
      window.scrollTo(0, at);
      if (at < document.documentElement.scrollHeight && ++steps < 25) setTimeout(next, 60);
      else {
        window.scrollTo(0, 0);
        setTimeout(done, 150);
      }
    };
    next();
  });
}

const source = (fn: (...args: never[]) => unknown, ...args: unknown[]) =>
  `(() => { const __name = (fn) => fn; return (${fn.toString()})(${args.map((a) => JSON.stringify(a)).join(", ")}); })()`;

export async function scrollThrough(page: Page): Promise<void> {
  await page.evaluate(source(scrollThroughInPage)).catch(() => {});
}

/**
 * The page and its visible frames as one view. Frame content is marked
 * `deep`: it can be checked, but not watched with a selector on the page.
 */
export async function readPageView(page: Page, ignoredSelectors: readonly string[] = []): Promise<PageView> {
  const view: PageView = await page.evaluate(source(readPageInPage, LIMITS, ignoredSelectors));
  let read = 0;
  for (const frame of page.frames()) {
    if (frame === page.mainFrame() || read >= MAX_FRAMES) continue;
    try {
      const holder = await frame.frameElement();
      const box = (await holder.isVisible()) ? await holder.boundingBox() : null;
      await holder.dispose();
      if (!box || box.width < 40 || box.height < 20) continue;
      read++;
      const inner: PageView = await frame.evaluate(source(readPageInPage, LIMITS, []));
      const shift = view.elements.length;
      view.elements.push(...inner.elements.map((e) => ({ ...e, p: e.p < 0 ? -1 : e.p + shift, deep: 1 as const })));
      view.texts.push(...inner.texts.map((t) => ({ ...t, e: t.e + shift, x: t.x + box.x, ex: t.ex + box.x, y: t.y + box.y, ey: t.ey + box.y })));
      view.controls.push(...inner.controls.map((c) => ({ ...c, e: c.e + shift })));
      view.truncated ||= inner.truncated;
    } catch {
      // The frame went away or cannot be read: part of the page is unknown.
      view.truncated = true;
    }
  }
  return view;
}
