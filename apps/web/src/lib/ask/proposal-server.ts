import { prisma } from "@mykavo/database";
import { canUseFixes } from "@/lib/ask/proposals";
import { getAskViewer, jsonError, type AskViewer } from "@/lib/ask/server";

/**
 * Who may act on a proposal: an owner or admin of its workspace, on a plan
 * with fixes. Returns the viewer and the proposal, or the error response.
 */
export async function authorizeProposal(id: string): Promise<
  | { ok: true; viewer: AskViewer; proposal: NonNullable<Awaited<ReturnType<typeof prisma.askProposal.findFirst>>> }
  | { ok: false; response: Response }
> {
  const viewer = await getAskViewer();
  if (!viewer) return { ok: false, response: jsonError("Please sign in.", 401, "signin") };
  if (!canUseFixes(viewer.planId)) {
    return { ok: false, response: jsonError("Fixes are available on the Pro and Agency plans.", 402, "plan") };
  }
  if (!viewer.canManage) {
    return { ok: false, response: jsonError("Only workspace owners and admins can approve changes.", 403, "forbidden") };
  }
  const proposal = await prisma.askProposal.findFirst({ where: { id, workspaceId: viewer.workspaceId } });
  if (!proposal) return { ok: false, response: jsonError("Not found.", 404, "not_found") };
  return { ok: true, viewer, proposal };
}

/**
 * Move a proposal from one status to the next exactly once: two clicks (or
 * two tabs) can never open two pull requests or purge twice.
 */
export async function claim(id: string, from: string, to: string): Promise<boolean> {
  const { count } = await prisma.askProposal.updateMany({ where: { id, status: from }, data: { status: to } });
  return count === 1;
}
