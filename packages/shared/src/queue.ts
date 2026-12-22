/**
 * Queue contract shared by the web app (producers) and workers (consumers).
 * Backed by pg-boss on the existing PostgreSQL instance - chosen over
 * BullMQ+Redis to keep infrastructure at zero cost (see docs/ARCHITECTURE.md).
 */

export const SCAN_WEBSITE_QUEUE = "scan-website";
export const SCHEDULER_SWEEP_QUEUE = "scheduler-sweep";
export const RETENTION_SWEEP_QUEUE = "retention-sweep";
export const LIGHTHOUSE_AUDIT_QUEUE = "lighthouse-audit";
export const HEALTH_SWEEP_QUEUE = "health-sweep";
/**
 * Quick change checks between full scans: a plain GET per monitored page,
 * fingerprinted, and a full scan the moment a page moves (see
 * page-fingerprint.ts and apps/worker/src/change-watch.ts).
 */
export const CHANGE_WATCH_QUEUE = "change-watch";
/** "Update available" emails: WordPress.org check and sends (product-updates.ts). */
export const PRODUCT_UPDATES_QUEUE = "product-updates";
export const REPORT_SWEEP_QUEUE = "report-sweep";
export const AUDIT_SWEEP_QUEUE = "audit-sweep";
export const BILLING_SWEEP_QUEUE = "billing-sweep";
/** Re-checks stores that pay through Shopify (cancellations, freezes). */
export const SHOPIFY_BILLING_SWEEP_QUEUE = "shopify-billing-sweep";
/** Plan upkeep: scan frequency by plan, ended trials, dormant Free workspaces. */
export const PLAN_SWEEP_QUEUE = "plan-sweep";
export const CLIENT_REPORT_SWEEP_QUEUE = "client-report-sweep";
export const GSC_SYNC_QUEUE = "gsc-sync";
export const GSC_SYNC_SWEEP_QUEUE = "gsc-sync-sweep";
/** Weekly RDAP pass: when does each monitored domain expire? */
export const DOMAIN_SWEEP_QUEUE = "domain-sweep";
/**
 * "Listen to this article": narrates blog posts that have no audio yet, or
 * whose text changed since they were narrated (apps/worker/src/blog-audio.ts).
 */
export const BLOG_AUDIO_SWEEP_QUEUE = "blog-audio-sweep";
/** Daily IndexNow submission of changed mykavo.app pages (Bing, and so ChatGPT search). */
export const INDEXNOW_QUEUE = "indexnow-submit";
/** Nightly pg_dump onto the worker's disk, proven by a restore (db-backup.ts). */
export const DB_BACKUP_QUEUE = "db-backup";
/**
 * WordPress Plugin Health: installed plugins checked against WordPress.org
 * (closed, or not updated in two years), one lookup a second, each plugin at
 * most weekly; then one email per workspace about newly flagged plugins.
 */
export const WP_PLUGIN_HEALTH_QUEUE = "wp-plugin-health";
/** WordPress AI crawler alerts: a new AI bot, or AI bots served errors. */
export const AI_CRAWLER_ALERT_QUEUE = "ai-crawler-alert";
/**
 * Delete object-storage keys whose owning rows are already gone. Enqueued the
 * moment a website is deleted so the bucket shrinks in seconds rather than
 * waiting for the nightly retention sweep, which drains the same table.
 */
export const ARTIFACT_PURGE_QUEUE = "artifact-purge";
/**
 * R2 storage audit (apps/worker/src/storage-audit.ts): walks the whole
 * bucket and classifies every object. "measure" stores the daily breakdown
 * and a dry run of the cleanup (the admin's "Preview cleanup"); "cleanup"
 * carries the cleanup out, then measures. The nightly retention sweep runs
 * both itself; this queue is for the admin's on-demand buttons.
 */
export const STORAGE_AUDIT_QUEUE = "storage-audit";
export const SITE_AUDIT_QUEUE = "site-audit";
/**
 * "Email me a free site audit" from the homepage. Its own queue so an
 * anonymous visitor's crawl never waits behind - or delays - a customer's.
 */
export const LEAD_AUDIT_QUEUE = "lead-audit";
/**
 * "Send me a test alert" from the app. Deliberately goes through the queue and
 * the worker rather than sending from the web request, so a green result
 * proves the REAL delivery path - web -> pg-boss -> worker -> Expo -> phone -
 * which is the whole point of a test.
 */
export const PUSH_TEST_QUEUE = "push-test";
/**
 * "Check what customers see" from Ask Kavo: open one page and look. The
 * check itself is the stored AskProposal row; `run` says which of its runs
 * this job is for, so an old job can never overwrite a newer run.
 */
export const CUSTOMER_CHECK_QUEUE = "customer-check";
export interface CustomerCheckJob {
  checkId: string;
  run: number;
}
/**
 * AI Keyword Agent jobs (site setup, deep analysis, post writing): one queue
 * with the job kind inside it, polled slowly, separate from every monitoring
 * queue so AI work can never delay a scan or an alert.
 */
export const AI_AGENT_QUEUE = "ai-agent";
/**
 * Hourly activation pass: the "baseline ready" confirmation and the one-time
 * "add your first website" reminder. Budgeted against the email plan's daily
 * and monthly limits (see apps/worker/src/email-budget.ts) so reminders only
 * ever spend what real alerts do not need.
 */
export const ACTIVATION_SWEEP_QUEUE = "activation-sweep";
/**
 * "Somebody just signed up." Goes to the platform operator, not to a customer.
 *
 * Enqueued from the signup hook rather than sent there: the hook runs inside
 * the request that creates the account, and a push must never be able to slow
 * that down or fail it. A pg-boss insert is one fast local write; the Expo
 * round trip happens in the worker where a failure costs nothing.
 */
export const ADMIN_SIGNUP_QUEUE = "admin-signup";
/**
 * "Welcome to MyKavo" - the one email a new account gets, to the CUSTOMER.
 *
 * A separate queue from ADMIN_SIGNUP_QUEUE even though both fire on the same
 * event, because they have different audiences and independent failure
 * modes. The operator alert returns early when ADMIN_EMAILS is unset, and
 * skips an admin's own signup; folding the customer's welcome into that job
 * would make those early returns silently swallow it too.
 *
 * Enqueued from the signup hook rather than sent there, for the same reason
 * as the admin alert: that hook runs inside the request that creates the
 * account, and an email round trip must never be able to slow it down or
 * fail it.
 */
export const WELCOME_EMAIL_QUEUE = "welcome-email";

export interface ScanWebsiteJob {
  scanId: string;
}

export interface LighthouseAuditJob {
  auditId: string;
}

export interface SiteAuditJob {
  siteAuditId: string;
  /** Plan-resolved crawl cap, decided by the web app at enqueue time. */
  maxPages: number;
}

export interface LeadAuditJob {
  /** The audit_lead row; the worker reads the URL and address from it. */
  leadId: string;
  /** Crawl cap - the Free plan's, decided by the web app (plans.ts). */
  maxPages: number;
  /** Pro's crawl cap, quoted in the upsell. */
  proAuditPages: number;
  /** Same-origin paths for the email's buttons (signup prefilled with the site, pricing). */
  fullReportPath: string;
  proPath: string;
}

export interface GscSyncJob {
  websiteId: string;
}

export interface ArtifactPurgeJob {
  /** For logging only - the worker drains the whole table regardless. */
  workspaceId: string;
}

export type StorageAuditMode = "measure" | "cleanup";

export interface StorageAuditJob {
  mode: StorageAuditMode;
  /** Who pressed the button, for the log and the panel. Never used for access. */
  requestedBy?: string;
}

export interface PushTestJob {
  /** Whose devices to alert. Never taken from client input - see the route. */
  userId: string;
}

export interface AdminSignupJob {
  /** The account that was just created. Everything else is read from the row. */
  userId: string;
}

/**
 * Whose welcome to send. Carries only the id: the worker reads the name and
 * address itself, so a job sitting in the queue never holds a stale copy of
 * either, and an account deleted before the job runs simply finds nothing.
 */
export interface WelcomeEmailJob {
  userId: string;
}

export interface AiAgentJob {
  /** ai_job.id; the row holds the kind and the input. */
  aiJobId: string;
}
