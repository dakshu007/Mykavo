import Link from "next/link";
import { CookieSettingsButton } from "@/components/analytics/cookie-banner";
import { columns, legal } from "@/components/landing/footer";
import { site, socials } from "@/config/site";
import { currentYear } from "@/lib/fresh-year";
import { Px } from "./kit";
import { MotionToggle } from "./motion-toggle";
import type { SpriteName } from "./sprites";

const SOCIAL: Record<string, SpriteName> = { LinkedIn: "logo-linkedin", Instagram: "logo-instagram", YouTube: "logo-youtube" };

/** Every link the current footer has. */
export function GardenFooter() {
  return (
    <footer className="gp-footer">
      <div className="gp-wrap">
        <div className="gp-foot-top">
          <div>
            <Link prefetch={false} href="/" aria-label="MyKavo home" className="gp-brand">
              <Px n="mark" x={1.25} />
              MyKavo
            </Link>
            <p>{site.tagline}</p>
            <p>Website monitoring and an AI site engineer, in one place.</p>
          </div>
          <ul>
            {socials.map((s) => (
              <li key={s.label}>
                <a href={s.href} target="_blank" rel="me noopener noreferrer" aria-label={`MyKavo on ${s.label}`}>
                  {SOCIAL[s.label] ? <Px n={SOCIAL[s.label]} x={1} /> : s.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div className="gp-foot-cols">
          {columns.map((c) => (
            <nav key={c.title} aria-label={c.title}>
              <h3>{c.title}</h3>
              <ul>
                {c.links.map((l) => (
                  <li key={l.label}>
                    <Link prefetch={false} href={l.href}>
                      {l.label}
                      {l.tag ? <small>{l.tag}</small> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="gp-foot-end">
          <p>© {currentYear()} MyKavo. All rights reserved.</p>
          <div>
            {legal.map((l) => (
              <Link key={l.href} prefetch={false} href={l.href}>{l.label}</Link>
            ))}
            <CookieSettingsButton />
            <MotionToggle />
          </div>
        </div>
      </div>
    </footer>
  );
}
