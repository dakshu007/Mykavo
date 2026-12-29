import type { CSSProperties } from "react";
import { CHANGE_CATEGORIES, type ChangeCategoryKey } from "@/config/change-categories";
import { Film } from "./film";
import { Glyph } from "./glyph";
import { at, Chip, MiniPage, Px, Stage, Win } from "./kit";
import type { SpriteName } from "./sprites";

/** The films that show one feature each. All sites and numbers in them are invented. */

/* ------------------------------------------------------------ AI insights -- */

const EXPLAIN = [
  { label: "Alert", say: "An alert arrives: a page was set to noindex.", ms: 2600 },
  { label: "Explain", say: "Press Explain this change.", ms: 1900 },
  { label: "What", say: "Kavo says what happened, in plain English.", ms: 3000 },
  { label: "Why", say: "Then why it matters to you.", ms: 4000 },
  { label: "How to fix", say: "Then the exact steps for your platform. Here, WordPress.", ms: 5600 },
];

export function ExplainFilm() {
  return (
    <Film beats={EXPLAIN} title="Kavo explains an alert" note="Illustrative alert and AI answer">
      <Stage className="s-explain">
        <div className="s-explain-alert">
          <p><Chip tone="bad">Critical</Chip><Chip>SEO</Chip><small>shop.example/pricing</small></p>
          <b>Page set to noindex</b>
          <span className="s-explain-vals">
            <span><small>Baseline</small>index, follow</span>
            <Glyph name="right" />
            <span className="bad"><small>Current</small>noindex, nofollow</span>
          </span>
          <span className="s-explain-btn">Explain this change</span>
        </div>
        <Px n="kavo-look" x={3} className="s-explain-kavo" />
        <div className="s-explain-say gp-pop" style={at(2)}>
          <p><Chip tone="ink">MyKavo AI</Chip><Chip tone="bad">Act now</Chip></p>
          <p><b>Google has been told to drop /pricing from search.</b></p>
          <p style={at(3)}><b>Why it matters.</b> A noindex tag appeared on your pricing page, likely from a plugin setting or a staging switch left on. Once Google recrawls it, the page stops showing in results.</p>
          <ol>
            <li style={at(4)}>In WordPress, open Settings, Reading and untick “Discourage search engines”.</li>
            <li style={{ ...at(4), transitionDelay: ".9s" }}>In Yoast SEO, set “Allow search engines to show this page” to Yes.</li>
            <li style={{ ...at(4), transitionDelay: "1.8s" }}>Run a manual scan in MyKavo to confirm the fix.</li>
          </ol>
        </div>
      </Stage>
    </Film>
  );
}

/* ---------------------------------------------------------- site engineer -- */

const WORKSHOP = [
  { label: "Ask", say: "You ask in your own words.", ms: 2800 },
  { label: "Look", say: "Kavo opens the live page, then plugs into your code, hosting and CMS.", ms: 4000 },
  { label: "Find", say: "It finds the cause: a noindex tag added in the last deploy.", ms: 3400 },
  { label: "Fix", say: "It prepares the change and shows it to you first.", ms: 3400 },
  { label: "Approve", say: "Nothing goes live until you press approve.", ms: 4000 },
];

export function WorkshopFilm() {
  return (
    <Film beats={WORKSHOP} title="From a question to a fix" note="Illustrative example">
      <Stage className="s-shop">
        <span className="s-shop-ask gp-pop" style={at(0)}>Why did traffic drop on /pricing?</span>
        <div className="s-shop-mid">
          <Px n="kavo-fix" x={3} />
          <div className="s-shop-plugs">
            {(
              [
                ["Live page", "ic-globe"],
                ["Code", "ic-laptop"],
                ["Hosting", "server"],
                ["CMS", "ic-page"],
              ] as [string, SpriteName][]
            ).map(([name, icon], i) => (
              <span key={name} style={{ "--in": 1, transitionDelay: `${i * 600}ms` } as CSSProperties}>
                <Px n={icon} x={icon === "server" ? 0.75 : 1} />
                {name}
              </span>
            ))}
          </div>
        </div>
        <div className="s-shop-fix gp-pop" style={at(2)}>
          <p><Px n="ic-fix" x={0.75} /> layout.html</p>
          <code><del>{'<meta name="robots" content="noindex">'}</del></code>
          <code style={at(3)}><ins>{'<meta name="robots" content="index">'}</ins></code>
          <span className="s-shop-actions" style={at(3)}>
            <b className="s-shop-approve">Approve</b>
            <Chip tone="ok" style={{ ...at(4), transitionDelay: ".9s" }} className="gp-pop"><Glyph name="check" /> Pull request opened</Chip>
          </span>
        </div>
      </Stage>
    </Film>
  );
}

/* ----------------------------------------------- eight kinds of change -- */

export const CATEGORY_ICONS: Record<ChangeCategoryKey, SpriteName> = {
  availability: "server",
  visual: "ic-picture",
  seo: "lens",
  content: "ic-page",
  links: "ic-chain",
  scripts: "ic-puzzle",
  performance: "ic-stopwatch",
  conversion: "ic-button",
};

const SEVERITY = { CRITICAL: "bad", HIGH: "warn", MEDIUM: "info" } as const;

/** What the little page looks like before and after, one drawing per kind of change. */
function Evidence({ kind, after }: { kind: ChangeCategoryKey; after?: boolean }) {
  switch (kind) {
    case "availability":
      return after ? <span className="s-ev s-ev-500"><b>500</b><Px n="bug" x={2} /></span> : <MiniPage />;
    case "visual":
      return <MiniPage mark={after ? "m-shift" : ""} />;
    case "seo":
      return (
        <span className="s-ev s-ev-serp">
          <small>aurora-outdoor.com › tents</small>
          {after ? <Px n="ic-ghost" x={1.5} /> : <><b>Trail tents for every season</b><i /><i /></>}
        </span>
      );
    case "content":
      return <span className="s-ev s-ev-text"><b>{after ? "Home" : "Simple pricing for every team"}</b><i /><i /><i /></span>;
    case "links":
      return (
        <span className="s-ev s-ev-links">
          {["/shop", "/guides", "/returns", "/size-chart"].map((l, i) => (
            <span key={l} className={after && i !== 1 ? "bad" : ""}>{l}<b>{after && i !== 1 ? "404" : "200"}</b></span>
          ))}
        </span>
      );
    case "scripts":
      return (
        <span className="s-ev s-ev-scripts">
          <Px n="ic-puzzle" x={1} />
          <Px n="ic-puzzle" x={1} />
          <Px n="ic-puzzle" x={1} className={after ? "gone" : ""} />
          <Px n="ic-puzzle" x={1} />
        </span>
      );
    case "performance":
      return (
        <span className={`s-ev s-ev-weight ${after ? "heavy" : ""}`}>
          <Px n="crate" x={after ? 2.5 : 1.5} />
          <i><b /></i>
        </span>
      );
    case "conversion":
      return <MiniPage mark={after ? "m-nobtn" : "m-btn"} />;
  }
}

export function CategoriesFilm() {
  return (
    <Film
      tabs
      title="The eight kinds of change, one example each"
      className="s-cats"
      beats={CHANGE_CATEGORIES.map((c) => ({ label: c.name, say: "Eight examples, one after another. Press any of them to stay on it.", ms: 5600 }))}
    >
      <div className="s-cats-stack">
        {CHANGE_CATEGORIES.map((c, i) => (
          <article key={c.key} className="s-cat" style={at(i, i + 1)}>
            <div className="s-cat-story">
              <p className="s-cat-top">
                <Px n={CATEGORY_ICONS[c.key]} x={CATEGORY_ICONS[c.key] === "server" || CATEGORY_ICONS[c.key] === "lens" ? 1.1 : 1.5} />
                <Chip tone={SEVERITY[c.severity]}>{c.severity.toLowerCase()}</Chip>
              </p>
              <h3>{c.headline}</h3>
              <p>{c.blurb}</p>
            </div>
            <div className="s-cat-proof">
              <p className="s-cat-field">{c.field}</p>
              <div className="s-cat-pair">
                <div className="ok">
                  <small>Baseline</small>
                  <span aria-hidden><Evidence kind={c.key} /></span>
                  <b>{c.before}</b>
                </div>
                <div className="bad">
                  <small>Current scan</small>
                  <span aria-hidden><Evidence kind={c.key} after /></span>
                  <b>{c.after}</b>
                </div>
              </div>
              <p className="s-cat-foot">{c.footnote}</p>
            </div>
          </article>
        ))}
      </div>
    </Film>
  );
}

/* --------------------------------------------------- alerts: the post office -- */

const POST = [
  { label: "Found", say: "The scan found three changes.", ms: 2600 },
  { label: "Sorted", say: "You choose what gets through. Here, critical and high. The medium one waits in your dashboard.", ms: 3600 },
  { label: "One letter", say: "The rest go into one letter, not one each.", ms: 2600 },
  { label: "Delivered", say: "Kavo delivers it everywhere your team works.", ms: 5200 },
];

const BOXES: { name: string; logo: SpriteName; desc: string; state: string; body: [string, string] }[] = [
  { name: "Email", logo: "ic-mail", desc: "Grouped digests, gated by severity", state: "Delivered", body: ["2 changes on northwind.coffee", "Critical: Checkout button missing"] },
  { name: "Slack", logo: "logo-slack", desc: "Straight into your #alerts channel", state: "Posted", body: ["#alerts", "2 changes after the latest scan, 1 critical"] },
  { name: "Discord", logo: "logo-discord", desc: "Pings where your team hangs out", state: "Pinged", body: ["MyKavo BOT", "Critical: Checkout button missing"] },
  { name: "Webhook", logo: "ic-webhook", desc: "Signed JSON to any endpoint", state: "200 OK", body: ["POST /hooks/mykavo", '{"event":"mykavo.alert"}'] },
];

export function PostOffice() {
  return (
    <Film beats={POST} title="How one alert reaches every channel" className="s-post-film" note="Illustrative example">
      <Stage className="s-post" ground="day">
        <div className="s-post-notes">
          <span className="a"><Chip tone="bad">Critical</Chip>Checkout button missing</span>
          <span className="b"><Chip tone="warn">High</Chip>Canonical URL changed</span>
          <span className="c"><Chip tone="info">Medium</Chip>Hero image changed</span>
        </div>
        <span className="s-post-letter gp-pop" style={at(2, 3)}><Px n="envelope" x={4} /></span>
        <Px n="kavo-post" x={3} className="s-post-kavo" />
        <div className="s-post-boxes">
          {BOXES.map((b, i) => (
            <span key={b.name} className="s-post-box" style={{ "--d": `${i * 450}ms` } as CSSProperties}>
              <span className="s-post-card gp-pop" style={{ ...at(3), transitionDelay: `${700 + i * 450}ms` }}>
                <b>{b.body[0]}</b>
                <small>{b.body[1]}</small>
              </span>
              <Px n="envelope" x={1.5} className="s-post-fly" />
              <Px n="mailbox" x={2.5} />
              <Px n={b.logo} x={1} className="s-post-logo" />
            </span>
          ))}
        </div>
      </Stage>
      <ul className="s-post-list">
        {BOXES.map((b) => (
          <li key={b.name}>
            <Px n={b.logo} x={1} />
            <span><b>{b.name}</b>{b.desc}</span>
          </li>
        ))}
      </ul>
    </Film>
  );
}

/* ---------------------------------------------------------- Chrome extension -- */

const TOOLBAR = [
  { label: "Open any page", say: "Browse as you always do.", ms: 2400 },
  { label: "Instant check", say: "Press Kavo. The SEO check runs right in your browser. Nothing is sent anywhere.", ms: 4200 },
  { label: "Protect it", say: "Like the website? Press Protect.", ms: 2800 },
  { label: "Monitored 24/7", say: "MyKavo now watches it around the clock.", ms: 3000 },
  { label: "You know first", say: "When something breaks, you hear it before your visitors do.", ms: 3800 },
];

export function ToolbarFilm() {
  return (
    <Film beats={TOOLBAR} title="The Chrome extension in five steps" note="Illustrative example">
      <Stage className="s-chrome">
        <Win url="northwind.coffee/shop" tag={<span className="s-chrome-btn"><Px n="mark" x={0.75} /><i /></span>}>
          <div className="s-chrome-page">
            <p><b>Northwind Coffee</b><small>Shop</small><small>Subscribe</small><small>Journal</small><small>Cart (0)</small></p>
            <h4>Small-batch coffee, roasted weekly.</h4>
            <p className="t">Single-origin beans, roasted on Mondays and shipped by Wednesday. Free delivery over $40.</p>
            <span className="s-chrome-goods"><i /><i /><i /></span>
          </div>
        </Win>
        <div className="s-chrome-pop gp-pop" style={at(1)}>
          <p className="gp-panel-title"><Px n="mark" x={0.75} /> MyKavo <small>/shop</small></p>
          <span className="s-chrome-score"><b className="gp-count" style={{ "--n": 82 } as CSSProperties} /><small>SEO health<br />In good shape</small></span>
          <ul>
            <li><Glyph name="check" className="ok" /> 11 checks passed</li>
            <li><Glyph name="cross" className="warn" /> Meta description is 38 characters</li>
            <li><Glyph name="cross" className="warn" /> 3 of 14 images have no alt text</li>
            <li><Glyph name="cross" className="bad" /> No structured data</li>
          </ul>
          <span className="s-chrome-protect">
            <b style={at(1, 3)}>Protect this website</b>
            <b style={at(3)} className="ok">Protected, watching 24/7</b>
          </span>
        </div>
        <Px n="shield" x={2.5} className="s-chrome-shield gp-pop" style={at(3)} />
        <div className="s-chrome-toast gp-pop" style={at(4)}>
          <Px n="ic-bell" x={1} />
          <span><b>northwind.coffee</b><small>The Subscribe button is missing</small></span>
        </div>
      </Stage>
    </Film>
  );
}

/* --------------------------------------------------------------- WordPress -- */

const BELT = [
  { label: "Update", say: "An update arrives: WooCommerce 9.8.1 to 9.9.0.", ms: 3000 },
  { label: "Page check", say: "Kavo opens your key pages again, one by one.", ms: 3600 },
  { label: "Found", say: "Two changes on /checkout, and the update that caused them.", ms: 4000 },
  { label: "Roll back", say: "One click puts the old version back.", ms: 3600 },
];

export function UpdateBelt() {
  return (
    <Film beats={BELT} title="A WordPress update, checked" note="Illustrative example. The page check is on Pro and Agency.">
      <Stage className="s-belt">
        <p className="s-belt-top"><Px n="logo-wordpress" x={1} /><b>MyKavo, Safe updates</b><small>northwind-coffee.test</small></p>
        <div className="s-belt-line">
          <span className="s-belt-crate">
            <Px n="crate" x={3} />
            <small>WooCommerce<br /><b>9.8.1 → 9.9.0</b></small>
          </span>
          <span className="s-belt-crate two">
            <Px n="crate" x={3} />
            <small>WordPress<br /><b>7.1</b></small>
          </span>
          <Px n="kavo-look" x={2.5} className="s-belt-kavo gp-fade" style={at(0, 3)} />
          <Px n="kavo-yay" x={2.5} className="s-belt-kavo gp-fade" style={at(3)} />
          <i className="s-belt-belt" />
        </div>
        <div className="s-belt-pages">
          {["/", "/shop", "/product/beans", "/checkout"].map((p, i) => (
            <span key={p} style={{ "--d": `${i * 600}ms` } as CSSProperties} className={p === "/checkout" ? "hit" : ""}>
              <MiniPage mark={p === "/checkout" ? "m-btn" : ""} />
              <small>{p}</small>
              <span className="s-belt-ok gp-pop" style={{ ...at(1), transitionDelay: `${500 + i * 600}ms` }}>
                {p === "/checkout" ? <Px n="bug" x={1} style={at(0, 3)} /> : <Glyph name="check" />}
                {p === "/checkout" ? <i style={at(3)}><Glyph name="check" /></i> : null}
              </span>
            </span>
          ))}
        </div>
        <p className="s-belt-verdict">
          <span className="bad gp-pop" style={at(2, 3)}><b>2 changes on /checkout</b> after WooCommerce 9.9.0</span>
          <span className="ok gp-pop" style={at(3)}><b>Rolled back to 9.8.1.</b> All pages match their baseline.</span>
        </p>
      </Stage>
    </Film>
  );
}

/* ----------------------------------------------------------------- Android -- */

const SYNC = [
  { label: "Start on the web", say: "You press Run scan on the web. The phone shows it at once.", ms: 3400 },
  { label: "Phone buzzes", say: "The scan finds something, and your phone tells you.", ms: 3400 },
  { label: "Decide anywhere", say: "You resolve it on the phone, from the train.", ms: 3200 },
  { label: "Web follows", say: "The dashboard is already up to date.", ms: 3400 },
];

export function SyncFilm() {
  return (
    <Film beats={SYNC} title="The web and the phone stay in sync" note="Illustrative example">
      <Stage className="s-sync" ground="night">
        <Win url="mykavo.app/dashboard" className="s-sync-web">
          <p><b>Overview</b><span className="s-sync-run">Run scan</span></p>
          <ul>
            <li><Chip tone="warn">High</Chip>Canonical URL changed<small>/pricing</small></li>
            <li><Chip tone="info">Medium</Chip>CTA button missing<small>/signup</small></li>
            <li className="new" style={at(1)}>
              <span><Chip tone="warn" style={at(1, 3)}>High</Chip><Chip tone="ok" style={at(3)} className="gp-over">Resolved</Chip></span>
              Hero image changed<small>/home</small>
            </li>
          </ul>
        </Win>
        <span className="s-sync-air"><i /><i /><i /><Px n="mark" x={1} /></span>
        <div className="s-sync-phone">
          <span className="s-sync-top"><small>9:41</small><small>5G</small></span>
          <b>Overview</b>
          <span className="s-sync-nums"><span><small>Open</small>2</span><span><small>Sites</small>2</span></span>
          <span className="s-sync-scan" style={at(0, 1)}>Scan running</span>
          <span className="s-sync-push gp-pop" style={at(1)}>
            <Px n="mark" x={0.75} />
            <span><b>MyKavo</b>Hero image changed on /home</span>
          </span>
          <span className="s-sync-btn" style={at(1)}>
            <b style={at(1, 2)}>Resolve</b>
            <b style={at(2)} className="ok"><Glyph name="check" /> Resolved</b>
          </span>
        </div>
      </Stage>
    </Film>
  );
}

/* ---------------------------------------------------------- client reports -- */

const PRESS = [
  { label: "Build", say: "The report writes itself from the last 30 days.", ms: 4000 },
  { label: "Brand", say: "Your logo, your colour, your name. Ours disappears.", ms: 3600 },
  { label: "Deliver", say: "Sent on the first of every month, as a live link they can save as a PDF.", ms: 4200 },
];

export function ReportPress() {
  return (
    <Film beats={PRESS} title="A client report is built, branded and sent" note="Illustrative report, invented agency and numbers">
      <Stage className="s-report">
        <div className="s-report-sheet">
          <p className="s-report-brand">
            <span style={at(0, 1)}><Px n="mark" x={0.75} /> MyKavo report</span>
            <span style={at(1)}><i>NS</i> Northstar Studio</span>
          </p>
          <small>aurora-outdoor.com, September</small>
          <span className="s-report-nums">
            <span><small>Uptime</small><b>99.98%</b></span>
            <span><small>Avg response</small><b>312 ms</b></span>
            <span><small>Changes caught</small><b className="gp-count" style={{ "--n": 7 } as CSSProperties} /></span>
            <span><small>Scans run</small><b className="gp-count" style={{ "--n": 30 } as CSSProperties} /></span>
          </span>
          <span className="s-report-bars">
            {["Performance", "Accessibility", "Best practices", "SEO"].map((k, i) => (
              <span key={k}><small>{k}</small><i><b style={{ "--w": `${[91, 97, 96, 100][i]}%`, transitionDelay: `${i * 200}ms` } as CSSProperties} /></i></span>
            ))}
          </span>
          <small>SSL certificate: valid, 71 days left</small>
        </div>
        <span className="s-report-swatches gp-pop" style={at(1, 2)}>
          <small>Your brand</small>
          <span><i /><i /><i /></span>
          northstar-logo.svg
        </span>
        <Px n="kavo-post" x={3} className="s-report-kavo gp-pop" style={at(2)} />
        <span className="s-report-inbox gp-pop" style={at(2)}>
          <b>aurora-outdoor.com website report</b>
          <small>Prepared by Northstar Studio. Uptime 99.98%, 7 changes caught.</small>
          <Chip tone="info">View the full report</Chip>
        </span>
      </Stage>
    </Film>
  );
}

/* --------------------------------------------------------------- site audit -- */

const CRAWL = [
  { label: "Crawl", say: "Kavo walks through every page it can reach.", ms: 3800 },
  { label: "Score", say: "You get one health score.", ms: 3000 },
  { label: "Sort", say: "Errors first, then warnings, then notices.", ms: 3800 },
  { label: "How to fix", say: "Each issue tells you what it means and how to fix it.", ms: 4400 },
];

const ISSUES = [
  ["bad", "4XX page", 7],
  ["bad", "Broken internal link", 12],
  ["warn", "Missing meta description", 23],
  ["warn", "Duplicate title", 9],
  ["info", "Title too long", 31],
] as const;

export function AuditFilm() {
  return (
    <Film beats={CRAWL} title="A site audit, from crawl to fix" note="Illustrative audit report">
      <Stage className="s-audit">
        <div className="s-audit-map">
          {Array.from({ length: 15 }, (_, i) => (
            <span key={i} style={{ "--d": `${i * 190}ms` } as CSSProperties} className={[3, 8, 11].includes(i) ? "bad" : [5, 9].includes(i) ? "warn" : ""}>
              <i /><i /><i />
            </span>
          ))}
          <Px n="kavo-look" x={2.5} className="s-audit-kavo" />
        </div>
        <div className="s-audit-side">
          <p className="s-audit-score">
            <b className="gp-count" style={{ "--n": 74 } as CSSProperties} />
            <span>Health score<small>214 pages crawled</small></span>
          </p>
          <ul>
            {ISSUES.map(([tone, name, n], i) => (
              <li key={name} style={{ ...at(2), transitionDelay: `${i * 180}ms` }}>
                <i className={tone} />{name}<b>{n}</b>
              </li>
            ))}
          </ul>
        </div>
        <div className="s-audit-fix gp-pop" style={at(3)}>
          <p><Px n="ic-chain-broken" x={1} /><b>Broken internal link</b><Chip tone="bad">12 URLs</Chip></p>
          <p>Links on your pages point to URLs that return 404, so visitors and crawlers hit a dead end.</p>
          <p className="ok"><b>How to fix.</b> Point each link at the live page, or remove it.</p>
          <code>/blog/spring-roast → 404</code>
        </div>
      </Stage>
    </Film>
  );
}

/* ----------------------------------------------------------- search console -- */

const RANK = [
  { label: "Connect", say: "One click connects Google Search Console. Read only.", ms: 2600 },
  { label: "Sync", say: "Clicks, queries and pages arrive every day.", ms: 3200 },
  { label: "Drop", say: "Clicks fall 38% on September 12.", ms: 3000 },
  { label: "Why", say: "MyKavo shows what changed on the page two days before.", ms: 3800 },
  { label: "Prioritize", say: "Then it ranks every fix by the traffic it can win back.", ms: 4600 },
];

export function ConsoleFilm() {
  return (
    <Film beats={RANK} title="Why the traffic dropped" note="Illustrative data, example store">
      <Stage className="s-gsc">
        <p className="s-gsc-top">
          <Px n="logo-googlesearchconsole" x={1} />
          <b>Northwind Coffee</b>
          <Chip tone="ok" style={at(1)}><Glyph name="check" /> Synced</Chip>
        </p>
        <div className="s-gsc-nums">
          <span><small>Clicks, 28 days</small><b>1,400</b></span>
          <span><small>Impressions</small><b>84,220</b></span>
          <span><small>Average CTR</small><b>1.7%</b></span>
          <span><small>Average position</small><b>6.4</b></span>
        </div>
        <div className="s-gsc-chart">
          <svg viewBox="0 0 400 120" preserveAspectRatio="none">
            <path className="l1" d="M0 52h20v-8h20v6h20v-12h20v4h20v-10h20v8h20v-12h20v6h20v-8h20v10h20v-6h20v4h20" />
            <path className="l2" d="M260 38v26h20v14h20v8h20v-4h20v6h20v-2h40" />
          </svg>
          <span className="s-gsc-flag gp-pop" style={at(2)}><Chip tone="bad">38% fewer clicks</Chip><small>Sep 12</small></span>
          <span className="s-gsc-why gp-pop" style={at(3)}>
            <Px n="bug" x={1.5} />
            <span><b>Title tag changed</b><small>/shop, 2 days before the drop</small></span>
          </span>
        </div>
        <ol className="s-gsc-list">
          {(
            [
              ["/subscriptions", "Clicks dropped by 157. Compare the page with its baseline.", "17,640"],
              ["/shop", "12,442 impressions with no meta description.", "12,442"],
              ["/brew-guides/pour-over", "Ranks 4.2 with only 1.1% CTR.", "8,905"],
            ] as const
          ).map(([page, why, n], i) => (
            <li key={page} style={{ ...at(4), transitionDelay: `${i * 260}ms` }}>
              <i>{i + 1}</i><span><b>{page}</b><small>{why}</small></span><em>{n}<small>impressions</small></em>
            </li>
          ))}
        </ol>
      </Stage>
    </Film>
  );
}

/* ----------------------------------------------------- everywhere: the street -- */

export const STREET_BEATS = [
  { label: "Web", say: "The home base: every website, every change, with proof.", ms: 3000 },
  { label: "WordPress", say: "Inside your WordPress admin, next to your updates.", ms: 3000 },
  { label: "Chrome", say: "In your browser, on the page you are looking at.", ms: 3000 },
  { label: "Android", say: "In your pocket, with a push when something breaks.", ms: 3000 },
  { label: "Claude & ChatGPT", say: "In your AI assistant. Ask what changed, in plain words.", ms: 3400 },
];
