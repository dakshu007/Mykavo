import { NextResponse } from "next/server";
import { prisma } from "@mykavo/database";
import { claim, authorizeProposal } from "@/lib/ask/proposal-server";
import { ApplyError, isCodeKind, parsePrPayload, payloadJson, safeMerge, toView } from "@/lib/ask/proposals";
import { ProviderError, label } from "@/lib/ask/providers";
import { jsonError } from "@/lib/ask/server";
import { logger } from "@/lib/logger";

type Params = { params: Promise<{ id: string }> };

export const maxDuration = 60;

/**
 * Merge an opened pull or merge request (squash), which deploys it where the
 * repo auto-deploys. Only through the merge gate: the request is open and
 * mergeable, every check on its head commit passed, and the deploy preview
 * is ready when the site builds them. The merge is pinned to that commit.
 */
export async function POST(_request: Request, { params }: Params) {
  const { id } = await params;
  const auth = await authorizeProposal(id);
  if (!auth.ok) return auth.response;
  const { viewer, proposal } = auth;
  const isGitlab = proposal.kind === "gitlab_merge_request";
  const noun = isGitlab ? "merge request" : "pull request";
  const payload = parsePrPayload(proposal.payload);
  if (!isCodeKind(proposal.kind) || !proposal.resultNumber || !payload) {
    return jsonError(`There is no ${noun} to merge.`, 400, "invalid");
  }
  // Held while the gate is checked, so two clicks can never merge twice.
  if (!(await claim(id, "applied", "merging"))) return jsonError("This is not ready to merge.", 409, "conflict");

  try {
    const result = await safeMerge({ workspaceId: viewer.workspaceId }, payload, proposal.resultNumber);
    if (!result.ok) {
      await prisma.askProposal.update({ where: { id }, data: { status: "applied" } });
      return jsonError(`Not merged yet. ${result.reason}`, 409, "gate");
    }
    await prisma.askProposal.update({
      where: { id },
      data: { status: "merged", error: null, payload: payloadJson({ ...payload, merge: result.merge }) },
    });
  } catch (err) {
    const message =
      err instanceof ApplyError
        ? err.message
        : err instanceof ProviderError
          ? `${label(err.provider)}: ${err.message}`
          : "The merge failed. Nothing was merged.";
    if (!(err instanceof ApplyError) && !(err instanceof ProviderError)) {
      logger.error("ask: merge failed", { proposalId: id, error: err instanceof Error ? err.message : String(err) });
    }
    // Back to "applied": the request is still open and can be merged later.
    await prisma.askProposal.update({ where: { id }, data: { status: "applied", error: message.slice(0, 500) } });
  }
  const row = await prisma.askProposal.findUniqueOrThrow({ where: { id } });
  return NextResponse.json({ proposal: toView(row) });
}
