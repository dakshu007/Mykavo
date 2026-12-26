import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  prisma,
  collectWebsiteArtifactKeys,
  collectWebsiteHistoryRefs,
  findUnreferencedScreenshotKeys,
  queueArtifactDeletions,
  resumeStatusFor,
} from "@mykavo/database";
import { scanHistoryKey } from "@mykavo/shared";
import { formatLimit, getPlan, nextPlanUp } from "@/config/plans";
import { getApiContext, getOwnedWebsite, requireRole } from "@/lib/api-auth";
import { getWorkspacePlan } from "@/lib/limits";
import { logger } from "@/lib/logger";
import { enqueueArtifactPurge } from "@/lib/queue";
import { parseTags } from "@/lib/tags";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const ctx = await getApiContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const website = await prisma.website.findFirst({
    where: { id, workspaceId: ctx.workspace.id },
    include: { monitoredPages: { orderBy: { createdAt: "asc" } } },
  });
  if (!website) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // The badge/status, client report and deploy hook tokens are credentials:
  // a viewer may read the website but not the links that act for it.
  if (ctx.role === "VIEWER") {
    return NextResponse.json({
      website: { ...website, publicToken: null, reportToken: null, deployToken: null },
    });
  }
  return NextResponse.json({ website });
}

// Stabilization selector lists (spec §25/§36): trimmed, non-empty CSS
// selectors, max 20 per list × 200 chars. Braces/newlines are rejected -
// they indicate pasted CSS rules, not selectors. Full syntax validation
// happens in the browser at scan time (invalid selectors are skipped).
const selectorListSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine((s) => !/[{}\r\n]/.test(s), "Not a valid CSS selector."),
  )
  .max(20);

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  scanFrequency: z.enum(["WEEKLY", "DAILY"]).optional(),
  paused: z.boolean().optional(),
  // Maintenance window (spec §25): mute alerts for N hours; null = unmute.
  muteHours: z.union([z.literal(1), z.literal(8), z.literal(24)]).nullable().optional(),
  // Public status badge; enabling mints a token once, disabling keeps it.
  badgeEnabled: z.boolean().optional(),
  // Public status page; shares the badge token under the same minting rule.
  statusPageEnabled: z.boolean().optional(),
  // Client report link; enabling mints its OWN token (not publicToken).
  reportEnabled: z.boolean().optional(),
  // Rotates the report token - the old link stops working immediately.
  regenerateReportToken: z.boolean().optional(),
  // Post-deploy verification hook; same token lifecycle as the report link.
  deployHookEnabled: z.boolean().optional(),
  regenerateDeployToken: z.boolean().optional(),
  // Scheduled client report delivery (Pro): [] clears recipients.
  reportRecipients: z.array(z.string().trim().toLowerCase().email()).max(5).optional(),
  reportCadence: z.enum(["OFF", "WEEKLY", "MONTHLY"]).optional(),
  // Comparison settings (spec §25/§36): [] clears a list; omitted = unchanged.
  ignoredSelectors: selectorListSchema.optional(),
  screenshotMasks: selectorListSchema.optional(),
  // Organization tags: [] clears; omitted = unchanged. Entries are
  // re-normalized + deduped + capped server-side (parseTags) - the generous
  // input bounds here only stop obviously abusive payloads.
  tags: z.array(z.string().max(100)).max(25).optional(),
});

export async function PATCH(request: Request, { params }: Params) {
  const ctx = await getApiContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = requireRole(ctx, "OWNER", "ADMIN", "MEMBER");
  if (denied) return denied;

  const { id } = await params;
  const website = await getOwnedWebsite(ctx, id);
  if (!website) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let input: z.infer<typeof patchSchema>;
  try {
    input = patchSchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  // Scan frequency is plan-gated: Free = weekly only (spec §37).
  if (input.scanFrequency === "DAILY") {
    const plan = await getWorkspacePlan(ctx.workspace.id);
    if (plan.limits.scanFrequency !== "DAILY") {
      return NextResponse.json(
        { error: `Daily scans require a paid plan. Your ${plan.name} plan scans weekly.` },
        { status: 403 },
      );
    }
  }

  // Scheduled client report delivery is part of white-label reports (Agency).
  // Clearing (cadence OFF / recipients []) is always allowed.
  if (
    (input.reportCadence && input.reportCadence !== "OFF") ||
    (input.reportRecipients && input.reportRecipients.length > 0)
  ) {
    const plan = await getWorkspacePlan(ctx.workspace.id);
    if (!plan.limits.whiteLabelReports) {
      return NextResponse.json(
        { error: "Automatic client report emails are an Agency feature." },
        { status: 403 },
      );
    }
  }

  // Resuming: within the plan's website limit, back to monitoring if the
  // site has a baseline (PENDING was never picked up by the scheduler), and
  // scanned again soon. MyKavo's own pause record goes with it.
  let resumeTo: "ACTIVE" | "PENDING" | undefined;
  if (input.paused === false && website.status === "PAUSED") {
    const [plan, monitoring] = await Promise.all([
      getWorkspacePlan(ctx.workspace.id),
      prisma.website.count({
        where: { workspaceId: ctx.workspace.id, id: { not: website.id }, status: { in: ["ACTIVE", "ERROR", "PENDING", "DISCOVERING", "BASELINING"] } },
      }),
    ]);
    if (monitoring >= plan.limits.websites) {
      const n = plan.limits.websites;
      const sites = `${formatLimit(n)} website${n === 1 ? "" : "s"}`;
      // A trial is capped below the plan it trials, so the way up is that
      // plan itself (Pro trial -> Pro), not the plan above it.
      const paid = plan.trial && !plan.trial.pilot ? getPlan(plan.id) : null;
      const next = nextPlanUp(plan.id);
      const error = paid
        ? `Your ${plan.name} covers up to ${sites}. Upgrade to ${paid.name} to monitor up to ${formatLimit(paid.limits.websites)} and resume this one.`
        : next
          ? `Your ${plan.name} plan monitors up to ${sites}. Upgrade to ${next.name} to resume this one.`
          : `Your ${plan.name} plan monitors up to ${sites}. Pause another website to resume this one.`;
      return NextResponse.json(
        // `upgrade` is what lets the dashboard show this text instead of a
        // generic failure, so it stays set even on the top plan.
        { error, code: "PLAN_LIMIT", upgrade: true },
        { status: 403 },
      );
    }
    resumeTo = await resumeStatusFor(prisma, website.id);
    await prisma.websiteAutoPause.deleteMany({ where: { websiteId: website.id } }).catch(() => undefined);
  }

  const updated = await prisma.website.update({
    where: { id: website.id },
    data: {
      name: input.name,
      scanFrequency: input.scanFrequency,
      status:
        input.paused === undefined
          ? undefined
          : input.paused
            ? "PAUSED"
            : (resumeTo ?? undefined),
      nextScanAt: resumeTo === "ACTIVE" ? new Date() : undefined,
      muteAlertsUntil:
        input.muteHours === undefined
          ? undefined
          : input.muteHours === null
            ? null
            : new Date(Date.now() + input.muteHours * 60 * 60 * 1000),
      badgeEnabled: input.badgeEnabled,
      statusPageEnabled: input.statusPageEnabled,
      // The public URL identifier shared by the badge and the status page -
      // opaque, never the website id (spec §59). Whichever feature is
      // enabled first mints it; disabling keeps it so URLs stay stable.
      publicToken:
        (input.badgeEnabled === true || input.statusPageEnabled === true) &&
        !website.publicToken
          ? randomBytes(18).toString("base64url")
          : undefined,
      reportEnabled: input.reportEnabled,
      // The report link's own opaque identifier: minted on first enable,
      // kept on disable (stable URLs), replaced on explicit regenerate
      // (revokes every previously shared link).
      reportToken:
        input.regenerateReportToken === true ||
        (input.reportEnabled === true && !website.reportToken)
          ? randomBytes(18).toString("base64url")
          : undefined,
      deployHookEnabled: input.deployHookEnabled,
      // Regenerating revokes every pipeline configured with the old URL.
      deployToken:
        input.regenerateDeployToken === true ||
        (input.deployHookEnabled === true && !website.deployToken)
          ? randomBytes(18).toString("base64url")
          : undefined,
      // Deduped client recipients; [] clears the list (stored as []).
      reportRecipients:
        input.reportRecipients === undefined
          ? undefined
          : Array.from(new Set(input.reportRecipients)),
      reportCadence: input.reportCadence,
      ignoredSelectors: input.ignoredSelectors,
      screenshotMasks: input.screenshotMasks,
      // Never trust client normalization - canonical form is enforced here.
      tags: input.tags === undefined ? undefined : parseTags(input.tags),
    },
  });

  return NextResponse.json({ website: updated });
}

export async function DELETE(_request: Request, { params }: Params) {
  const ctx = await getApiContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = requireRole(ctx, "OWNER", "ADMIN", "MEMBER");
  if (denied) return denied;

  const { id } = await params;
  const website = await getOwnedWebsite(ctx, id);
  if (!website) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Read the storage keys BEFORE the cascade: deleting the website removes
  // the snapshots and change events that name them, and nothing afterwards
  // can say which objects in the bucket belonged to this site. Skipping this
  // is why deleted websites used to keep costing money forever.
  const { screenshotKeys, diffKeys } = await collectWebsiteArtifactKeys(prisma, website.id);
  // Each scanned page's links-and-scripts file, owned by its snapshot alone.
  const historyKeys = (await collectWebsiteHistoryRefs(prisma, website.id)).map((ref) =>
    scanHistoryKey({ workspaceId: ctx.workspace.id, ...ref }),
  );

  await prisma.website.delete({ where: { id: website.id } });

  // Now that the rows are gone, ask which screenshots nothing else points at.
  // Screenshots are content-addressed per workspace, so an identical-looking
  // page on another site in the same workspace shares the object - deleting
  // by ownership rather than by reference count would blank that site's
  // history. Diffs belong to exactly one snapshot, so they need no check.
  let queued = 0;
  try {
    const unreferenced = await findUnreferencedScreenshotKeys(prisma, screenshotKeys);
    queued = await queueArtifactDeletions(
      prisma,
      ctx.workspace.id,
      [...unreferenced, ...diffKeys, ...historyKeys],
      "website_deleted",
    );
    // Deleting the objects is unbounded work - thousands of them for a site
    // with a year of history - so it belongs on the worker, not in this
    // request. The daily retention sweep drains the same table, so a queue
    // that is down delays the reclaim instead of losing it.
    if (queued > 0) void enqueueArtifactPurge({ workspaceId: ctx.workspace.id });
  } catch (err) {
    // The website IS deleted; failing the response now would tell the user
    // otherwise and invite a retry that finds nothing. Loud log, quiet API.
    logger.error("artifact purge could not be queued", {
      workspaceId: ctx.workspace.id,
      websiteId: website.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  logger.info("website deleted", {
    workspaceId: ctx.workspace.id,
    websiteId: website.id,
    artifactsQueued: queued,
  });
  return NextResponse.json({ ok: true });
}
