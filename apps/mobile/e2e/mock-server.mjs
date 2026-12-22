#!/usr/bin/env node
/**
 * Mock MyKavo backend for the Android smoke run (.github/workflows/android-smoke.yml).
 *
 * Plain Node, no dependencies. Listens on PORT (default 4010); the emulator
 * reaches it as http://10.0.2.2:4010. It answers every endpoint the app calls
 * with fixtures shaped like the real routes in apps/web/src/app/api/**:
 *
 *   - Better Auth email sign-in, get-session and sign-out, setting the same
 *     cookie the production server sets (__Secure-better-auth.session_token,
 *     because mykavo.app is https) so @better-auth/expo stores and replays it.
 *   - /api/mobile/* reads, the web routes the app mutates through, and the
 *     admin screens (the owner is an admin, so the smoke user is one too).
 *   - Ask Kavo: meta, a slow NDJSON answer that needs one /api/ask/continue
 *     round, connections, and a pull request proposal whose live status moves
 *     on as it is polled.
 *
 * Every request is logged to stdout as one line. Crash reports that reach
 * /api/mobile/crash are also appended to CRASH_LOG (default
 * ./crash-reports.ndjson) so the workflow can fail the run on them.
 */

import { appendFileSync } from "node:fs";
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 4010);
const CRASH_LOG = process.env.CRASH_LOG ?? "crash-reports.ndjson";
const COOKIE_NAME = "__Secure-better-auth.session_token";
const SESSION_TOKEN = "smokeSessionToken0123456789abcdef";
// Production cookies are "<token>.<hmac>", URL-encoded.
const COOKIE_VALUE = encodeURIComponent(`${SESSION_TOKEN}.c21va2Utc2lnbmF0dXJlLWZvci10ZXN0cw==`);

const now = () => Date.now();
const iso = (msAgo = 0) => new Date(now() - msAgo).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function log(...parts) {
  console.log(new Date().toISOString(), ...parts);
}

/* ------------------------------- fixtures -------------------------------- */

const USER = {
  id: "usr_smoke",
  name: "Smoke Tester",
  email: "smoke@mykavo.test",
  emailVerified: true,
  image: null,
  twoFactorEnabled: false,
};

const WORKSPACE = { id: "ws_smoke", name: "Smoke Agency", role: "OWNER", plan: "pro" };

const WEBSITES = [
  { id: "web_acme", name: "Acme Plumbing", url: "https://acme-plumbing.example", pages: 12, open: 4, sev: "CRITICAL", health: "up" },
  { id: "web_bloom", name: "Bloom Florist", url: "https://bloomflorist.example", pages: 6, open: 2, sev: "MEDIUM", health: "up" },
  { id: "web_north", name: "North Dental", url: "https://northdental.example", pages: 3, open: 0, sev: null, health: "down" },
];

const CHANGES = [
  { id: "chg_noindex", websiteId: "web_acme", title: "Page became noindex", severity: "CRITICAL", category: "SEO", changeType: "ROBOTS_CHANGED", path: "/pricing", prev: "index, follow", cur: "noindex, nofollow", status: "NEW", ago: 40 * MIN },
  { id: "chg_404", websiteId: "web_acme", title: "Page returns 404", severity: "CRITICAL", category: "AVAILABILITY", changeType: "HTTP_STATUS", path: "/contact", prev: "200", cur: "404", status: "NEW", ago: 2 * HOUR },
  { id: "chg_visual", websiteId: "web_acme", title: "Hero section changed visually (23.4%)", severity: "HIGH", category: "VISUAL", changeType: "VISUAL_DIFF", path: "/", prev: null, cur: "23.4%", status: "NEW", ago: 5 * HOUR },
  { id: "chg_links", websiteId: "web_acme", title: "17 internal links became broken", severity: "HIGH", category: "LINKS", changeType: "BROKEN_LINKS", path: null, prev: "0", cur: "17", status: "REVIEWED", ago: DAY },
  { id: "chg_gtm", websiteId: "web_bloom", title: "Google Tag Manager script removed", severity: "HIGH", category: "SCRIPT", changeType: "SCRIPT_REMOVED", path: "/", prev: "https://www.googletagmanager.com/gtm.js?id=GTM-ABC123", cur: null, status: "NEW", ago: 3 * HOUR },
  { id: "chg_title", websiteId: "web_bloom", title: "Title changed", severity: "MEDIUM", category: "SEO", changeType: "TITLE_CHANGED", path: "/weddings", prev: "Wedding Flowers | Bloom", cur: "Weddings and Events | Bloom Florist", status: "NEW", ago: 6 * HOUR },
  { id: "chg_weight", websiteId: "web_north", title: "Page weight increased 54%", severity: "MEDIUM", category: "PERFORMANCE", changeType: "PAGE_WEIGHT", path: "/", prev: "1.2 MB", cur: "1.85 MB", status: "APPROVED", ago: 2 * DAY },
  { id: "chg_cta", websiteId: "web_north", title: "\"Book an appointment\" button is missing", severity: "CRITICAL", category: "CONVERSION", changeType: "ELEMENT_MISSING", path: "/book", prev: "visible", cur: "missing", status: "RESOLVED", ago: 3 * DAY },
];

function site(id) {
  return WEBSITES.find((w) => w.id === id);
}

function changeItem(c) {
  return {
    id: c.id,
    title: c.title,
    severity: c.severity,
    category: c.category,
    status: c.status,
    detectedAt: iso(c.ago),
    websiteId: c.websiteId,
    websiteName: site(c.websiteId).name,
    pagePath: c.path,
  };
}

function changeDetail(c) {
  const w = site(c.websiteId);
  return {
    ...changeItem(c),
    description:
      c.category === "LINKS"
        ? "Internal links on several pages now point at pages that answer 404 or 500."
        : `MyKavo compared the latest scan of ${w.url}${c.path ?? ""} with its approved baseline and found this difference.`,
    changeType: c.changeType,
    previousValue: c.prev,
    currentValue: c.cur,
    brokenLinks:
      c.category === "LINKS"
        ? [
            { url: `${w.url}/services/drain-cleaning`, status: 404, pageCount: 9 },
            { url: `${w.url}/blog/winter-pipes`, status: 500, pageCount: 5 },
            { url: `${w.url}/old-offers`, status: null, pageCount: 3 },
          ]
        : [],
    websiteUrl: w.url,
    pageUrl: c.path ? `${w.url}${c.path}` : null,
    previousSnapshotId: c.category === "VISUAL" ? "snap_prev" : null,
    currentSnapshotId: c.category === "VISUAL" ? "snap_cur" : null,
    hasDiff: c.category === "VISUAL",
    canUpdateBaseline: c.status === "NEW" || c.status === "REVIEWED",
    notes:
      c.id === "chg_noindex"
        ? [{ id: "note_1", body: "Probably the staging robots setting leaked into production.", authorName: "Smoke Tester", createdAt: iso(20 * MIN) }]
        : [],
  };
}

function scanItem(i, w) {
  const statuses = ["COMPLETED", "PARTIAL", "COMPLETED", "FAILED", "COMPLETED", "RUNNING"];
  const status = statuses[i % statuses.length];
  return {
    id: `scan_${w.id}_${i}`,
    websiteId: w.id,
    websiteName: w.name,
    websiteUrl: w.url,
    status,
    triggerType: i === 5 ? "BASELINE" : i % 2 ? "MANUAL" : "SCHEDULED",
    startedAt: iso(i * DAY + 5 * MIN),
    completedAt: status === "RUNNING" ? null : iso(i * DAY),
    createdAt: iso(i * DAY + 6 * MIN),
    pagesRequested: w.pages,
    pagesScanned: status === "FAILED" ? 0 : status === "PARTIAL" ? w.pages - 2 : w.pages,
    pagesFailed: status === "FAILED" ? w.pages : status === "PARTIAL" ? 2 : 0,
    changesDetected: i === 0 ? w.open : i % 3,
    highestSeverity: i === 0 ? w.sev : i % 3 ? "LOW" : null,
  };
}

const SCANS = WEBSITES.flatMap((w) => [0, 1, 2, 3, 4].map((i) => scanItem(i, w))).sort(
  (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
);

function websiteRow(w) {
  return {
    id: w.id,
    workspaceId: WORKSPACE.id,
    name: w.name,
    url: w.url,
    normalizedUrl: w.url.replace(/^https?:\/\//, ""),
    status: w.id === "web_north" ? "PAUSED" : "ACTIVE",
    scanFrequency: "DAILY",
    timezone: "America/New_York",
    lastScanAt: iso(40 * MIN),
    nextScanAt: iso(-23 * HOUR),
    muteAlertsUntil: null,
    badgeEnabled: w.id === "web_acme",
    publicToken: w.id === "web_acme" ? "pub_acme" : null,
    statusPageEnabled: false,
    ignoredSelectors: w.id === "web_acme" ? [".cookie-banner", "#live-chat"] : null,
    screenshotMasks: null,
    tags: w.id === "web_bloom" ? ["client", "shopify"] : null,
    createdAt: iso(60 * DAY),
    updatedAt: iso(DAY),
  };
}

const PAGE_PATHS = ["/", "/pricing", "/contact", "/about", "/services", "/blog", "/weddings", "/book", "/faq", "/careers", "/privacy", "/terms"];

function pagesFor(w) {
  return PAGE_PATHS.slice(0, w.pages).map((p, i) => ({
    id: `page_${w.id}_${i}`,
    websiteId: w.id,
    url: `${w.url}${p}`,
    normalizedUrl: `${w.url.replace(/^https?:\/\//, "")}${p}`,
    name: i === 0 ? "Homepage" : null,
    enabled: i !== 4,
    createdAt: iso(60 * DAY),
    updatedAt: iso(DAY),
    baselineVersion: i === 3 ? null : 1 + (i % 3),
  }));
}

function overviewSite(w) {
  return {
    id: w.id,
    name: w.name,
    url: w.url,
    status: w.id === "web_north" ? "PAUSED" : "ACTIVE",
    health: w.health,
    monitoredPages: w.pages,
    openChanges: w.open,
    highestOpenSeverity: w.sev,
    lastScanAt: iso(40 * MIN),
    nextScanAt: iso(-23 * HOUR),
    scanInProgress: w.id === "web_bloom",
  };
}

function websiteDetail(w) {
  const pages = pagesFor(w);
  return {
    website: { ...websiteRow(w), autoPause: w.id === "web_north" ? "DORMANT" : null },
    pages,
    stats: {
      monitoredPages: w.pages,
      baselinedPages: pages.filter((p) => p.baselineVersion !== null).length,
      openChanges: w.open,
      highestOpenSeverity: w.sev,
    },
    health: {
      status: w.health,
      httpStatus: w.health === "down" ? 503 : 200,
      checkedAt: iso(3 * MIN),
      uptime24h: w.health === "down" ? 91.2 : 100,
      avgResponseMs24h: 412,
      uptime7d: 99.4,
      checks7d: 2016,
      sslDaysLeft: w.id === "web_bloom" ? 9 : 74,
      sslValidTo: iso(-74 * DAY),
    },
    domain: {
      name: w.url.replace(/^https?:\/\//, ""),
      expiresAt: iso(-200 * DAY),
      registrar: "Namecheap, Inc.",
      checkedAt: iso(2 * DAY),
      lookupError: null,
      daysRemaining: 200,
      urgency: "ok",
      message: "",
      blockingStatuses: [],
    },
    stack: {
      technologies: [
        { slug: "wordpress", name: "WordPress", category: "CMS", version: "6.7.1", evidence: "meta generator tag" },
        { slug: "google-tag-manager", name: "Google Tag Manager", category: "Analytics", version: null, evidence: "gtm.js script" },
        { slug: "cloudflare", name: "Cloudflare", category: "CDN", version: null, evidence: "cf-ray header" },
      ],
      platform: "wordpress",
      components: [{ kind: "plugin", slug: "yoast", name: "Yoast SEO", version: "23.9" }],
      pagesRead: w.pages,
      assetsSeen: 48,
      assetsVersioned: 31,
    },
    incidents:
      w.health === "down"
        ? [{ id: "inc_1", kind: "DOWN", openedAt: iso(25 * MIN), resolvedAt: null, detail: "HTTP 503 from 2 regions" }]
        : [{ id: "inc_2", kind: "SSL", openedAt: iso(5 * DAY), resolvedAt: iso(4 * DAY), detail: "Certificate renewed late" }],
    recentScans: SCANS.filter((s) => s.websiteId === w.id),
    scanInProgress: w.id === "web_bloom" ? { scanId: `scan_${w.id}_0` } : null,
    capabilities: {
      canRunManualScan: w.id !== "web_north",
      manualScanBlockedReason: w.id === "web_north" ? "This website is paused." : null,
    },
  };
}

function scanDetail(s) {
  const w = site(s.websiteId);
  return {
    scan: s,
    changes: CHANGES.filter((c) => c.websiteId === w.id).map(changeItem),
    pages: PAGE_PATHS.slice(0, w.pages).map((p, i) => ({
      snapshotId: `snap_${s.id}_${i}`,
      url: `${w.url}${p}`,
      path: p,
      title: i === 2 ? null : `${w.name} ${p === "/" ? "Home" : p.slice(1)}`,
      httpStatus: i === 2 ? 404 : 200,
      responseTimeMs: 200 + i * 37,
      pageWeightBytes: 900_000 + i * 12_345,
      requestCount: 40 + i,
      errorCode: i === 2 ? "HTTP_404" : null,
      errorMessage: i === 2 ? "The page answered 404 Not Found." : null,
      hasScreenshot: i !== 2,
      isBaseline: i === 0,
      baselineVersion: i === 3 ? null : 2,
    })),
    openChangeCount: w.open,
  };
}

function me() {
  return {
    user: { id: USER.id, name: USER.name, email: USER.email, image: null, twoFactorEnabled: false },
    admin: { usage: true, users: true, appRequests: true, tracking: true, automations: true, marketing: true, blog: true, command: true },
    aiWriter: true,
    workspaces: [
      { id: WORKSPACE.id, name: WORKSPACE.name, role: "OWNER", isActive: true },
      { id: "ws_side", name: "Side Projects", role: "ADMIN", isActive: false },
    ],
    plan: {
      id: "pro",
      name: "Pro",
      trialEndsAt: null,
      paidWebsites: null,
      limits: { websites: 25, pagesPerSite: 500, scanFrequency: "DAILY", seats: 3, aiExplanationsPerMonth: 200 },
    },
  };
}

const CHANNELS = ["web", "android", "wordpress", "shopify", "chrome", "mcp"];

function channelStates(active) {
  return Object.fromEntries(
    CHANNELS.map((c) => [
      c,
      c === active
        ? { status: "active", label: "Active", detail: "Used today", lastAt: iso(HOUR) }
        : { status: "none", label: "Not used", detail: null, lastAt: null },
    ]),
  );
}

function trackingRow(i) {
  const ch = CHANNELS[i % CHANNELS.length];
  return {
    id: `usr_${i}`,
    name: `Person ${i}`,
    email: `person${i}@example.com`,
    internal: i === 0,
    signedUpAt: iso((i + 1) * 3 * DAY),
    plan: i % 3 === 0 ? "pro" : "free",
    paid: i % 3 === 0,
    websites: i % 4,
    monitoring: i % 2 === 0,
    lastActiveAt: i === 5 ? null : iso(i * HOUR),
    lastChannel: i === 5 ? null : ch,
    activeDays30: 30 - i * 3,
    spark: Array.from({ length: 14 }, (_, d) => (d % 3 === 0 ? [ch] : [])),
    channels: channelStates(ch),
  };
}

const ADMIN = {
  "/api/mobile/admin/pulse": () => ({
    generatedAt: iso(),
    alerts: [
      { level: "warning", title: "Worker queue is growing", detail: "42 scans queued for over 5 minutes" },
      { level: "info", title: "New app version", detail: "1.3.1 is on 12 devices" },
    ],
    worker: { state: "healthy", minutesAgo: 1, detail: "Last heartbeat 1 minute ago" },
    users: { total: 1204, today: 7, week: 58, activeToday: 211, online: 14, signups14d: [3, 5, 2, 8, 4, 6, 9, 3, 2, 7, 5, 4, 6, 7] },
    revenue: { mrrUsd: 3412, paying: 118, byPlan: [{ plan: "Starter", count: 61 }, { plan: "Pro", count: 44 }, { plan: "Agency", count: 13 }], onHold: 2, cancelling: 3, trials: 19 },
    scans: { total24h: 980, completed24h: 951, partial24h: 18, failed24h: 11, running: 6, queued: 42, avgSeconds: 38, recentFailures: [{ id: "scan_x", website: "example.org", error: "DNS_FAILURE", at: iso(30 * MIN) }] },
    monitoring: { websites: 860, active: 801, paused: 51, errored: 8, pages: 14210, openIncidents: 4, changes24h: { critical: 3, high: 17, medium: 44, low: 120, info: 380 } },
    ai: { configured: true, paused: false, pools: [{ label: "Ask Kavo", spentUsd: 41.2, capUsd: 150 }, { label: "Writer", spentUsd: 12.9, capUsd: 60 }], spentTodayUsd: 54.1, jobs24h: { running: 2, queued: 1, done: 88, failed: 3 }, posts24h: 14, postsTotal: 1203, rollout: "all", recentFailures: [] },
    wordpress: { connected: 212, versions: [{ version: "1.3.2", count: 160 }, { version: "1.3.1", count: 52 }], draftsQueued: 1, draftsStuck: 0, drafts24h: 22, draftsFailed24h: 1 },
    channels: { email24h: 640, emailFailed24h: 2, pushDevices: 88, pushDisabled: 6, appVersions: [{ version: "1.3.1", count: 12 }, { version: "1.2.0", count: 70 }] },
    inbox: { appRequestsPending: 3, serviceRequests7d: 5, support24h: 2 },
    feed: [
      { id: "f1", kind: "signup", title: "New signup", detail: "agency@example.com", at: iso(5 * MIN), tone: "good" },
      { id: "f2", kind: "payment", title: "Payment received", detail: "$29 Pro", at: iso(20 * MIN), tone: "good" },
      { id: "f3", kind: "scan_failed", title: "Scan failed", detail: "example.org: DNS failure", at: iso(30 * MIN), tone: "bad" },
      { id: "f4", kind: "change", title: "Critical change", detail: "acme-plumbing.example became noindex", at: iso(40 * MIN), tone: "bad" },
    ],
  }),
  "/api/mobile/usage": () => ({
    generatedAt: iso(),
    meters: [
      { id: "db", label: "Database", provider: "Neon", used: 3_200_000_000, limit: 10_000_000_000, unit: "bytes", state: "measured", detail: "3.2 GB of 10 GB" },
      { id: "r2", label: "Screenshots", provider: "Cloudflare R2", used: 41_000_000_000, limit: 100_000_000_000, unit: "bytes", state: "partial", detail: "Estimated" },
      { id: "email", label: "Emails", provider: "Resend", used: 9_100, limit: 50_000, unit: "count", state: "measured", detail: "This month" },
    ],
    stats: [
      { id: "users", order: 1, label: "Users", provider: "MyKavo", value: 1204, unit: "count", state: "measured", detail: "" },
      { id: "pages", order: 2, label: "Monitored pages", provider: "MyKavo", value: 14210, unit: "count", state: "measured", detail: "" },
      { id: "gsc", order: 3, label: "Search Console rows", provider: "Google", value: null, unit: "count", state: "unconfigured", detail: "Not set up" },
    ],
    uncapped: [{ label: "Browser minutes", detail: "Billed per minute on the worker host" }],
    problems: ["Search Console credentials are not configured."],
  }),
  "/api/mobile/users": () => ({
    rows: Array.from({ length: 12 }, (_, i) => ({ id: `usr_${i}`, name: `Person ${i}`, email: `person${i}@example.com`, joinedAt: iso(i * DAY), websites: i % 4, activated: i % 4 > 0 })),
    total: 1204,
    lastSevenDays: 58,
    error: null,
  }),
  "/api/mobile/app-requests": () => ({
    rows: [
      { id: "req_1", name: "Dana Lee", email: "dana@example.com", status: "PENDING", requestedAt: iso(HOUR), decidedAt: null, emailSent: false, downloadCount: 0, hasAccount: true },
      { id: "req_2", name: "Sam Ortiz", email: "sam@example.com", status: "APPROVED", requestedAt: iso(2 * DAY), decidedAt: iso(DAY), emailSent: true, downloadCount: 2, hasAccount: true },
      { id: "req_3", name: "pat", email: "pat@example.net", status: "DECLINED", requestedAt: iso(5 * DAY), decidedAt: iso(4 * DAY), emailSent: false, downloadCount: 0, hasAccount: false },
    ],
    pending: 1,
    approved: 1,
    total: 3,
    error: null,
  }),
  "/api/mobile/blog": () => ({
    posts: [
      { id: "post_1", slug: "website-change-monitoring", title: "Website change monitoring, explained", excerpt: "What to watch and why.", status: "PUBLISHED", publishedAt: iso(10 * DAY), updatedAt: iso(9 * DAY) },
      { id: "post_2", slug: "noindex-disasters", title: "Five noindex disasters", excerpt: null, status: "DRAFT", publishedAt: null, updatedAt: iso(DAY) },
    ],
  }),
  "/api/mobile/automations": () => ({
    ready: true,
    unsubscribes: { total: 41, last30d: 6 },
    automations: [
      { key: "welcome", name: "Welcome", group: "Onboarding", trigger: "Right after signup", unsubscribable: false, enabled: true, customised: false, sendOnDay: 0, offer: null, stats: { sent7d: 58, sent30d: 230, failed30d: 1, lastSentAt: iso(HOUR) } },
      { key: "trial_end", name: "Trial ending", group: "Plan & monitoring", trigger: "3 days before a trial ends", unsubscribable: true, enabled: false, customised: true, sendOnDay: null, offer: { code: "STAY20", percent: 20 }, stats: { sent7d: 4, sent30d: 19, failed30d: 0, lastSentAt: null } },
    ],
    flowsReady: true,
    flows: [{ id: "flow_1", name: "First website nudges", status: "ACTIVE", trigger: "first_website", steps: 3, updatedAt: iso(3 * DAY), runs: { active: 12, completed: 80, stopped: 4 }, sent: 260 }],
    systemFlows: [{ id: "sys_1", name: "Change alerts", triggerLabel: "On a high or critical change", description: "The alert emails", sent30d: 1900 }],
    updates: {
      ready: true,
      plugin: { product: "WordPress plugin", release: { version: "1.3.2", detectedAt: iso(2 * DAY), sendRequestedAt: null }, suggestedVersion: "1.3.2", total: 212, outdated: 52, waiting: 52, notified: 0 },
      app: { product: "Android app", release: null, suggestedVersion: "1.3.1", total: 82, outdated: 70, waiting: 0, notified: 0 },
    },
  }),
  "/api/mobile/email-marketing": () => ({
    configured: true,
    provider: "brevo",
    forcedResend: false,
    sender: { name: "MyKavo", email: "hello@mykavo.app" },
    checks: { apiKey: true, senderEmail: true, senderVerified: true, domainAuthenticated: null, migration: true, synced: true },
    account: { plan: "Starter", creditsLeft: 18_000 },
    report: { requests: 4000, delivered: 3950, hardBounces: 12, softBounces: 30, uniqueOpens: 1800, uniqueClicks: 420, spamReports: 1, blocked: 8, unsubscribed: 14 },
    audiences: [{ key: "all", id: 2, name: "All users", description: "Everyone who can be emailed", subscribers: 1150 }],
    mykavo: { accounts: 1204, optedOut: 54 },
    syncs: [{ id: "sync_1", kind: "full", status: "done", startedAt: iso(DAY), finishedAt: iso(DAY - 2 * MIN), contacts: 1150, error: null }],
    campaigns: [{ id: 7, name: "December update", subject: "What is new in MyKavo", status: "sent", createdAt: iso(5 * DAY), sentDate: iso(4 * DAY), stats: { sent: 1100, delivered: 1090, uniqueViews: 520, uniqueClicks: 130, unsubscriptions: 4, hardBounces: 3, softBounces: 7, complaints: 0 } }],
    errors: {},
  }),
  "/api/mobile/search-console": () => ({
    websites: WEBSITES.slice(0, 2).map((w) => ({
      websiteId: w.id,
      name: w.name,
      url: w.url,
      property: `sc-domain:${w.url.replace(/^https?:\/\//, "")}`,
      lastSyncAt: iso(6 * HOUR),
      lastError: null,
      windowDays: 28,
      current: { clicks: 1240, impressions: 48_200, ctr: 0.0257, position: 14.2 },
      previous: { clicks: 1100, impressions: 45_100, ctr: 0.0244, position: 15.1 },
      trend: Array.from({ length: 28 }, (_, d) => ({ date: new Date(now() - (27 - d) * DAY).toISOString().slice(0, 10), clicks: 30 + (d % 7) * 5, impressions: 1500 + d * 20 })),
      topQueries: [
        { key: "emergency plumber", clicks: 210, impressions: 4200, ctr: 0.05, position: 3.4, clicksDelta: 22 },
        { key: "drain cleaning near me", clicks: 98, impressions: 3900, ctr: 0.025, position: 7.9, clicksDelta: null },
      ],
      topPages: [{ key: `${w.url}/`, clicks: 600, impressions: 20_000, ctr: 0.03, position: 9.1, clicksDelta: -12 }],
    })),
  }),
  "/api/mobile/keywords": () => ({
    websites: WEBSITES.map((w, i) => ({ id: w.id, name: w.name, url: w.url, ready: i < 2, searchConsole: i === 0, wordpress: i === 0, posts: 3 - i, ideas: 12 - i * 4 })),
    writing: 0,
    allowance: { postsLeft: 8, reportsLeft: 2, postsLimit: 10, reportsLimit: 3, refillsOn: "January 3", blocked: null },
  }),
};

function trackingResponse() {
  const rows = Array.from({ length: 8 }, (_, i) => trackingRow(i));
  return {
    recording: true,
    kpis: {
      users: 1204,
      activeToday: 211,
      active7d: 540,
      active30d: 880,
      byChannel: Object.fromEntries(CHANNELS.map((c, i) => [c, { adopted: 100 - i * 10, active: 50 - i * 5, stuck: i }])),
      funnel: [
        { label: "Signed up", count: 1204 },
        { label: "Added a website", count: 860 },
        { label: "Paid", count: 118 },
      ],
    },
    daily: Array.from({ length: 14 }, (_, d) => ({ day: new Date(now() - (13 - d) * DAY).toISOString().slice(0, 10), ...Object.fromEntries(CHANNELS.map((c, i) => [c, 10 + d + i])) })),
    extension: { installs: 44, steps: [{ label: "Installed", count: 44 }, { label: "Signed in", count: 30 }] },
    show: "all",
    includeInternal: false,
    shows: [
      { id: "all", label: "All", count: 1204 },
      { id: "active", label: "Active", count: 540 },
      { id: "stuck", label: "Stuck", count: 31 },
    ],
    total: rows.length,
    rows,
  };
}

function userTracking(id) {
  const i = Number(id.replace(/\D/g, "")) || 1;
  const row = { ...trackingRow(i), id };
  return {
    row,
    workspaces: [{ id: "ws_x", name: `${row.name}'s workspace`, role: "OWNER", plan: row.plan }],
    websites: [{ id: "web_x", name: "Example", url: "https://example.org", createdAt: iso(20 * DAY), lastScanAt: iso(HOUR) }],
    heat: CHANNELS.slice(0, 2).map((channel) => ({ channel, days: Array.from({ length: 14 }, (_, d) => ({ day: new Date(now() - (13 - d) * DAY).toISOString().slice(0, 10), pings: d % 4 })) })),
    timeline: [
      { at: iso(HOUR), channel: "android", title: "Opened the app", detail: "android/1.3.1" },
      { at: iso(3 * DAY), channel: "account", title: "Signed up", detail: null },
    ],
    pages: [{ label: "Overview", route: "/dashboard", views: 40, lastAt: iso(HOUR) }],
    devices: [{ label: "Pixel 8", app: true, firstAt: iso(10 * DAY), lastAt: iso(HOUR), kind: "push" }],
  };
}

function writerSite(id) {
  const w = site(id) ?? WEBSITES[0];
  return {
    website: { id: w.id, name: w.name, url: w.url },
    profile: { businessType: "Local plumber", services: ["Drain cleaning", "Water heaters"], audience: "Homeowners", country: "US", language: "en", confirmed: true },
    jobs: {},
    report: {
      id: "rep_1",
      summary: "Strong local intent keywords with weak competition.",
      createdAt: iso(2 * DAY),
      opportunities: [
        { rank: 1, keyword: "tankless water heater install", intent: "commercial", cluster: "Water heaters", reason: "Rising demand, thin results", suggestedTitle: "Tankless Water Heater Installation: Costs and Timeline", competition: "low", popularity: 72, position: 18.2, impressions: 900 },
        { rank: 2, keyword: "how to unclog a drain", intent: "informational", cluster: "Drains", reason: "You rank on page 2", suggestedTitle: "How to Unclog a Drain Without Chemicals", competition: "medium", popularity: 88, position: null, impressions: null },
      ],
      hiddenCount: 4,
    },
    posts: [{ id: "wpost_1", keyword: "emergency plumber", title: "What Counts as a Plumbing Emergency?", status: "READY", updatedAt: iso(DAY), wpDraft: null }],
    wordpress: { siteUrl: w.url, pluginVersion: "1.3.2", supportsDrafts: true, draftsUrl: `${w.url}/wp-admin/edit.php?post_status=draft` },
    writing: {},
    allowance: { postsLeft: 8, reportsLeft: 2, postsLimit: 10, reportsLimit: 3, refillsOn: "January 3", blocked: null, upgrade: null },
  };
}

function writerPost(id) {
  return {
    id,
    websiteId: "web_acme",
    website: { name: "Acme Plumbing", url: "https://acme-plumbing.example" },
    keyword: "emergency plumber",
    title: "What Counts as a Plumbing Emergency?",
    metaDescription: "Burst pipe, no hot water or a sewage smell? Here is when to call now.",
    status: "READY",
    updatedAt: iso(DAY),
    words: 1240,
    blocks: [
      { type: "h2", text: "Signs you need a plumber now" },
      { type: "p", text: "Water where it should not be is the first sign." },
      { type: "li", text: "A burst pipe" },
      { type: "li", text: "Sewage backing up" },
      { type: "quote", text: "Turn off the main valve first." },
    ],
    faq: [{ question: "Is a dripping tap an emergency?", answer: "Usually not." }],
    wordpress: null,
    wpDraft: null,
  };
}

/* -------------------------------- Ask Kavo -------------------------------- */

const MODELS = {
  all: [
    { id: "claude-haiku-5-5", name: "Haiku 5.5", blurb: "Quickest answers", minPlan: "free" },
    { id: "claude-sonnet-5-5", name: "Sonnet 5.5", blurb: "Fast and sharp", minPlan: "pro" },
    { id: "claude-opus-5-5", name: "Opus 5.5", blurb: "Deepest analysis", minPlan: "pro" },
  ],
  allowed: ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"],
  default: "claude-opus-5-5",
};

let questionsLeft = 30;
let conversationCount = 0;
/** id -> { status, polls } */
const proposals = new Map();

const ANSWER_PART_1 = [
  "## What I found on acme-plumbing.example\n\n",
  "I audited the homepage and **/pricing** live. The biggest problem: ",
  "`/pricing` now sends `noindex, nofollow`, so Google will drop it.\n\n",
  "> [!CRITICAL]\n> /pricing is blocked from search results. Every day it stays this way you lose rankings.\n\n",
  "> [!WARNING]\n> The canonical on /contact points at the staging host `staging.acme-plumbing.example`.\n\n",
  "### Tags compared\n\n",
  "| Page | Robots | Canonical | Title length |\n",
  "| --- | --- | --- | --- |\n",
  "| / | index, follow | self | 54 |\n",
  "| /pricing | **noindex** | self | 61 |\n",
  "| /contact | index, follow | staging host | 38 |\n\n",
];

const ANSWER_PART_2 = [
  "### The fix\n\n",
  "Your theme sets robots from an environment flag. In `functions.php`:\n\n",
  "```php\nadd_filter('wp_robots', function ($robots) {\n    if (wp_get_environment_type() === 'production') {\n        unset($robots['noindex'], $robots['nofollow']);\n    }\n    return $robots;\n});\n```\n\n",
  "> [!TIP]\n> Add `/pricing` to MyKavo's monitored pages so a repeat is caught within a day.\n\n",
  "> [!OK]\n> Google Tag Manager and Search Console verification are present on every page.\n\n",
  "## Fix list\n\n",
  "- [ ] Remove noindex from /pricing\n",
  "- [ ] Point the /contact canonical at the production host\n",
  "- [ ] Request indexing for /pricing in Search Console\n\n",
  "Read more in [Google's robots meta guide](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag) ",
  "or email [support](mailto:support@mykavo.app). I prepared a pull request below.\n",
];

function proposalView(id) {
  const state = proposals.get(id) ?? { status: "pending", polls: 0 };
  const base = {
    id,
    kind: "pull_request",
    title: "Remove noindex from /pricing in production",
    summary: "Stops the theme adding noindex outside staging, and fixes the /contact canonical host.",
    status: state.status,
    resultUrl: state.status === "pending" ? null : "https://github.com/acme/acme-site/pull/42",
    error: null,
    target: "acme/acme-site",
    host: "github",
    files: [
      {
        path: "wp-content/themes/acme/functions.php",
        reason: "Only add noindex outside production",
        isNew: false,
        preview: [{ before: "$robots['noindex'] = true;", after: "if (wp_get_environment_type() !== 'production') {\n  $robots['noindex'] = true;\n}" }],
      },
      { path: "wp-content/themes/acme/inc/canonical.php", reason: "Use the production host", isNew: true, preview: [{ before: "", after: "return home_url($path);" }] },
    ],
    readiness: {
      verdict: "caution",
      checkedAt: iso(MIN),
      defaultBranch: "main",
      blockers: [],
      cautions: ["No tests run on pull requests."],
      notes: ["Netlify builds a deploy preview for every pull request."],
      ci: "absent",
      target: { provider: "netlify", id: "nf_1", name: "acme-site", url: "https://acme-plumbing.example", productionBranch: "main", previews: "on", autoPublish: "on", buildsStopped: false },
    },
  };
  if (state.status === "applied") {
    const ready = state.polls >= 2;
    base.live = {
      checkedAt: iso(),
      pr: {
        state: "open",
        mergeable: ready ? "yes" : "checking",
        blockedBy: null,
        hostSaysClean: ready,
        headSha: "a1b2c3d",
        headRef: "kavo/fix-noindex",
        baseRef: "main",
        checks: { total: 2, pending: ready ? 0 : 2, failed: 0, failing: [], readable: true },
        preview: { provider: "netlify", phase: ready ? "ready" : "building", url: ready ? "https://deploy-preview-42--acme-site.netlify.app" : null, error: null },
        previewsExpected: true,
        mergedSha: null,
        mergedAt: null,
        gate: { ok: ready, reason: ready ? null : "Waiting for checks and the deploy preview." },
      },
    };
  } else if (state.status === "merged" || state.status === "live") {
    const ready = state.status === "live" || state.polls >= 2;
    if (ready) state.status = "live";
    base.status = state.status;
    base.merge = { sha: "d4e5f6a", at: iso(MIN), outside: false };
    base.live = {
      checkedAt: iso(),
      production: { provider: "netlify", siteName: "acme-site", siteUrl: "https://acme-plumbing.example", phase: ready ? "ready" : "building", deployUrl: "https://app.netlify.com/sites/acme-site/deploys/1", error: null },
      rollback: { available: true, reason: null, provider: "netlify", siteName: "acme-site", to: { id: "dep_0", commit: "9f8e7d6", at: iso(DAY) } },
    };
  } else if (state.status === "rolled_back") {
    base.rollback = { provider: "netlify", commit: "9f8e7d6", at: iso() };
  }
  return base;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function streamLines(res, lines, pause) {
  res.writeHead(200, {
    "content-type": "application/x-ndjson; charset=utf-8",
    "cache-control": "no-store",
    "x-accel-buffering": "no",
  });
  for (const line of lines) {
    if (res.destroyed) return;
    res.write(`${JSON.stringify(line)}\n`);
    await sleep(typeof line.wait === "number" ? line.wait : pause);
  }
  res.end();
}

async function chat(req, res, body) {
  questionsLeft = Math.max(0, questionsLeft - 1);
  const id = typeof body?.conversationId === "string" && body.conversationId ? body.conversationId : `conv_${++conversationCount}`;
  const question = typeof body?.question === "string" ? body.question : typeof body?.message === "string" ? body.message : "";
  const lines = [
    { type: "conversation", id, title: question ? question.slice(0, 48) : "Audit of acme-plumbing.example" },
    { type: "status", text: "Auditing https://acme-plumbing.example" },
    { type: "status", text: "Reading /pricing" },
    { type: "status", text: "Checking robots and canonical tags" },
    ...ANSWER_PART_1.map((text) => ({ type: "text", text })),
    { type: "continue" },
  ];
  await streamLines(res, lines, 280);
}

async function continueChat(req, res) {
  const proposalId = `prop_${Date.now().toString(36)}`;
  proposals.set(proposalId, { status: "pending", polls: 0 });
  const lines = [
    { type: "status", text: "Looking up the theme's robots filter" },
    ...ANSWER_PART_2.map((text) => ({ type: "text", text })),
    { type: "status", text: "Preparing a pull request" },
    { type: "proposal", proposal: proposalView(proposalId) },
    { type: "done" },
  ];
  await streamLines(res, lines, 300);
}

/* --------------------------------- server -------------------------------- */

function send(res, status, body, headers = {}) {
  const text = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(text);
}

function authed(req) {
  const cookie = req.headers.cookie ?? "";
  return cookie.includes(`${COOKIE_NAME}=`) && cookie.includes(SESSION_TOKEN);
}

function sessionBody() {
  return {
    session: {
      id: "ses_smoke",
      token: SESSION_TOKEN,
      userId: USER.id,
      expiresAt: iso(-7 * DAY),
      createdAt: iso(HOUR),
      updatedAt: iso(HOUR),
      ipAddress: "10.0.2.15",
      userAgent: "okhttp",
    },
    user: { ...USER, createdAt: iso(90 * DAY), updatedAt: iso(DAY) },
  };
}

function sessionCookie() {
  return `${COOKIE_NAME}=${COOKIE_VALUE}; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return { raw, json: undefined };
  try {
    return { raw, json: JSON.parse(raw) };
  } catch {
    return { raw, json: undefined };
  }
}

const PNG_1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);

async function handle(req, res) {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = req.method ?? "GET";
  const { raw, json } = await readBody(req);
  log(method, url.pathname + url.search, authed(req) ? "[cookie]" : "[no cookie]", raw ? raw.slice(0, 300).replace(/\s+/g, " ") : "");

  /* ---------------------------- unauthenticated ---------------------------- */
  if (path === "/api/mobile/crash" && method === "POST") {
    appendFileSync(CRASH_LOG, `${raw.replace(/\n/g, " ")}\n`);
    log("!!! CRASH REPORT", raw);
    return send(res, 200, { ok: true });
  }
  if (path === "/api/mobile/auth-config") return send(res, 200, { google: true });
  if (path === "/api/auth/sign-in/email" && method === "POST") {
    if (!json?.email || !json?.password) return send(res, 400, { code: "VALIDATION_ERROR", message: "Email and password are required" });
    return send(
      res,
      200,
      { redirect: false, token: SESSION_TOKEN, url: undefined, user: { ...USER, createdAt: iso(90 * DAY), updatedAt: iso(DAY) } },
      { "set-cookie": sessionCookie() },
    );
  }
  if (path === "/api/auth/get-session") {
    if (!authed(req)) return send(res, 200, null);
    return send(res, 200, sessionBody());
  }
  if (path === "/api/auth/sign-out") {
    return send(res, 200, { success: true }, { "set-cookie": `${COOKIE_NAME}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax` });
  }
  if (path === "/dashboard" || path === "/") {
    res.writeHead(200, { "content-type": "text/html" });
    return res.end("<!doctype html><title>MyKavo</title><h1>MyKavo dashboard (mock)</h1>");
  }

  /* ----------------------------- authenticated ----------------------------- */
  if (!authed(req)) {
    if (path === "/api/activity") return send(res, 200, { ok: true });
    return send(res, 401, { error: "Please sign in.", code: "signin" });
  }

  if (path === "/api/activity") return send(res, 200, { ok: true });
  if (path === "/api/mobile/me") return send(res, 200, me());
  if (path === "/api/mobile/overview") {
    return send(res, 200, {
      workspace: WORKSPACE,
      stats: { websites: WEBSITES.length, pages: 21, baselinedPages: 18, openChanges: 6 },
      websites: WEBSITES.map(overviewSite),
      recentChanges: CHANGES.slice(0, 5).map(changeItem),
    });
  }
  if (path === "/api/websites" && method === "GET") {
    return send(res, 200, { websites: WEBSITES.map((w) => ({ ...websiteRow(w), _count: { monitoredPages: w.pages } })) });
  }
  if (path === "/api/websites" && method === "POST") {
    return send(res, 201, { website: { id: "web_new", name: json?.name || "New site", url: json?.url || "https://new.example" } });
  }
  let m;
  if ((m = path.match(/^\/api\/mobile\/websites\/([^/]+)$/))) {
    const w = site(decodeURIComponent(m[1]));
    return w ? send(res, 200, websiteDetail(w)) : send(res, 404, { error: "Website not found." });
  }
  if ((m = path.match(/^\/api\/websites\/([^/]+)\/scan$/)) && method === "POST") {
    return send(res, 202, { scan: { id: `scan_manual_${Date.now()}`, websiteId: m[1], status: "QUEUED", triggerType: "MANUAL", createdAt: iso() } });
  }
  if ((m = path.match(/^\/api\/websites\/([^/]+)\/discover$/))) {
    return send(res, 200, {
      pages: ["/", "/about", "/services", "/contact", "/blog"].map((p, i) => ({ url: `https://new.example${p}`, source: i === 0 ? "homepage" : i < 3 ? "sitemap" : "homepage link" })),
      warnings: ["robots.txt lists no sitemap."],
      truncated: false,
      finalUrl: "https://new.example/",
    });
  }
  if ((m = path.match(/^\/api\/websites\/([^/]+)\/pages$/))) return send(res, 200, { pages: json?.pages ?? [] });
  if ((m = path.match(/^\/api\/websites\/([^/]+)$/)) && method === "PATCH") return send(res, 200, { website: { id: m[1], ...json } });
  if (path === "/api/mobile/changes") {
    const status = url.searchParams.get("status");
    const severity = url.searchParams.get("severity");
    const category = url.searchParams.get("category");
    const websiteId = url.searchParams.get("websiteId");
    const list = CHANGES.filter(
      (c) =>
        (status !== "open" || c.status === "NEW" || c.status === "REVIEWED") &&
        (!severity || c.severity === severity) &&
        (!category || c.category === category) &&
        (!websiteId || c.websiteId === websiteId),
    );
    return send(res, 200, { changes: list.map(changeItem), total: list.length, websites: WEBSITES.map((w) => ({ id: w.id, name: w.name })) });
  }
  if ((m = path.match(/^\/api\/mobile\/changes\/([^/]+)$/))) {
    const c = CHANGES.find((x) => x.id === decodeURIComponent(m[1]));
    return c ? send(res, 200, { change: changeDetail(c) }) : send(res, 404, { error: "Change not found." });
  }
  if ((m = path.match(/^\/api\/changes\/([^/]+)\/update-baseline$/))) return send(res, 200, { ok: true });
  if ((m = path.match(/^\/api\/changes\/([^/]+)$/)) && method === "PATCH") {
    const c = CHANGES.find((x) => x.id === m[1]);
    const next = { review: "REVIEWED", approve: "APPROVED", ignore: "IGNORED", resolve: "RESOLVED", reopen: "NEW" }[json?.action];
    if (c && next) c.status = next;
    return send(res, 200, { change: c ? changeDetail(c) : null });
  }
  if ((m = path.match(/^\/api\/changes\/([^/]+)\/diff$/)) || (m = path.match(/^\/api\/snapshots\/([^/]+)\/screenshot$/))) {
    res.writeHead(200, { "content-type": "image/png" });
    return res.end(PNG_1x1);
  }
  if (path === "/api/mobile/scans") {
    const websiteId = url.searchParams.get("websiteId");
    return send(res, 200, { scans: SCANS.filter((s) => !websiteId || s.websiteId === websiteId) });
  }
  if ((m = path.match(/^\/api\/mobile\/scans\/([^/]+)$/))) {
    const s = SCANS.find((x) => x.id === decodeURIComponent(m[1]));
    return s ? send(res, 200, scanDetail(s)) : send(res, 404, { error: "Scan not found." });
  }
  if ((m = path.match(/^\/api\/scans\/([^/]+)\/approve$/))) return send(res, 200, { pagesBaselined: 3, approvedChanges: 2 });
  if (path === "/api/workspace/switch") return send(res, 200, { ok: true });
  if (path === "/api/mobile/push/register") {
    if (method === "DELETE") return send(res, 200, { removed: 1 });
    return send(res, 200, { device: { id: "dev_1", enabled: true } });
  }
  if (path === "/api/mobile/push/test") return send(res, 200, { queued: true, devices: 1 });

  // Admin and writer reads.
  if (ADMIN[path]) return send(res, 200, ADMIN[path]());
  if (path === "/api/mobile/tracking") return send(res, 200, trackingResponse());
  if ((m = path.match(/^\/api\/mobile\/tracking\/([^/]+)$/))) return send(res, 200, userTracking(decodeURIComponent(m[1])));
  if ((m = path.match(/^\/api\/mobile\/blog\/([^/]+)$/))) return send(res, 200, { id: m[1], status: json?.status ?? "DRAFT", publishedAt: json?.status === "PUBLISHED" ? iso() : null, updatedAt: iso() });
  if ((m = path.match(/^\/api\/app-access\/([^/]+)$/))) return send(res, 200, { request: { id: m[1], status: json?.action === "approve" ? "APPROVED" : "DECLINED" }, emailSent: true });
  if (path === "/api/account/delete" || /^\/api\/admin\/users\/[^/]+\/delete$/.test(path)) {
    if (req.method === "POST") return send(res, 200, { ok: true, emailed: true });
    return send(res, 200, {
      consequences: ["2 websites, with every baseline, scan, screenshot, change and report", "Chats, connections, API keys and alert settings", "The paid plan, which is cancelled right away"],
      blocked: null,
      reasons: [
        { id: "not_what_i_needed", label: "It is not what I needed" },
        { id: "missing_feature", label: "A feature I need is missing" },
        { id: "too_expensive", label: "It costs too much" },
        { id: "other", label: "Something else" },
      ],
    });
  }
  if (path.startsWith("/api/admin/")) return send(res, 200, path === "/api/admin/ai-pause" ? { paused: json?.paused === true } : { ok: true });
  if ((m = path.match(/^\/api\/mobile\/keywords\/posts\/([^/]+)$/))) return send(res, 200, writerPost(decodeURIComponent(m[1])));
  if ((m = path.match(/^\/api\/mobile\/keywords\/([^/]+)$/))) return send(res, 200, writerSite(decodeURIComponent(m[1])));
  if ((m = path.match(/^\/api\/keywords\/([^/]+)\/jobs$/))) return send(res, 200, { jobId: "job_1", reused: false });
  if ((m = path.match(/^\/api\/keywords\/jobs\/([^/]+)$/))) return send(res, 200, { status: "done", step: null, progress: 100, error: null, resultId: "rep_1", kind: "deep" });
  if ((m = path.match(/^\/api\/keywords\/posts\/([^/]+)\/wordpress$/))) {
    return send(res, 200, { draft: { status: "queued", editUrl: null, error: null, queuedAt: iso(), deliveredAt: null, outdated: false, postVersion: 1 } });
  }

  // Ask Kavo.
  if (path === "/api/ask/conversations" && method === "GET") {
    return send(res, 200, { storageKey: "a1b2c3d4e5f60718", plan: "pro", quota: { kind: "daily", questions: 30 }, questionsLeft, models: MODELS });
  }
  if ((m = path.match(/^\/api\/ask\/conversations\/([^/]+)$/))) {
    if (method === "DELETE") return send(res, 200, { ok: true });
    return send(res, 200, { messages: [], pending: false });
  }
  if (path === "/api/ask/chat" && method === "POST") return chat(req, res, json);
  if (path === "/api/ask/continue" && method === "POST") return continueChat(req, res, json);
  if (path === "/api/ask/connections") {
    return send(res, 200, {
      canManage: true,
      groups: [{ title: "Code", providers: ["github", "gitlab"] }, { title: "Hosting", providers: ["netlify", "vercel"] }],
      providers: [
        { provider: "github", name: "GitHub", help: "", fields: [], connection: { accountLabel: "acme", connectedAt: iso(10 * DAY) } },
        { provider: "gitlab", name: "GitLab", help: "", fields: [], connection: null },
        { provider: "netlify", name: "Netlify", help: "", fields: [], connection: { accountLabel: null, connectedAt: iso(9 * DAY) } },
        { provider: "vercel", name: "Vercel", help: "", fields: [], connection: null },
      ],
    });
  }
  if ((m = path.match(/^\/api\/ask\/proposals\/([^/]+)\/(apply|merge|dismiss|rollback)$/)) && method === "POST") {
    const id = decodeURIComponent(m[1]);
    const next = { apply: "applied", merge: "merged", dismiss: "dismissed", rollback: "rolled_back" }[m[2]];
    proposals.set(id, { status: next, polls: 0 });
    await sleep(800);
    return send(res, 200, { proposal: proposalView(id) });
  }
  if ((m = path.match(/^\/api\/ask\/proposals\/([^/]+)$/))) {
    const id = decodeURIComponent(m[1]);
    const state = proposals.get(id) ?? { status: "pending", polls: 0 };
    state.polls += 1;
    proposals.set(id, state);
    return send(res, 200, { proposal: proposalView(id) });
  }

  return send(res, 404, { error: `Mock has no route for ${method} ${path}` });
}

createServer((req, res) => {
  handle(req, res).catch((err) => {
    log("handler error", err?.stack ?? err);
    if (!res.headersSent) send(res, 500, { error: "Mock server error" });
    else res.end();
  });
}).listen(PORT, "0.0.0.0", () => log(`mock MyKavo API listening on :${PORT}`));
