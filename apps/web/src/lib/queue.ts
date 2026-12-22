/**
 * Job queue producer for the web app. Enqueue only - jobs are consumed by
 * apps/worker. pg-boss rides on the existing PostgreSQL instance.
 */

import { PgBoss } from "pg-boss";
import {
  SCAN_WEBSITE_QUEUE,
  LIGHTHOUSE_AUDIT_QUEUE,
  SITE_AUDIT_QUEUE,
  LEAD_AUDIT_QUEUE,
  GSC_SYNC_QUEUE,
  PUSH_TEST_QUEUE,
  ADMIN_SIGNUP_QUEUE,
  WELCOME_EMAIL_QUEUE,
  ARTIFACT_PURGE_QUEUE,
  AI_AGENT_QUEUE,
  STORAGE_AUDIT_QUEUE,
  type AiAgentJob,
  type StorageAuditJob,
  CUSTOMER_CHECK_QUEUE,
  type CustomerCheckJob,
  type PushTestJob,
  type AdminSignupJob,
  type WelcomeEmailJob,
  type ArtifactPurgeJob,
  type ScanWebsiteJob,
  type SiteAuditJob,
  type LeadAuditJob,
  type GscSyncJob,
  type LighthouseAuditJob,
} from "@mykavo/shared";
import { env } from "@/lib/env";

const globalForBoss = globalThis as unknown as { boss?: Promise<PgBoss> };

async function createBoss(): Promise<PgBoss> {
  // Producer only. The web app just sends jobs; the worker owns maintenance,
  // cron and schema migrations. With pg-boss defaults, start() also launched
  // those background loops here (flow + cron checks every 5 s, supervision,
  // monitoring) - and keep-warm keeps this function alive around the clock,
  // so they ran 24/7 against the database: ~108 MB/day of Supabase egress
  // measured at idle, against 0 for this configuration. The queue cache is
  // still refreshed (rarely) because send() reads each queue's `notify` flag
  // from it to fire the NOTIFY that wakes the worker instantly.
  const boss = new PgBoss({
    connectionString: env.DATABASE_URL,
    schema: "pgboss",
    supervise: false,
    schedule: false,
    migrate: false,
    queueCacheIntervalSeconds: 300,
  });
  await boss.start();
  // Retry/expiry policy lives on the queue in pg-boss v12. createQueue is
  // idempotent (the worker also ensures these) - ignore "already exists".
  await boss
    .createQueue(SCAN_WEBSITE_QUEUE, {
      retryLimit: 2,
      retryDelay: 30,
      expireInSeconds: 15 * 60,
      notify: true,
    })
    .catch(() => {});
  await boss
    .createQueue(LIGHTHOUSE_AUDIT_QUEUE, { retryLimit: 1, expireInSeconds: 5 * 60, notify: true })
    .catch(() => {});
  return boss;
}

function getBoss(): Promise<PgBoss> {
  if (!globalForBoss.boss) {
    globalForBoss.boss = createBoss().catch((err) => {
      // Never memoize a FAILED connection: a transient DB hiccup on the first
      // enqueue (e.g. cold start right after a deploy) would otherwise make
      // every later "Run scan" fail with the same cached rejection until the
      // process restarts.
      globalForBoss.boss = undefined;
      throw err;
    });
  }
  return globalForBoss.boss;
}

/**
 * Ask the worker to empty the pending-artifact-deletion table.
 *
 * Deliberately swallows its own failures: it is called right after a website
 * has already been deleted, and the nightly retention sweep drains the same
 * table, so a queue outage costs a few hours of storage rather than the
 * delete reporting a failure for work that did succeed.
 */
export async function enqueueArtifactPurge(job: ArtifactPurgeJob): Promise<void> {
  try {
    const boss = await getBoss();
    await boss.createQueue(ARTIFACT_PURGE_QUEUE, { retryLimit: 2 }).catch(() => {});
    await boss.send(ARTIFACT_PURGE_QUEUE, { ...job });
  } catch {
    // Reclaiming storage is never worth failing a user action over.
  }
}

/**
 * Tell the operator somebody signed up.
 *
 * Swallows its own failures, like the artifact purge and for the same reason:
 * this is called from the hook that creates a user account, and a notification
 * the operator would like to receive is never worth failing a signup over.
 * The account exists either way, and the admin page lists it regardless.
 */
export async function enqueueAdminSignupAlert(job: AdminSignupJob): Promise<void> {
  try {
    const boss = await getBoss();
    await boss.createQueue(ADMIN_SIGNUP_QUEUE, { retryLimit: 2 }).catch(() => {});
    await boss.send(ADMIN_SIGNUP_QUEUE, { ...job });
  } catch {
    // Never let telling ourselves about a customer cost us the customer.
  }
}

/**
 * Send the new account its welcome email.
 *
 * Swallows its own failures, like the admin alert and for the same reason: an
 * account that exists without a welcome email is a much better outcome than a
 * signup that failed because an email could not be queued. Enqueued
 * separately from the admin alert so that neither can suppress the other.
 *
 * retryLimit 3 rather than 2: this one is addressed to a paying prospect
 * rather than to us, and a transient SMTP failure should get another go.
 */
export async function enqueueWelcomeEmail(job: WelcomeEmailJob): Promise<void> {
  try {
    const boss = await getBoss();
    await boss.createQueue(WELCOME_EMAIL_QUEUE, { retryLimit: 3 }).catch(() => {});
    await boss.send(WELCOME_EMAIL_QUEUE, { ...job });
  } catch {
    // A missing welcome must never cost us the signup it was welcoming.
  }
}

/**
 * "Email me a free site audit". Ensures the queue first (as the welcome email
 * does) so the very first request after a deploy works even if the worker
 * has not restarted yet. Throws: the caller marks the lead failed.
 */
export async function enqueueLeadAudit(job: LeadAuditJob): Promise<void> {
  const boss = await getBoss();
  await boss.createQueue(LEAD_AUDIT_QUEUE, { retryLimit: 0, expireInSeconds: 10 * 60 }).catch(() => {});
  await boss.send(LEAD_AUDIT_QUEUE, { ...job });
}

/** Enqueue a website scan. Returns the pg-boss job id. */
export async function enqueueScanWebsite(job: ScanWebsiteJob): Promise<string | null> {
  const boss = await getBoss();
  return boss.send(SCAN_WEBSITE_QUEUE, { ...job });
}

/** Enqueue a Lighthouse performance audit. Returns the pg-boss job id. */
export async function enqueueLighthouseAudit(job: LighthouseAuditJob): Promise<string | null> {
  const boss = await getBoss();
  return boss.send(LIGHTHOUSE_AUDIT_QUEUE, { ...job });
}

/** Enqueue a technical SEO site audit. Returns the pg-boss job id. */
export async function enqueueSiteAudit(job: SiteAuditJob): Promise<string | null> {
  const boss = await getBoss();
  return boss.send(SITE_AUDIT_QUEUE, { ...job });
}

/** Enqueue a test push notification for one user. Returns the pg-boss job id. */
export async function enqueuePushTest(job: PushTestJob): Promise<string | null> {
  const boss = await getBoss();
  return boss.send(PUSH_TEST_QUEUE, { ...job });
}

/** Enqueue one run of a "Check what customers see" check (its row already exists). */
export async function enqueueCustomerCheck(job: CustomerCheckJob): Promise<string | null> {
  const boss = await getBoss();
  return boss.send(CUSTOMER_CHECK_QUEUE, { ...job });
}

/** Enqueue an AI Keyword Agent job (the ai_job row already exists). */
export async function enqueueAiAgentJob(job: AiAgentJob): Promise<string | null> {
  const boss = await getBoss();
  return boss.send(AI_AGENT_QUEUE, { ...job });
}

/** Enqueue a Search Console sync. Returns the pg-boss job id. */
export async function enqueueGscSync(job: GscSyncJob): Promise<string | null> {
  const boss = await getBoss();
  return boss.send(GSC_SYNC_QUEUE, { ...job });
}

/**
 * Ask the worker for a storage run: "measure" (the admin's Preview cleanup:
 * walk the bucket, record the breakdown and a dry run) or "cleanup" (carry
 * the cleanup out, then measure). Ensures the queue first, like the lead
 * audit, so the first press after a deploy works before the worker restarts.
 * Throws: the admin route reports the failure.
 */
export async function enqueueStorageAudit(job: StorageAuditJob): Promise<string | null> {
  const boss = await getBoss();
  await boss.createQueue(STORAGE_AUDIT_QUEUE, { retryLimit: 0, expireInSeconds: 60 * 60 }).catch(() => {});
  return boss.send(STORAGE_AUDIT_QUEUE, { ...job });
}
