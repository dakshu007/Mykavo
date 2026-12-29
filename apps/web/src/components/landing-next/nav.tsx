"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { SitePromoBar } from "@/components/landing/campaign-announcement";
import { ASSISTANTS, COMPANY, GROUPS, PLATFORMS, TOP_LINKS, type NavGroup, type NavLink } from "@/config/site-nav";
import { Glyph } from "./glyph";
import { Px, StartBtn } from "./kit";

const PANEL: NavGroup[] = [
  { title: "By platform", links: PLATFORMS },
  ...GROUPS,
  { title: "With AI assistants", links: ASSISTANTS },
  { title: "Company", links: COMPANY },
];

/** The header: the same links as the current site's menu, in the garden's look. */
export function GardenNav() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const close = () => setOpen(false);
  const link = (l: NavLink) => (
    <Link prefetch={false} href={l.href} onClick={close}>
      {l.label}
      {l.badge ? <small>{l.badge}</small> : null}
    </Link>
  );

  return (
    <>
      <div className="gp-plain">
        <SitePromoBar />
      </div>
      <div aria-hidden className="h-[var(--promo-h,0px)]" />
      <header ref={root} className="gp-header" data-landing-nav>
        <div className="gp-wrap gp-header-in">
          <Link prefetch={false} href="/" aria-label="MyKavo home" className="gp-brand">
            <Px n="mark" x={1.25} eager />
            MyKavo
          </Link>
          <nav aria-label="Main" className="gp-top">
            {TOP_LINKS.map((l) => (
              <span key={l.href}>{link(l)}</span>
            ))}
            <Link prefetch={false} href="/ai-connector" className="gp-top-ai">Claude &amp; ChatGPT</Link>
          </nav>
          <div className="gp-header-end">
            <Link prefetch={false} href="/login" className="gp-login">Log in</Link>
            <StartBtn from="nav" className="gp-btn-small">Start free</StartBtn>
            <button ref={trigger} type="button" className="gp-menu" aria-expanded={open} aria-controls="gp-panel" onClick={() => setOpen((v) => !v)}>
              <span>Menu</span>
              <Glyph name={open ? "cross" : "menu"} />
            </button>
          </div>
        </div>
        <div id="gp-panel" className="gp-panel" hidden={!open}>
          <div className="gp-panel-top">
            {TOP_LINKS.map((l) => (
              <span key={l.href}>{link(l)}</span>
            ))}
            <Link prefetch={false} href="/login" onClick={close}>Log in</Link>
          </div>
          <div className="gp-panel-cols">
            {PANEL.map((g) => (
              <div key={g.title}>
                <p>{g.title}</p>
                <ul>
                  {g.links.map((l) => (
                    <li key={l.href}>{link(l)}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </header>
    </>
  );
}
