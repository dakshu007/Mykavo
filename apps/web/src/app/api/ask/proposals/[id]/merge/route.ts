import { NextResponse } from "next/server";
import { prisma } from "@mykavo/database";
import { tokenFor } from "@/lib/ask/connections";
import { claim, authorizeProposal } from "@/lib/ask/proposal-server";
import { mergePullRequest, toView, type PullRequestPayload } from "@/lib/ask/proposals";
import { ProviderError, label } from "@/lib/ask/providers";
import { jsonError } from "@/lib/ask/server";

type Params = { params: Promise<{ id: string }> };

/** Merge an opened pull request (squash), which deploys it where the repo auto-deploys. */
export async function POST(_request: Request, { params }: Params) {
  const { id } = await params;
  const auth = await authorizeProposal(id);
  if (!auth.ok) return auth.response;
  const { viewer, proposal } = auth;
  if (proposal.kind !== "pull_request" || !proposal.resultNumber) {
    return jsonError("There is no pull request to merge.", 400, "invalid");
  }
  if (!(await claim(id, "applied", "merging"))) return jsonError("This is not ready to merge.", 409, "conflict");
  try {
    const gh = await tokenFor(viewer.workspaceId, "github");
    if (!gh) throw new ProviderError("github", 401, "GitHub is no longer connected.");
    await mergePullRequest(gh, (proposal.payload as unknown as PullRequestPayload).repo, proposal.resultNumber);
    await prisma.askProposal.update({ where: { id }, data: { status: "merged", error: null } });
  } catch (err) {
    const message = err instanceof ProviderError ? `${label(err.provider)}: ${err.message}` : "The merge failed.";
    // Back to "applied": the pull request is still open and can be merged on GitHub.
    await prisma.askProposal.update({ where: { id }, data: { status: "applied", error: message.slice(0, 500) } });
  }
  const row = await prisma.askProposal.findUniqueOrThrow({ where: { id } });
  return NextResponse.json({ proposal: toView(row) });
}
