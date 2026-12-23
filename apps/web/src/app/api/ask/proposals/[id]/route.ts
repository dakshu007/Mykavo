import { NextResponse } from "next/server";
import { prisma } from "@mykavo/database";
import { CUSTOMER_CHECK_KIND } from "@mykavo/shared/customer-check";
import { customerCheckView } from "@/lib/ask/customer-check";
import { blogPostView } from "@/lib/ask/blog-post";
import { liveStatus, parsePrPayload, payloadJson, toView, type LiveStatus } from "@/lib/ask/proposals";
import { getAskViewer, jsonError } from "@/lib/ask/server";

type Params = { params: Promise<{ id: string }> };

export const maxDuration = 30;

/**
 * A proposal's current state, for the chat card (also after a reload). For
 * a pull request it adds what is true right now on GitHub or GitLab and the
 * host: checks, deploy preview and the merge gate while it is open; the
 * production deploy and the rollback option after a merge. What it learns
 * moves the stored status on (merged elsewhere, live, deploy failed).
 */
export async function GET(_request: Request, { params }: Params) {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in.", 401, "signin");
  const { id } = await params;
  let row = await prisma.askProposal.findFirst({ where: { id, workspaceId: viewer.workspaceId } });
  if (!row) return jsonError("Not found.", 404, "not_found");

  if (row.kind === "blog_post") {
    return NextResponse.json({ proposal: await blogPostView(row) }, { headers: { "cache-control": "no-store" } });
  }

  if (row.kind === CUSTOMER_CHECK_KIND) {
    return NextResponse.json({ proposal: await customerCheckView(row, viewer.planId) }, { headers: { "cache-control": "no-store" } });
  }

  let live: LiveStatus | null = null;
  if (["applied", "merged", "live", "deploy_failed"].includes(row.status)) {
    const ctx = { workspaceId: viewer.workspaceId };
    live = await liveStatus(ctx, row);
    const pr = live?.pr;
    const payload = parsePrPayload(row.payload);
    if (row.status === "applied" && pr?.state === "merged" && payload) {
      // Merged on GitHub or GitLab instead of from the card: watch its deploy too.
      const merged = await prisma.askProposal.updateMany({
        where: { id, status: "applied" },
        data: {
          status: "merged",
          error: null,
          payload: payloadJson({
            ...payload,
            merge: { sha: pr.mergedSha, at: pr.mergedAt ?? new Date().toISOString(), headSha: pr.headSha, previous: null, outside: true },
          }),
        },
      });
      if (merged.count === 1) {
        row = await prisma.askProposal.findUniqueOrThrow({ where: { id } });
        live = await liveStatus(ctx, row);
      }
    } else if (row.status === "merged" && (live?.production?.phase === "ready" || live?.production?.phase === "failed")) {
      const next = live.production.phase === "ready" ? "live" : "deploy_failed";
      const moved = await prisma.askProposal.updateMany({ where: { id, status: "merged" }, data: { status: next } });
      if (moved.count === 1) row = { ...row, status: next };
    }
  }

  const view = toView(row);
  if (live) view.live = live;
  return NextResponse.json({ proposal: view }, { headers: { "cache-control": "no-store" } });
}
