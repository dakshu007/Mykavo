import { PrismaClient } from "@prisma/client";
import { withParallelQueries } from "./pool-url";

/**
 * Prisma client singleton - survives Next.js dev-server hot reloads
 * without exhausting database connections.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    // Undefined keeps DATABASE_URL exactly as configured.
    datasourceUrl: withParallelQueries(process.env.DATABASE_URL),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export * from "@prisma/client";
export { deleteAccountRows, planAccountDeletion, type AccountDeletionPlan } from "./account-deletion";
export {
  AI_PAUSED_KEY,
  AGENT_ROLLOUT_KEY,
  getAiPauseState,
  getAgentRollout,
  isAiPaused,
  rolloutAllows,
  setAgentRollout,
  setAiPaused,
  type AgentRollout,
  type AgentRolloutMode,
  type AiPauseState,
} from "./ai-control";
export {
  setSnapshotAsBaseline,
  createInitialBaselinesForScan,
} from "./baseline";
export {
  applyChangeAction,
  changeActionData,
  updateBaselineFromSnapshot,
  updateBaselinesForChange,
  keepAlertingAbout,
  type BaselineTarget,
  OPEN_STATUSES,
  type ChangeAction,
} from "./changes";
export {
  findExpiredSnapshots,
  findUnreferencedScreenshotKeys,
  deleteSnapshots,
  deleteExpiredChangeEvents,
  type ExpiredSnapshot,
} from "./retention";
export {
  collectWebsiteArtifactKeys,
  collectWebsiteHistoryRefs,
  queueArtifactDeletions,
  takePendingArtifactDeletions,
  clearPendingArtifactDeletion,
  recordArtifactDeletionFailure,
  countPendingArtifactDeletions,
  type WebsiteArtifactKeys,
  type PendingDeletion,
  type PurgeReason,
} from "./artifact-purge";
export {
  failStuckScans,
  STUCK_SCAN_MINUTES,
  type StuckScanRecovery,
} from "./stuck-scans";
export {
  recordHealthCheck,
  getLatestHealthCheck,
  getLatestHealthChecksForWorkspace,
  findOpenHealthIncident,
  openHealthIncident,
  resolveHealthIncident,
  markHealthIncidentNotified,
  getUptimeStats,
  getDailyHealthRollups,
  getResponseTimeSeries,
  getRecentHealthIncidents,
  deleteExpiredHealthChecks,
  type HealthCheckInput,
  type LatestHealthCheckSummary,
  type UptimeStats,
  type DailyHealthRollup,
  type ResponseTimeBucket,
} from "./health";
export {
  getWorkspaceEntitlement,
  getRecordedPaidPlan,
  grantPaidPlan,
  isGrandfatheredPro,
  PRO_GRANDFATHER_CUTOFF,
  downgradeWorkspaceToFree,
  findWorkspaceByDodoSubscription,
  applyWebsiteAddon,
  revokeWebsiteAddon,
  findWorkspaceByAddonSubscription,
  listActiveWebsiteAddons,
  getWorkspaceAddonWebsites,
  createCheckoutIntent,
  consumeCheckoutIntent,
  higherPlan,
  getShopifyPaidPlan,
  applyShopifyBilling,
  resetDailyScansIfFree,
  type ShopifyBillingSnapshot,
  type Entitlement,
  type PaidPlanId,
  type UpgradeInput,
  type WebsiteAddonInput,
  type ActiveWebsiteAddon,
  type ConsumedIntent,
} from "./subscription";
export { isInternalEmail, isPlatformAdminEmail, platformAdminEmails } from "./platform-admin";
export {
  acquisitionBucket,
  platformSetupOf,
  productEventContext,
  trialStatusOf,
  type ProductEventContext,
  type TrialStatus,
} from "./event-context";
export { approvePilot, grantApprovedPilot, normalizePilotEmail, pilotApprovedCount, type ApprovePilotResult } from "./pilot";
export { closeReviewAsk, markReviewAsked, readReviewState, submitReview, type SubmitReviewResult } from "./reviews";
export { TRIAL_DAYS, NEW_TRIALS_OPEN, canStartTrial, getActiveTrial, startTrial, trialDaysLeft, type ActiveTrial, type TrialSource } from "./trial";
export {
  DORMANT_CLEARED,
  REBASELINE,
  autoPauseReasons,
  autoPauseWebsites,
  clearRebaseline,
  markDormantCleared,
  needsRebaseline,
  rebaselinePending,
  returningWorkspace,
  resumeAutoPaused,
  resumeStatusFor,
  type AutoPauseReason,
} from "./auto-pause";
export {
  automationSentSince,
  clearWorkspaceHistory,
  inactiveFreeCandidates,
  loadBaselineRefs,
  loadReleaseDetails,
  loadStorageReferences,
  releaseSnapshotArtifacts,
  stillReferencedKeys,
  workspaceClearFacts,
  workspaceLastActiveAt,
  type InactiveFreeWorkspace,
  type ReleaseDetail,
  type ScreenshotReference,
  type StorageReferenceFacts,
  type WorkspaceClearFacts,
} from "./storage-cleanup";
export {
  automationSentWhere,
  isMissingTableError,
  loadAutomationRows,
  recordAutomationSend,
  type LegacySubject,
} from "./automations";
export {
  finishBrevoSyncLog,
  loadMarketingContacts,
  marketingName,
  saveMarketingOptOuts,
  startBrevoSyncLog,
  type MarketingContact,
} from "./marketing-contacts";
export {
  loadAndroidAppUsers,
  loadPluginInstalls,
  loadUpdateNoticeState,
  type AppUserRow,
  type PluginInstallRow,
  type UpdateNoticeState,
} from "./product-updates";
export {
  expireCustomerCheck,
  finishCustomerCheck,
  startCustomerCheck,
  type FinishedRun,
  type StartedCheck,
} from "./customer-check";
