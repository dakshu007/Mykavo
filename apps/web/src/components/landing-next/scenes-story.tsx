import { Film } from "./film";
import { Glyph } from "./glyph";
import { at, Chip, MiniPage, Px, Stage, Walk, Win } from "./kit";

/** The films that tell the story: what MyKavo does, why, and how. All sites and numbers in them are invented. */

/* ------------------------------------------------------------------ hero -- */

const HERO = [
  { label: "Baseline", say: "You approve how the page should look. That is its baseline.", ms: 3200 },
  { label: "Scan", say: "A theme update goes live. On the next scan, MyKavo opens the page again.", ms: 3400 },
  { label: "Compare", say: "Same browser, same screen size. Every check is compared with the baseline.", ms: 3800 },
  { label: "Alert", say: "Three changes, one alert. The serious ones come first.", ms: 4000 },
  { label: "Resolve", say: "You fix it, MyKavo scans again and closes the alert.", ms: 3600 },
];

const CHECKS = [
  ["HTTP status", "200 OK", "200 OK"],
  ["Screenshot", "0% diff", "4.2% diff"],
  ["Title tag", "Trail Tent 2P", "Trail Tent 2P"],
  ["Add to cart", "visible", "missing"],
  ["Robots meta", "index", "noindex"],
] as const;

export function HeroFilm() {
  return (
    <Film beats={HERO} title="How MyKavo works, in five steps" className="s-hero" note="Illustrative example">
      <Stage>
        <Win url="aurora-outdoor.com/tents" className="s-hero-page" tag={<><Chip tone="ok" style={at(0, 1)}>Baseline</Chip><Chip tone="info" style={at(1)} className="gp-over">Live page</Chip></>}>
          <div className="s-hero-photo">
            <i className="s-hero-tent" />
            <Px n="flower-ok" x={1.5} />
          </div>
          <p className="s-hero-name">
            Trail Tent 2P <b>$289</b>
          </p>
          <p className="s-hero-text">Pitches in three minutes, sheds a storm all night.</p>
          <span className="s-hero-cart">
            <b style={at(0, 1)}>Add to cart</b>
            <b style={at(4)}>Add to cart</b>
            <em style={at(1, 4)}>Add to cart is gone</em>
          </span>
          <code className="s-hero-code">
            robots: <b style={at(0, 1)}>index</b>
            <b className="bad" style={at(1, 4)}>noindex</b>
            <b style={at(4)}>index</b>
          </code>
          <span className="s-hero-stamp gp-pop" style={at(0, 1)}>Approved</span>
          <span className="s-hero-beam" />
          <Px n="bug" x={2} className="s-hero-bug" style={at(1, 4)} />
        </Win>

        <div className="s-hero-side">
          <div className="s-hero-panel" style={at(0, 3)}>
            <p className="gp-panel-title">
              <Px n="lens" x={0.5} /> Checks on this page
            </p>
            <ul>
              {CHECKS.map(([k, a, b], i) => (
                <li key={k} style={{ transitionDelay: `${i * 90}ms` }}>
                  <span>{k}</span>
                  <b className="ok" style={at(0, a === b ? 99 : 2)}>{a}</b>
                  {a === b ? null : <b className="bad" style={at(2)}>{b}</b>}
                </li>
              ))}
            </ul>
          </div>
          <div className="s-hero-panel s-hero-alert" style={at(3, 4)}>
            <p className="gp-panel-title">
              <Px n="ic-bell" x={0.75} /> 3 changes on /tents <small>just now</small>
            </p>
            <ul>
              <li><Chip tone="bad">Critical</Chip><span>Page set to noindex</span></li>
              <li><Chip tone="bad">Critical</Chip><span>“Add to cart” button missing</span></li>
              <li><Chip tone="warn">Medium</Chip><span>4.2% of the page looks different</span></li>
            </ul>
            <p className="s-hero-sent">
              <Px n="logo-slack" x={0.75} /><Px n="ic-mail" x={0.75} /><Px n="ic-phone" x={0.75} /> grouped into one alert, not three emails
            </p>
          </div>
          <div className="s-hero-panel s-hero-done" style={at(4)}>
            <Px n="kavo-yay" x={3} />
            <p>Fixed and scanned again</p>
            <Chip tone="ok"><Glyph name="check" /> All checks match the baseline</Chip>
          </div>
        </div>
      </Stage>
    </Film>
  );
}

/* ------------------------------------------------------------ what it is -- */

const PICK = [{ label: "1", say: "", ms: 1400 }, { label: "2", say: "", ms: 900 }, { label: "3", say: "", ms: 900 }, { label: "4", say: "", ms: 2600 }];

export function PickPages() {
  return (
    <Film beats={PICK} title="" bare>
      <Stage className="s-pick" ground="day">
        <span className="s-pick-grid">
          {["/", "/blog", "/pricing", "/team", "/news", "/checkout"].map((p) => {
            const on = p === "/" ? 1 : p === "/pricing" ? 2 : p === "/checkout" ? 3 : 0;
            return (
              <span key={p} className={on ? "on" : ""} style={on ? at(on) : undefined}>
                <MiniPage />
                <small>{p}</small>
                {on ? <Px n="flag-ok" x={1.5} style={at(on)} className="gp-pop" /> : null}
              </span>
            );
          })}
        </span>
      </Stage>
    </Film>
  );
}

const STAMP = [{ label: "1", say: "", ms: 1500 }, { label: "2", say: "", ms: 1100 }, { label: "3", say: "", ms: 3000 }];

export function StampBaseline() {
  return (
    <Film beats={STAMP} title="" bare>
      <Stage className="s-stamp" ground="day">
        <Win url="/pricing"><MiniPage /></Win>
        <span className="s-stamp-mark" style={at(2)}>Approved</span>
        <Px n="ic-stamp" x={2} className="s-stamp-tool" />
        <Px n="kavo-cam" x={2} className="s-stamp-kavo" />
        <span className="s-stamp-flash" />
      </Stage>
    </Film>
  );
}

const GROUP = [{ label: "1", say: "", ms: 1900 }, { label: "2", say: "", ms: 900 }, { label: "3", say: "", ms: 3000 }];

export function GroupAlert() {
  return (
    <Film beats={GROUP} title="" bare>
      <Stage className="s-group" ground="day">
        {["Button missing", "Image moved", "noindex added", "Text changed", "Link broken"].map((t, i) => (
          <span key={t} className={`s-group-note n${i}`}>{t}</span>
        ))}
        <span className="s-group-one gp-pop" style={at(2)}>
          <Px n="ic-bell" x={1} />
          <b>5 changes, 1 alert</b>
          <Chip tone="bad">Critical</Chip>
        </span>
      </Stage>
    </Film>
  );
}

/* ----------------------------------------------------------- the problem -- */

const NIGHT = [
  { label: "All fine", say: "Four websites, all working. Everyone goes home.", ms: 2600 },
  { label: "Monday", say: "A deploy breaks the signup button. The lights go out in the first house.", ms: 2800 },
  { label: "Tuesday", say: "A plugin update hides key pages from Google. Nobody sees it.", ms: 2800 },
  { label: "Wednesday", say: "A rebuild drops Google Analytics. The data stops.", ms: 2800 },
  { label: "Friday", say: "A client edits the homepage. Now four sites are dark, and nobody knows.", ms: 3000 },
  { label: "Kavo", say: "Kavo walks the street every day and tells you the moment a light goes out.", ms: 4200 },
];

export function NightTown() {
  return (
    <Film beats={NIGHT} title="Four websites break in one week and nobody notices" className="s-night-film">
      <Stage className="s-night" ground="night">
        <Px n="moon" x={2.5} className="s-night-moon" />
        <span className="s-night-stars" />
        <div className="s-night-row">
          {["the SaaS", "the clinic", "the shop", "the client"].map((name, i) => (
            <span key={name} className="s-night-house">
              <Px n="night-off" x={3} />
              <Px n="night-on" x={3} style={at(0, i + 1)} className="gp-fade" />
              <Px n="night-on" x={3} style={{ ...at(5), transitionDelay: `${900 + i * 700}ms` }} className="gp-fade" />
              <Px n="bug" x={1.5} style={at(i + 1, 5)} className="s-night-bug gp-pop" />
              <small>{name}</small>
            </span>
          ))}
        </div>
        <span className="s-night-kavo">
          <i />
          <Px n="kavo-lamp" x={2} />
        </span>
      </Stage>
    </Film>
  );
}

/* ----------------------------------------------------------- how it works -- */

const HOW = [
  { label: "Add", say: "Kavo plants one flower for every page you pick.", ms: 3600 },
  { label: "Baseline", say: "A full snapshot of each page. You approve it.", ms: 3400 },
  { label: "Monitor", say: "Every scan compares each page with its picture. One has changed.", ms: 4000 },
  { label: "Fix", say: "One alert, you fix it, and the garden is healthy again.", ms: 4000 },
];

export const HOW_BEATS = HOW;

export function GardenStage() {
  const pages = ["/", "/pricing", "/shop", "/blog", "/contact"];
  return (
    <Stage className="s-garden" ground="day">
      <Px n="cloud1" x={2} className="s-garden-c1" />
      <Px n="cloud2" x={2} className="s-garden-c2" />
      <div className="s-garden-row">
        {pages.map((p, i) => {
          const broken = p === "/shop";
          return (
            <span key={p} className="s-garden-plot" style={{ "--d": `${i * 260}ms` } as React.CSSProperties}>
              <span className="s-garden-photo gp-pop" style={{ ...at(1, 3), transitionDelay: `${i * 220}ms` }}>
                <Px n="flower-ok" x={1} />
              </span>
              <Px n="flower-ok" x={3} className="s-garden-flower" style={broken ? at(0, 2) : undefined} />
              {broken ? <Px n="flower-bad" x={3} className="s-garden-swap gp-fade" style={at(2, 3)} /> : null}
              {broken ? <Px n="flower-ok" x={3} className="s-garden-swap gp-pop" style={{ ...at(3), transitionDelay: "1.4s" }} /> : null}
              <small>{p}</small>
            </span>
          );
        })}
      </div>
      <span className="s-garden-kavo">
        <Px n="kavo-water" x={2.5} style={at(0, 1)} className="gp-fade" />
        <Px n="kavo-cam" x={2.5} style={at(1, 2)} className="gp-fade" />
        <Px n="kavo-look" x={2.5} style={at(2, 3)} className="gp-fade" />
        <Px n="kavo-water" x={2.5} style={at(3)} className="gp-fade" />
      </span>
      <span className="s-garden-alert gp-pop" style={{ ...at(2), transitionDelay: "1.5s" }}>
        <Px n="ic-bell" x={0.75} />
        <span>
          <b>1 change on /shop</b>
          <small style={at(2, 3)}>Baseline and current, side by side</small>
          <small style={at(3)} className="ok">Fixed and closed</small>
        </span>
      </span>
    </Stage>
  );
}

/* -------------------------------------------------- before and after: a week -- */

const WEEK = [
  { label: "02:14", say: "Monday, 02:14. A deploy breaks the checkout on both sites.", ms: 2800 },
  { label: "02:20", say: "With MyKavo, the deploy check sends an alert six minutes later.", ms: 3000 },
  { label: "02:41", say: "It is fixed by 02:41. Broken for 27 minutes.", ms: 3000 },
  { label: "Tue, Wed", say: "Without MyKavo, the checkout stays broken all Tuesday and Wednesday.", ms: 2800 },
  { label: "Thu 10:30", say: "A customer finds it on Thursday and writes an angry email. 3 days, 8 hours.", ms: 4600 },
];

export function WeekRace() {
  return (
    <Film beats={WEEK} title="The same broken checkout, with and without MyKavo" note="Illustrative timings, with a deploy check. Scheduled scans catch it on their next run.">
      <Stage className="s-week">
        <div className="s-week-days">
          {["Mon", "Tue", "Wed", "Thu", "Fri"].map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="s-week-lane">
          <p><b>Without MyKavo</b> <span style={at(4)} className="gp-pop big bad">3 days, 8 hours</span></p>
          <div className="s-week-track">
            <i className="without" />
            <Px n="bug" x={2} className="s-week-bug" />
            <span className="s-week-mail gp-pop" style={at(4)}>
              <Px n="ic-mail" x={1} />
              <span><small>Thu 10:30</small>“Checkout is broken??”</span>
            </span>
          </div>
        </div>
        <div className="s-week-lane">
          <p><b>With MyKavo</b> <span style={at(2)} className="gp-pop big ok">27 minutes</span></p>
          <div className="s-week-track">
            <i className="with" />
            <Px n="bug" x={2} className="s-week-bug" style={at(0, 2)} />
            <Px n="kavo-yay" x={1.5} className="s-week-kavo gp-pop" style={at(2)} />
            <span className="s-week-steps">
              <span style={at(0)} className="gp-pop"><b>02:14</b> Deploy breaks it</span>
              <span style={at(1)} className="gp-pop"><b>02:20</b> MyKavo alert</span>
              <span style={at(2)} className="gp-pop"><b>02:41</b> Fixed</span>
            </span>
          </div>
        </div>
      </Stage>
    </Film>
  );
}

/* ----------------------------------------------------- agencies: the village -- */

const VILLAGE = [
  { label: "All healthy", say: "Every client website on one street. Green flags mean healthy.", ms: 3000 },
  { label: "One breaks", say: "aurora-outdoor.com goes red. You see it before the client does.", ms: 3000 },
  { label: "What broke", say: "Three critical changes, with proof for each one.", ms: 4000 },
  { label: "Fixed", say: "Fixed, scanned again, and the flag is green.", ms: 3000 },
  { label: "Report", say: "On the first of the month, every client gets a report in your brand.", ms: 3600 },
];

const CLIENTS: [string, "red" | "blue" | "green" | "purple"][] = [
  ["northwinddental.com", "blue"],
  ["bloomandroot.shop", "green"],
  ["harborlaw.co", "purple"],
  ["aurora-outdoor.com", "red"],
  ["lumen-studio.io", "blue"],
  ["pinecrestbakery.com", "green"],
];

export function ClientVillage() {
  return (
    <Film beats={VILLAGE} title="Six client websites on one street" note="Illustrative, invented client sites">
      <Stage className="s-village" ground="day">
        <Px n="cloud2" x={2} className="s-village-c1" />
        <Px n="cloud1" x={2} className="s-village-c2" />
        <div className="s-village-row">
          {CLIENTS.map(([site, colour], i) => {
            const hit = site.startsWith("aurora");
            return (
              <span key={site} className={`s-village-house ${hit ? "hit" : ""}`}>
                <Px n="flag-ok" x={1.5} className="s-village-flag gp-fade" style={hit ? at(0, 1) : undefined} />
                {hit ? <Px n="flag-bad" x={1.5} className="s-village-flag gp-pop" style={at(1, 3)} /> : null}
                {hit ? <Px n="flag-ok" x={1.5} className="s-village-flag gp-pop" style={at(3)} /> : null}
                <Px n={`house-${colour}`} x={2} />
                <Px n="ic-report" x={1} className="s-village-report gp-pop" style={{ ...at(4), transitionDelay: `${i * 160}ms` }} />
                <small>{site}</small>
              </span>
            );
          })}
        </div>
        <Walk className="s-village-kavo" />
        <div className="s-village-card gp-pop" style={at(2, 3)}>
          <p>aurora-outdoor.com <Chip tone="bad">3 critical</Chip></p>
          <ul>
            <li>“Add to cart” button missing<small>/tents, conversion</small></li>
            <li>Page set to noindex<small>/tents, SEO</small></li>
            <li>/checkout returns 500<small>/checkout, availability</small></li>
          </ul>
        </div>
        <Chip tone="ok" className="s-village-ok gp-pop" style={at(3, 4)}><Glyph name="check" /> Deploy verified, v2.4</Chip>
        <Chip tone="info" className="s-village-ok gp-pop" style={at(4)}>Monthly reports sent to 6 clients, your brand</Chip>
      </Stage>
    </Film>
  );
}
