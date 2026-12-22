import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { prisma, type AskProposal } from "@mykavo/database";
import { hostOf } from "@/lib/ask/briefing";
import { parseBlogPayload, type BlogPostPayload } from "@/lib/ask/blog-post-payload";
import { toView, type ProposalView, type ProposeResult } from "@/lib/ask/proposals";
import { findWebsite } from "@/lib/ask/tools";
import { canUseKeywordAgent } from "@/lib/keywords/access";
import { loadAllowance, remaining, startAgentJob } from "@/lib/keywords/jobs";

/**
 * Writing a blog post from the chat. Kavo only plans it: the keyword, the
 * angle and what to cover, as a card. When the person approves, MyKavo's
 * existing blog writer runs as the same background job the Keywords page
 * starts, against the same monthly post allowance, and the card follows it
 * to the finished draft. Nothing is published from here.
 *
 * Unlike fixes this is on every plan, for whoever may use the blog writer.
 */

export const BLOG_POST_TOOL_NAME = "propose_blog_post";

export const BLOG_POST_TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: BLOG_POST_TOOL_NAME,
    description:
      "Propose ONE blog post for one of the user's MyKavo websites, as a card in the chat. When the user approves it, MyKavo's blog writer writes the full draft (about five minutes, counted against their monthly AI posts) and the card links to it for editing. Call it when the user asks for a blog post or article, or accepts your suggestion of one. Pick a keyword from get_keywords when Search Console is connected. Do not write the article in the chat as well.",
    input_schema: {
      type: "object",
      properties: {
        website: { type: "string", description: "A website id from list_my_websites, or the site's domain or name." },
        keyword: { type: "string", description: "The search the post should answer, as people type it. 2 to 120 characters." },
        notes: {
          type: "string",
          description: "The brief for the writer: who it is for, the angle, questions to answer, and pages of the site to link to with their full URLs. Up to 2000 characters. Only facts from the user or your tools.",
        },
        why: { type: "string", description: "One or two sentences for the user: why this post, with the numbers behind it if you have them." },
      },
      required: ["website", "keyword", "notes", "why"],
    },
    eager_input_streaming: true,
  },
];

const inputSchema = z.object({
  website: z.string().trim().min(1).max(300),
  keyword: z.string().trim().min(2).max(120),
  notes: z.string().trim().max(2000),
  why: z.string().trim().min(1).max(600),
});

const failed = (message: string): ProposeResult => ({ content: message, isError: true });

/** The model's call: store the proposal and hand back its card. */
export async function runBlogPostTool(
  input: unknown,
  ctx: { workspaceId: string; conversationId: string },
): Promise<ProposeResult> {
  const p = inputSchema.safeParse(input);
  if (!p.success) return failed("Invalid input: website, keyword (2 to 120 characters), notes (up to 2000) and why are required.");
  try {
    const conversation = await prisma.askConversation.findFirst({
      where: { id: ctx.conversationId, workspaceId: ctx.workspaceId },
      select: { userId: true },
    });
    if (!conversation || !(await mayUseWriter(conversation.userId))) {
      return failed("The blog writer is not available on this account yet. Offer an outline in the chat instead.");
    }
    const found = await findWebsite(ctx, p.data.website);
    if ("error" in found) return failed(found.error);
    const payload: BlogPostPayload = {
      websiteId: found.site.id,
      host: hostOf(found.site.url),
      keyword: p.data.keyword,
      notes: p.data.notes,
    };
    const row = await prisma.askProposal.create({
      data: {
        workspaceId: ctx.workspaceId,
        conversationId: ctx.conversationId,
        kind: "blog_post",
        title: `Blog post: ${p.data.keyword}`,
        summary: p.data.why,
        payload: { ...payload },
      },
    });
    const view = await blogPostView(row);
    const left = view.post?.left;
    return {
      content: JSON.stringify({
        proposed: true,
        note: "The card is in the chat. Nothing is written until the user approves it.",
        ...(typeof left === "number" ? { aiPostsLeftThisMonth: left } : {}),
        ...(view.post?.needsSetup ? { firstStep: "The user has to confirm their business details once before the first post; the card links there." } : {}),
      }),
      isError: false,
      view,
    };
  } catch {
    return failed("Could not prepare that blog post.");
  }
}

export async function mayUseWriter(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, emailVerified: true } });
  return user ? canUseKeywordAgent(user) : false;
}

/**
 * The card as it stands now. Follows the writing job: a finished one stores
 * the draft's id, a failed one puts the card back so it can be tried again
 * (the worker has already returned the allowance).
 */
export async function blogPostView(row: AskProposal): Promise<ProposalView> {
  const payload = parseBlogPayload(row.payload);
  const view = toView(row);
  if (!payload || !view.post) return view;

  if (row.status === "pending") {
    const [allowance, profile] = await Promise.all([
      loadAllowance(row.workspaceId),
      prisma.contentProfile.findUnique({ where: { websiteId: payload.websiteId }, select: { confirmed: true } }),
    ]);
    const left = remaining(allowance, "post");
    view.post.left = Number.isFinite(left) ? left : null;
    view.post.needsSetup = profile?.confirmed !== true;
    return view;
  }
  if (row.status !== "applied" || payload.postId || !payload.jobId) return view;

  const job = await prisma.aiJob.findFirst({
    where: { id: payload.jobId, workspaceId: row.workspaceId },
    select: { status: true, step: true, progress: true, error: true, resultId: true },
  });
  if (job?.status === "done" && job.resultId) {
    await prisma.askProposal.updateMany({
      where: { id: row.id, status: "applied" },
      data: { payload: { ...payload, postId: job.resultId } },
    });
    view.post.postId = job.resultId;
    return view;
  }
  if (!job || job.status === "failed" || job.status === "done") {
    const error = (job?.error ?? "The post could not be written. Please try again.").slice(0, 500);
    const again: BlogPostPayload = { websiteId: payload.websiteId, host: payload.host, keyword: payload.keyword, notes: payload.notes };
    const { count } = await prisma.askProposal.updateMany({
      where: { id: row.id, status: "applied" },
      data: { status: "pending", error, payload: { ...again } },
    });
    // Someone else moved it on first: show what they left.
    if (count === 0) return toView(await prisma.askProposal.findUniqueOrThrow({ where: { id: row.id } }));
    return blogPostView({ ...row, status: "pending", error, payload: { ...again } });
  }
  view.post.progress = job.progress;
  view.post.step = job.step;
  return view;
}

/** Approve: start the writing job. The caller has already claimed the proposal ("applying"). */
export async function startBlogPost(
  row: AskProposal,
  userId: string,
): Promise<{ ok: true } | { ok: false; status: number; code: string; error: string }> {
  const back = (error: string | null) =>
    prisma.askProposal.updateMany({ where: { id: row.id, status: "applying" }, data: { status: "pending", error } });
  const payload = parseBlogPayload(row.payload);
  // The site may have been deleted, or moved, since the card was made.
  const website = payload
    ? await prisma.website.findFirst({ where: { id: payload.websiteId, workspaceId: row.workspaceId }, select: { id: true } })
    : null;
  if (!payload || !website) {
    await back(null);
    return { ok: false, status: 404, code: "not_found", error: "This website is no longer in your workspace." };
  }
  try {
    const started = await startAgentJob({
      workspaceId: row.workspaceId,
      websiteId: website.id,
      userId,
      kind: "write",
      input: { keyword: payload.keyword, notes: payload.notes },
    });
    if (!started.ok) {
      await back(null);
      return started;
    }
    await prisma.askProposal.update({
      where: { id: row.id },
      data: { status: "applied", approvedById: userId, error: null, payload: { ...payload, jobId: started.jobId } },
    });
    return { ok: true };
  } catch (err) {
    await back(null);
    throw err;
  }
}
