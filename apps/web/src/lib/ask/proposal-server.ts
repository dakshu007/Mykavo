import { prisma } from "@mykavo/database";
import { CUSTOMER_CHECK_KIND } from "@mykavo/shared/customer-check";
import { mayUseWriter } from "@/lib/ask/blog-post";
import { canUseFixes } from "@/lib/ask/proposals";
import { getAskViewer, jsonError, type AskViewer } from "@/lib/ask/server";

/**
 * Who may act on a proposal. Fixes and hosting actions: an owner or admin of
 * its workspace, on a plan with fixes. Blog posts: anyone but a read-only
 * viewer who may use the blog writer, on any plan, and only where the route
 * asks for them (`blogPosts`), so the merge and rollback routes never see one.
 */
export async function authorizeProposal(id: string, opts: { blogPosts?: boolean } = {}): Promise<
  | { ok: true; viewer: AskViewer; proposal: NonNullable<Awaited<ReturnType<typeof prisma.askProposal.findFirst>>> }
  | { ok: false; response: Response }
> {
  const viewer = await getAskViewer();
  if (!viewer) return { ok: false, response: jsonError("Please sign in.", 401, "signin") };
  const proposal = await prisma.askProposal.findFirst({ where: { id, workspaceId: viewer.workspaceId } });
  if (proposal?.kind === "blog_post" && opts.blogPosts) {
    if (!viewer.canWrite) {
      return { ok: false, response: jsonError("Viewers can't start a blog post. Ask a workspace member.", 403, "forbidden") };
    }
    if (!(await mayUseWriter(viewer.userId))) return { ok: false, response: jsonError("Not found.", 404, "not_found") };
    return { ok: true, viewer, proposal };
  }
  if (!canUseFixes(viewer.planId)) {
    return { ok: false, response: jsonError("Fixes are available on the Pro and Agency plans.", 402, "plan") };
  }
  if (!viewer.canManage) {
    return { ok: false, response: jsonError("Only workspace owners and admins can approve changes.", 403, "forbidden") };
  }
  if (!proposal || proposal.kind === "blog_post" || proposal.kind === CUSTOMER_CHECK_KIND) return { ok: false, response: jsonError("Not found.", 404, "not_found") };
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
