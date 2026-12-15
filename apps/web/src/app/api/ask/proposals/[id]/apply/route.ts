import { NextResponse } from "next/server";
import { prisma } from "@mykavo/database";
import { tokenFor } from "@/lib/ask/connections";
import { claim, authorizeProposal } from "@/lib/ask/proposal-server";
import {
  ApplyError,
  openPullRequest,
  runHostingAction,
  toView,
  type ActionPayload,
  type PullRequestPayload,
} from "@/lib/ask/proposals";
import { ProviderError, label } from "@/lib/ask/providers";
import { jsonError } from "@/lib/ask/server";
import { logger } from "@/lib/logger";

type Params = { params: Promise<{ id: string }> };

/** Approve a proposal: open the pull request, or run the hosting action. */
export const maxDuration = 60;

export async function POST(_request: Request, { params }: Params) {
  const { id } = await params;
  const auth = await authorizeProposal(id);
  if (!auth.ok) return auth.response;
  const { viewer, proposal } = auth;
  if (!(await claim(id, "pending", "applying"))) {
    return jsonError("This was already approved or dismissed.", 409, "conflict");
  }

  try {
    if (proposal.kind === "pull_request") {
      const gh = await tokenFor(viewer.workspaceId, "github");
      if (!gh) throw new ApplyError("GitHub is no longer connected.");
      const pr = await openPullRequest(gh, proposal.id, proposal.title, proposal.summary, proposal.payload as unknown as PullRequestPayload);
      await prisma.askProposal.update({
        where: { id },
        data: { status: "applied", resultUrl: pr.url, resultNumber: pr.number, approvedById: viewer.userId, error: null },
      });
    } else {
      const provider = proposal.kind === "cloudflare_purge" ? "cloudflare" : "netlify";
      const token = await tokenFor(viewer.workspaceId, provider);
      if (!token) throw new ApplyError(`${label(provider)} is no longer connected.`);
      await runHostingAction(proposal.kind as "cloudflare_purge" | "netlify_redeploy", token, proposal.payload as unknown as ActionPayload);
      await prisma.askProposal.update({ where: { id }, data: { status: "applied", approvedById: viewer.userId, error: null } });
    }
  } catch (err) {
    const message =
      err instanceof ApplyError
        ? err.message
        : err instanceof ProviderError
          ? `${label(err.provider)}: ${err.message}`
          : "Something went wrong. Nothing was merged or deployed.";
    if (!(err instanceof ApplyError) && !(err instanceof ProviderError)) {
      logger.error("ask: apply failed", { proposalId: id, error: err instanceof Error ? err.message : String(err) });
    }
    await prisma.askProposal.update({ where: { id }, data: { status: "failed", error: message.slice(0, 500) } });
  }

  const row = await prisma.askProposal.findUniqueOrThrow({ where: { id } });
  return NextResponse.json({ proposal: toView(row) });
}
