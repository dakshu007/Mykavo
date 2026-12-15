import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { prisma, type Prisma } from "@mykavo/database";
import { tokenFor } from "@/lib/ask/connections";
import { REPO_PATTERN, findNetlifySite, safeRepoPath } from "@/lib/ask/provider-tools";
import { ProviderError, label, providerFetch, type FetchLike, type Provider } from "@/lib/ask/providers";

/**
 * Ask Kavo (Beta) fixes. Kavo never changes a customer's systems itself: it
 * PROPOSES a pull request (file edits) or a hosting action (purge a
 * Cloudflare cache, redeploy a Netlify site). The proposal is checked when
 * it is made (files exist, each edit matches exactly once), stored, and
 * shown in the chat as a card. Only when an owner or admin approves it does
 * MyKavo open the pull request or run the action, and a pull request goes
 * live only when they merge it (Netlify builds a deploy preview first).
 */

export type ProposalKind = "pull_request" | "cloudflare_purge" | "netlify_redeploy";
export type ProposalStatus = "pending" | "applying" | "applied" | "merging" | "merged" | "dismissed" | "failed";

/** Plans that can use fixes and hosting actions (Beta). */
export function canUseFixes(planId: string): boolean {
  return planId === "pro" || planId === "agency";
}

export const MAX_FILES = 10;
const MAX_FIND = 5_000;
const MAX_REPLACE = 20_000;
const MAX_NEW_FILE = 100_000;

export interface FileChange {
  path: string;
  reason: string;
  /** Exact-text edits to an existing file; each `find` must occur exactly once. */
  edits?: { find: string; replace: string }[];
  /** The whole content of a new file. */
  newContent?: string;
}

export interface PullRequestPayload {
  repo: string;
  baseBranch: string;
  changes: FileChange[];
}

export interface ActionPayload {
  target: string;
  /** Cloudflare zone id or Netlify site id, resolved when proposed. */
  resourceId: string;
}

/** What the chat card shows. */
export interface ProposalView {
  id: string;
  kind: ProposalKind;
  title: string;
  summary: string;
  status: ProposalStatus;
  resultUrl: string | null;
  error: string | null;
  /** For pull requests: each file with a short before/after preview. */
  files?: { path: string; reason: string; isNew: boolean; preview: { before: string; after: string }[] }[];
  target?: string;
}

/**
 * Apply exact-text edits. Each `find` must occur exactly once in the text as
 * it stands after the previous edits, so an edit can never land somewhere
 * the model didn't mean. Returns the new text or an error message.
 */
export function applyEdits(original: string, edits: { find: string; replace: string }[]): { ok: true; text: string } | { ok: false; error: string } {
  let text = original;
  for (const [i, e] of edits.entries()) {
    if (!e.find) return { ok: false, error: `Edit ${i + 1} has nothing to find.` };
    const first = text.indexOf(e.find);
    if (first === -1) return { ok: false, error: `Edit ${i + 1}: the text to replace was not found in the file.` };
    if (text.indexOf(e.find, first + e.find.length) !== -1) {
      return { ok: false, error: `Edit ${i + 1}: the text to replace appears more than once; include more surrounding text.` };
    }
    text = text.slice(0, first) + e.replace + text.slice(first + e.find.length);
  }
  return { ok: true, text };
}

function clip(s: string, n = 600): string {
  return s.length > n ? `${s.slice(0, n)}...` : s;
}

export function toView(row: {
  id: string;
  kind: string;
  title: string;
  summary: string;
  status: string;
  resultUrl: string | null;
  error: string | null;
  payload: unknown;
}): ProposalView {
  const view: ProposalView = {
    id: row.id,
    kind: row.kind as ProposalKind,
    title: row.title,
    summary: row.summary,
    status: row.status as ProposalStatus,
    resultUrl: row.resultUrl,
    error: row.error,
  };
  if (row.kind === "pull_request") {
    const p = row.payload as PullRequestPayload;
    view.target = p.repo;
    view.files = p.changes.map((c) => ({
      path: c.path,
      reason: c.reason,
      isNew: c.newContent !== undefined,
      preview: c.newContent !== undefined ? [{ before: "", after: clip(c.newContent) }] : (c.edits ?? []).map((e) => ({ before: clip(e.find), after: clip(e.replace) })),
    }));
  } else {
    view.target = (row.payload as ActionPayload).target;
  }
  return view;
}

export const PROPOSAL_TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: "propose_pull_request",
    description:
      "Propose fixes to a GitHub repository as ONE pull request. Nothing changes until the user approves it in the chat; then MyKavo opens the pull request, Netlify builds a deploy preview, and the user merges to go live. Read every file with github_read_file first. For an existing file give exact-text edits: each 'find' must be copied exactly from the current file and occur in it exactly once (include a little surrounding text to make it unique). For a new file give new_content. Group all fixes for one site into one proposal, at most 10 files. Explain each change in 'reason'.",
    input_schema: {
      type: "object",
      properties: {
        repo: { type: "string", description: "owner/name" },
        title: { type: "string", description: "Pull request title, e.g. 'Fix missing canonical tags and noindex on /pricing'" },
        summary: { type: "string", description: "Pull request description in markdown: what was wrong, what changed, how to check it." },
        changes: {
          type: "array",
          maxItems: 10,
          items: {
            type: "object",
            properties: {
              path: { type: "string" },
              reason: { type: "string" },
              edits: {
                type: "array",
                items: {
                  type: "object",
                  properties: { find: { type: "string" }, replace: { type: "string" } },
                  required: ["find", "replace"],
                },
              },
              new_content: { type: "string" },
            },
            required: ["path", "reason"],
          },
        },
      },
      required: ["repo", "title", "summary", "changes"],
    },
    eager_input_streaming: true,
  },
  {
    name: "propose_hosting_action",
    description:
      "Propose one hosting action for the user to approve: 'cloudflare_purge_cache' (clear Cloudflare's whole cache for a domain, so visitors and Google see the latest version) or 'netlify_redeploy' (start a fresh production build of a Netlify site). Nothing runs until the user approves it in the chat.",
    input_schema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["cloudflare_purge_cache", "netlify_redeploy"] },
        target: { type: "string", description: "The domain (Cloudflare) or site name or domain (Netlify)." },
        reason: { type: "string", description: "Why this helps, in one or two sentences." },
      },
      required: ["action", "target", "reason"],
    },
    eager_input_streaming: true,
  },
];

export const PROPOSAL_TOOL_NAMES = new Set(PROPOSAL_TOOLS.map((t) => t.name));

const changeSchema = z
  .object({
    path: z.string().trim().min(1).max(400),
    reason: z.string().trim().min(1).max(600),
    edits: z
      .array(z.object({ find: z.string().min(1).max(MAX_FIND), replace: z.string().max(MAX_REPLACE) }))
      .max(20)
      .optional(),
    new_content: z.string().max(MAX_NEW_FILE).optional(),
  })
  .refine((c) => (c.edits && c.edits.length > 0) !== (c.new_content !== undefined), {
    message: "Each change needs either edits or new_content, not both.",
  });

const prSchema = z.object({
  repo: z.string().trim().regex(REPO_PATTERN),
  title: z.string().trim().min(3).max(200),
  summary: z.string().trim().min(1).max(8_000),
  changes: z.array(changeSchema).min(1).max(MAX_FILES),
});

const actionSchema = z.object({
  action: z.enum(["cloudflare_purge_cache", "netlify_redeploy"]),
  target: z.string().trim().min(1).max(253),
  reason: z.string().trim().min(1).max(600),
});

interface Ctx {
  workspaceId: string;
  conversationId: string;
  planId: string;
  fetchImpl?: FetchLike;
  tokens?: Partial<Record<Provider, string | null>>;
}

async function token(ctx: Pick<Ctx, "workspaceId" | "tokens">, provider: Provider): Promise<string | null> {
  if (ctx.tokens && provider in ctx.tokens) return ctx.tokens[provider] ?? null;
  return tokenFor(ctx.workspaceId, provider);
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

interface GhFile {
  type: string;
  content?: string;
  encoding?: string;
  sha: string;
}

async function readGhFile(gh: string, repo: string, path: string, ref: string, fetchImpl?: FetchLike): Promise<GhFile | null> {
  try {
    return await providerFetch<GhFile>("github", gh, `/repos/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`, {
      fetchImpl,
    });
  } catch (err) {
    if (err instanceof ProviderError && err.status === 404) return null;
    throw err;
  }
}

function decode(file: GhFile): string | null {
  if (file.type !== "file" || file.encoding !== "base64" || file.content === undefined) return null;
  return Buffer.from(file.content, "base64").toString("utf8");
}

export interface ProposeResult {
  content: string;
  isError: boolean;
  view?: ProposalView;
}

function failed(message: string): ProposeResult {
  return { content: JSON.stringify({ error: message }), isError: true };
}

async function proposePullRequest(ctx: Ctx, input: z.infer<typeof prSchema>): Promise<ProposeResult> {
  const gh = await token(ctx, "github");
  if (!gh) return failed("GitHub is not connected. The user can connect it under Connections in Ask Kavo.");
  const repoInfo = await providerFetch<{ default_branch: string }>("github", gh, `/repos/${input.repo}`, { fetchImpl: ctx.fetchImpl });
  const base = repoInfo.default_branch;

  const changes: FileChange[] = [];
  const seen = new Set<string>();
  for (const c of input.changes) {
    const path = safeRepoPath(c.path);
    if (!path) return failed(`"${c.path}" is not a valid path in the repository.`);
    if (seen.has(path)) return failed(`${path} appears twice; put all its edits in one change.`);
    seen.add(path);
    const file = await readGhFile(gh, input.repo, path, base, ctx.fetchImpl);
    if (c.new_content !== undefined) {
      if (file) return failed(`${path} already exists; use edits to change it.`);
      changes.push({ path, reason: c.reason, newContent: c.new_content });
      continue;
    }
    if (!file) return failed(`${path} was not found on ${base}. Read the repository first.`);
    const text = decode(file);
    if (text === null) return failed(`${path} can't be edited through the API (too large or not a text file).`);
    const result = applyEdits(text, c.edits ?? []);
    if (!result.ok) return failed(`${path}: ${result.error} Read the file again and copy the text exactly.`);
    changes.push({ path, reason: c.reason, edits: c.edits });
  }

  const payload: PullRequestPayload = { repo: input.repo, baseBranch: base, changes };
  const row = await prisma.askProposal.create({
    data: {
      workspaceId: ctx.workspaceId,
      conversationId: ctx.conversationId,
      kind: "pull_request",
      title: input.title,
      summary: input.summary,
      payload: payload as unknown as Prisma.InputJsonValue,
    },
  });
  const view = toView(row);
  return {
    content: JSON.stringify({
      proposalId: row.id,
      status: "waiting for the user to approve",
      repo: input.repo,
      base,
      files: changes.map((c) => c.path),
      note: "The user now sees an approval card. Tell them what the pull request changes and that nothing changes until they approve it.",
    }),
    isError: false,
    view,
  };
}

async function proposeAction(ctx: Ctx, input: z.infer<typeof actionSchema>): Promise<ProposeResult> {
  let payload: ActionPayload;
  let kind: ProposalKind;
  if (input.action === "cloudflare_purge_cache") {
    const cf = await token(ctx, "cloudflare");
    if (!cf) return failed("Cloudflare is not connected. The user can connect it under Connections in Ask Kavo.");
    const root = input.target.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
    const zones = await providerFetch<{ result: { id: string; name: string }[] }>("cloudflare", cf, `/zones?name=${encodeURIComponent(root)}`, {
      fetchImpl: ctx.fetchImpl,
    });
    const zone = zones.result[0];
    if (!zone) return failed(`The connected Cloudflare token can't see ${root}.`);
    payload = { target: zone.name, resourceId: zone.id };
    kind = "cloudflare_purge";
  } else {
    const nf = await token(ctx, "netlify");
    if (!nf) return failed("Netlify is not connected. The user can connect it under Connections in Ask Kavo.");
    const site = await findNetlifySite({ workspaceId: ctx.workspaceId, fetchImpl: ctx.fetchImpl, tokens: ctx.tokens }, nf, input.target);
    if (!site) return failed(`No Netlify site matching "${input.target}" for this token.`);
    payload = { target: site.custom_domain ?? site.name, resourceId: site.id };
    kind = "netlify_redeploy";
  }
  const row = await prisma.askProposal.create({
    data: {
      workspaceId: ctx.workspaceId,
      conversationId: ctx.conversationId,
      kind,
      title: kind === "cloudflare_purge" ? `Purge Cloudflare cache for ${payload.target}` : `Redeploy ${payload.target} on Netlify`,
      summary: input.reason,
      payload: payload as unknown as Prisma.InputJsonValue,
    },
  });
  return {
    content: JSON.stringify({ proposalId: row.id, status: "waiting for the user to approve", target: payload.target }),
    isError: false,
    view: toView(row),
  };
}

/** Run a proposal tool. Never throws. */
export async function runProposalTool(name: string, input: unknown, ctx: Ctx): Promise<ProposeResult> {
  if (!canUseFixes(ctx.planId)) {
    return failed("Fixes and hosting actions are available on the Pro and Agency plans. Explain the fix instead, step by step.");
  }
  try {
    if (name === "propose_pull_request") {
      const p = prSchema.safeParse(input);
      if (!p.success) return failed(`Invalid proposal: ${p.error.issues[0]?.message ?? "check the fields"}.`);
      return await proposePullRequest(ctx, p.data);
    }
    if (name === "propose_hosting_action") {
      const p = actionSchema.safeParse(input);
      if (!p.success) return failed("Invalid input: action, target and reason are required.");
      return await proposeAction(ctx, p.data);
    }
    return failed(`Unknown tool ${name}.`);
  } catch (err) {
    if (err instanceof ProviderError) return failed(`${label(err.provider)}: ${err.message}`);
    return failed("Could not prepare that proposal.");
  }
}

// ---------- Applying an approved proposal ----------

export class ApplyError extends Error {}

function b64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

/**
 * Open the pull request for an approved proposal: a new branch from the
 * base, one commit per file, then the pull request. Edits are re-applied to
 * the files as they are now, so a file that changed since the proposal
 * fails safely instead of overwriting someone's work.
 */
export async function openPullRequest(
  gh: string,
  proposalId: string,
  title: string,
  summary: string,
  payload: PullRequestPayload,
  fetchImpl?: FetchLike,
): Promise<{ url: string; number: number }> {
  const { repo, baseBranch } = payload;
  const ref = await providerFetch<{ object: { sha: string } }>("github", gh, `/repos/${repo}/git/ref/heads/${encodeURIComponent(baseBranch)}`, {
    fetchImpl,
  });
  const branch = `mykavo/kavo-fix-${proposalId.slice(-8)}`;
  await providerFetch("github", gh, `/repos/${repo}/git/refs`, {
    method: "POST",
    body: { ref: `refs/heads/${branch}`, sha: ref.object.sha },
    fetchImpl,
  });
  for (const c of payload.changes) {
    if (c.newContent !== undefined) {
      await providerFetch("github", gh, `/repos/${repo}/contents/${encodePath(c.path)}`, {
        method: "PUT",
        body: { message: `Kavo: add ${c.path}\n\n${c.reason}`, content: b64(c.newContent), branch },
        fetchImpl,
      });
      continue;
    }
    const file = await readGhFile(gh, repo, c.path, branch, fetchImpl);
    const text = file ? decode(file) : null;
    if (!file || text === null) throw new ApplyError(`${c.path} could not be read.`);
    const result = applyEdits(text, c.edits ?? []);
    if (!result.ok) throw new ApplyError(`${c.path} changed since Kavo proposed this. ${result.error} Ask Kavo to propose it again.`);
    await providerFetch("github", gh, `/repos/${repo}/contents/${encodePath(c.path)}`, {
      method: "PUT",
      body: { message: `Kavo: ${c.reason.slice(0, 70)}\n\n${c.path}`, content: b64(result.text), sha: file.sha, branch },
      fetchImpl,
    });
  }
  const pr = await providerFetch<{ html_url: string; number: number }>("github", gh, `/repos/${repo}/pulls`, {
    method: "POST",
    body: {
      title,
      head: branch,
      base: baseBranch,
      body: `${summary}\n\n---\nProposed by Kavo, MyKavo's AI website engineer, and approved in Ask Kavo. Review the deploy preview before merging.`,
    },
    fetchImpl,
  });
  return { url: pr.html_url, number: pr.number };
}

export async function mergePullRequest(gh: string, repo: string, number: number, fetchImpl?: FetchLike): Promise<void> {
  await providerFetch("github", gh, `/repos/${repo}/pulls/${number}/merge`, {
    method: "PUT",
    body: { merge_method: "squash" },
    fetchImpl,
  });
}

export async function runHostingAction(kind: ProposalKind, tokenValue: string, payload: ActionPayload, fetchImpl?: FetchLike): Promise<void> {
  if (kind === "cloudflare_purge") {
    await providerFetch("cloudflare", tokenValue, `/zones/${payload.resourceId}/purge_cache`, {
      method: "POST",
      body: { purge_everything: true },
      fetchImpl,
    });
    return;
  }
  if (kind === "netlify_redeploy") {
    await providerFetch("netlify", tokenValue, `/sites/${payload.resourceId}/builds`, { method: "POST", body: {}, fetchImpl });
    return;
  }
  throw new ApplyError("Unknown action.");
}
