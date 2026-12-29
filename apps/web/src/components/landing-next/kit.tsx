/* eslint-disable @next/next/no-img-element -- pixel sprites of a few hundred bytes; the image optimizer would blur and enlarge them. */
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Glyph, type GlyphName } from "./glyph";
import { SPRITES, type SpriteName } from "./sprites";

/** On screen from beat `on` until just before beat `off` (see film.tsx). */
export function at(on: number, off = 99, more?: CSSProperties): CSSProperties {
  return { "--in": on, "--out": off, ...more } as CSSProperties;
}

/** A pixel sprite, drawn at a whole multiple of its own size. */
export function Px({
  n,
  x = 1.5,
  className = "",
  style,
  eager = false,
}: {
  n: SpriteName;
  /** How many screen pixels one drawn pixel takes. */
  x?: number;
  className?: string;
  style?: CSSProperties;
  eager?: boolean;
}) {
  const [w, h] = SPRITES[n];
  return (
    <img
      src={`/landing/${n}.png`}
      alt=""
      width={Math.round(w * x)}
      height={Math.round(h * x)}
      loading={eager ? undefined : "lazy"}
      decoding="async"
      className={`gp-px ${className}`}
      style={style}
    />
  );
}

/** Kavo, walking on the spot: two frames, stepped in CSS. */
export function Walk({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden className={`gp-walk ${className}`} style={style} />;
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="gp-eyebrow">{children}</p>;
}

/** A highlighted phrase in a heading: a pixel brush stroke underneath. */
export function Hi({ children }: { children: ReactNode }) {
  return <em className="gp-hi">{children}</em>;
}

export function Head({
  eyebrow,
  children,
  text,
  left = false,
  id,
}: {
  eyebrow: string;
  children: ReactNode;
  text?: ReactNode;
  left?: boolean;
  id?: string;
}) {
  return (
    <div className={left ? "gp-head gp-head-left" : "gp-head"}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 id={id}>{children}</h2>
      {text ? <p className="gp-lead">{text}</p> : null}
    </div>
  );
}

type Tone = "yellow" | "white" | "ink";

/** A button that looks like a block you can press. */
export function Btn({
  href,
  children,
  tone = "yellow",
  glyph = "right",
  className = "",
}: {
  href: string;
  children: ReactNode;
  tone?: Tone;
  glyph?: GlyphName | null;
  className?: string;
}) {
  const signup = href.startsWith("/signup?");
  const body = (
    <>
      {children}
      {glyph ? <Glyph name={glyph} /> : null}
    </>
  );
  const cls = `gp-btn gp-btn-${tone} ${className}`;
  if (href.startsWith("#")) return <a href={href} className={cls}>{body}</a>;
  return (
    // Signup is noindex and every `from` makes a new address: keep crawlers on the content.
    <Link prefetch={false} href={href} rel={signup ? "nofollow" : undefined} className={cls}>
      {body}
    </Link>
  );
}

/** The main action: opens Google sign-in, the fastest way in. */
export function StartBtn({ from, children = "Start monitoring free", className = "" }: { from: string; children?: ReactNode; className?: string }) {
  return (
    <Btn href={`/signup?provider=google&from=${from}`} className={className}>
      {children}
    </Btn>
  );
}

export function More({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link prefetch={false} href={href} className="gp-more">
      {children}
      <Glyph name="right" />
    </Link>
  );
}

export function Ticks({ items }: { items: readonly string[] }) {
  return (
    <ul className="gp-ticks">
      {items.map((t) => (
        <li key={t}>
          <span aria-hidden>
            <Glyph name="check" />
          </span>
          {t}
        </li>
      ))}
    </ul>
  );
}

export function Chip({ tone = "plain", children, style, className = "" }: { tone?: "plain" | "ok" | "bad" | "warn" | "info" | "ink"; children: ReactNode; style?: CSSProperties; className?: string }) {
  return (
    <span className={`gp-chip gp-chip-${tone} ${className}`} style={style}>
      {children}
    </span>
  );
}

/** A browser window in the pixel world. */
export function Win({ url, children, className = "", style, tag }: { url: string; children: ReactNode; className?: string; style?: CSSProperties; tag?: ReactNode }) {
  return (
    <div className={`gp-win ${className}`} style={style}>
      <div className="gp-win-bar">
        <i />
        <i />
        <i />
        <span>{url}</span>
        {tag}
      </div>
      <div className="gp-win-body">{children}</div>
    </div>
  );
}

/** The picture area of a film. Its words are repeated in the captions, so screen readers skip it. */
export function Stage({ children, className = "", ground }: { children: ReactNode; className?: string; ground?: "day" | "night" }) {
  return (
    <div className={`gp-stage ${className}`} aria-hidden>
      {children}
      {ground ? <span className={`gp-ground gp-ground-${ground}`} /> : null}
    </div>
  );
}

/** An imaginary web page, small: enough to see what changed on it. */
export function MiniPage({ mark = "", children }: { mark?: string; children?: ReactNode }) {
  return (
    <span className={`gp-mini ${mark}`}>
      <span className="gp-mini-top"><i /><i /><i /></span>
      <span className="gp-mini-hero" />
      <span className="gp-mini-line" />
      <span className="gp-mini-line" />
      <span className="gp-mini-btn" />
      {children}
    </span>
  );
}
