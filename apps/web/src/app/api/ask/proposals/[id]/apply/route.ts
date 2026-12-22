import { NextResponse } from "next/server";
import { prisma } from "@mykavo/database";
import { blogPostView, startBlogPost } from "@/lib/ask/blog-post";
import { credentialFor, tokenFor } from "@/lib/ask/connections";
import { claim, authorizeProposal } from "@/lib/ask/proposal-server";
import {
  ACTION_PROVIDER,
  ApplyError,
  isActionKind,
  openMergeRequest,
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

/** Approve a proposal: open the pull or merge request, run the hosting action, or start the blog post. */
export const maxDuration = 60;

export async function POST(_request: Request, { params }: Params) {
  const { id } = await params;
  const auth = await authorizeProposal(id, { blogPosts: true });
  if (!auth.ok) return auth.response;
  const { viewer, proposal } = auth;
  if (!(await claim(id, "pending", "applying"))) {
    return jsonError("This was already approved or dismissed.", 409, "conflict");
  }

  if (proposal.kind === "blog_post") {
    try {
      const started = await startBlogPost(proposal, viewer.userId);
      if (!started.ok) return jsonError(started.error, started.status, started.code);
    } catch (err) {
      logger.error("ask: blog post failed to start", { proposalId: id, error: err instanceof Error ? err.message : String(err) });
      return jsonError("We couldn't start this post. Please try again in a minute.", 503, "failed");
    }
    const started = await prisma.askProposal.findUniqueOrThrow({ where: { id } });
    return NextResponse.json({ proposal: await blogPostView(started) });
  }

  try {
    if (proposal.kind === "pull_request" || proposal.kind === "gitlab_merge_request") {
      const isGitlab = proposal.kind === "gitlab_merge_request";
      const token = await tokenFor(viewer.workspaceId, isGitlab ? "gitlab" : "github");
      if (!token) throw new ApplyError(`${isGitlab ? "GitLab" : "GitHub"} is no longer connected.`);
      const payload = proposal.payload as unknown as PullRequestPayload;
      const opened = isGitlab
        ? await openMergeRequest(token, proposal.id, proposal.title, proposal.summary, payload)
        : await openPullRequest(token, proposal.id, proposal.title, proposal.summary, payload);
      await prisma.askProposal.update({
        where: { id },
        data: { status: "applied", resultUrl: opened.url, resultNumber: opened.number, approvedById: viewer.userId, error: null },
      });
    } else if (isActionKind(proposal.kind)) {
      const provider = ACTION_PROVIDER[proposal.kind];
      const credential = await credentialFor(viewer.workspaceId, provider);
      if (!credential) throw new ApplyError(`${label(provider)} is no longer connected.`);
      await runHostingAction(proposal.kind, credential, proposal.payload as unknown as ActionPayload);
      await prisma.askProposal.update({ where: { id }, data: { status: "applied", approvedById: viewer.userId, error: null } });
    } else {
      throw new ApplyError("This kind of change is not supported.");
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
