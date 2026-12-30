/**
 * Email templates (spec §27). Grouped scan summary and failure alert.
 * Plain HTML strings (no React Email dependency) - email clients need inline
 * styles anyway. All interpolated values are HTML-escaped.
 */

import { DEFAULT_COPY, fillPlaceholders, firstNameOf, pick, type EmailCopy } from "./copy";

export type Severity = "INFO" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface ChangeLine {
  severity: Severity;
  title: string;
  pagePath: string;
}

export interface ScanSummaryData {
  websiteName: string;
  websiteHost: string;
  scanTime: string;
  totalChanges: number;
  highestSeverity: Severity;
  changes: ChangeLine[];
  dashboardUrl: string;
  /**
   * Free plan only: days between MyKavo's previous check of this website and
   * this one, with where to upgrade. The changes happened sometime in that
   * gap - said honestly, it is the clearest case for daily checks.
   */
  freePlanGap?: { days: number; upgradeUrl: string } | null;
}

/** The Free-plan line under a change summary (null when the gap is under 2 days). */
export function freePlanGapNote(gap: { days: number } | null | undefined): string | null {
  if (!gap || gap.days < 2) return null;
  return `MyKavo's previous check of this website was ${gap.days} days before this one, so these changes may have been live for up to ${gap.days} days. Pro checks every day, so you would know the next morning.`;
}

export interface FailureAlertData {
  websiteName: string;
  websiteHost: string;
  scanTime: string;
  reason: string;
  dashboardUrl: string;
  /**
   * "failed" - the site could not be scanned at all.
   * "incomplete" - the pages were captured, but MyKavo could not compare them
   *   against the baseline, so this scan is not evidence that nothing changed.
   *   Worth its own wording: telling someone their scan "failed" when their
   *   site is fine sends them looking in the wrong place.
   * Defaults to "failed".
   */
  kind?: "failed" | "incomplete";
}

const SEVERITY_COLOR: Record<Severity, string> = {
  CRITICAL: "#e5484d",
  HIGH: "#f97316",
  MEDIUM: "#f59e0b",
  LOW: "#3556f4",
  INFO: "#6b7280",
};

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function label(sev: Severity): string {
  return sev.charAt(0) + sev.slice(1).toLowerCase();
}

function shell(inner: string): string {
  return `<!doctype html><html><body style="margin:0;background:#eceef4;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#16181d">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden">
    <div style="padding:24px 28px;border-bottom:1px solid #e4e7ee">
      <span style="display:inline-block;font-size:17px;font-weight:600;letter-spacing:-0.01em">MyKavo</span>
    </div>
    <div style="padding:28px">${inner}</div>
    <div style="padding:20px 28px;border-top:1px solid #e4e7ee;font-size:12px;color:#9aa1b1">
      Know what changed. Fix what matters.
    </div>
  </div></body></html>`;
}

/** White-label shell: the agency's name heads the email; MyKavo remains as
 *  a small transparency line in the footer (third-party mail must say who
 *  actually sent it - and the From domain is ours either way). */
function shellBranded(inner: string, brandName: string | null): string {
  if (!brandName) return shell(inner);
  return `<!doctype html><html><body style="margin:0;background:#eceef4;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#16181d">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden">
    <div style="padding:24px 28px;border-bottom:1px solid #e4e7ee">
      <span style="display:inline-block;font-size:17px;font-weight:600;letter-spacing:-0.01em">${esc(brandName)}</span>
    </div>
    <div style="padding:28px">${inner}</div>
    <div style="padding:20px 28px;border-top:1px solid #e4e7ee;font-size:12px;color:#9aa1b1">
      Sent via MyKavo website monitoring
    </div>
  </div></body></html>`;
}

/** Editable intro text as paragraphs: blank line = new paragraph, newline = line break. */
function paragraphs(text: string, style: string): string {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="${style}">${esc(p).replace(/\n/g, "<br/>")}</p>`)
    .join("");
}

function button(url: string, text: string): string {
  return `<a href="${esc(url)}" style="display:inline-block;background:#3556f4;color:#ffffff;text-decoration:none;font-weight:500;font-size:14px;padding:11px 22px;border-radius:9999px">${esc(text)}</a>`;
}

/**
 * A link that opens Ask Kavo with this scan's changes already typed in, so
 * the reader gets the cause and the fix in one click. Null when the
 * dashboard URL can't be parsed (the email then simply has no such link).
 */
export function askKavoUrl(dashboardUrl: string, host: string, changes: { title: string; pagePath: string }[]): string | null {
  let origin: string;
  try {
    origin = new URL(dashboardUrl).origin;
  } catch {
    return null;
  }
  const list = changes
    .slice(0, 6)
    .map((c) => `"${c.title}" (${host}${c.pagePath})`)
    .join("; ");
  const question = `MyKavo just detected these changes on ${host}: ${list}. What caused them, do they matter, and how do I fix them?`;
  return `${origin}/ask?q=${encodeURIComponent(question.slice(0, 1_500))}`;
}

export function scanSummaryEmail(data: ScanSummaryData): { subject: string; html: string; text: string } {
  const isCritical = data.highestSeverity === "CRITICAL";
  const severityWord = isCritical ? "Critical" : label(data.highestSeverity);
  const subject = `${severityWord} changes detected on ${data.websiteHost}`;
  const gapNote = freePlanGapNote(data.freePlanGap);
  const askUrl = askKavoUrl(data.dashboardUrl, data.websiteHost, data.changes);

  const rows = data.changes
    .map(
      (c) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #eef0f3;vertical-align:top;width:84px">
          <span style="display:inline-block;font-size:11px;font-weight:700;color:${SEVERITY_COLOR[c.severity]}">${label(c.severity)}</span>
        </td>
        <td style="padding:10px 0;border-bottom:1px solid #eef0f3">
          <div style="font-size:14px;font-weight:500;color:#16181d">${esc(c.title)}</div>
          <div style="font-size:12px;color:#9aa1b1;font-family:ui-monospace,Menlo,monospace">${esc(data.websiteHost + c.pagePath)}</div>
        </td>
      </tr>`,
    )
    .join("");

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:${SEVERITY_COLOR[data.highestSeverity]}">${esc(severityWord)} changes</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${data.totalChanges} change${data.totalChanges === 1 ? "" : "s"} on ${esc(data.websiteName)}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">${esc(data.websiteHost)} · scanned ${esc(data.scanTime)}</p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:24px">${rows}</table>
    ${button(data.dashboardUrl, "Review changes")}
    ${
      askUrl
        ? `<p style="margin:14px 0 0;font-size:13px;color:#5c6270">Not sure what to do? <a href="${esc(askUrl)}" style="color:#3556f4;font-weight:600;text-decoration:none">Ask Kavo, MyKavo's AI engineer, what caused it and how to fix it &rarr;</a></p>`
        : ""
    }
    ${
      gapNote && data.freePlanGap
        ? `<div style="margin:24px 0 0;padding:14px 16px;border-radius:10px;background:#f4f6ff">
      <p style="margin:0 0 8px;font-size:13px;color:#16181d">${esc(gapNote)}</p>
      <a href="${esc(data.freePlanGap.upgradeUrl)}" style="font-size:13px;font-weight:600;color:#3556f4;text-decoration:none">Get daily checks with Pro &rarr;</a>
    </div>`
        : ""
    }
  `;

  const text =
    `${severityWord} changes detected on ${data.websiteHost}\n\n` +
    `${data.totalChanges} change(s) on ${data.websiteName} (scanned ${data.scanTime}):\n` +
    data.changes.map((c) => `- [${label(c.severity)}] ${c.title} (${c.pagePath})`).join("\n") +
    `\n\nReview: ${data.dashboardUrl}` +
    (askUrl ? `\nAsk Kavo how to fix it: ${askUrl}` : "") +
    (gapNote && data.freePlanGap ? `\n\n${gapNote}\nGet daily checks with Pro: ${data.freePlanGap.upgradeUrl}` : "");

  return { subject, html: shell(inner), text };
}

// ---------- Scheduled client report delivery ----------

export interface ClientReportDeliveryData {
  websiteName: string;
  websiteHost: string;
  /** e.g. "Jul 3 - Aug 2, 2026". */
  periodLabel: string;
  /** Agency name for white-label framing; null falls back to MyKavo voice. */
  brandName: string | null;
  scansRun: number;
  totalChanges: number;
  /** Rounded percentage (0-100), or null when no checks ran. */
  uptimePercent: number | null;
  /** Average response time in ms, or null when unknown. */
  avgResponseMs: number | null;
  /** Public /r/[token] report URL - the CTA target. */
  reportUrl: string;
  /** WordPress updates in the period (count, up to 5 notes); absent for other sites. */
  wordpressUpdates?: WordPressUpdatesSummary | null;
}

/** WordPress updates the MyKavo plugin reported in a report period. */
export interface WordPressUpdatesSummary {
  count: number;
  notes: string[];
}

/** The optional "WordPress updates" block of the weekly and client reports. */
function wordpressUpdatesSection(updates: WordPressUpdatesSummary | null | undefined): { html: string; text: string[] } {
  if (!updates || updates.count <= 0) return { html: "", text: [] };
  const heading = `WordPress updates: ${updates.count}`;
  const items = updates.notes
    .map((n) => `<li style="margin:0 0 4px">${esc(n)}</li>`)
    .join("");
  const more = updates.count > updates.notes.length ? updates.count - updates.notes.length : 0;
  const html = `<div style="margin:0 0 20px">
      <p style="margin:0 0 6px;font-size:14px;font-weight:600;color:#16181d">${esc(heading)}</p>
      ${items ? `<ul style="margin:0;padding:0 0 0 18px;font-size:14px;color:#5c6270">${items}</ul>` : ""}
      ${more > 0 ? `<p style="margin:4px 0 0;font-size:13px;color:#9aa1b1">And ${more} more.</p>` : ""}
    </div>`;
  const text = [heading, ...updates.notes.map((n) => `- ${n}`), ...(more > 0 ? [`And ${more} more.`] : [])];
  return { html, text };
}

/**
 * The client-facing scheduled report email (Pro). Sent TO THE AGENCY'S
 * CLIENT, so the voice is the agency's: "prepared by {brand}" leads and
 * MyKavo appears only as a small transparency line (required for third-party
 * mail; the From address is MyKavo's domain either way).
 */
export function clientReportDeliveryEmail(
  data: ClientReportDeliveryData,
): { subject: string; html: string; text: string } {
  const from = data.brandName ?? "MyKavo";
  const subject = `${data.websiteHost} website report - ${data.periodLabel}`;

  const statRow = (label: string, value: string) => `<tr>
    <td style="padding:9px 0;border-bottom:1px solid #eef0f3;font-size:13px;color:#5c6270">${esc(label)}</td>
    <td style="padding:9px 0;border-bottom:1px solid #eef0f3;font-size:14px;font-weight:600;text-align:right;color:#16181d">${esc(value)}</td>
  </tr>`;

  const uptime = data.uptimePercent === null ? "-" : `${data.uptimePercent}%`;
  const response = data.avgResponseMs === null ? "-" : `${data.avgResponseMs} ms`;
  const changes =
    data.totalChanges === 0
      ? "None - all clear"
      : `${data.totalChanges} caught and reviewed`;
  const wpUpdates = wordpressUpdatesSection(data.wordpressUpdates);

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#5c6270">Prepared by ${esc(from)}</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">Website report for ${esc(data.websiteName)}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">${esc(data.websiteHost)} · ${esc(data.periodLabel)}</p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:24px">
      ${statRow("Uptime", uptime)}
      ${statRow("Average response time", response)}
      ${statRow("Unexpected changes", changes)}
      ${statRow("Monitoring scans run", String(data.scansRun))}
    </table>
    ${wpUpdates.html}
    ${button(data.reportUrl, "View the full report")}
  `;

  const text =
    `Website report for ${data.websiteName} (${data.periodLabel})\n` +
    `Prepared by ${from}\n\n` +
    `Uptime: ${uptime}\n` +
    `Average response time: ${response}\n` +
    `Unexpected changes: ${changes}\n` +
    `Monitoring scans run: ${data.scansRun}\n\n` +
    (wpUpdates.text.length > 0 ? `${wpUpdates.text.join("\n")}\n\n` : "") +
    `Full report: ${data.reportUrl}`;

  return { subject, html: shellBranded(inner, data.brandName), text };
}

// ---------- Deploy check verdict ----------

export interface DeployVerdictData {
  websiteName: string;
  websiteHost: string;
  scanTime: string;
  /** Caller-supplied release label from the hook body, e.g. "v2.4.1". */
  note: string | null;
  totalChanges: number;
  /** null when the deploy is clean. */
  highestSeverity: Severity | null;
  changes: ChangeLine[];
  dashboardUrl: string;
}

/**
 * Post-deploy verification verdict. Unlike scan summaries this ALWAYS sends -
 * "deploy verified" is the product moment, so a clean result gets its own
 * celebratory email rather than silence.
 */
export function deployVerdictEmail(data: DeployVerdictData): { subject: string; html: string; text: string } {
  const releaseTag = data.note ? ` (${data.note})` : "";
  const clean = data.totalChanges === 0 || data.highestSeverity === null;

  if (clean) {
    const subject = `✅ Deploy verified${releaseTag} - ${data.websiteHost} matches its baseline`;
    const inner = `
      <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#18794e">Deploy verified</p>
      <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">No unexpected changes on ${esc(data.websiteName)}</h1>
      <p style="margin:0 0 20px;font-size:14px;color:#5c6270">${esc(data.websiteHost)}${esc(releaseTag)} · checked ${esc(data.scanTime)}</p>
      <div style="background:#e6f6ee;border-radius:12px;padding:14px 16px;font-size:14px;color:#18794e;margin-bottom:24px">Every monitored page matches the approved baseline - availability, SEO tags, content, scripts, links, and visuals.</div>
      ${button(data.dashboardUrl, "Open dashboard")}
    `;
    const text =
      `Deploy verified${releaseTag} - ${data.websiteHost} matches its baseline\n\n` +
      `No unexpected changes on ${data.websiteName} (checked ${data.scanTime}).\n\n` +
      `Dashboard: ${data.dashboardUrl}`;
    return { subject, html: shell(inner), text };
  }

  const rows = data.changes
    .map(
      (c) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #eef0f3;vertical-align:top;width:84px">
          <span style="display:inline-block;font-size:11px;font-weight:700;color:${SEVERITY_COLOR[c.severity]}">${label(c.severity)}</span>
        </td>
        <td style="padding:10px 0;border-bottom:1px solid #eef0f3">
          <div style="font-size:14px;font-weight:500;color:#16181d">${esc(c.title)}</div>
          <div style="font-size:12px;color:#9aa1b1;font-family:ui-monospace,Menlo,monospace">${esc(data.websiteHost + c.pagePath)}</div>
        </td>
      </tr>`,
    )
    .join("");
  // Only LOW/INFO differences (a reworded line, a link added): the update
  // passed. "2 changes - highest Low" read like a problem to people whose
  // WordPress plugin had just auto-updated without breaking anything.
  const minorOnly = data.highestSeverity === "LOW" || data.highestSeverity === "INFO";
  if (minorOnly) {
    const n = data.totalChanges;
    const subject = `✅ Deploy verified${releaseTag} - ${data.websiteHost} looks right`;
    const inner = `
      <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#18794e">Deploy verified</p>
      <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">Nothing important changed on ${esc(data.websiteName)}</h1>
      <p style="margin:0 0 20px;font-size:14px;color:#5c6270">${esc(data.websiteHost)}${esc(releaseTag)} · checked ${esc(data.scanTime)}</p>
      <div style="background:#e6f6ee;border-radius:12px;padding:14px 16px;font-size:14px;color:#18794e;margin-bottom:20px">Availability, SEO tags, scripts and layout all match the approved baseline. ${n} minor difference${n === 1 ? "" : "s"} below - nothing you need to do.</div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:24px">${rows}</table>
      ${button(data.dashboardUrl, "Open dashboard")}
    `;
    const text =
      `Deploy verified${releaseTag} - ${data.websiteHost} looks right\n\n` +
      `Nothing important changed on ${data.websiteName} (checked ${data.scanTime}). ${n} minor difference${n === 1 ? "" : "s"}:\n` +
      data.changes.map((c) => `- [${label(c.severity)}] ${c.title} (${c.pagePath})`).join("\n") +
      `\n\nDashboard: ${data.dashboardUrl}`;
    return { subject, html: shell(inner), text };
  }

  const severityWord = label(data.highestSeverity ?? "INFO");
  const subject = `Deploy check${releaseTag}: ${data.totalChanges} change${data.totalChanges === 1 ? "" : "s"} on ${data.websiteHost} - highest ${severityWord}`;
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:${SEVERITY_COLOR[data.highestSeverity ?? "INFO"]}">Deploy check</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${data.totalChanges} change${data.totalChanges === 1 ? "" : "s"} after deploying ${esc(data.websiteName)}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">${esc(data.websiteHost)}${esc(releaseTag)} · checked ${esc(data.scanTime)}</p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:24px">${rows}</table>
    ${button(data.dashboardUrl, "Review changes")}
  `;
  const text =
    `Deploy check${releaseTag}: ${data.totalChanges} change(s) on ${data.websiteHost} - highest ${severityWord}\n\n` +
    data.changes.map((c) => `- [${label(c.severity)}] ${c.title} (${c.pagePath})`).join("\n") +
    `\n\nReview: ${data.dashboardUrl}`;
  return { subject, html: shell(inner), text };
}

// ---------- Site health alerts (uptime + SSL expiry) ----------

export interface DownAlertData {
  websiteName: string;
  websiteHost: string;
  /** Short failure description, e.g. "HTTP 503" or "request timed out". */
  reason: string;
  /** Human duration, e.g. "10+ minutes", "3h 12m". */
  downFor: string;
  dashboardUrl: string;
}

export interface RecoveryAlertData {
  websiteName: string;
  websiteHost: string;
  /** Total outage duration, e.g. "23m". */
  downFor: string;
  dashboardUrl: string;
}

export interface SslExpiryAlertData {
  websiteName: string;
  websiteHost: string;
  /** Whole days until expiry - zero or negative means already expired. */
  daysLeft: number;
  /** Formatted expiry date, e.g. "Jul 24, 2026". */
  expiresOn: string;
  dashboardUrl: string;
}

export function downAlertEmail(data: DownAlertData): { subject: string; html: string; text: string } {
  const subject = `\u{1F534} ${data.websiteHost} appears DOWN - ${data.reason} for ${data.downFor}`;
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#e5484d">Website down</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(data.websiteName)} appears to be down</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">${esc(data.websiteHost)} · down for ${esc(data.downFor)}</p>
    <div style="background:#fdeaeb;border-radius:12px;padding:14px 16px;font-size:14px;color:#b42318;margin-bottom:24px">${esc(data.reason)} - confirmed by two consecutive checks. We'll email you again when it recovers.</div>
    ${button(data.dashboardUrl, "Open dashboard")}
  `;
  const text =
    `${data.websiteHost} appears DOWN - ${data.reason} for ${data.downFor}\n\n` +
    `Confirmed by two consecutive checks. We'll email you again when it recovers.\n\n` +
    `Dashboard: ${data.dashboardUrl}`;
  return { subject, html: shell(inner), text };
}

export function recoveryAlertEmail(data: RecoveryAlertData): { subject: string; html: string; text: string } {
  const subject = `\u{2705} ${data.websiteHost} recovered - down for ${data.downFor}`;
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#16a34a">Recovered</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(data.websiteName)} is back up</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">${esc(data.websiteHost)} · total downtime ${esc(data.downFor)}</p>
    ${button(data.dashboardUrl, "Open dashboard")}
  `;
  const text =
    `${data.websiteHost} recovered - down for ${data.downFor}\n\nDashboard: ${data.dashboardUrl}`;
  return { subject, html: shell(inner), text };
}

/**
 * MyKavo monitoring itself. These two go to the operators, not to customers.
 *
 * When the worker cannot reach Postgres there are no scans, no uptime checks,
 * no alerts and no reports, and the dashboard looks entirely normal because
 * it reports what is in the database and the database stops changing. Email
 * is the only channel that still works, because Resend is an HTTPS call that
 * touches no database at all.
 */
export interface WorkerDbOutageData {
  /** Human duration, e.g. "42 minutes". */
  downFor: string;
  /** The error the probe last saw, already trimmed to something readable. */
  reason: string;
  /** True when this is a reminder about an outage already reported. */
  repeat: boolean;
  dashboardUrl: string;
}

export interface WorkerDbRecoveryData {
  downFor: string;
  dashboardUrl: string;
}

export function workerDbOutageEmail(data: WorkerDbOutageData): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = data.repeat
    ? `\u{1F534} MyKavo worker STILL cannot reach the database - ${data.downFor}`
    : `\u{1F534} MyKavo worker cannot reach the database`;
  const lead = data.repeat
    ? "This outage was already reported and is still unresolved."
    : "Nothing is being scanned, no alerts are being sent, and no sweeps are running.";
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#e5484d">Worker offline</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">The scan worker has lost its database</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">Unreachable for ${esc(data.downFor)}</p>
    <div style="background:#fdeaeb;border-radius:12px;padding:14px 16px;font-size:14px;color:#b42318;margin-bottom:16px">${esc(lead)} The dashboard will look normal throughout, because it only shows what is in the database.</div>
    <p style="margin:0 0 6px;font-size:13px;font-weight:600;color:#5c6270">What the worker last saw</p>
    <div style="background:#f4f5f7;border-radius:10px;padding:12px 14px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#3a3f4b;margin-bottom:24px;word-break:break-word">${esc(data.reason)}</div>
    ${button(data.dashboardUrl, "Open dashboard")}
  `;
  const text =
    `MyKavo worker cannot reach the database - unreachable for ${data.downFor}\n\n` +
    `${lead} The dashboard will look normal throughout, because it only shows what is in the database.\n\n` +
    `What the worker last saw:\n${data.reason}\n\n` +
    `Dashboard: ${data.dashboardUrl}`;
  return { subject, html: shell(inner), text };
}

export function workerDbRecoveryEmail(data: WorkerDbRecoveryData): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `\u{2705} MyKavo worker reconnected - database was unreachable for ${data.downFor}`;
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#16a34a">Recovered</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">The scan worker is back</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">The database was unreachable for ${esc(data.downFor)}</p>
    <div style="background:#eefaf0;border-radius:12px;padding:14px 16px;font-size:14px;color:#16653a;margin-bottom:24px">Queued work resumes automatically. Scans whose jobs died during the outage are marked failed by the recovery sweep and need running again.</div>
    ${button(data.dashboardUrl, "Open dashboard")}
  `;
  const text =
    `MyKavo worker reconnected - the database was unreachable for ${data.downFor}\n\n` +
    `Queued work resumes automatically. Scans whose jobs died during the outage are marked failed and need running again.\n\n` +
    `Dashboard: ${data.dashboardUrl}`;
  return { subject, html: shell(inner), text };
}

export interface AuditReportIssue {
  title: string;
  severity: "ERROR" | "WARNING" | "NOTICE";
  explain: string;
  fix: string;
  /** Affected URLs or occurrences across the crawl. */
  count: number;
  exampleUrl: string | null;
}

export interface AuditReportEmailData {
  host: string;
  pagesCrawled: number;
  healthScore: number;
  checkCount: number;
  errorCount: number;
  warningCount: number;
  noticeCount: number;
  /** The issues shown in full (a few); the rest stay in the dashboard. */
  issues: AuditReportIssue[];
  hidden: { types: number; errors: number; warnings: number; notices: number };
  /** Signup link that lands on adding this site. */
  fullReportUrl: string;
  /** Pricing link. */
  proUrl: string;
  proAuditPages: number;
}

const AUDIT_SEVERITY_STYLE: Record<AuditReportIssue["severity"], { label: string; color: string; bg: string }> = {
  ERROR: { label: "Error", color: "#b42318", bg: "#fdeaeb" },
  WARNING: { label: "Warning", color: "#9a3412", bg: "#fff4e5" },
  NOTICE: { label: "Notice", color: "#2a44c4", bg: "#eef1fe" },
};

const countOf = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

const AUDIT_REQUEST_NOTE =
  "You are getting this because this address was entered at mykavo.app to receive this report. We will not email you again unless you sign up.";

/** "Email me a free site audit" from the homepage: the report itself. */
export function auditReportEmail(data: AuditReportEmailData): { subject: string; html: string; text: string } {
  const subject = `Your free site audit for ${data.host}: ${data.healthScore}/100`;
  const stat = (value: number, name: string, color: string) =>
    `<td style="padding:12px 14px;background:#f4f5f7;border-radius:10px;text-align:center;width:33%"><div style="font-size:22px;font-weight:600;color:${color}">${value.toLocaleString("en-US")}</div><div style="font-size:12px;color:#5c6270">${name}</div></td>`;
  const issueHtml = data.issues
    .map((issue) => {
      const style = AUDIT_SEVERITY_STYLE[issue.severity];
      const where = issue.exampleUrl
        ? `<div style="margin-top:6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#5c6270;word-break:break-all">${esc(issue.exampleUrl)}</div>`
        : "";
      return `<div style="border:1px solid #e4e7ee;border-radius:12px;padding:14px 16px;margin-bottom:10px">
        <span style="display:inline-block;font-size:11px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${style.color};background:${style.bg};border-radius:9999px;padding:2px 9px">${style.label}</span>
        <span style="font-size:12px;color:#5c6270;margin-left:6px">${countOf(issue.count, "page")}</span>
        <div style="margin-top:8px;font-size:15px;font-weight:600">${esc(issue.title)}</div>
        <div style="margin-top:4px;font-size:14px;color:#3a3f4b">${esc(issue.explain)}</div>
        <div style="margin-top:6px;font-size:14px;color:#16181d"><strong>Fix:</strong> ${esc(issue.fix)}</div>
        ${where}
      </div>`;
    })
    .join("");
  const hiddenParts = [
    data.hidden.errors > 0 ? countOf(data.hidden.errors, "error") : null,
    data.hidden.warnings > 0 ? countOf(data.hidden.warnings, "warning") : null,
    data.hidden.notices > 0 ? countOf(data.hidden.notices, "notice") : null,
  ].filter((p): p is string => p !== null);
  const locked =
    data.hidden.types > 0
      ? `<div style="background:#fff9db;border:1px solid #f5d90a;border-radius:12px;padding:16px;margin:18px 0 8px">
          <div style="font-size:15px;font-weight:600">${countOf(data.hidden.types, "more issue type")} in your full report</div>
          <div style="margin-top:4px;font-size:14px;color:#3a3f4b">${esc(hiddenParts.join(", "))}, with every affected URL and how to fix each one. Free, no card needed.</div>
          <div style="margin-top:14px">${button(data.fullReportUrl, "See the full report free")}</div>
        </div>`
      : `<div style="margin:18px 0 8px">${button(data.fullReportUrl, "Monitor this site free")}</div>`;
  const pro = `<div style="border-top:1px solid #e4e7ee;margin-top:20px;padding-top:16px;font-size:14px;color:#3a3f4b">
      <strong>Want this every week?</strong> MyKavo Pro re-audits up to ${data.proAuditPages.toLocaleString("en-US")} pages, watches your key pages around the clock and alerts you the moment something breaks.
      <a href="${esc(data.proUrl)}" style="color:#3556f4;text-decoration:none;font-weight:500">See Pro</a>
    </div>`;
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">Free site audit</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(data.host)} scored ${data.healthScore}/100</h1>
    <p style="margin:0 0 18px;font-size:14px;color:#5c6270">We crawled ${countOf(data.pagesCrawled, "page")} and ran ${data.checkCount} technical SEO checks.</p>
    <table role="presentation" cellspacing="6" cellpadding="0" style="width:100%;margin:0 0 18px -6px"><tr>
      ${stat(data.errorCount, "Errors", "#b42318")}${stat(data.warningCount, "Warnings", "#9a3412")}${stat(data.noticeCount, "Notices", "#2a44c4")}
    </tr></table>
    ${data.issues.length > 0 ? `<p style="margin:0 0 10px;font-size:13px;font-weight:600;color:#5c6270">Fix these first</p>${issueHtml}` : `<p style="margin:0 0 10px;font-size:14px">No issues worth fixing. Nice work.</p>`}
    ${locked}
    ${pro}
    <p style="margin:20px 0 0;font-size:12px;color:#9aa1b1">${esc(AUDIT_REQUEST_NOTE)}</p>
  `;
  const textIssues = data.issues
    .map(
      (i) =>
        `- [${AUDIT_SEVERITY_STYLE[i.severity].label}] ${i.title} (${countOf(i.count, "page")})\n  ${i.explain}\n  Fix: ${i.fix}${i.exampleUrl ? `\n  Example: ${i.exampleUrl}` : ""}`,
    )
    .join("\n\n");
  const text =
    `Free site audit: ${data.host} scored ${data.healthScore}/100\n` +
    `We crawled ${countOf(data.pagesCrawled, "page")} and ran ${data.checkCount} technical SEO checks.\n` +
    `Errors: ${data.errorCount}  Warnings: ${data.warningCount}  Notices: ${data.noticeCount}\n\n` +
    (textIssues ? `Fix these first:\n\n${textIssues}\n\n` : "") +
    (data.hidden.types > 0
      ? `${countOf(data.hidden.types, "more issue type")} (${hiddenParts.join(", ")}) are in your full report, free: ${data.fullReportUrl}\n\n`
      : `Monitor this site free: ${data.fullReportUrl}\n\n`) +
    `Want this every week? MyKavo Pro re-audits up to ${data.proAuditPages.toLocaleString("en-US")} pages and alerts you the moment something breaks. ${data.proUrl}\n\n` +
    AUDIT_REQUEST_NOTE;
  return { subject, html: shell(inner), text };
}

export interface AuditUnavailableEmailData {
  host: string;
  /** Signup link that lands on adding this site. */
  monitorUrl: string;
}

/** The audit could not say anything true (blocked crawler, site down): say so plainly. */
export function auditUnavailableEmail(data: AuditUnavailableEmailData): { subject: string; html: string; text: string } {
  const subject = `We could not audit ${data.host}`;
  const body =
    "Our crawler could not read enough of the site to audit it reliably. Usually a firewall or bot protection (Cloudflare, for example) blocks automated tools, or the site was down when we tried. Rather than send you a report that might be wrong, we are sending none.";
  const next =
    "MyKavo monitors your pages with a real browser, so it works on most sites that block simple crawlers. Add the site free and see what we find.";
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#c2410c">Audit incomplete</p>
    <h1 style="margin:0 0 12px;font-size:22px;font-weight:600;letter-spacing:-0.01em">We could not audit ${esc(data.host)}</h1>
    <p style="margin:0 0 12px;font-size:14px;color:#3a3f4b">${esc(body)}</p>
    <p style="margin:0 0 20px;font-size:14px;color:#3a3f4b">${esc(next)}</p>
    ${button(data.monitorUrl, "Monitor this site free")}
    <p style="margin:20px 0 0;font-size:12px;color:#9aa1b1">${esc(AUDIT_REQUEST_NOTE)}</p>
  `;
  const text = `We could not audit ${data.host}\n\n${body}\n\n${next}\n${data.monitorUrl}\n\n${AUDIT_REQUEST_NOTE}`;
  return { subject, html: shell(inner), text };
}

export interface WorkerBackupFailedData {
  /** Which step failed: "dump", "restore check" or "off-server copy". */
  step: string;
  /** The dump file the run was working on. */
  fileName: string;
  /** What went wrong, already trimmed to something readable. */
  reason: string;
}

/** To the operators when the nightly database backup or its restore check fails. */
export function workerBackupFailedEmail(data: WorkerBackupFailedData): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `\u{1F7E0} MyKavo database backup failed (${data.step})`;
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#c2410c">Backup failed</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">Last night's database backup did not complete</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">Step: ${esc(data.step)} &middot; ${esc(data.fileName)}</p>
    <div style="background:#fff4e5;border-radius:12px;padding:14px 16px;font-size:14px;color:#9a3412;margin-bottom:16px">Monitoring is not affected. Earlier backups are still on the worker server, and the weekly full backup is also in R2. The next attempt runs tomorrow night.</div>
    <p style="margin:0 0 6px;font-size:13px;font-weight:600;color:#5c6270">What went wrong</p>
    <div style="background:#f4f5f7;border-radius:10px;padding:12px 14px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#3a3f4b;word-break:break-word">${esc(data.reason)}</div>
  `;
  const text =
    `MyKavo database backup failed (${data.step}) - ${data.fileName}\n\n` +
    `Monitoring is not affected. Earlier backups are still on the worker server, and the weekly full backup is also in R2. The next attempt runs tomorrow night.\n\n` +
    `What went wrong:\n${data.reason}`;
  return { subject, html: shell(inner), text };
}

export function sslExpiryAlertEmail(data: SslExpiryAlertData): { subject: string; html: string; text: string } {
  const expired = data.daysLeft <= 0;
  const when = expired
    ? `expired on ${data.expiresOn}`
    : `expires in ${data.daysLeft} day${data.daysLeft === 1 ? "" : "s"} (${data.expiresOn})`;
  const subject = `\u{26A0}\u{FE0F} SSL certificate for ${data.websiteHost} ${expired ? "has expired" : `expires in ${data.daysLeft} day${data.daysLeft === 1 ? "" : "s"}`}`;
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:${expired ? "#e5484d" : "#f59e0b"}">SSL certificate ${expired ? "expired" : "expiring"}</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">Certificate for ${esc(data.websiteName)} ${esc(when)}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">${esc(data.websiteHost)}</p>
    <div style="background:${expired ? "#fdeaeb" : "#fdf3e0"};border-radius:12px;padding:14px 16px;font-size:14px;color:${expired ? "#b42318" : "#92600a"};margin-bottom:24px">Renew the certificate before visitors see browser security warnings. We'll remind you daily until it's renewed.</div>
    ${button(data.dashboardUrl, "Open dashboard")}
  `;
  const text =
    `SSL certificate for ${data.websiteHost} ${when}\n\n` +
    `Renew the certificate before visitors see browser security warnings.\n\n` +
    `Dashboard: ${data.dashboardUrl}`;
  return { subject, html: shell(inner), text };
}

// ---------- Performance-drop alert (weekly Lighthouse audits) ----------

/** One audit's scores; the alert only fires when both performance scores exist. */
export interface PerformanceDropSnapshot {
  performance: number;
  accessibility: number | null;
  bestPractices: number | null;
  seo: number | null;
  lcpMs: number | null;
}

export interface PerformanceDropData {
  websiteName: string;
  websiteHost: string;
  /** Path of the audited page, e.g. "/" or "/pricing". */
  pagePath: string;
  previous: PerformanceDropSnapshot;
  current: PerformanceDropSnapshot;
  dashboardUrl: string;
}

/** "90 → 60 (-30)"; "-" when either side is unknown. */
function scoreDelta(prev: number | null, curr: number | null): string {
  if (prev === null || curr === null) return "-";
  const d = curr - prev;
  const signed = d === 0 ? "±0" : d > 0 ? `+${d}` : String(d);
  return `${prev} → ${curr} (${signed})`;
}

function fmtLcp(v: number | null): string {
  if (v === null) return "-";
  return v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`;
}

export function performanceDropEmail(data: PerformanceDropData): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `\u{1F4C9} Performance dropped on ${data.websiteHost}: ${data.previous.performance} → ${data.current.performance}`;

  const rows: [string, number | null, number | null][] = [
    ["Performance", data.previous.performance, data.current.performance],
    ["Accessibility", data.previous.accessibility, data.current.accessibility],
    ["Best Practices", data.previous.bestPractices, data.current.bestPractices],
    ["SEO", data.previous.seo, data.current.seo],
  ];

  const deltaColor = (prev: number | null, curr: number | null): string => {
    if (prev === null || curr === null || curr === prev) return "#5c6270";
    return curr < prev ? "#e5484d" : "#16a34a";
  };

  const scoreRows = rows
    .map(
      ([name, prev, curr]) => `<tr>
        <td style="padding:9px 0;border-bottom:1px solid #eef0f3;font-size:14px;color:#16181d;width:130px">${esc(name)}</td>
        <td style="padding:9px 0;border-bottom:1px solid #eef0f3;font-size:14px;font-weight:600;color:${deltaColor(prev, curr)};font-family:ui-monospace,Menlo,monospace">${esc(scoreDelta(prev, curr))}</td>
      </tr>`,
    )
    .join("");

  const lcpLine =
    data.previous.lcpMs !== null || data.current.lcpMs !== null
      ? `<p style="margin:0 0 8px;font-size:14px;color:#5c6270">Largest Contentful Paint: <span style="font-family:ui-monospace,Menlo,monospace;color:#16181d">${esc(fmtLcp(data.previous.lcpMs))} → ${esc(fmtLcp(data.current.lcpMs))}</span></p>`
      : "";

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#e5484d">Performance drop</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">Performance on ${esc(data.websiteName)} fell ${data.previous.performance} → ${data.current.performance}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270;font-family:ui-monospace,Menlo,monospace">${esc(data.websiteHost + data.pagePath)}</p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px">${scoreRows}</table>
    ${lcpLine}
    <div style="margin-top:24px">${button(data.dashboardUrl, "Open dashboard")}</div>
  `;

  const text =
    `Performance dropped on ${data.websiteHost}: ${data.previous.performance} → ${data.current.performance}\n\n` +
    `Audited page: ${data.websiteHost}${data.pagePath}\n\n` +
    rows.map(([name, prev, curr]) => `- ${name}: ${scoreDelta(prev, curr)}`).join("\n") +
    `\n- LCP: ${fmtLcp(data.previous.lcpMs)} → ${fmtLcp(data.current.lcpMs)}` +
    `\n\nDashboard: ${data.dashboardUrl}`;

  return { subject, html: shell(inner), text };
}

// ---------- Weekly client-ready report (spec §37 "client-ready reports") ----------

export interface WeeklySeverityCount {
  severity: Severity;
  count: number;
}

export interface WeeklyLighthouseScores {
  performance: number | null;
  accessibility: number | null;
  bestPractices: number | null;
  seo: number | null;
}

export interface WeeklyReportData {
  websiteName: string;
  websiteHost: string;
  /** e.g. "Jul 3 - Jul 10, 2026". */
  periodLabel: string;
  scansRun: number;
  scansFailed: number;
  totalChanges: number;
  /** Non-zero severities only, highest first. */
  changesBySeverity: WeeklySeverityCount[];
  /** Rounded percentage (0-100), or null when no checks ran. */
  uptimePercent: number | null;
  /** Average response time in ms, or null when unknown. */
  avgResponseMs: number | null;
  /** Whole days until certificate expiry, or null when unknown. */
  sslDaysLeft: number | null;
  lighthouse: WeeklyLighthouseScores | null;
  /** True when there is nothing to worry about - reassuring variant. */
  allQuiet: boolean;
  dashboardUrl: string;
  /** What was watched, shown in a quiet week. Optional for older callers. */
  watched?: { pages: number; pageChecks: number } | null;
  /** WordPress updates in the week; absent or null for other sites. */
  wordpressUpdates?: WordPressUpdatesSummary | null;
}

function statCell(value: string, caption: string): string {
  return `<td style="width:33%;padding:14px 16px;background:#f5f6fa;border-radius:12px">
    <div style="font-size:20px;font-weight:600;letter-spacing:-0.01em;color:#16181d">${esc(value)}</div>
    <div style="font-size:12px;color:#5c6270;margin-top:2px">${esc(caption)}</div>
  </td>`;
}

/**
 * Weekly summary an agency can forward to its client: uptime, scans, changes
 * by severity, SSL and Lighthouse status, with an "all quiet" variant when
 * there is nothing to report.
 */
export function weeklyReportEmail(data: WeeklyReportData): { subject: string; html: string; text: string } {
  const changesWord = data.totalChanges === 0 ? "no changes" : `${data.totalChanges} change${data.totalChanges === 1 ? "" : "s"}`;
  const subject =
    `Weekly report for ${data.websiteHost} - ${changesWord}` +
    (data.uptimePercent !== null ? `, ${data.uptimePercent}% uptime` : "");

  const severityRows = data.changesBySeverity
    .map(
      (line) => `<tr>
        <td style="padding:9px 0;border-bottom:1px solid #eef0f3;width:110px">
          <span style="display:inline-block;font-size:11px;font-weight:700;color:${SEVERITY_COLOR[line.severity]}">${label(line.severity)}</span>
        </td>
        <td style="padding:9px 0;border-bottom:1px solid #eef0f3;font-size:14px;color:#16181d">${line.count} change${line.count === 1 ? "" : "s"}</td>
      </tr>`,
    )
    .join("");

  const sslLine =
    data.sslDaysLeft === null
      ? ""
      : data.sslDaysLeft <= 0
        ? `<p style="margin:0 0 8px;font-size:14px;color:#b42318">SSL certificate has expired - renew it now.</p>`
        : data.sslDaysLeft <= 14
          ? `<p style="margin:0 0 8px;font-size:14px;color:#92600a">SSL certificate expires in ${data.sslDaysLeft} day${data.sslDaysLeft === 1 ? "" : "s"} - renewal recommended.</p>`
          : `<p style="margin:0 0 8px;font-size:14px;color:#5c6270">SSL certificate valid for another ${data.sslDaysLeft} days.</p>`;

  const lighthouseParts = data.lighthouse
    ? [
        ["Performance", data.lighthouse.performance],
        ["Accessibility", data.lighthouse.accessibility],
        ["Best Practices", data.lighthouse.bestPractices],
        ["SEO", data.lighthouse.seo],
      ]
        .filter((entry): entry is [string, number] => entry[1] !== null)
        .map(([name, score]) => `${name} ${score}`)
    : [];
  const lighthouseLine =
    lighthouseParts.length > 0
      ? `<p style="margin:0 0 8px;font-size:14px;color:#5c6270">Lighthouse: ${esc(lighthouseParts.join(" · "))}</p>`
      : "";

  const watchedLine = data.watched
    ? ` MyKavo checked ${data.watched.pages} page${data.watched.pages === 1 ? "" : "s"} on every scan, ${data.watched.pageChecks} page check${data.watched.pageChecks === 1 ? "" : "s"} in all: status, title, description, canonical, noindex, scripts, links and layout. All as approved.`
    : "";
  const quietBox = data.allQuiet
    ? `<div style="background:#e8f7ee;border-radius:12px;padding:14px 16px;font-size:14px;color:#166534;margin-bottom:20px"><b>No unexpected changes - everything looks healthy.</b>${esc(watchedLine)}</div>`
    : "";

  const scansCaption = data.scansFailed > 0 ? `scans (${data.scansFailed} failed)` : "scans run";
  const wpUpdates = wordpressUpdatesSection(data.wordpressUpdates);

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">Weekly report</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(data.websiteName)}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">${esc(data.websiteHost)} · ${esc(data.periodLabel)}</p>
    ${quietBox}
    <table style="width:100%;border-collapse:separate;border-spacing:6px 0;margin:0 -6px 20px"><tr>
      ${statCell(data.uptimePercent !== null ? `${data.uptimePercent}%` : "-", "uptime")}
      ${statCell(String(data.scansRun), scansCaption)}
      ${statCell(String(data.totalChanges), data.totalChanges === 1 ? "change detected" : "changes detected")}
    </tr></table>
    ${severityRows ? `<table style="width:100%;border-collapse:collapse;margin-bottom:20px">${severityRows}</table>` : ""}
    ${wpUpdates.html}
    ${data.avgResponseMs !== null ? `<p style="margin:0 0 8px;font-size:14px;color:#5c6270">Average response time: ${data.avgResponseMs} ms.</p>` : ""}
    ${sslLine}
    ${lighthouseLine}
    <div style="margin-top:24px">${button(data.dashboardUrl, "Open dashboard")}</div>
  `;

  const textLines = [
    `Weekly report for ${data.websiteHost} (${data.periodLabel})`,
    "",
    ...(data.allQuiet ? [`No unexpected changes - everything looks healthy.${watchedLine}`, ""] : []),
    `Uptime: ${data.uptimePercent !== null ? `${data.uptimePercent}%` : "n/a"}`,
    `Scans: ${data.scansRun} run${data.scansFailed > 0 ? `, ${data.scansFailed} failed` : ""}`,
    `Changes: ${data.totalChanges}`,
    ...data.changesBySeverity.map((line) => `- [${label(line.severity)}] ${line.count} change${line.count === 1 ? "" : "s"}`),
    ...wpUpdates.text,
    ...(data.avgResponseMs !== null ? [`Average response time: ${data.avgResponseMs} ms`] : []),
    ...(data.sslDaysLeft !== null
      ? [
          data.sslDaysLeft <= 0
            ? "SSL certificate has expired."
            : `SSL certificate valid for another ${data.sslDaysLeft} day${data.sslDaysLeft === 1 ? "" : "s"}.`,
        ]
      : []),
    ...(lighthouseParts.length > 0 ? [`Lighthouse: ${lighthouseParts.join(" · ")}`] : []),
    "",
    `Dashboard: ${data.dashboardUrl}`,
  ];

  return { subject, html: shell(inner), text: textLines.join("\n") };
}

// ---------- Workspace invites (multi-user workspaces) ----------

export interface WorkspaceInviteData {
  /** Display name of the person sending the invite. */
  inviterName: string;
  workspaceName: string;
  /** Human role label, e.g. "Admin", "Member", "Viewer". */
  roleLabel: string;
  /** Absolute accept link: {APP_URL}/invite/{token}. */
  acceptUrl: string;
  /** Whole days until the invite expires. */
  expiresInDays: number;
}

export function workspaceInviteEmail(data: WorkspaceInviteData): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `${data.inviterName} invited you to ${data.workspaceName} on MyKavo`;
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">Workspace invitation</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(data.inviterName)} invited you to ${esc(data.workspaceName)}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">You've been invited as a ${esc(data.roleLabel)}. MyKavo monitors websites for important changes and regressions - accept to see what this workspace is watching.</p>
    ${button(data.acceptUrl, "Accept invitation")}
    <p style="margin:20px 0 0;font-size:12px;color:#9aa1b1">This invitation expires in ${data.expiresInDays} day${data.expiresInDays === 1 ? "" : "s"}. If you weren't expecting it, you can safely ignore this email.</p>
  `;
  const text =
    `${data.inviterName} invited you to ${data.workspaceName} on MyKavo\n\n` +
    `You've been invited as a ${data.roleLabel}.\n\n` +
    `Accept: ${data.acceptUrl}\n\n` +
    `This invitation expires in ${data.expiresInDays} day${data.expiresInDays === 1 ? "" : "s"}. ` +
    `If you weren't expecting it, you can safely ignore this email.`;
  return { subject, html: shell(inner), text };
}

export function failureAlertEmail(data: FailureAlertData): { subject: string; html: string; text: string } {
  const incomplete = data.kind === "incomplete";
  const subject = incomplete
    ? `Scan incomplete for ${data.websiteHost} - changes were not checked`
    : `Scan failed for ${data.websiteHost}`;
  const eyebrow = incomplete ? "Scan incomplete" : "Scan failed";
  const heading = incomplete
    ? `Couldn't check ${esc(data.websiteName)} for changes`
    : `Couldn't scan ${esc(data.websiteName)}`;
  const accent = incomplete ? "#f97316" : "#e5484d";
  const panelBg = incomplete ? "#fff2e5" : "#fdeaeb";
  const panelInk = incomplete ? "#9a3412" : "#b42318";
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:${accent}">${eyebrow}</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${heading}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">${esc(data.websiteHost)} · ${esc(data.scanTime)}</p>
    <div style="background:${panelBg};border-radius:12px;padding:14px 16px;font-size:14px;color:${panelInk};margin-bottom:24px">${esc(data.reason)}</div>
    ${button(data.dashboardUrl, "Open dashboard")}
  `;
  const text = `${subject}\n${data.reason}\n\nDashboard: ${data.dashboardUrl}`;
  return { subject, html: shell(inner), text };
}

// ---------- Paid-plan renewal reminder (billing sweep) ----------

export interface RenewalReminderData {
  /** "Pro" or "Agency". */
  planName: string;
  /** Days until the current period ends (>= 0). */
  daysLeft: number;
  /** Human date the period ends, e.g. "August 16, 2026". */
  renewsOn: string;
  /** What the renewal charges: the monthly or the yearly price. */
  renewalPriceUsd: number;
  /** True when the subscription is set to cancel instead of renew. */
  cancelAtPeriodEnd: boolean;
  billingUrl: string;
}

export function renewalReminderEmail(data: RenewalReminderData): {
  subject: string;
  html: string;
  text: string;
} {
  const inDays =
    data.daysLeft <= 0
      ? "today"
      : data.daysLeft === 1
        ? "tomorrow"
        : `in ${data.daysLeft} days`;
  const subject = data.cancelAtPeriodEnd
    ? `Your MyKavo ${data.planName} access ends ${inDays} - renew now`
    : `Your MyKavo ${data.planName} plan renews ${inDays}`;
  const lead = data.cancelAtPeriodEnd
    ? `Your MyKavo subscription is about to expire - ${data.planName} access ends on ${data.renewsOn}. Renew now to keep daily scans, alerts and your full monitoring history.`
    : `Heads up: your MyKavo ${data.planName} plan renews on ${data.renewsOn} for $${data.renewalPriceUsd}. No action needed - this is just a reminder so the charge never surprises you.`;
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:${data.cancelAtPeriodEnd ? "#e5484d" : "#8a8a7a"}">${data.cancelAtPeriodEnd ? "Subscription expiring" : "Upcoming renewal"}</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${data.cancelAtPeriodEnd ? `${esc(data.planName)} access ends ${esc(inDays)}` : `${esc(data.planName)} renews ${esc(inDays)}`}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">${esc(lead)}</p>
    ${button(data.billingUrl, data.cancelAtPeriodEnd ? "Renew in Billing" : "Manage billing")}
    <p style="margin:20px 0 0;font-size:12px;color:#8a8f9c">You can change or cancel your plan anytime from the Billing page.</p>
  `;
  const text =
    `${subject}\n\n${lead}\n\nBilling: ${data.billingUrl}`;
  return { subject, html: shell(inner), text };
}

// ---------- Payment problem (a renewal or charge did not go through) ----------

export interface PaymentProblemData {
  planName: string;
  /** "failed": a charge was declined and may be retried. "on_hold": the plan was paused. */
  kind: "failed" | "on_hold";
  billingUrl: string;
}

/**
 * Sent when Dodo reports a failed charge or puts the subscription on hold.
 * Before this, a declined renewal moved the workspace to Free without a word.
 * The most common Indian cause is an autopay limit below the charge, so the
 * email says so plainly and points at the one fix: update the payment method.
 */
export function paymentProblemEmail(data: PaymentProblemData): {
  subject: string;
  html: string;
  text: string;
} {
  const subject =
    data.kind === "on_hold"
      ? `Action needed: your MyKavo ${data.planName} plan is paused`
      : `Your MyKavo ${data.planName} payment didn't go through`;
  const lead =
    data.kind === "on_hold"
      ? `We couldn't collect the payment for your ${data.planName} plan, so it is paused and your workspace is on the Free plan for now. Nothing is lost - your websites, baselines and history are all still there.`
      : `We tried to collect the payment for your ${data.planName} plan and your bank declined it. We'll try again, but it is quickest to fix it now.`;
  const why =
    "The usual reasons: the card expired, the autopay limit on the card or UPI mandate is lower than the charge, or the bank flagged it. Updating the payment method in Billing sets things right in a minute.";
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#e5484d">${data.kind === "on_hold" ? "Plan paused" : "Payment declined"}</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(subject)}</h1>
    <p style="margin:0 0 12px;font-size:14px;color:#5c6270">${esc(lead)}</p>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">${esc(why)}</p>
    ${button(data.billingUrl, "Update payment method")}
    <p style="margin:20px 0 0;font-size:12px;color:#8a8f9c">You are only ever charged your plan's price. Questions? Just reply to this email.</p>
  `;
  const text = `${subject}\n\n${lead}\n\n${why}\n\nBilling: ${data.billingUrl}`;
  return { subject, html: shell(inner), text };
}

// ---------- Welcome (sent once, when an account is created) ----------

export interface WelcomeEmailData {
  /**
   * What to call them. May be empty, junk, or an address handle - whatever
   * was stored at signup - so the caller passes it through
   * displayPersonName() first and this template only decides whether to use
   * it or fall back to a greeting with no name in it.
   */
  name: string;
  /** Absolute link to the add-website wizard. */
  addWebsiteUrl: string;
  /** Absolute link to notification settings, where email alerts are switched on. */
  alertsUrl: string;
  /** Absolute link to the docs, for the "how it works" line. */
  docsUrl: string;
  /**
   * The workspace's running Pro trial, or null. New accounts start on the
   * Free plan (no new trials since 13 Nov 2026), so this is null for them;
   * it is set only for a workspace whose trial started before then and is
   * still running. The numbers come from the caller (TRIAL_DAYS and TRIAL_MAX_WEBSITES in
   * @mykavo/shared), so this package never writes them down.
   */
  trial?: {
    /** The day it ends, already formatted, e.g. "Friday, October 24". */
    endsOn: string;
    /** Trial length in days. */
    days: number;
    /** Websites the trial covers. */
    maxWebsites: number;
  } | null;
}

/**
 * The one email a new account gets, immediately after it is created.
 *
 * Written around the first-run loop rather than around the feature list (see
 * docs/FIRST_RUN.md): the job of this email is to get somebody to add one
 * website, because an account with no website is not a user yet. Listing the
 * audit, Search Console and everything else here would recreate, in the
 * inbox, exactly the eight-entry-points problem the app was just fixed for.
 *
 * Sent on ACCOUNT CREATION, not on sign-in - a "welcome back" on every login
 * is the fastest way into somebody's spam filter.
 *
 * It also says where alerts will go. Email alerts are on by default, to
 * this address (EMAIL_ALERTS_ON_BY_DEFAULT in @mykavo/shared), so the reader
 * should know to expect them - and where the switch is if they would rather
 * route them to a teammate, Slack, or nowhere.
 *
 * New accounts start on the Free plan and get no trial block. Only a
 * workspace whose Pro trial started before trials closed (13 Nov 2026) and
 * is still running gets one, saying when it ends: for those accounts this
 * is the only email before the "3 days left" reminder.
 */
export function welcomeEmail(
  data: WelcomeEmailData,
  copy: EmailCopy = {},
): {
  subject: string;
  html: string;
  text: string;
} {
  const d = DEFAULT_COPY.welcome;
  const first = firstNameOf(data.name);
  const vars = { firstName: first };
  const subject = fillPlaceholders(pick(copy.subject, d.subject), vars);
  const headingRaw = pick(copy.heading, d.heading);
  // The default greeting has a nameless form of its own; "Welcome" alone reads cut off.
  const heading = !first && headingRaw === d.heading ? "Welcome to MyKavo" : fillPlaceholders(headingRaw, vars);
  const intro = fillPlaceholders(pick(copy.intro, d.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, d.buttonLabel ?? ""), vars);

  const steps: [string, string][] = [
    ["Add a website", "MyKavo finds your pages from robots.txt and your sitemap."],
    ["Approve the baseline", "The first scan records the known-good state of every page you pick."],
    [
      "Get told when it changes",
      "Every scan after that is compared against that baseline. You hear from us only when something matters.",
    ],
  ];

  const stepsHtml = steps
    .map(
      ([title, body], i) => `
    <tr>
      <td style="padding:0 12px 14px 0;vertical-align:top;width:26px">
        <span style="display:inline-block;width:22px;height:22px;line-height:22px;text-align:center;border-radius:9999px;background:#eaeefe;color:#3556f4;font-size:12px;font-weight:600">${i + 1}</span>
      </td>
      <td style="padding:0 0 14px;vertical-align:top">
        <p style="margin:0 0 2px;font-size:14px;font-weight:600">${esc(title)}</p>
        <p style="margin:0;font-size:13px;color:#5c6270">${esc(body)}</p>
      </td>
    </tr>`,
    )
    .join("");

  const trial = data.trial ?? null;
  const trialHeading = trial ? `Your ${trial.days}-day Pro trial is on` : null;
  const trialBody = trial
    ? `Every Pro feature on up to ${trial.maxWebsites} website${trial.maxWebsites === 1 ? "" : "s"} until ${trial.endsOn}, no card needed. ` +
      `After that your account moves to the Free plan unless you upgrade. Your websites and baselines are kept.`
    : null;

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">Welcome aboard</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 22px;font-size:14px;color:#5c6270")}
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 24px">${stepsHtml}</table>
    ${button(data.addWebsiteUrl, cta)}
    <p style="margin:22px 0 0;font-size:13px;color:#5c6270">Adding a website starts its baseline scan straight away - you will see the first results in a couple of minutes. <a href="${esc(data.docsUrl)}" style="color:#3556f4;text-decoration:none">How MyKavo works</a></p>
    ${
      trialHeading && trialBody
        ? `<div style="margin:22px 0 0;background:#eaeefe;border-radius:12px;padding:14px 16px">
      <p style="margin:0 0 4px;font-size:14px;font-weight:600">${esc(trialHeading)}</p>
      <p style="margin:0;font-size:13px;color:#5c6270">${esc(trialBody)}</p>
    </div>`
        : ""
    }
    <div style="margin:22px 0 0;background:#f4f6fb;border-radius:12px;padding:14px 16px">
      <p style="margin:0 0 4px;font-size:14px;font-weight:600">Alerts come to this address</p>
      <p style="margin:0;font-size:13px;color:#5c6270">When MyKavo finds a high or critical change, the alert lands here - one email per scan, never one per change. <a href="${esc(data.alertsUrl)}" style="color:#3556f4;text-decoration:none">Change where alerts go</a> to add a teammate or Slack, or switch email off.</p>
    </div>
    <p style="margin:16px 0 0;font-size:12px;color:#9aa1b1">You are receiving this because an account was created with this address. Just reply if you get stuck - a real person reads it.</p>
  `;

  const text =
    `${heading}\n\n${intro}\n\n` +
    steps.map(([title, body], i) => `${i + 1}. ${title} - ${body}`).join("\n") +
    `\n\n${cta}: ${data.addWebsiteUrl}\n\n` +
    `Adding a website starts its baseline scan straight away - you will see the first ` +
    `results in a couple of minutes.\n` +
    `How MyKavo works: ${data.docsUrl}\n\n` +
    (trialHeading && trialBody ? `${trialHeading.toUpperCase()}\n${trialBody}\n\n` : "") +
    `ALERTS COME TO THIS ADDRESS\n` +
    `When MyKavo finds a high or critical change, the alert lands here - one email per ` +
    `scan, never one per change. Change where alerts go (add a teammate or Slack, or ` +
    `switch email off):\n` +
    `${data.alertsUrl}\n\n` +
    `You are receiving this because an account was created with this address. ` +
    `Just reply if you get stuck - a real person reads it.`;

  return { subject, html: shell(inner), text };
}

// ---------- Activation: first website nudge ----------

export interface FirstWebsiteNudgeData {
  /** Already made presentable by the caller. May be empty. */
  name: string;
  addWebsiteUrl: string;
  docsUrl: string;
}

/** Subject line, exported because the worker de-duplicates on it. */
export const FIRST_WEBSITE_NUDGE_SUBJECT = "Your MyKavo account is ready - add your first website";

/**
 * Sent once, a day or more after signup, to an account that has not added a
 * website. An account with no website is not a user yet: MyKavo has nothing
 * to watch and so can never send the alert that shows what it is for.
 *
 * Not a sequence of "still there?" mails - that is how a sending domain
 * earns a spam-folder reputation that then swallows the real alerts. The
 * only follow-up is the Day 3 setup email, which carries an unsubscribe.
 */
export function firstWebsiteNudgeEmail(
  data: FirstWebsiteNudgeData,
  copy: EmailCopy = {},
): {
  subject: string;
  html: string;
  text: string;
} {
  const d = DEFAULT_COPY.first_website;
  const vars = { firstName: firstNameOf(data.name) };
  const subject = fillPlaceholders(pick(copy.subject, d.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, d.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, d.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, d.buttonLabel ?? ""), vars);

  const catches = [
    "A page that starts returning 404 or 500",
    "A noindex tag or canonical change that quietly drops you from Google",
    "An analytics or payment script that disappears after a deploy",
    "A signup or checkout button that goes missing",
  ];

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">One step left</p>
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 14px;font-size:14px;color:#5c6270")}
    <ul style="margin:0 0 22px;padding-left:18px;font-size:14px;color:#16181d">
      ${catches.map((c) => `<li style="margin:0 0 6px">${esc(c)}</li>`).join("")}
    </ul>
    ${button(data.addWebsiteUrl, cta)}
    <p style="margin:22px 0 0;font-size:13px;color:#5c6270">New to it? <a href="${esc(data.docsUrl)}" style="color:#3556f4;text-decoration:none">How MyKavo works</a> takes two minutes to read.</p>
    <p style="margin:16px 0 0;font-size:12px;color:#9aa1b1">If something got in the way, just reply - a real person reads it.</p>
  `;

  const text =
    `${intro}\n\n` +
    catches.map((c) => `- ${c}`).join("\n") +
    `\n\n${cta}: ${data.addWebsiteUrl}\n` +
    `How MyKavo works: ${data.docsUrl}\n\n` +
    `If something got in the way, just reply - a real person reads it.`;

  return { subject, html: shell(inner), text };
}

// ---------- Activation: baseline ready ----------

export interface BaselineReadyData {
  websiteName: string;
  websiteHost: string;
  pagesScanned: number;
  /** Dashboard link to the website. */
  websiteUrl: string;
  /** e.g. "Tuesday, September 30" - null when no scan is scheduled. */
  nextScan: string | null;
  /** "daily" | "weekly" | ... - how often it is scanned. */
  frequency: string;
  /** Where alerts for this workspace go right now. */
  alertRecipients: string[];
  alertsUrl: string;
}

/** Every baseline-ready subject starts with this; the worker de-duplicates on it. */
export const BASELINE_READY_SUBJECT_PREFIX = "Baseline ready for";

/**
 * Sent once per website, when its first baseline scan finishes. Baseline
 * scans create no change events and so send no alert - which left people
 * adding a site, closing the tab, and never learning that it worked. This
 * closes that loop: what was captured, when MyKavo looks again, and where
 * the alert will land if something changes.
 */
export function baselineReadyEmail(
  data: BaselineReadyData,
  copy: EmailCopy = {},
): {
  subject: string;
  html: string;
  text: string;
} {
  const pagesWord = `${data.pagesScanned} page${data.pagesScanned === 1 ? "" : "s"}`;
  const d = DEFAULT_COPY.baseline_ready;
  const vars = { website: data.websiteHost, websiteName: data.websiteName, pages: pagesWord };
  const subject = fillPlaceholders(pick(copy.subject, d.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, d.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, d.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, d.buttonLabel ?? ""), vars);
  const recipients = data.alertRecipients.join(", ");

  const rows: [string, string][] = [
    ["Baseline", `${pagesWord} captured and approved`],
    ["Scans", data.nextScan ? `${data.frequency}, next on ${data.nextScan}` : data.frequency],
    ["Alerts go to", recipients],
  ];

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#1f9d55">Monitoring is on</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 20px;font-size:14px;color:#5c6270")}
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 24px;border-collapse:collapse">
      ${rows
        .map(
          ([k, v]) => `<tr>
        <td style="padding:9px 0;border-top:1px solid #e4e7ee;font-size:13px;color:#5c6270;width:120px;vertical-align:top">${esc(k)}</td>
        <td style="padding:9px 0;border-top:1px solid #e4e7ee;font-size:14px;font-weight:500">${esc(v)}</td>
      </tr>`,
        )
        .join("")}
    </table>
    ${button(data.websiteUrl, cta)}
    <p style="margin:22px 0 0;font-size:13px;color:#5c6270">Want alerts in Slack too, or somewhere else? <a href="${esc(data.alertsUrl)}" style="color:#3556f4;text-decoration:none">Change where alerts go</a>.</p>
  `;

  const text =
    `${heading} - monitoring is on.\n\n${intro}\n\n` +
    rows.map(([k, v]) => `${k}: ${v}`).join("\n") +
    `\n\n${cta}: ${data.websiteUrl}\n` +
    `Change where alerts go: ${data.alertsUrl}`;

  return { subject, html: shell(inner), text };
}

// ---------- Activation: first site audit ----------

/** Subject prefix of the default first-audit email, for de-duplication before the send log. */
export const FIRST_AUDIT_SUBJECT_PREFIX = "Your first audit of ";

export interface FirstAuditData {
  name: string;
  websiteHost: string;
  pagesCrawled: number;
  checkCount: number;
  healthScore: number;
  errorCount: number;
  warningCount: number;
  noticeCount: number;
  /** The issues worth fixing first, most damaging first (at most 3). */
  issues: { title: string; severity: "ERROR" | "WARNING" | "NOTICE"; explain: string; fix: string; count: number; exampleUrl: string | null }[];
  /** Dashboard link to the full audit. */
  auditUrl: string;
}

/**
 * Sent once per website, after the automatic site audit that runs when its
 * first baseline is ready. A quiet site can go two weeks without a single
 * change, and then MyKavo looks like it did nothing; this puts real findings
 * about their own site in their inbox on day one.
 */
export function firstAuditEmail(data: FirstAuditData, copy: EmailCopy = {}): { subject: string; html: string; text: string } {
  const d = DEFAULT_COPY.first_audit;
  const vars = {
    firstName: firstNameOf(data.name),
    website: data.websiteHost,
    score: String(data.healthScore),
    pages: `${data.pagesCrawled} page${data.pagesCrawled === 1 ? "" : "s"}`,
    checks: String(data.checkCount),
  };
  const subject = fillPlaceholders(pick(copy.subject, d.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, d.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, d.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, d.buttonLabel ?? ""), vars);

  const counts: [string, number][] = [
    ["errors", data.errorCount],
    ["warnings", data.warningCount],
    ["notices", data.noticeCount],
  ];
  const issueBlocks = data.issues
    .map((i) => {
      const st = AUDIT_SEVERITY_STYLE[i.severity];
      return `<div style="border:1px solid #e4e7ee;border-radius:12px;padding:14px 16px;margin:0 0 10px">
      <p style="margin:0 0 6px;font-size:12px"><span style="background:${st.bg};color:${st.color};border-radius:6px;padding:2px 8px;font-weight:600">${st.label}</span> <span style="color:#5c6270">${i.count} affected</span></p>
      <p style="margin:0 0 4px;font-size:15px;font-weight:600;color:#16181d">${esc(i.title)}</p>
      <p style="margin:0 0 6px;font-size:13px;color:#5c6270">${esc(i.explain)}</p>
      <p style="margin:0;font-size:13px;color:#16181d"><b>Fix:</b> ${esc(i.fix)}</p>
      ${i.exampleUrl ? `<p style="margin:6px 0 0;font-size:12px;color:#5c6270;word-break:break-all">e.g. ${esc(i.exampleUrl)}</p>` : ""}
    </div>`;
    })
    .join("");
  const noIssues = `<div style="background:#e8f7ee;border-radius:12px;padding:14px 16px;font-size:14px;color:#166534;margin-bottom:20px">No errors found. That's rare: the site is in good shape.</div>`;

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">First audit</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 18px;font-size:14px;color:#5c6270")}
    <table style="width:100%;border-collapse:separate;border-spacing:6px 0;margin:0 -6px 20px"><tr>
      ${counts
        .map(
          ([label, n]) =>
            `<td style="background:#f4f5f9;border-radius:12px;padding:12px;text-align:center"><div style="font-size:20px;font-weight:600;color:#16181d">${n}</div><div style="font-size:12px;color:#5c6270">${label}</div></td>`,
        )
        .join("")}
    </tr></table>
    ${data.issues.length ? issueBlocks : noIssues}
    <div style="margin-top:20px">${button(data.auditUrl, cta)}</div>
  `;
  const text =
    `${heading}\n\n${intro}\n\n` +
    counts.map(([l, n]) => `${n} ${l}`).join(" · ") +
    "\n\n" +
    (data.issues.length
      ? data.issues.map((i) => `- ${i.title} (${i.count} affected): ${i.explain} Fix: ${i.fix}`).join("\n")
      : "No errors found.") +
    `\n\n${cta}: ${data.auditUrl}`;
  return { subject, html: shell(inner), text };
}

// ---------- Activation: finish connecting WordPress ----------

export interface WordPressConnectData {
  name: string;
  /** The WordPress site's domain, e.g. "example.com". */
  siteHost: string;
  /** The MyKavo website it matches, when the site is already monitored. */
  websiteName: string | null;
  /** The plugin's screen in that site's wp-admin. */
  pluginUrl: string;
}

/**
 * Sent once to someone who pressed Connect in the WordPress plugin and never
 * approved it. The usual reason: the site was not in MyKavo yet, so the
 * consent screen asked them to add it first, and after adding it nothing
 * told them to go back and press Connect again. The steps are the same
 * either way, because pressing Connect now walks through adding the site
 * and comes back to the approval on its own.
 */
export function wordpressConnectEmail(
  data: WordPressConnectData,
  copy: EmailCopy = {},
): {
  subject: string;
  html: string;
  text: string;
} {
  const d = DEFAULT_COPY.wordpress_connect;
  const vars = { firstName: firstNameOf(data.name), site: data.siteHost };
  const subject = fillPlaceholders(pick(copy.subject, d.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, d.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, d.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, d.buttonLabel ?? ""), vars);

  const steps = [
    'In your WordPress admin, open MyKavo in the left menu and click "Connect to MyKavo".',
    data.websiteName
      ? `On the MyKavo page that opens, ${data.websiteName} is already selected. Click Connect.`
      : `MyKavo asks you to add ${data.siteHost} first. It takes about a minute, and you come straight back to approve the connection.`,
    "You are taken back to WordPress, and the plugin shows your site's status and changes.",
  ];

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">WordPress plugin</p>
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 14px;font-size:14px;color:#5c6270")}
    <ol style="margin:0 0 22px;padding-left:20px;font-size:14px;color:#16181d">
      ${steps.map((t) => `<li style="margin:0 0 8px">${esc(t)}</li>`).join("")}
    </ol>
    ${button(data.pluginUrl, cta)}
    <p style="margin:22px 0 0;font-size:13px;color:#5c6270">If WordPress says the link expired, click Connect to MyKavo once more. It starts a fresh one.</p>
    <p style="margin:16px 0 0;font-size:12px;color:#9aa1b1">Stuck anywhere? Just reply - a real person reads it.</p>
  `;

  const text =
    `${intro}\n\n` +
    steps.map((t, i) => `${i + 1}. ${t}`).join("\n") +
    `\n\n${cta}: ${data.pluginUrl}\n\n` +
    `If WordPress says the link expired, click Connect to MyKavo once more. It starts a fresh one.\n` +
    `Stuck anywhere? Just reply - a real person reads it.`;

  return { subject, html: shell(inner), text };
}

// ---------- Android app access approved ----------

export interface AppAccessApprovedData {
  /** Already made presentable by the caller. May be a fallback label. */
  name: string;
  /**
   * Absolute link to the dashboard download page, with the auto-start flag.
   * Signing in is required, so this lands on /login?next=... for a signed-out
   * reader and comes straight back here afterwards.
   */
  downloadUrl: string;
  /** The address the request was made with - the one they must sign in as. */
  email: string;
}

/**
 * "Your MyKavo Android app is ready."
 *
 * The one email in the app-access flow. It has a job beyond celebrating: it
 * has to say WHICH account to sign in with. Access is granted to an address,
 * and somebody who requested with a work address and then signs in with a
 * personal one sees no download and concludes the approval never happened.
 * So the address is printed, in the email, next to the button.
 */
export function appAccessApprovedEmail(data: AppAccessApprovedData): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = "Your MyKavo Android app is ready to download";
  const first = data.name.trim().split(/\s+/)[0] ?? "";
  const greeting = first ? `Good news, ${esc(first)}` : "Good news";
  const greetingText = first ? `Good news, ${first}` : "Good news";

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">Android app approved</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${greeting} - your app is ready</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">MyKavo for Android is approved for your account. Open the link below and the download starts on its own, on your phone or your desktop.</p>
    ${button(data.downloadUrl, "Download the Android app")}
    <div style="margin:22px 0 0;background:#f4f6fb;border-radius:12px;padding:14px 16px">
      <p style="margin:0 0 4px;font-size:14px;font-weight:600">Sign in with this address</p>
      <p style="margin:0;font-size:13px;color:#5c6270">The download is tied to <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace">${esc(data.email)}</span>. Signing in with a different address will not show it. From then on it also lives in your dashboard, under <strong>Android app</strong>.</p>
    </div>
    <p style="margin:16px 0 0;font-size:12px;color:#9aa1b1">Android may warn you about installing outside the Play Store - that is expected while MyKavo is in review. Just reply if anything goes wrong; a real person reads it.</p>
  `;

  const text =
    `${greetingText} - your app is ready\n\n` +
    `MyKavo for Android is approved for your account. Open the link below and ` +
    `the download starts on its own, on your phone or your desktop.\n\n` +
    `${data.downloadUrl}\n\n` +
    `SIGN IN WITH THIS ADDRESS\n` +
    `The download is tied to ${data.email}. Signing in with a different address ` +
    `will not show it. From then on it also lives in your dashboard, under ` +
    `"Android app".\n\n` +
    `Android may warn you about installing outside the Play Store - that is ` +
    `expected while MyKavo is in review. Just reply if anything goes wrong; ` +
    `a real person reads it.`;

  return { subject, html: shell(inner), text };
}

// ---------- Lifecycle series: Day 3 / 6 / 10 ----------
//
// Retention emails for new accounts, sent by the worker's activation sweep.
// Unlike alerts they are optional mail, so every one carries a visible
// unsubscribe link and the one-click List-Unsubscribe headers that Gmail and
// Yahoo require of bulk senders. Unsubscribing stops only this series -
// website alerts are separate.

/** Day 3, for an account with a website: what MyKavo saw so far. */
export const DAY3_STATS_SUBJECT_PREFIX = "Your first days with MyKavo";
/** Day 3, for an account without a website yet. */
export const DAY3_SETUP_SUBJECT = "Your first MyKavo baseline takes 2 minutes";
/** Day 6: the Android app and alerts on the phone. */
export const DAY6_ANDROID_SUBJECT = "Get your MyKavo alerts on your phone";
/** Day 10: the Pro offer. */
export const DAY10_OFFER_SUBJECT = "15% off MyKavo Pro: $17 a month for 8 websites";

/** Every lifecycle email's subject starts with one of these (dedupe + budget counting). */
export const LIFECYCLE_SUBJECT_PREFIXES = [
  DAY3_STATS_SUBJECT_PREFIX,
  DAY3_SETUP_SUBJECT,
  DAY6_ANDROID_SUBJECT,
  DAY10_OFFER_SUBJECT,
] as const;

export function isLifecycleSubject(subject: string): boolean {
  return LIFECYCLE_SUBJECT_PREFIXES.some((p) => subject.startsWith(p));
}

/** One-click unsubscribe headers (RFC 8058) for a lifecycle email. */
export function lifecycleHeaders(unsubscribeUrl: string): Record<string, string> {
  return {
    "List-Unsubscribe": `<${unsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

function lifecycleShell(inner: string, unsubscribeUrl: string): string {
  return `<!doctype html><html><body style="margin:0;background:#eceef4;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#16181d">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden">
    <div style="padding:24px 28px;border-bottom:1px solid #e4e7ee">
      <span style="display:inline-block;font-size:17px;font-weight:600;letter-spacing:-0.01em">MyKavo</span>
    </div>
    <div style="padding:28px">${inner}</div>
    <div style="padding:20px 28px;border-top:1px solid #e4e7ee;font-size:12px;line-height:1.6;color:#9aa1b1">
      Know what changed. Fix what matters.<br/>
      You are getting this because you created a MyKavo account. Website alerts are separate and are not affected.
      <a href="${esc(unsubscribeUrl)}" style="color:#9aa1b1;text-decoration:underline">Unsubscribe from these emails</a>.
    </div>
  </div></body></html>`;
}

function lifecycleTextFooter(unsubscribeUrl: string): string {
  return `\n\n--\nYou are getting this because you created a MyKavo account. Website alerts are separate and are not affected.\nUnsubscribe from these emails: ${unsubscribeUrl}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export interface Day3StatsData {
  name: string;
  websitesCount: number;
  pagesMonitored: number;
  scansCompleted: number;
  changesFound: number;
  /** Changes still waiting for review. */
  openChanges: number;
  /** Open changes rated High or Critical. */
  urgentChanges: number;
  dashboardUrl: string;
  changesUrl: string;
  unsubscribeUrl: string;
}

/** Day 3 with a website: their real numbers, and a reason to open the dashboard. */
export function day3StatsEmail(d: Day3StatsData, copy: EmailCopy = {}): { subject: string; html: string; text: string } {
  const def = DEFAULT_COPY.day3_stats;
  const vars = { firstName: firstNameOf(d.name), scans: plural(d.scansCompleted, "scan"), changes: plural(d.changesFound, "change") };
  const subject = fillPlaceholders(pick(copy.subject, def.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, def.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, def.intro), vars);
  const rows: [string, string][] = [
    ["Websites watched", String(d.websitesCount)],
    ["Pages monitored", String(d.pagesMonitored)],
    ["Scans completed", String(d.scansCompleted)],
    ["Changes found", String(d.changesFound)],
  ];
  const hasOpen = d.openChanges > 0;
  const lead = hasOpen
    ? `${plural(d.openChanges, "change")} ${d.openChanges === 1 ? "is" : "are"} waiting for your review${d.urgentChanges > 0 ? `, ${d.urgentChanges} of them rated High or Critical` : ""}. Each one shows the before and after, so it takes seconds to tell an intended edit from a regression.`
    : "Nothing important has changed so far. That is what a healthy site looks like in MyKavo: quiet until something needs you.";
  const ctaUrl = hasOpen ? d.changesUrl : d.dashboardUrl;
  const cta = fillPlaceholders(pick(copy.buttonLabel, hasOpen ? "Review changes" : "Open your dashboard"), vars);

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">Your first days</p>
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 18px;font-size:14px;color:#5c6270")}
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 20px;border-collapse:collapse">
      ${rows
        .map(
          ([k, v]) => `<tr>
        <td style="padding:9px 0;border-top:1px solid #e4e7ee;font-size:13px;color:#5c6270">${esc(k)}</td>
        <td style="padding:9px 0;border-top:1px solid #e4e7ee;font-size:15px;font-weight:600;text-align:right">${esc(v)}</td>
      </tr>`,
        )
        .join("")}
    </table>
    <p style="margin:0 0 22px;font-size:14px;color:#16181d">${esc(lead)}</p>
    ${button(ctaUrl, cta)}
  `;
  const text =
    `${intro}\n\n` +
    rows.map(([k, v]) => `${k}: ${v}`).join("\n") +
    `\n\n${lead}\n\n${cta}: ${ctaUrl}` +
    lifecycleTextFooter(d.unsubscribeUrl);
  return { subject, html: lifecycleShell(inner, d.unsubscribeUrl), text };
}

export interface Day3SetupData {
  name: string;
  addWebsiteUrl: string;
  tutorialsUrl: string;
  unsubscribeUrl: string;
}

/** Day 3 without a website: the three steps, and the video walkthroughs. */
export function day3SetupEmail(d: Day3SetupData, copy: EmailCopy = {}): { subject: string; html: string; text: string } {
  const def = DEFAULT_COPY.day3_setup;
  const vars = { firstName: firstNameOf(d.name) };
  const subject = fillPlaceholders(pick(copy.subject, def.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, def.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, def.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, def.buttonLabel ?? ""), vars);
  const steps = [
    "Paste your website's address.",
    "Pick the pages that matter: home, pricing, checkout, signup.",
    "MyKavo records a baseline. From then on you only hear from us when something important changes.",
  ];
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">Two minutes</p>
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 14px;font-size:14px;color:#5c6270")}
    <ol style="margin:0 0 22px;padding-left:20px;font-size:14px;color:#16181d">
      ${steps.map((st) => `<li style="margin:0 0 6px">${esc(st)}</li>`).join("")}
    </ol>
    ${button(d.addWebsiteUrl, cta)}
    <p style="margin:22px 0 0;font-size:13px;color:#5c6270">Prefer to watch first? <a href="${esc(d.tutorialsUrl)}" style="color:#3556f4;text-decoration:none">Short video walkthroughs</a> show every step.</p>
    <p style="margin:12px 0 0;font-size:13px;color:#5c6270">Stuck on something? Just reply - a real person reads it.</p>
  `;
  const text =
    `${intro}\n\n` +
    steps.map((st, i) => `${i + 1}. ${st}`).join("\n") +
    `\n\n${cta}: ${d.addWebsiteUrl}\nVideo walkthroughs: ${d.tutorialsUrl}\n\nStuck on something? Just reply - a real person reads it.` +
    lifecycleTextFooter(d.unsubscribeUrl);
  return { subject, html: lifecycleShell(inner, d.unsubscribeUrl), text };
}

export interface Day6AndroidData {
  name: string;
  androidUrl: string;
  /** Where email alerts go today. */
  alertEmail: string;
  notificationsUrl: string;
  unsubscribeUrl: string;
}

/** Day 6: alerts on the phone - the Android app and email alerts. */
export function day6AndroidEmail(d: Day6AndroidData, copy: EmailCopy = {}): { subject: string; html: string; text: string } {
  const def = DEFAULT_COPY.day6_android;
  const vars = { firstName: firstNameOf(d.name) };
  const subject = fillPlaceholders(pick(copy.subject, def.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, def.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, def.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, def.buttonLabel ?? ""), vars);
  const points = [
    "Push alerts the moment a High or Critical change is found",
    "Review changes and their before-and-after screenshots on your phone",
    "Run a scan, approve a new baseline or pause monitoring from anywhere",
  ];
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">MyKavo for Android</p>
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 14px;font-size:14px;color:#5c6270")}
    <ul style="margin:0 0 22px;padding-left:18px;font-size:14px;color:#16181d">
      ${points.map((pt) => `<li style="margin:0 0 6px">${esc(pt)}</li>`).join("")}
    </ul>
    ${button(d.androidUrl, cta)}
    <p style="margin:22px 0 0;font-size:13px;color:#5c6270">It is free on every plan. While it is in Google Play review, access is approved in batches. Until then, email alerts already reach you at <strong>${esc(d.alertEmail)}</strong> - <a href="${esc(d.notificationsUrl)}" style="color:#3556f4;text-decoration:none">change where alerts go</a>.</p>
  `;
  const text =
    `${intro}\n\n` +
    points.map((pt) => `- ${pt}`).join("\n") +
    `\n\n${cta}: ${d.androidUrl}\n\nIt is free on every plan. While it is in Google Play review, access is approved in batches. Until then, email alerts already reach you at ${d.alertEmail}. Change where alerts go: ${d.notificationsUrl}` +
    lifecycleTextFooter(d.unsubscribeUrl);
  return { subject, html: lifecycleShell(inner, d.unsubscribeUrl), text };
}

export interface Day10OfferData {
  name: string;
  code: string;
  /** Discount in percent, e.g. 15. */
  percent: number;
  price: number;
  regularPrice: number;
  /** Days since signup when it is sent. */
  days: number;
  upgradeUrl: string;
  unsubscribeUrl: string;
}

/** Day 10: Pro at a discount with a real code. No fake countdown. */
export function day10OfferEmail(d: Day10OfferData, copy: EmailCopy = {}): { subject: string; html: string; text: string } {
  const def = DEFAULT_COPY.day10_offer;
  const vars = {
    firstName: firstNameOf(d.name),
    percent: String(d.percent),
    price: Number.isInteger(d.price) ? String(d.price) : d.price.toFixed(2),
    regularPrice: String(d.regularPrice),
    code: d.code,
    days: String(d.days),
  };
  const subject = fillPlaceholders(pick(copy.subject, def.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, def.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, def.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, def.buttonLabel ?? ""), vars);
  const compare: [string, string, string][] = [
    ["Websites", "1", "8"],
    ["Pages per website", "5", "15"],
    ["Scans", "Weekly", "Daily"],
    ["History", "30 days", "1 year"],
    ["Post-deploy checks", "-", "Included"],
    ["Checkout and signup button monitoring", "-", "Included"],
  ];
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">An offer for you</p>
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 18px;font-size:14px;color:#5c6270")}
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 20px;border-collapse:collapse;font-size:13px">
      <tr><td style="padding:8px 0;color:#9aa1b1"></td><td style="padding:8px 0;color:#9aa1b1;text-align:right">Free</td><td style="padding:8px 0;color:#3556f4;font-weight:600;text-align:right">Pro</td></tr>
      ${compare
        .map(
          ([k, a, b]) => `<tr>
        <td style="padding:8px 0;border-top:1px solid #e4e7ee;color:#5c6270">${esc(k)}</td>
        <td style="padding:8px 0;border-top:1px solid #e4e7ee;text-align:right">${esc(a)}</td>
        <td style="padding:8px 0;border-top:1px solid #e4e7ee;text-align:right;font-weight:600">${esc(b)}</td>
      </tr>`,
        )
        .join("")}
    </table>
    <p style="margin:0 0 22px;font-size:14px;color:#16181d">Your code: <span style="display:inline-block;padding:4px 10px;border:1px dashed #3556f4;border-radius:8px;font-family:ui-monospace,Menlo,monospace;font-weight:700;letter-spacing:0.08em">${esc(d.code)}</span> - enter it at checkout.</p>
    ${button(d.upgradeUrl, cta)}
    <p style="margin:22px 0 0;font-size:13px;color:#5c6270">Happy on Free? That is fine - it stays free, and your monitoring keeps running. Questions about plans? Just reply.</p>
  `;
  const text =
    `${intro}\n\n` +
    compare.map(([k, a, b]) => `${k}: Free ${a} / Pro ${b}`).join("\n") +
    `\n\nYour code: ${d.code} - enter it at checkout.\n${cta}: ${d.upgradeUrl}\n\nHappy on Free? That is fine - it stays free, and your monitoring keeps running.` +
    lifecycleTextFooter(d.unsubscribeUrl);
  return { subject, html: lifecycleShell(inner, d.unsubscribeUrl), text };
}

// ---------- Custom emails from the Automation Tool ----------

export interface PluginUpdateData {
  name: string;
  version: string;
  /** What changed, one line each (from the WordPress.org changelog). */
  notes: string[];
  /** The person's connected sites still on an older version. */
  sites: { label: string; currentVersion: string | null; pluginsUrl: string }[];
  unsubscribeUrl: string;
}

function whatsNew(notes: string[]): { html: string; text: string } {
  if (!notes.length) return { html: "", text: "" };
  return {
    html:
      `<p style="margin:0 0 8px;font-size:13px;font-weight:600;color:#16181d">What's new</p>` +
      `<ul style="margin:0 0 22px;padding-left:18px;font-size:14px;color:#16181d">${notes
        .slice(0, 8)
        .map((n) => `<li style="margin:0 0 6px">${esc(n)}</li>`)
        .join("")}</ul>`,
    text: `What's new:\n${notes
      .slice(0, 8)
      .map((n) => `- ${n}`)
      .join("\n")}\n\n`,
  };
}

/** A new plugin version is on WordPress.org and these sites run an older one. */
export function pluginUpdateEmail(d: PluginUpdateData, copy: EmailCopy = {}): { subject: string; html: string; text: string } {
  const def = DEFAULT_COPY.plugin_update;
  const vars = { firstName: firstNameOf(d.name), version: d.version };
  const subject = fillPlaceholders(pick(copy.subject, def.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, def.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, def.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, def.buttonLabel ?? ""), vars);
  const notes = whatsNew(d.notes);
  const first = d.sites[0];
  const sitesHtml = d.sites.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 22px;border:1px solid #e4e7ee;border-radius:12px;border-collapse:separate">${d.sites
        .map(
          (s, i) =>
            `<tr><td style="padding:12px 14px;${i ? "border-top:1px solid #e4e7ee;" : ""}font-size:14px;color:#16181d"><strong>${esc(s.label)}</strong><br/><span style="font-size:12px;color:#5c6270">${esc(
              s.currentVersion ? `Running ${s.currentVersion}` : "Running an older version",
            )} &rarr; ${esc(d.version)}</span></td><td style="padding:12px 14px;${i ? "border-top:1px solid #e4e7ee;" : ""}text-align:right;white-space:nowrap"><a href="${esc(s.pluginsUrl)}" style="font-size:13px;color:#3556f4;text-decoration:none">Update</a></td></tr>`,
        )
        .join("")}</table>`
    : "";
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">Plugin update</p>
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 18px;font-size:14px;color:#5c6270")}
    ${sitesHtml}
    ${notes.html}
    ${first ? button(first.pluginsUrl, cta) : ""}
  `;
  const text =
    `${intro}\n\n` +
    d.sites.map((s) => `- ${s.label}: ${s.currentVersion ?? "older version"} -> ${d.version} (${s.pluginsUrl})`).join("\n") +
    (d.sites.length ? "\n\n" : "") +
    notes.text +
    (first ? `${cta}: ${first.pluginsUrl}` : "") +
    lifecycleTextFooter(d.unsubscribeUrl);
  return { subject, html: lifecycleShell(inner, d.unsubscribeUrl), text };
}

export interface AppUpdateData {
  name: string;
  version: string;
  /** The version the person was last seen on, when the app said. */
  currentVersion: string | null;
  notes: string[];
  downloadUrl: string;
  unsubscribeUrl: string;
}

/** A new Android app build is out and this person runs an older one. */
export function appUpdateEmail(d: AppUpdateData, copy: EmailCopy = {}): { subject: string; html: string; text: string } {
  const def = DEFAULT_COPY.app_update;
  const vars = { firstName: firstNameOf(d.name), version: d.version };
  const subject = fillPlaceholders(pick(copy.subject, def.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, def.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, def.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, def.buttonLabel ?? ""), vars);
  const notes = whatsNew(d.notes);
  const current = d.currentVersion ? `You have version ${d.currentVersion}.` : "";
  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">MyKavo for Android</p>
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 14px;font-size:14px;color:#5c6270")}
    ${current ? `<p style="margin:0 0 18px;font-size:13px;color:#5c6270">${esc(current)}</p>` : ""}
    ${notes.html}
    ${button(d.downloadUrl, cta)}
  `;
  const text =
    `${intro}\n\n` + (current ? `${current}\n\n` : "") + notes.text + `${cta}: ${d.downloadUrl}` + lifecycleTextFooter(d.unsubscribeUrl);
  return { subject, html: lifecycleShell(inner, d.unsubscribeUrl), text };
}

export interface AskKavoData {
  name: string;
  /** Host of their website, "your websites" for several, null for none. */
  website: string | null;
  /** Changes still waiting for review. */
  openChanges: number;
  /** Absolute. */
  askUrl: string;
  unsubscribeUrl: string;
}

/** Back to Ask Kavo: connect a site, ask what changed, ask how to fix it. */
export function askKavoEmail(d: AskKavoData, copy: EmailCopy = {}): { subject: string; html: string; text: string } {
  const def = DEFAULT_COPY.ask_kavo;
  const website = d.website ?? "your website";
  const changes = plural(d.openChanges, "change");
  const vars = { firstName: firstNameOf(d.name), website, changes };
  const subject = fillPlaceholders(pick(copy.subject, def.subject), vars);
  const heading = fillPlaceholders(
    pick(copy.heading, d.openChanges > 0 ? "Kavo found {changes} on {website}. Want to know what?" : def.heading),
    vars,
  );
  const intro = fillPlaceholders(pick(copy.intro, def.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, def.buttonLabel ?? ""), vars);
  const steps = [
    "Connect your site: paste the address.",
    "Ask what changed: you get a plain answer, and whether it matters.",
    "Ask how to fix it: Kavo gives you the steps. On Pro and Agency it can prepare the fix in your GitHub. Nothing goes live without your OK.",
  ];
  const inner = `
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 14px;font-size:14px;color:#5c6270")}
    <ol style="margin:0 0 22px;padding-left:20px;font-size:14px;color:#16181d">
      ${steps.map((st) => `<li style="margin:0 0 6px">${esc(st)}</li>`).join("")}
    </ol>
    ${button(d.askUrl, cta)}
    <p style="margin:22px 0 0;font-size:13px;color:#5c6270">Every account starts with free AI credits. No card needed.</p>
  `;
  const text =
    `${heading}\n\n${intro}\n\n` +
    steps.map((st, i) => `${i + 1}. ${st}`).join("\n") +
    `\n\n${cta}: ${d.askUrl}\n\nEvery account starts with free AI credits. No card needed.` +
    lifecycleTextFooter(d.unsubscribeUrl);
  return { subject, html: lifecycleShell(inner, d.unsubscribeUrl), text };
}

export interface FlowCustomEmailData {
  name: string;
  subject: string;
  heading: string;
  /** Plain text; a blank line starts a paragraph. */
  body: string;
  /** Empty for no button. */
  buttonLabel: string;
  /** Absolute. */
  buttonUrl: string;
  unsubscribeUrl: string;
}

/**
 * An email written in the Automation Tool. Plain text in, escaped on the
 * way out - an admin can change the words but not inject markup - and it
 * always carries the unsubscribe footer, because a custom flow email is
 * optional mail by definition.
 */
export function flowCustomEmail(d: FlowCustomEmailData): { subject: string; html: string; text: string } {
  const vars = { firstName: firstNameOf(d.name) };
  const subject = fillPlaceholders(d.subject, vars);
  const heading = fillPlaceholders(d.heading, vars);
  const body = fillPlaceholders(d.body, vars);
  const cta = fillPlaceholders(d.buttonLabel, vars).trim();
  const inner = `
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(body, "margin:0 0 16px;font-size:14px;color:#5c6270")}
    ${cta ? `<div style="margin-top:22px">${button(d.buttonUrl, cta)}</div>` : ""}
  `;
  const text = `${heading}\n\n${body}` + (cta ? `\n\n${cta}: ${d.buttonUrl}` : "") + lifecycleTextFooter(d.unsubscribeUrl);
  return { subject, html: lifecycleShell(inner, d.unsubscribeUrl), text };
}

// ---------- Campaigns sent through Brevo ----------

export interface CampaignEmailData {
  heading: string;
  /** Plain text; a blank line starts a paragraph. {firstName} is filled per contact. */
  body: string;
  buttonLabel: string;
  /** Absolute. */
  buttonUrl: string;
}

const FIRST_NAME_SLOT = "\u0000FIRSTNAME\u0000";

const BREVO_FIRST_NAME = '{{ contact.FIRSTNAME | default : "there" }}';

/** Brevo's per-contact first name, for campaign subjects and preview text. */
export function toBrevoTags(line: string): string {
  return line.replace(/\{firstName\}/g, BREVO_FIRST_NAME);
}

/** The reverse of toBrevoTags, for loading a saved campaign back into the composer. */
export function fromBrevoTags(line: string): string {
  return line.split(BREVO_FIRST_NAME).join("{firstName}");
}

/** What the composer wrote, carried inside a Brevo campaign so a draft can be reopened. */
export interface CampaignSource {
  heading: string;
  body: string;
  buttonLabel: string;
  buttonUrl: string;
}

const SOURCE_MARK = "mykavo-campaign:";

/** An HTML comment holding the composer's fields - invisible in every inbox. */
function campaignSourceComment(src: CampaignSource): string {
  return `<!--${SOURCE_MARK}${Buffer.from(JSON.stringify(src), "utf8").toString("base64url")}-->`;
}

const unesc = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

/**
 * The composer's fields from a Brevo campaign's HTML: from the embedded
 * comment when there is one, otherwise read back out of the MyKavo campaign
 * template (drafts saved before the comment existed). null when neither fits.
 */
export function readCampaignSource(html: string): CampaignSource | null {
  const mark = html.match(/<!--mykavo-campaign:([A-Za-z0-9_-]+)-->/);
  if (mark) {
    try {
      const v = JSON.parse(Buffer.from(mark[1], "base64url").toString("utf8")) as Partial<CampaignSource>;
      if (typeof v.heading === "string" && typeof v.body === "string") {
        return {
          heading: v.heading,
          body: v.body,
          buttonLabel: typeof v.buttonLabel === "string" ? v.buttonLabel : "",
          buttonUrl: typeof v.buttonUrl === "string" ? v.buttonUrl : "",
        };
      }
    } catch {
      // Fall through to reading the template.
    }
  }
  const text = (s: string) => fromBrevoTags(unesc(s.replace(/<br\s*\/?>/g, "\n")));
  const heading = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  if (!heading) return null;
  // Matched loosely: Brevo may re-serialise the HTML it stores (spacing, attribute order).
  const paras = [...html.matchAll(/<p\b[^>]*color:\s*#5c6270[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => text(m[1]));
  const cta = html.match(/<a\b(?=[^>]*background:\s*#3556f4)[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/i);
  return {
    heading: text(heading[1]).trim(),
    body: paras.join("\n\n"),
    buttonLabel: cta ? unesc(cta[2]) : "",
    buttonUrl: cta ? unesc(cta[1]) : "",
  };
}

/**
 * A campaign in the MyKavo look. For Brevo, {firstName} becomes Brevo's own
 * contact tag and the footer link Brevo's unsubscribe tag, which Brevo fills
 * per recipient when it sends; for the admin preview, a real name and a dead
 * link. The text is escaped first and the tags put in after, so an admin can
 * change words but not inject markup.
 */
export function campaignEmail(d: CampaignEmailData, mode: { kind: "brevo" } | { kind: "preview"; firstName: string }): string {
  const vars = { firstName: FIRST_NAME_SLOT };
  const fill = (s: string) => {
    const html = esc(fillPlaceholders(s, vars));
    const name = mode.kind === "brevo" ? '{{ contact.FIRSTNAME | default : "there" }}' : esc(mode.firstName || "there");
    return html.split(FIRST_NAME_SLOT).join(name);
  };
  const paras = d.body
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 16px;font-size:14px;color:#5c6270">${fill(p).replace(/\n/g, "<br/>")}</p>`)
    .join("");
  const cta = d.buttonLabel.trim();
  const inner = `
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${fill(d.heading)}</h1>
    ${paras}
    ${cta ? `<div style="margin-top:22px">${button(d.buttonUrl, fillPlaceholders(cta, { firstName: mode.kind === "preview" ? mode.firstName : "" }))}</div>` : ""}
  `;
  if (mode.kind !== "brevo") return lifecycleShell(inner, "#");
  return lifecycleShell(inner, "{{ unsubscribe }}").replace(
    "</body>",
    `${campaignSourceComment({ heading: d.heading, body: d.body, buttonLabel: d.buttonLabel, buttonUrl: d.buttonUrl })}</body>`,
  );
}

// ---------- Pro trial: ending soon ----------

export interface TrialEndingData {
  name: string;
  /** Whole days left (at least 1). */
  daysLeft: number;
  /** The day it ends, already formatted, e.g. "Friday, October 24". */
  endsOn: string;
  /** Pro's monthly price in USD. */
  price: number;
  scans: number;
  changes: number;
  websites: number;
  upgradeUrl: string;
  /** The most serious change caught during the trial, if any. */
  worst?: { severity: string; title: string; page: string } | null;
  /** What the Free plan allows, for the "what changes" lines. */
  free?: { websites: number; pages: number; frequency: string } | null;
  /** A running campaign that discounts Pro (monthly billing). */
  offer?: { name: string; code: string; percent: number; price: number; cycles: number; endsOn: string } | null;
}

/**
 * A few days before a Pro trial ends: what the trial did for them, and
 * what changes when it ends. Real numbers only; zeros are left out rather
 * than shown as a sad "0 changes".
 */
export function trialEndingEmail(data: TrialEndingData, copy: EmailCopy = {}): { subject: string; html: string; text: string } {
  const d = DEFAULT_COPY.trial_ending;
  const days = `${data.daysLeft} day${data.daysLeft === 1 ? "" : "s"}`;
  const vars = { firstName: firstNameOf(data.name), days, date: data.endsOn, price: String(data.price) };
  const subject = fillPlaceholders(pick(copy.subject, d.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, d.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, d.intro), vars);
  const offer = data.offer ?? null;
  const priceText = offer ? `$${offer.price}` : `$${data.price}`;
  // The saved label names the regular price; during a campaign the button
  // says the price they will actually pay.
  const cta = offer
    ? `Keep Pro for ${priceText} a month`
    : fillPlaceholders(pick(copy.buttonLabel, d.buttonLabel ?? ""), vars);

  const facts = [
    data.websites > 0 ? `${data.websites} website${data.websites === 1 ? "" : "s"} monitored` : null,
    data.scans > 0 ? `${data.scans} scan${data.scans === 1 ? "" : "s"} run` : null,
    data.changes > 0 ? `${data.changes} change${data.changes === 1 ? "" : "s"} caught` : null,
  ].filter((f): f is string => f !== null);
  const worst = data.worst ?? null;
  const worstLine = worst ? `${worst.severity.charAt(0)}${worst.severity.slice(1).toLowerCase()}: ${worst.title} (${worst.page})` : null;
  const free = data.free ?? null;
  const losses = free
    ? [
        `Checked ${free.frequency} instead of every day`,
        `${free.websites} website${free.websites === 1 ? "" : "s"} with up to ${free.pages} pages`,
        "No check after WordPress and Shopify updates",
      ]
    : [];
  const offerLine = offer
    ? `${offer.name}: Pro is ${priceText} a month for your first ${offer.cycles} months with code ${offer.code} (${offer.percent}% off, applied at checkout), until ${offer.endsOn}.`
    : null;

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">Pro trial</p>
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 14px;font-size:14px;color:#5c6270")}
    ${
      facts.length
        ? `<p style="margin:0 0 6px;font-size:13px;font-weight:600;color:#16181d">During your trial so far</p>
    <ul style="margin:0 0 ${worstLine ? "12px" : "22px"};padding-left:20px;font-size:14px;color:#16181d">${facts.map((f) => `<li style="margin:0 0 6px">${esc(f)}</li>`).join("")}</ul>`
        : ""
    }
    ${
      worstLine
        ? `<div style="margin:0 0 22px;border-left:3px solid #d92d32;background:#fdf2f2;border-radius:8px;padding:12px 14px;font-size:14px;color:#16181d"><span style="display:block;font-size:12px;font-weight:600;color:#9b1c1c;margin-bottom:2px">The one that mattered most</span>${esc(worstLine)}</div>`
        : ""
    }
    ${
      losses.length
        ? `<p style="margin:0 0 6px;font-size:13px;font-weight:600;color:#16181d">What changes on the Free plan</p>
    <ul style="margin:0 0 22px;padding-left:20px;font-size:14px;color:#5c6270">${losses.map((f) => `<li style="margin:0 0 6px">${esc(f)}</li>`).join("")}</ul>`
        : ""
    }
    ${offerLine ? `<div style="margin:0 0 18px;background:#fff8d6;border-radius:12px;padding:12px 14px;font-size:14px;color:#16181d">${esc(offerLine)}</div>` : ""}
    ${button(data.upgradeUrl, cta)}
    <p style="margin:22px 0 0;font-size:13px;color:#5c6270">No need to do anything if Free is enough: your websites and baselines are kept when the trial ends.</p>
  `;
  const text =
    `${intro}\n\n` +
    (facts.length ? `During your trial so far:\n${facts.map((f) => `- ${f}`).join("\n")}\n\n` : "") +
    (worstLine ? `The one that mattered most: ${worstLine}\n\n` : "") +
    (losses.length ? `What changes on the Free plan:\n${losses.map((f) => `- ${f}`).join("\n")}\n\n` : "") +
    (offerLine ? `${offerLine}\n\n` : "") +
    `${cta}: ${data.upgradeUrl}\n\nNo need to do anything if Free is enough: your websites and baselines are kept when the trial ends.`;
  return { subject, html: shell(inner), text };
}

// ---------- Pro trial: ended ----------

export interface TrialEndedData {
  name: string;
  /** Websites paused because Free covers fewer than the trial did. */
  pausedWebsites: string[];
  /**
   * Websites the trial covered (TRIAL_MAX_WEBSITES in @mykavo/shared). When
   * given, the Pro line says so, so paid Pro's 8 is never read as what the
   * trial had.
   */
  trialWebsites?: number;
  upgradeUrl: string;
}

export function trialEndedEmail(data: TrialEndedData, copy: EmailCopy = {}): { subject: string; html: string; text: string } {
  const d = DEFAULT_COPY.trial_ended;
  const vars = { firstName: firstNameOf(data.name) };
  const subject = fillPlaceholders(pick(copy.subject, d.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, d.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, d.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, d.buttonLabel ?? ""), vars);
  const paused = data.pausedWebsites;
  const pausedLine = paused.length
    ? `The Free plan covers one website, so monitoring is paused for ${paused.length === 1 ? paused[0] : `${paused.length} websites: ${paused.join(", ")}`}. Upgrade to Pro to monitor ${paused.length === 1 ? "it" : "them"} again.`
    : null;
  // Paid Pro covers more websites than the trial did, so this list is what
  // Pro gives, not what the trial had.
  const websitesPerk =
    data.trialWebsites !== undefined && data.trialWebsites > 0
      ? `Up to 8 websites with 15 pages each (your trial covered ${data.trialWebsites})`
      : "Up to 8 websites with 15 pages each";
  const perks = ["Daily checks instead of weekly", "A check after every WordPress and Shopify update", websitesPerk];

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">Pro trial</p>
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 14px;font-size:14px;color:#5c6270")}
    ${pausedLine ? paragraphs(pausedLine, "margin:0 0 14px;font-size:14px;color:#16181d") : ""}
    <p style="margin:0 0 6px;font-size:13px;font-weight:600;color:#16181d">With Pro you get</p>
    <ul style="margin:0 0 22px;padding-left:20px;font-size:14px;color:#16181d">${perks.map((p) => `<li style="margin:0 0 6px">${esc(p)}</li>`).join("")}</ul>
    ${button(data.upgradeUrl, cta)}
  `;
  const text =
    `${intro}\n\n` +
    (pausedLine ? `${pausedLine}\n\n` : "") +
    `With Pro you get:\n${perks.map((p) => `- ${p}`).join("\n")}\n\n${cta}: ${data.upgradeUrl}`;
  return { subject, html: shell(inner), text };
}

// ---------- Monitoring paused (inactive account) ----------

export interface MonitoringPausedData {
  name: string;
  /** Names of the paused websites. */
  websites: string[];
  /** The dashboard: opening it resumes monitoring. */
  resumeUrl: string;
}

export function monitoringPausedEmail(
  data: MonitoringPausedData,
  copy: EmailCopy = {},
): { subject: string; html: string; text: string } {
  const d = DEFAULT_COPY.monitoring_paused;
  const website = data.websites.length === 1 ? data.websites[0] : `${data.websites.length} websites`;
  const vars = { firstName: firstNameOf(data.name), website };
  const subject = fillPlaceholders(pick(copy.subject, d.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, d.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, d.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, d.buttonLabel ?? ""), vars);
  // Day counts: DORMANT_AFTER_DAYS (30) and INACTIVE_CLEAR_DAYS (60) in
  // @mykavo/shared storage-retention.ts.
  const note =
    "If MyKavo stays unopened for another 30 days, we clear the stored screenshots and older scan history (we email you a week before). Your account, websites and settings stay, and coming back takes a fresh baseline.";

  const inner = `
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 14px;font-size:14px;color:#5c6270")}
    ${
      data.websites.length > 1
        ? `<ul style="margin:0 0 18px;padding-left:20px;font-size:14px;color:#16181d">${data.websites.map((w) => `<li style="margin:0 0 6px">${esc(w)}</li>`).join("")}</ul>`
        : ""
    }
    ${button(data.resumeUrl, cta)}
    <p style="margin:22px 0 0;font-size:13px;color:#5c6270">${esc(note)}</p>
  `;
  const text =
    `${intro}\n\n` +
    (data.websites.length > 1 ? `${data.websites.map((w) => `- ${w}`).join("\n")}\n\n` : "") +
    `${cta}: ${data.resumeUrl}\n\n${note}`;
  return { subject, html: shell(inner), text };
}

// ---------- Inactive Free account: history cleared in 7 days ----------

export interface InactiveClearWarningData {
  name: string;
  /** Names of the account's websites. */
  websites: string[];
  /** Days since anyone opened MyKavo. */
  daysInactive: number;
  /** The day screenshots are cleared, already formatted. */
  clearsOn: string;
  /** Signing in is all it takes to keep everything. */
  loginUrl: string;
  unsubscribeUrl: string;
}

/**
 * The one warning before an inactive Free account's stored screenshots and
 * older history are cleared (apps/worker/src/storage-warning-email.ts).
 * Sent once per stretch of inactivity, a week ahead, and it carries an
 * unsubscribe link like the lifecycle emails: somebody who opted out is
 * simply not warned, and the clear goes ahead on day 60.
 */
export function inactiveClearWarningEmail(
  data: InactiveClearWarningData,
  copy: EmailCopy = {},
): { subject: string; html: string; text: string } {
  const d = DEFAULT_COPY.inactive_clear_warning;
  const website = data.websites.length === 1 ? data.websites[0]! : `${data.websites.length} websites`;
  const vars = {
    firstName: firstNameOf(data.name),
    website,
    days: String(data.daysInactive),
    date: data.clearsOn,
  };
  const subject = fillPlaceholders(pick(copy.subject, d.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, d.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, d.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, d.buttonLabel ?? ""), vars);
  const kept = [
    "Kept: your account, websites, monitored pages and settings.",
    "Cleared: stored screenshots, visual diffs and scan history older than your baseline.",
    "When you come back: monitoring resumes and a new baseline is taken automatically.",
  ];
  const inner = `
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 14px;font-size:14px;color:#5c6270")}
    <ul style="margin:0 0 22px;padding-left:18px;font-size:14px;color:#16181d">
      ${kept.map((k) => `<li style="margin:0 0 6px">${esc(k)}</li>`).join("")}
    </ul>
    ${button(data.loginUrl, cta)}
  `;
  const text =
    `${intro}\n\n` + kept.map((k) => `- ${k}`).join("\n") + `\n\n${cta}: ${data.loginUrl}` + lifecycleTextFooter(data.unsubscribeUrl);
  return { subject, html: lifecycleShell(inner, data.unsubscribeUrl), text };
}

// ---------- Pro trial: granted to an existing account ----------

export interface TrialStartedData {
  name: string;
  /** The day it ends, already formatted, e.g. "Friday, October 24". */
  endsOn: string;
  /** Websites the trial covers. */
  maxWebsites: number;
  dashboardUrl: string;
}

/**
 * For accounts made before trials existed: a trial was added to their
 * workspace, and this says so, once. Signup trials need no email of their
 * own: the welcome email says so, and the dashboard shows the countdown.
 */
export function trialStartedEmail(data: TrialStartedData, copy: EmailCopy = {}): { subject: string; html: string; text: string } {
  const d = DEFAULT_COPY.trial_started;
  const vars = { firstName: firstNameOf(data.name), date: data.endsOn };
  const subject = fillPlaceholders(pick(copy.subject, d.subject), vars);
  const heading = fillPlaceholders(pick(copy.heading, d.heading), vars);
  const intro = fillPlaceholders(pick(copy.intro, d.intro), vars);
  const cta = fillPlaceholders(pick(copy.buttonLabel, d.buttonLabel ?? ""), vars);
  const perks = [
    "Daily scans instead of weekly, so a broken page or a lost tracking script is caught within a day, not a week.",
    `Up to ${data.maxWebsites} websites monitored.`,
    "Conversion element monitoring: get alerted if your signup button, checkout or contact form goes missing.",
  ];
  const after = `If you do nothing, your account moves to Free on ${data.endsOn}: one website, checked once a week. Your oldest monitored website stays monitored and any others are paused. Your websites and baselines are kept.`;
  const signoff = "Dakshesh\nFounder, MyKavo";

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">Pro trial</p>
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(heading)}</h1>
    ${paragraphs(intro, "margin:0 0 14px;font-size:14px;color:#5c6270")}
    <p style="margin:0 0 6px;font-size:13px;font-weight:600;color:#16181d">What changes for the next 14 days</p>
    <ul style="margin:0 0 18px;padding-left:20px;font-size:14px;color:#16181d">${perks.map((p) => `<li style="margin:0 0 6px">${esc(p)}</li>`).join("")}</ul>
    ${paragraphs(after, "margin:0 0 22px;font-size:14px;color:#5c6270")}
    ${button(data.dashboardUrl, cta)}
    <p style="margin:22px 0 0;font-size:14px;color:#16181d">Dakshesh<br>Founder, MyKavo</p>
  `;
  const text =
    `${intro}\n\nWhat changes for the next 14 days:\n${perks.map((p) => `- ${p}`).join("\n")}\n\n${after}\n\n` +
    `${cta}: ${data.dashboardUrl}\n\n${signoff}`;
  return { subject, html: shell(inner), text };
}

// ---------- WordPress Plugin Health (Pro, Agency) ----------

export interface PluginHealthItem {
  /** Plugin name as WordPress shows it. */
  name: string;
  /** Where it is installed, e.g. "example.com". */
  websiteHost: string;
  status: "closed" | "outdated";
  /** Plain words: why it is flagged. */
  reason: string;
}

export interface PluginHealthAlertData {
  /** Newly flagged plugins, across the workspace's WordPress sites. */
  plugins: PluginHealthItem[];
  dashboardUrl: string;
}

export const PLUGIN_HEALTH_SUBJECT_PREFIX = "Plugin Health:";

/**
 * One email per sweep about plugins that newly became risky: closed on
 * WordPress.org (often a security problem) or no release in over two years.
 */
export function pluginHealthAlertEmail(data: PluginHealthAlertData): { subject: string; html: string; text: string } {
  const n = data.plugins.length;
  const closed = data.plugins.filter((p) => p.status === "closed").length;
  const hosts = [...new Set(data.plugins.map((p) => p.websiteHost))];
  const where = hosts.length === 1 ? ` on ${hosts[0]}` : ` on ${hosts.length} sites`;
  const subject =
    n === 1
      ? `${PLUGIN_HEALTH_SUBJECT_PREFIX} ${data.plugins[0]!.name} ${data.plugins[0]!.status === "closed" ? "was closed" : "looks abandoned"}${where}`
      : `${PLUGIN_HEALTH_SUBJECT_PREFIX} ${n} plugins need a look${where}`;

  const rows = data.plugins
    .map(
      (p) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #eef0f3;vertical-align:top;width:90px">
          <span style="display:inline-block;font-size:11px;font-weight:700;color:${p.status === "closed" ? "#e5484d" : "#f59e0b"}">${p.status === "closed" ? "Closed" : "Outdated"}</span>
        </td>
        <td style="padding:10px 0;border-bottom:1px solid #eef0f3;font-size:14px;color:#16181d">
          <div style="font-weight:600">${esc(p.name)}</div>
          <div style="font-size:13px;color:#5c6270;margin-top:2px">${esc(p.websiteHost)}. ${esc(p.reason)}</div>
        </td>
      </tr>`,
    )
    .join("");

  const advice =
    closed > 0
      ? "A plugin closed on WordPress.org gets no more fixes, and closures are often for security problems. Replace it, or remove it if you no longer need it."
      : "A plugin with no release in over two years may not keep up with WordPress and PHP updates. Check for a maintained alternative.";

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:${closed > 0 ? "#e5484d" : "#f59e0b"}">Plugin Health</p>
    <h1 style="margin:0 0 16px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${n === 1 ? "A plugin needs a look" : `${n} plugins need a look`}</h1>
    <table style="width:100%;border-collapse:collapse;margin-bottom:20px">${rows}</table>
    <p style="margin:0 0 24px;font-size:14px;color:#5c6270">${esc(advice)}</p>
    ${button(data.dashboardUrl, "Open dashboard")}
  `;
  const text = [
    n === 1 ? "A plugin needs a look" : `${n} plugins need a look`,
    "",
    ...data.plugins.map((p) => `- [${p.status === "closed" ? "Closed" : "Outdated"}] ${p.name} (${p.websiteHost}): ${p.reason}`),
    "",
    advice,
    "",
    `Dashboard: ${data.dashboardUrl}`,
  ].join("\n");
  return { subject, html: shell(inner), text };
}

// ---------- WordPress AI crawler alerts (AI Insights) ----------

export interface AiCrawlerAlertData {
  websiteName: string;
  websiteHost: string;
  /** Crawlers seen on the site for the first time. */
  newAgents: Array<{ agent: string; owner: string | null; day: string }>;
  /** Recent days on which AI crawlers were answered with errors. */
  errorDays: Array<{ day: string; errors: number }>;
  dashboardUrl: string;
}

export const AI_CRAWLER_ALERT_SUBJECT_PREFIX = "AI crawlers on";

export function aiCrawlerAlertEmail(data: AiCrawlerAlertData): { subject: string; html: string; text: string } {
  const errors = data.errorDays.reduce((sum, d) => sum + d.errors, 0);
  const parts: string[] = [];
  if (data.newAgents.length === 1) parts.push(`${data.newAgents[0]!.agent} visited for the first time`);
  else if (data.newAgents.length > 1) parts.push(`${data.newAgents.length} new AI crawlers`);
  if (errors > 0) parts.push(`${errors} error${errors === 1 ? "" : "s"} served to AI crawlers`);
  const subject = `${AI_CRAWLER_ALERT_SUBJECT_PREFIX} ${data.websiteHost}: ${parts.join(", ")}`;

  const agentLabel = (a: { agent: string; owner: string | null }) => (a.owner ? `${a.agent} (${a.owner})` : a.agent);
  const newBlock =
    data.newAgents.length > 0
      ? `<p style="margin:0 0 6px;font-size:14px;font-weight:600;color:#16181d">New AI crawlers</p>
         <ul style="margin:0 0 20px;padding:0 0 0 18px;font-size:14px;color:#5c6270">${data.newAgents
           .map((a) => `<li style="margin:0 0 4px">${esc(agentLabel(a))}, first seen ${esc(a.day)}</li>`)
           .join("")}</ul>`
      : "";
  const errorBlock =
    data.errorDays.length > 0
      ? `<div style="background:#fdf3e0;border-radius:12px;padding:14px 16px;font-size:14px;color:#92600a;margin-bottom:20px">AI crawlers were answered with errors: ${esc(
          data.errorDays.map((d) => `${d.errors} on ${d.day}`).join(", "),
        )}. Pages that fail for AI crawlers can drop out of AI answers. The MyKavo plugin in WordPress shows which pages failed.</div>`
      : "";

  const inner = `
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">AI crawlers</p>
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(data.websiteName)}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#5c6270">${esc(data.websiteHost)}</p>
    ${newBlock}
    ${errorBlock}
    ${button(data.dashboardUrl, "Open dashboard")}
  `;
  const text = [
    `AI crawlers on ${data.websiteHost}`,
    "",
    ...(data.newAgents.length > 0
      ? ["New AI crawlers:", ...data.newAgents.map((a) => `- ${agentLabel(a)}, first seen ${a.day}`), ""]
      : []),
    ...(data.errorDays.length > 0
      ? [`AI crawlers were answered with errors: ${data.errorDays.map((d) => `${d.errors} on ${d.day}`).join(", ")}.`, ""]
      : []),
    `Dashboard: ${data.dashboardUrl}`,
  ].join("\n");
  return { subject, html: shell(inner), text };
}
