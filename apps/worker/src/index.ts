/**
 * MyKavo scan worker. Consumes SCAN_WEBSITE jobs from pg-boss (PostgreSQL-
 * backed queue - zero extra infrastructure) and executes them with a
 * bounded Playwright browser pool. Scales horizontally: run more processes.
 */

import "dotenv/config";
import { PgBoss } from "pg-boss";
import { BrowserPool, browserSandboxProblem, getDefaultStorage } from "@mykavo/scanner";
import {
  SCAN_WEBSITE_QUEUE,
  SCHEDULER_SWEEP_QUEUE,
  RETENTION_SWEEP_QUEUE,
  ARTIFACT_PURGE_QUEUE,
  STORAGE_AUDIT_QUEUE,
  type StorageAuditJob,
  LIGHTHOUSE_AUDIT_QUEUE,
  HEALTH_SWEEP_QUEUE,
  CHANGE_WATCH_QUEUE,
  PRODUCT_UPDATES_QUEUE,
  REPORT_SWEEP_QUEUE,
  AUDIT_SWEEP_QUEUE,
  BILLING_SWEEP_QUEUE,
  SHOPIFY_BILLING_SWEEP_QUEUE,
  PLAN_SWEEP_QUEUE,
  ACTIVATION_SWEEP_QUEUE,
  CLIENT_REPORT_SWEEP_QUEUE,
  SITE_AUDIT_QUEUE,
  LEAD_AUDIT_QUEUE,
  AI_AGENT_QUEUE,
  type AiAgentJob,
  GSC_SYNC_QUEUE,
  GSC_SYNC_SWEEP_QUEUE,
  DOMAIN_SWEEP_QUEUE,
  DB_BACKUP_QUEUE,
  BLOG_AUDIO_SWEEP_QUEUE,
  INDEXNOW_QUEUE,
  PUSH_TEST_QUEUE,
  ADMIN_SIGNUP_QUEUE,
  WELCOME_EMAIL_QUEUE,
  WP_PLUGIN_HEALTH_QUEUE,
  AI_CRAWLER_ALERT_QUEUE,
  CUSTOMER_CHECK_QUEUE,
  type CustomerCheckJob,
  type PushTestJob,
  type AdminSignupJob,
  type WelcomeEmailJob,
  type ScanWebsiteJob,
  type LighthouseAuditJob,
  type SiteAuditJob,
  type LeadAuditJob,
  type GscSyncJob,
} from "@mykavo/shared";
import { logger } from "./logger";
import { flushErrorAlarm, startErrorAlarm } from "./error-alarm";
import { BACKGROUND_POLL, BOSS_TUNING, ON_DEMAND_POLL, SWEEP_POLL, ensureQueue } from "./queue-tuning";
import { runCustomerCheckJob } from "./customer-check";
import { sendTestPush } from "./push";
import { runScanWebsiteJob } from "./scan-website";
import { runSchedulerSweep } from "./scheduler";
import { startDatabaseWatch } from "./db-watch";
import { runAdminSignupJob } from "./admin-signup";
import { runWelcomeEmailJob } from "./welcome-email";
import { runRetentionSweep } from "./retention";
import { backfillBaselineHistory } from "./scan-history-store";
import { runIndexNowSubmit } from "./indexnow";
import { recoverInterruptedAgentJobs, runAgentRetention, runAiAgentJob } from "./keyword-agent";
import { drainArtifactPurge } from "./purge-artifacts";
import { runStorageCleanup, runStorageMeasure } from "./storage-audit";
import { runLighthouseAuditJob } from "./lighthouse-audit";
import { runHealthSweep } from "./health";
import { runChangeWatchSweep } from "./change-watch";
import { runProductUpdates } from "./product-updates";
import { runReportSweep } from "./report";
import { runAuditSweep } from "./audit-sweep";
import { runBillingSweep } from "./billing-sweep";
import { runShopifyBillingSweep } from "./shopify-billing-sweep";
import { runPlanSweep } from "./plan-sweep";
import { runActivationSweep } from "./activation-email";
import { queueFirstSiteAudits } from "./first-audit";
import { runClientReportSweep } from "./client-report";
import { runSiteAuditJob } from "./site-audit";
import { runLeadAuditJob } from "./lead-audit";
import { runGscSync, runGscSweep } from "./gsc-sync";
import { runDomainSweep } from "./domain-check";
import { runPluginHealthSweep } from "./wp-plugin-health";
import { runAiCrawlerAlertSweep } from "./ai-crawler-alerts";
import { runDatabaseBackup } from "./db-backup";
import { pruneSnapshotText } from "./text-store";
import { startWatchdog } from "./watchdog";
import { startKeepWarm } from "./keep-warm";
import { startEgressSampler } from "./egress-sample";
import { startServerHealth } from "./server-health";
import { seedRepoPosts } from "./blog-seed";
import { runBlogAudioSweep } from "./blog-audio";

startErrorAlarm();

const SWEEP_CRON = process.env.SCHEDULER_CRON ?? "*/5 * * * *"; // every 5 minutes
const RETENTION_CRON = process.env.RETENTION_CRON ?? "0 3 * * *"; // daily 03:00 UTC
const HEALTH_CRON = process.env.HEALTH_CRON ?? "*/5 * * * *"; // every 5 minutes
// Quick change checks; each website is still checked at most hourly (paid)
// or every 6 hours (free) - see change-watch.ts.
const CHANGE_WATCH_CRON = process.env.CHANGE_WATCH_CRON ?? "*/10 * * * *";
// Update emails: WordPress.org is asked hourly; admin "Send" is picked up here.
const PRODUCT_UPDATES_CRON = process.env.PRODUCT_UPDATES_CRON ?? "*/10 * * * *";
const REPORT_CRON = process.env.REPORT_CRON ?? "0 8 * * 1"; // Mondays 08:00 UTC
const AUDIT_CRON = process.env.AUDIT_CRON ?? "0 6 * * 2"; // Tuesdays 06:00 UTC
const BILLING_CRON = process.env.BILLING_CRON ?? "0 9 * * *"; // daily 09:00 UTC
const SHOPIFY_BILLING_CRON = process.env.SHOPIFY_BILLING_CRON ?? "40 * * * *"; // hourly at :40
const ACTIVATION_CRON = process.env.ACTIVATION_CRON ?? "20 * * * *"; // hourly at :20
const PLAN_CRON = process.env.PLAN_CRON ?? "*/15 * * * *"; // every 15 minutes
const CLIENT_REPORT_CRON = process.env.CLIENT_REPORT_CRON ?? "30 8 * * *"; // daily 08:30 UTC
const GSC_CRON = process.env.GSC_CRON ?? "0 7 * * *"; // daily 07:00 UTC
// A registration changes once a year; weekly is already far more often than
// it can move, and keeps us a polite visitor to the registries.
const DOMAIN_CRON = process.env.DOMAIN_CRON ?? "0 5 * * 3"; // Wednesdays 05:00 UTC
// WordPress Plugin Health: each plugin is looked up weekly; the sweep runs
// daily so its 200-lookup cap spreads that work over the week.
const WP_PLUGIN_HEALTH_CRON = process.env.WP_PLUGIN_HEALTH_CRON ?? "10 4 * * *"; // daily 04:10 UTC
// WordPress AI crawler alerts: at most one email per website a day.
const AI_CRAWLER_ALERT_CRON = process.env.AI_CRAWLER_ALERT_CRON ?? "50 10 * * *"; // daily 10:50 UTC
// Before the 03:00 retention sweep, so each dump holds the day's data intact.
const BACKUP_CRON = process.env.BACKUP_CRON ?? "30 2 * * *"; // daily 02:30 UTC
const BLOG_AUDIO_CRON = process.env.BLOG_AUDIO_CRON ?? "*/10 * * * *"; // every 10 minutes
const INDEXNOW_CRON = process.env.INDEXNOW_CRON ?? "25 9 * * *"; // daily 09:25 UTC

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  logger.error("DATABASE_URL is not set - worker cannot start");
  process.exit(1);
}

async function main() {
  // Anything an earlier process left "running" started before this.
  const bootTime = new Date();
  const boss = new PgBoss({
    connectionString: DATABASE_URL,
    schema: "pgboss",
    // pg-boss opens its OWN pool, entirely separate from Prisma's, and it
    // does NOT read the `connection_limit` query parameter - that one is
    // Prisma-only. Left at pg-boss's default of 10, a single worker could
    // hold 10 queue connections plus Prisma's, which alone reaches the ~15
    // slots a Supabase session pooler allows. Two workers made it certain:
    //   (EMAXCONNSESSION) max clients reached in session mode
    // That is what silently killed comparisons on 2026-09-08 - the scan
    // reported success while the comparison never ran - and what stopped a
    // second worker from starting at all during the move to a real server.
    // Four is ample: the queue does short polls, not sustained parallel work.
    max: Number(process.env.PGBOSS_POOL_MAX ?? 4),
    // Idle egress: NOTIFY delivery + relaxed housekeeping (see queue-tuning.ts).
    ...BOSS_TUNING,
  });
  boss.on("error", (err) => logger.error("pg-boss error", {}, err));

  // Blog posts shipped with the code (blog-seed.ts): inserted once if missing.
  // In the background, and never fatal: the blog is not the worker's job.
  void seedRepoPosts().catch((err) => logger.error("repo blog posts failed", {}, err));

  await boss.start();
  await ensureQueue(boss, SCAN_WEBSITE_QUEUE, {
    retryLimit: 2,
    retryDelay: 30,
    expireInSeconds: 15 * 60,
  });

  const pool = new BrowserPool({ maxConcurrentPages: 3, restartAfterPages: 50 });

  await boss.work<ScanWebsiteJob>(
    SCAN_WEBSITE_QUEUE,
    { batchSize: 1, ...ON_DEMAND_POLL },
    async ([job]) => {
      logger.info("job received", { jobId: job.id, scanId: job.data.scanId });
      await runScanWebsiteJob(job.data.scanId, pool);
    },
  );

  // Central scheduler (spec §40): a single cron sweep, not one job per website.
  await ensureQueue(boss, SCHEDULER_SWEEP_QUEUE);
  await boss.work(SCHEDULER_SWEEP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runSchedulerSweep(boss);
  });
  await boss.schedule(SCHEDULER_SWEEP_QUEUE, SWEEP_CRON);

  // Retention cleanup (spec §60/§91): a daily sweep deletes expired snapshots,
  // their artifacts, and old change events per each workspace's plan window.
  // Up to 90 minutes: the sweep ends with the R2 storage cleanup and a full
  // bucket walk (storage-audit.ts), which outgrow pg-boss's 15 minute
  // default on a large backlog. updateQueue because the queue already exists.
  await ensureQueue(boss, RETENTION_SWEEP_QUEUE, { expireInSeconds: 90 * 60 });
  await boss.updateQueue(RETENTION_SWEEP_QUEUE, { expireInSeconds: 90 * 60 }).catch(() => {});
  await boss.work(RETENTION_SWEEP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runRetentionSweep();
    // Baselines whose links and scripts are still rows (older snapshots, or
    // an upload that failed) get their file, so comparisons read R2.
    await backfillBaselineHistory(getDefaultStorage())
      .then((copied) => copied > 0 && logger.info("baseline scan history copied to storage", { copied }))
      .catch((err) => logger.error("baseline scan history backfill failed", {}, err));
    const textPruned = await pruneSnapshotText();
    if (textPruned > 0) logger.info("page text pruned", { files: textPruned });
    // AI Keyword Agent data: separate step, so a failure here never stops
    // the monitoring retention above (which has already finished).
    await runAgentRetention()
      .then((counts) => logger.info("ai agent retention", counts))
      .catch((err) => logger.error("ai agent retention failed", {}, err));
  });
  await boss.schedule(RETENTION_SWEEP_QUEUE, RETENTION_CRON);

  // Storage reclaim: deletes objects whose owning rows are already gone.
  // Enqueued by the web app the moment a website is deleted, so the bucket
  // shrinks immediately rather than at 03:00; the retention sweep drains the
  // same table, so a missed job costs hours, not the saving itself.
  await ensureQueue(boss, ARTIFACT_PURGE_QUEUE, { retryLimit: 2 });
  await boss.work(ARTIFACT_PURGE_QUEUE, { batchSize: 1, ...BACKGROUND_POLL }, async () => {
    await drainArtifactPurge();
  });

  // R2 storage audit on demand: the admin's "Preview cleanup" (measure) and
  // "Run cleanup now" (cleanup). Nightly runs happen inside the retention
  // sweep. Never retried: a run that failed is simply pressed again, and a
  // lease stops two runs from overlapping either way.
  await ensureQueue(boss, STORAGE_AUDIT_QUEUE, { retryLimit: 0, expireInSeconds: 60 * 60 });
  await boss.work<StorageAuditJob>(STORAGE_AUDIT_QUEUE, { batchSize: 1, ...BACKGROUND_POLL }, async ([job]) => {
    if (!job) return;
    logger.info("storage audit job received", { jobId: job.id, mode: job.data.mode, requestedBy: job.data.requestedBy });
    if (job.data.mode === "cleanup") await runStorageCleanup("manual");
    else await runStorageMeasure("manual");
  });

  // Site-health sweep: uptime probe + SSL expiry for every ACTIVE website.
  await ensureQueue(boss, HEALTH_SWEEP_QUEUE);
  await boss.work(HEALTH_SWEEP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runHealthSweep();
  });
  await boss.schedule(HEALTH_SWEEP_QUEUE, HEALTH_CRON);

  // Quick change checks between full scans: a redesign or a broken deploy
  // triggers a full scan within the hour instead of waiting for the schedule.
  await ensureQueue(boss, CHANGE_WATCH_QUEUE, { retryLimit: 0, expireInSeconds: 15 * 60 });
  await boss.work(CHANGE_WATCH_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runChangeWatchSweep(boss);
  });
  await boss.schedule(CHANGE_WATCH_QUEUE, CHANGE_WATCH_CRON);

  // "Update available" emails for the WordPress plugin and the Android app.
  await ensureQueue(boss, PRODUCT_UPDATES_QUEUE, { retryLimit: 0, expireInSeconds: 15 * 60 });
  await boss.work(PRODUCT_UPDATES_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runProductUpdates();
  });
  await boss.schedule(PRODUCT_UPDATES_QUEUE, PRODUCT_UPDATES_CRON);

  // Weekly client-ready reports (spec §37): one summary email per ACTIVE
  // website every Monday morning - the agency forward-to-client selling point.
  await ensureQueue(boss, REPORT_SWEEP_QUEUE);
  await boss.work(REPORT_SWEEP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runReportSweep();
  });
  await boss.schedule(REPORT_SWEEP_QUEUE, REPORT_CRON);

  // Weekly Lighthouse audit sweep: enqueues one homepage audit per ACTIVE
  // website (Tuesdays by default - offset from the Monday report sweep) so
  // scores stay fresh and performance-drop alerts fire without user action.
  await ensureQueue(boss, AUDIT_SWEEP_QUEUE);
  await boss.work(AUDIT_SWEEP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runAuditSweep(boss);
  });
  await boss.schedule(AUDIT_SWEEP_QUEUE, AUDIT_CRON);

  // Daily client-report delivery sweep (Pro): emails each website's branded
  // report to configured client recipients on its weekly/monthly cadence.
  await ensureQueue(boss, CLIENT_REPORT_SWEEP_QUEUE);
  await boss.work(CLIENT_REPORT_SWEEP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runClientReportSweep();
  });
  await boss.schedule(CLIENT_REPORT_SWEEP_QUEUE, CLIENT_REPORT_CRON);

  // Daily billing sweep: "Pro renews soon / about to expire" reminder emails,
  // one per billing period (dedupe via Subscription.renewalReminderSentAt).
  await ensureQueue(boss, BILLING_SWEEP_QUEUE);
  await boss.work(BILLING_SWEEP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runBillingSweep();
  });
  await boss.schedule(BILLING_SWEEP_QUEUE, BILLING_CRON);

  // Shopify App Pricing: stores paying through Shopify, re-checked for
  // cancellations and freezes (Shopify sends no webhook for those).
  await ensureQueue(boss, SHOPIFY_BILLING_SWEEP_QUEUE, { expireInSeconds: 15 * 60 });
  await boss.work(SHOPIFY_BILLING_SWEEP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runShopifyBillingSweep();
  });
  await boss.schedule(SHOPIFY_BILLING_SWEEP_QUEUE, SHOPIFY_BILLING_CRON);

  // Plan upkeep: daily scans for paid plans and trials, ended trials,
  // dormant Free workspaces paused (emails go out with the activation sweep).
  await ensureQueue(boss, PLAN_SWEEP_QUEUE, { expireInSeconds: 10 * 60 });
  await boss.work(PLAN_SWEEP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runPlanSweep();
  });
  await boss.schedule(PLAN_SWEEP_QUEUE, PLAN_CRON);

  // Activation: "baseline ready" + the one-time "add your first website"
  // reminder, spending only the email budget alerts leave over.
  await ensureQueue(boss, ACTIVATION_SWEEP_QUEUE, { expireInSeconds: 20 * 60 });
  await boss.work(ACTIVATION_SWEEP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    // Day-one audits first, so their findings can go out in a later run.
    try {
      await queueFirstSiteAudits(boss);
    } catch (err) {
      logger.error("first site audits skipped this run", {}, err);
    }
    await runActivationSweep();
  });
  await boss.schedule(ACTIVATION_SWEEP_QUEUE, ACTIVATION_CRON);

  // Google Search Console: on-demand syncs + a daily sweep.
  await ensureQueue(boss, GSC_SYNC_QUEUE, { retryLimit: 1, expireInSeconds: 10 * 60 });
  await boss.work<GscSyncJob>(GSC_SYNC_QUEUE, { batchSize: 1, ...ON_DEMAND_POLL }, async ([job]) => {
    await runGscSync(job.data);
  });
  await ensureQueue(boss, GSC_SYNC_SWEEP_QUEUE);
  await boss.work(GSC_SYNC_SWEEP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runGscSweep();
  });
  await boss.schedule(GSC_SYNC_SWEEP_QUEUE, GSC_CRON);

  // Domain expiry (RDAP). One request per registrable domain, a second apart.
  await ensureQueue(boss, DOMAIN_SWEEP_QUEUE, { expireInSeconds: 20 * 60 });
  await boss.work(DOMAIN_SWEEP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runDomainSweep();
  });
  await boss.schedule(DOMAIN_SWEEP_QUEUE, DOMAIN_CRON);

  // "Listen to this article": narrates new and edited blog posts with
  // ElevenLabs. A no-op until ELEVENLABS_API_KEY is set (blog-audio.ts).
  await ensureQueue(boss, BLOG_AUDIO_SWEEP_QUEUE, { expireInSeconds: 60 * 60 });
  await boss.work(BLOG_AUDIO_SWEEP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runBlogAudioSweep();
  });
  await boss.schedule(BLOG_AUDIO_SWEEP_QUEUE, BLOG_AUDIO_CRON);

  // IndexNow: tell Bing (which ChatGPT search and Copilot answer from) about
  // new and changed pages daily, and every page on Sundays.
  await ensureQueue(boss, INDEXNOW_QUEUE, { expireInSeconds: 10 * 60 });
  await boss.work(INDEXNOW_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runIndexNowSubmit().catch((err) => logger.error("indexnow submit failed", {}, err));
  });
  await boss.schedule(INDEXNOW_QUEUE, INDEXNOW_CRON);

  // WordPress Plugin Health: WordPress.org lookups (one a second, at most
  // 200 a run, ~4 minutes) and one email per workspace about new risks.
  await ensureQueue(boss, WP_PLUGIN_HEALTH_QUEUE, { expireInSeconds: 20 * 60 });
  await boss.work(WP_PLUGIN_HEALTH_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runPluginHealthSweep();
  });
  await boss.schedule(WP_PLUGIN_HEALTH_QUEUE, WP_PLUGIN_HEALTH_CRON);

  // WordPress AI crawler alerts: a new AI bot, or AI bots served errors.
  await ensureQueue(boss, AI_CRAWLER_ALERT_QUEUE, { expireInSeconds: 15 * 60 });
  await boss.work(AI_CRAWLER_ALERT_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runAiCrawlerAlertSweep();
  });
  await boss.schedule(AI_CRAWLER_ALERT_QUEUE, AI_CRAWLER_ALERT_CRON);

  // Nightly database backup + restore check (db-backup.ts). Never retried:
  // a failure emails the operators, and tomorrow night is the next attempt.
  await ensureQueue(boss, DB_BACKUP_QUEUE, { retryLimit: 0, expireInSeconds: 60 * 60 });
  await boss.work(DB_BACKUP_QUEUE, { batchSize: 1, ...SWEEP_POLL }, async () => {
    await runDatabaseBackup();
  });
  await boss.schedule(DB_BACKUP_QUEUE, BACKUP_CRON);

  // "Send me a test alert" from the app. Short expiry: a test nobody receives
  // within a minute has failed its purpose, and a stale one arriving later
  // would be more confusing than none.
  await ensureQueue(boss, PUSH_TEST_QUEUE, { retryLimit: 0, expireInSeconds: 60 });
  await boss.work<PushTestJob>(
    PUSH_TEST_QUEUE,
    { batchSize: 1, ...ON_DEMAND_POLL },
    async ([job]) => {
      logger.info("push test job received", { jobId: job.id, userId: job.data.userId });
      await sendTestPush(job.data.userId);
    },
  );

  // "Check what customers see": someone is waiting in the chat. It shares the
  // scans' browser pool, so its page counts against the same limit. Never
  // retried: the person presses "Check again" instead.
  await ensureQueue(boss, CUSTOMER_CHECK_QUEUE, { retryLimit: 0, expireInSeconds: 3 * 60 });
  await boss.work<CustomerCheckJob>(CUSTOMER_CHECK_QUEUE, { batchSize: 1, ...ON_DEMAND_POLL }, async ([job]) => {
    if (job) await runCustomerCheckJob(job.data, pool);
  });

  // Site audits (technical SEO crawl): up to ~10 min of polite fetching per
  // run, so strictly one at a time with a single retry on expiry.
  // AI Keyword Agent (packages/keyword-agent): one queue for all AI jobs,
  // separate from every monitoring queue, one job at a time, polled slowly
  // (notify still picks a new job up at once). Never retried: a retry would
  // spend money twice; a failed job refunds its quota instead.
  await ensureQueue(boss, AI_AGENT_QUEUE, { retryLimit: 0, expireInSeconds: 20 * 60 });
  await boss.work<AiAgentJob>(
    AI_AGENT_QUEUE,
    { batchSize: 1, pollingIntervalSeconds: 20, notifyPollingIntervalSeconds: 120 },
    async ([job]) => {
      if (job) await runAiAgentJob(job.data);
    },
  );
  // A deploy or crash may have cut an AI job off mid-run: pick it up again.
  void recoverInterruptedAgentJobs(bootTime, (aiJobId) => boss.send(AI_AGENT_QUEUE, { aiJobId }))
    .then((r) => (r.requeued > 0 || r.failed > 0) && logger.info("interrupted ai jobs recovered", r))
    .catch((err) => logger.error("ai job recovery failed", {}, err));

  await ensureQueue(boss, SITE_AUDIT_QUEUE, { retryLimit: 1, expireInSeconds: 15 * 60 });
  await boss.work<SiteAuditJob>(
    SITE_AUDIT_QUEUE,
    { batchSize: 1, ...ON_DEMAND_POLL },
    async ([job]) => {
      logger.info("site audit job received", { jobId: job.id, siteAuditId: job.data.siteAuditId });
      await runSiteAuditJob(job.data);
    },
  );

  // "Email me a free site audit" from the homepage. Its own queue, one at a
  // time, so anonymous visitors never delay a customer's audit. Not retried:
  // a crawl that failed once already produced its "could not audit" email.
  await ensureQueue(boss, LEAD_AUDIT_QUEUE, { retryLimit: 0, expireInSeconds: 10 * 60 });
  await boss.work<LeadAuditJob>(
    LEAD_AUDIT_QUEUE,
    { batchSize: 1, ...ON_DEMAND_POLL },
    async ([job]) => {
      logger.info("lead audit job received", { jobId: job.id, leadId: job.data.leadId });
      await runLeadAuditJob(job.data);
    },
  );

  // Lighthouse audits (on-demand + weekly sweep). Heavyweight (~10-40s,
  // CPU-bound), so one at a time (batchSize 1) with a single retry.
  await ensureQueue(boss, LIGHTHOUSE_AUDIT_QUEUE, { retryLimit: 1, expireInSeconds: 5 * 60 });
  await boss.work<LighthouseAuditJob>(
    LIGHTHOUSE_AUDIT_QUEUE,
    { batchSize: 1, ...ON_DEMAND_POLL },
    async ([job]) => {
      logger.info("lighthouse job received", { jobId: job.id, auditId: job.data.auditId });
      await runLighthouseAuditJob(job.data.auditId);
    },
  );

  // Self-healing: if the DB becomes unreachable through pg-boss's pool (it
  // wedges permanently after network drops), exit and let launchd restart us.
  startWatchdog(boss, SCAN_WEBSITE_QUEUE);

  logger.info("worker started", {
    queue: SCAN_WEBSITE_QUEUE,
    schedulerCron: SWEEP_CRON,
    retentionCron: RETENTION_CRON,
    healthCron: HEALTH_CRON,
    domainCron: DOMAIN_CRON,
    reportCron: REPORT_CRON,
    auditCron: AUDIT_CRON,
    watchdog: true,
  });

  // Right after a deploy, not at 03:00: move baseline links and scripts that
  // are still rows into storage. A no-op query once they all are.
  void backfillBaselineHistory(getDefaultStorage())
    .then((copied) => copied > 0 && logger.info("baseline scan history copied to storage", { copied }))
    .catch((err) => logger.error("baseline scan history backfill failed", {}, err));

  // "Somebody signed up" - to the operator, not to a customer. Enqueued by the
  // web app's signup hook; delivered here so a push round trip can never slow
  // down or fail the request that creates an account.
  await ensureQueue(boss, ADMIN_SIGNUP_QUEUE, { retryLimit: 2 });
  await boss.work<AdminSignupJob>(ADMIN_SIGNUP_QUEUE, { batchSize: 1, ...BACKGROUND_POLL }, async ([job]) => {
    await runAdminSignupJob(job.data.userId);
  });

  // "Welcome to MyKavo" - to the customer this time. A separate queue from
  // the operator alert above: the two have independent failure modes, and the
  // admin job's early returns (no ADMIN_EMAILS, admin's own signup) must
  // never be able to swallow a customer's welcome.
  await ensureQueue(boss, WELCOME_EMAIL_QUEUE, { retryLimit: 3 });
  await boss.work<WelcomeEmailJob>(WELCOME_EMAIL_QUEUE, { batchSize: 1, ...BACKGROUND_POLL }, async ([job]) => {
    await runWelcomeEmailJob(job.data.userId);
  });

  // Self-monitoring. Deliberately NOT a pg-boss schedule: pg-boss fetches its
  // jobs from Postgres, so a cron-based check is silent in the one failure it
  // exists to report. A plain interval keeps ticking either way.
  const stopDatabaseWatch = startDatabaseWatch();

  // Keep the web app's serverless function warm so dashboard clicks do not
  // wait on a cold start (see keep-warm.ts).
  const stopKeepWarm = startKeepWarm();

  // Hourly reading of the database server's bytes sent, for the admin
  // usage page's egress meter (see egress-sample.ts).
  const stopEgressSampler = startEgressSampler();

  // Hourly disk, memory and processor reading of this server, for the same
  // page (see server-health.ts).
  const stopServerHealth = startServerHealth();

  // Speed tests refuse to run without Chromium's sandbox, and for three months
  // of 2026 they all failed here unnoticed. Say it at start instead.
  void browserSandboxProblem().then((problem) => {
    if (problem) logger.error("browser sandbox is not working", { error: problem });
    else logger.info("browser sandbox works");
  });

  async function shutdown(signal: string) {
    logger.info("shutting down", { signal });
    try {
      stopDatabaseWatch();
      stopKeepWarm();
      stopEgressSampler();
      stopServerHealth();
      // Let jobs in flight finish (an AI report takes about 90 seconds, a
      // scan a few minutes) instead of cutting them off mid-run. compose.yml
      // gives the container stop_grace_period to match.
      await boss.stop({ graceful: true, timeout: 240_000 });
      await pool.close();
      await flushErrorAlarm();
    } finally {
      process.exit(0);
    }
  }
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.error("worker crashed on startup", {}, err);
  void flushErrorAlarm().finally(() => process.exit(1));
});
