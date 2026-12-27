import type Anthropic from "@anthropic-ai/sdk";
import { PIPELINE_FILE, SECRET_FILE, isPipelineFile, isSecretFile, runsInBuild } from "@/lib/ask/url-guard";
import { z } from "zod";
import { prisma, type Prisma } from "@mykavo/database";
import {
  decodeGitlabFile,
  findRenderService,
  findVercelProject,
  findWebflowSite,
  gitlabProject,
  isGitlabProject,
  latestVercelDeployments,
  readGitlabFile,
  webflowDomains,
} from "@/lib/ask/platform-tools";
import { canUseFixes } from "@/lib/ask/limits";
import {
  REPO_PATTERN,
  checkDeployReadiness,
  emptyChecks,
  findDeployTargets,
  findNetlifySite,
  githubChecks,
  gitlabPipelineChecks,
  netlifyPhase,
  safeRepoPath,
  sameSha,
  vercelPhase,
  type ChecksSummary,
  type DeployPhase,
  type DeployReadiness,
  type DeployTarget,
  type GlPipeline,
  type NfDeploy,
  type NfSite,
  type ReadinessVerdict,
} from "@/lib/ask/provider-tools";
import {
  ProviderError,
  asCredential,
  label,
  providerFetch,
  vercelPath,
  type Credential,
  type FetchLike,
  type Provider,
} from "@/lib/ask/providers";
import { findCloudflareZone, noMatch } from "@/lib/ask/service-lists";
import { CUSTOMER_CHECK_KIND, parseCustomerCheck } from "@mykavo/shared/customer-check";
import type { CustomerCheckView } from "@/lib/ask/customer-check-view";
import { parseBlogPayload, type BlogPostView } from "@/lib/ask/blog-post-payload";
import { credentialOf } from "@/lib/ask/tool-kit";

/**
 * Ask Kavo (Beta) fixes. Kavo never changes a customer's systems itself: it
 * PROPOSES a pull request (GitHub) or merge request (GitLab) with file edits,
 * or a hosting action (purge a Cloudflare cache; redeploy on Netlify, Vercel
 * or Render; publish a Webflow site). The proposal is checked when
 * it is made (files exist, each edit matches exactly once), stored, and
 * shown in the chat as a card. Only when an owner or admin approves it does
 * MyKavo open the pull request or run the action, and a pull request goes
 * live only when they merge it (the host builds a deploy preview first).
 * Kinds are plain strings in the database, so new ones need no migration.
 *
 * Shipping code is guarded at every step:
 *   1. Before proposing, Kavo checks the repository can deploy safely
 *      (checkDeployReadiness); a blocked repository gets no proposal.
 *   2. Merging is refused until the pull request is open and mergeable,
 *      every check on its head commit finished without failing, and the
 *      deploy preview (when the site builds them) is ready (mergeGate).
 *      The merge is pinned to that head commit.
 *   3. After the merge, the production deploy of the merge commit is
 *      watched until it is live or failed (productionLive).
 *   4. A rollback to the previous production deploy is one approved click
 *      away (Netlify restore, Vercel rollback), never automatic.
 */

export type ActionKind = "cloudflare_purge" | "netlify_redeploy" | "vercel_redeploy" | "render_redeploy" | "webflow_publish";
/** "blog_post": a draft from MyKavo's blog writer (blog-post.ts). It publishes nothing. */
export type ProposalKind = "pull_request" | "gitlab_merge_request" | "blog_post" | "customer_check" | ActionKind;

/** The service each hosting action runs against. */
export const ACTION_PROVIDER: Record<ActionKind, Provider> = {
  cloudflare_purge: "cloudflare",
  netlify_redeploy: "netlify",
  vercel_redeploy: "vercel",
  render_redeploy: "render",
  webflow_publish: "webflow",
};

export function isActionKind(kind: string): kind is ActionKind {
  return kind in ACTION_PROVIDER;
}

/** Pull requests (GitHub) and merge requests (GitLab): proposals that change files. */
export function isCodeKind(kind: string): kind is "pull_request" | "gitlab_merge_request" {
  return kind === "pull_request" || kind === "gitlab_merge_request";
}
export type ProposalStatus =
  | "pending"
  | "applying"
  | "applied"
  | "merging"
  /** Merged; the production deploy is being watched. */
  | "merged"
  /** The production deploy of the merge commit is live. */
  | "live"
  | "deploy_failed"
  | "rolling_back"
  | "rolled_back"
  | "dismissed"
  | "failed"
  /** Checks of what customers see: running, finished, or not on this plan. */
  | "checking"
  | "checked"
  | "locked";

/** Statuses after a merge, from which a rollback may be approved. */
export const AFTER_MERGE: readonly ProposalStatus[] = ["merged", "live", "deploy_failed"];

export { canUseFixes };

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

/** The deploy readiness check made when the pull request was proposed, as stored. */
export interface ReadinessSummary {
  verdict: ReadinessVerdict;
  checkedAt: string;
  defaultBranch: string | null;
  blockers: string[];
  cautions: string[];
  notes: string[];
  ci: "present" | "absent" | "unknown";
  target: DeployTarget | null;
}

/** What was merged, and what was live just before. */
export interface MergeRecord {
  /** The commit the merge made on the base branch (what production deploys). */
  sha: string | null;
  at: string;
  /** The pull request's head commit the gate checked. */
  headSha: string | null;
  /** The production deploy live just before the merge: the rollback target. */
  previous: { id: string; commit: string | null } | null;
  /** Merged on GitHub or GitLab rather than from the card. */
  outside?: boolean;
}

export interface RollbackRecord {
  provider: "netlify" | "vercel";
  deployId: string;
  commit: string | null;
  at: string;
}

export interface PullRequestPayload {
  /** Missing on proposals made before GitLab: GitHub. */
  host?: "github" | "gitlab";
  /** owner/name on GitHub, the project path on GitLab. */
  repo: string;
  /** GitLab's numeric project id, resolved when proposed. */
  projectId?: number;
  baseBranch: string;
  changes: FileChange[];
  /** Missing on proposals made before the readiness check. */
  readiness?: ReadinessSummary;
  merge?: MergeRecord;
  rollback?: RollbackRecord;
}

const phaseSchema = z.enum(["building", "ready", "failed", "skipped"]);
const targetSchema = z.object({
  provider: z.enum(["netlify", "vercel"]),
  id: z.string().min(1),
  name: z.string(),
  url: z.string().nullable(),
  productionBranch: z.string().nullable(),
  previews: z.enum(["on", "off", "unknown"]),
  autoPublish: z.enum(["on", "off", "unknown"]),
  buildsStopped: z.boolean().default(false),
  lastProduction: z.object({ phase: phaseSchema, at: z.string().nullable(), commit: z.string().nullable() }).nullable().default(null),
});
const readinessSchema = z.object({
  verdict: z.enum(["ready", "caution", "blocked"]),
  checkedAt: z.string(),
  defaultBranch: z.string().nullable(),
  blockers: z.array(z.string()).default([]),
  cautions: z.array(z.string()).default([]),
  notes: z.array(z.string()).default([]),
  ci: z.enum(["present", "absent", "unknown"]).default("unknown"),
  target: targetSchema.nullable(),
});
const mergeSchema = z.object({
  sha: z.string().nullable(),
  at: z.string(),
  headSha: z.string().nullable().default(null),
  previous: z.object({ id: z.string(), commit: z.string().nullable() }).nullable().default(null),
  outside: z.boolean().optional(),
});
const rollbackSchema = z.object({ provider: z.enum(["netlify", "vercel"]), deployId: z.string(), commit: z.string().nullable(), at: z.string() });
const prPayloadSchema = z.object({
  host: z.enum(["github", "gitlab"]).optional(),
  repo: z.string().min(1),
  projectId: z.number().int().optional(),
  baseBranch: z.string().min(1),
  changes: z.array(
    z.object({
      path: z.string(),
      reason: z.string(),
      edits: z.array(z.object({ find: z.string(), replace: z.string() })).optional(),
      newContent: z.string().optional(),
    }),
  ),
  // A damaged optional part is dropped rather than hiding the whole proposal.
  readiness: readinessSchema.optional().catch(undefined),
  merge: mergeSchema.optional().catch(undefined),
  rollback: rollbackSchema.optional().catch(undefined),
});

/** A stored pull request payload, validated; null when it is not one. */
export function parsePrPayload(payload: unknown): PullRequestPayload | null {
  const p = prPayloadSchema.safeParse(payload);
  return p.success ? p.data : null;
}

function summarizeReadiness(r: DeployReadiness): ReadinessSummary {
  return {
    verdict: r.verdict,
    checkedAt: r.checkedAt,
    defaultBranch: r.defaultBranch,
    blockers: r.blockers,
    cautions: r.cautions,
    notes: r.notes,
    ci: r.ci,
    target: r.target,
  };
}

export interface ActionPayload {
  target: string;
  /** Cloudflare zone, Netlify site, Vercel project, Render service or Webflow site id, resolved when proposed. */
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
  /** For pull requests: each file, before and after. Whole while it waits for approval, short afterwards. */
  files?: { path: string; reason: string; isNew: boolean; /** A file the build runs or obeys. */ inBuild?: boolean; preview: { before: string; after: string }[] }[];
  target?: string;
  /** For code changes: where they go. */
  host?: "github" | "gitlab";
  /** For code changes: the deploy readiness check made when proposed. */
  readiness?: ReadinessSummary;
  merge?: { sha: string | null; at: string; outside: boolean };
  rollback?: { provider: "netlify" | "vercel"; commit: string | null; at: string };
  /** Read live from GitHub or GitLab and the host (GET only): checks, preview, production deploy, rollback. */
  live?: LiveStatus;
  /** For blog posts: what is being written and how far it is. */
  post?: BlogPostView;
  /** For checks of what customers see: the checks and their results. */
  check?: CustomerCheckView;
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
  if (isCodeKind(row.kind)) {
    const p = parsePrPayload(row.payload) ?? (row.payload as PullRequestPayload);
    if (p.readiness) view.readiness = p.readiness;
    if (p.merge) view.merge = { sha: p.merge.sha, at: p.merge.at, outside: p.merge.outside === true };
    if (p.rollback) view.rollback = { provider: p.rollback.provider, commit: p.rollback.commit, at: p.rollback.at };
    view.target = p.repo;
    view.host = row.kind === "gitlab_merge_request" ? "gitlab" : "github";
    // Nobody can approve what they cannot see, so a waiting change is shown whole.
    const show = row.status === "pending" ? (s: string) => s : clip;
    view.files = p.changes.map((c) => ({
      path: c.path,
      reason: c.reason,
      isNew: c.newContent !== undefined,
      ...(runsInBuild(c.path) ? { inBuild: true } : {}),
      preview: c.newContent !== undefined ? [{ before: "", after: show(c.newContent) }] : (c.edits ?? []).map((e) => ({ before: show(e.find), after: show(e.replace) })),
    }));
  } else if (row.kind === "blog_post") {
    const p = parseBlogPayload(row.payload);
    view.target = p?.host ?? "";
    if (p) view.post = { websiteId: p.websiteId, keyword: p.keyword, postId: p.postId ?? null };
  } else if (row.kind === CUSTOMER_CHECK_KIND) {
    view.target = parseCustomerCheck(row.payload)?.host ?? "";
  } else {
    view.target = (row.payload as ActionPayload).target;
  }
  return view;
}

export const PROPOSAL_TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: "propose_pull_request",
    description:
      "Propose fixes to a GitHub repository as ONE pull request, or to a gitlab.com project as ONE merge request (host='gitlab'). Nothing changes until the user approves it in the chat; then MyKavo opens the pull or merge request on a new branch, the host builds a deploy preview, and the user can merge (only once every check passed and the preview is ready) to go live. The repository's deploy readiness is checked first: a blocked repository (no push access, archived, default branch failing) is refused with the reasons. Read every file first (github_read_file or gitlab_read_file). For an existing file give exact-text edits: each 'find' must be copied exactly from the current file and occur in it exactly once (include a little surrounding text to make it unique). For a new file give new_content. Group all fixes for one site into one proposal, at most 10 files. Explain each change in 'reason'.",
    input_schema: {
      type: "object",
      properties: {
        host: { type: "string", enum: ["github", "gitlab"], description: "Where the code lives; github when omitted." },
        repo: { type: "string", description: "owner/name on GitHub, or the project path (group/name) on GitLab" },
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
      "Propose one hosting action for the user to approve: 'cloudflare_purge_cache' (clear Cloudflare's whole cache for a domain, so visitors and Google see the latest version), 'netlify_redeploy' (a fresh production build of a Netlify site), 'vercel_redeploy' (rebuild a Vercel project's latest production deployment), 'render_redeploy' (deploy a Render service's latest commit again) or 'webflow_publish' (publish a Webflow site's latest changes to its domains). Nothing runs until the user approves it in the chat.",
    input_schema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["cloudflare_purge_cache", "netlify_redeploy", "vercel_redeploy", "render_redeploy", "webflow_publish"],
        },
        target: {
          type: "string",
          description: "The domain (Cloudflare), site name or domain (Netlify, Webflow), project name or domain (Vercel) or service name or URL (Render).",
        },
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

const prSchema = z
  .object({
    host: z.enum(["github", "gitlab"]).default("github"),
    repo: z.string().trim().min(3).max(400),
    title: z.string().trim().min(3).max(200),
    summary: z.string().trim().min(1).max(8_000),
    changes: z.array(changeSchema).min(1).max(MAX_FILES),
  })
  .refine((p) => (p.host === "gitlab" ? isGitlabProject(p.repo) : REPO_PATTERN.test(p.repo)), {
    message: "repo must be owner/name on GitHub, or a project path like group/name on GitLab",
  });

const actionSchema = z.object({
  action: z.enum(["cloudflare_purge_cache", "netlify_redeploy", "vercel_redeploy", "render_redeploy", "webflow_publish"]),
  target: z.string().trim().min(1).max(253),
  reason: z.string().trim().min(1).max(600),
});

interface Ctx {
  workspaceId: string;
  conversationId: string;
  planId: string;
  fetchImpl?: FetchLike;
  tokens?: Partial<Record<Provider, string | Credential | null>>;
}

async function token(ctx: Pick<Ctx, "workspaceId" | "tokens">, provider: Provider): Promise<string | null> {
  return (await credentialOf(ctx, provider))?.token ?? null;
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

/** A repository that can't ship safely: no proposal, and the reasons for Kavo to explain. */
function refusedNotReady(repo: string, r: DeployReadiness): ProposeResult {
  return {
    content: JSON.stringify({
      error: `Not proposed: ${repo} can't ship a change safely right now.`,
      verdict: r.verdict,
      blockers: r.blockers,
      note: "Explain each reason plainly and how to fix it. Do not propose this again until the reasons are fixed.",
    }),
    isError: true,
  };
}

function readinessForResult(r: DeployReadiness): unknown {
  return {
    verdict: r.verdict,
    cautions: r.cautions,
    notes: r.notes,
    deployTarget: r.target
      ? { host: label(r.target.provider), name: r.target.name, deployPreviews: r.target.previews, productionUrl: r.target.url }
      : null,
  };
}

const PROPOSED_NOTE = (noun: string) =>
  `The user now sees an approval card with the readiness check. Tell them what the ${noun} changes, what happens next (a new branch, the deploy preview and checks, merge from the card only once everything is green, then Kavo watches the production deploy and can roll it back), and anything the readiness check found missing. Nothing changes until they approve it. Never say it is deployed or fixed until the card shows Live and the live site was checked.`;

async function proposePullRequest(ctx: Ctx, input: z.infer<typeof prSchema>): Promise<ProposeResult> {
  if (input.host === "gitlab") return proposeMergeRequest(ctx, input);
  const gh = await token(ctx, "github");
  if (!gh) return failed("GitHub is not connected. The user can connect it under Connections in Ask Kavo.");
  const readiness = await checkDeployReadiness(ctx, { repo: input.repo, host: "github", forDeploy: false });
  if (readiness.verdict === "blocked") return refusedNotReady(input.repo, readiness);
  const base =
    readiness.defaultBranch ??
    (await providerFetch<{ default_branch: string }>("github", gh, `/repos/${input.repo}`, { fetchImpl: ctx.fetchImpl })).default_branch;

  const changes: FileChange[] = [];
  const seen = new Set<string>();
  for (const c of input.changes) {
    const path = safeRepoPath(c.path);
    if (!path) return failed(`"${c.path}" is not a valid path in the repository.`);
    if (isSecretFile(path)) return failed(SECRET_FILE);
    if (isPipelineFile(path)) return failed(PIPELINE_FILE);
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

  const payload: PullRequestPayload = { host: "github", repo: input.repo, baseBranch: base, changes, readiness: summarizeReadiness(readiness) };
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
      readiness: readinessForResult(readiness),
      note: PROPOSED_NOTE("pull request"),
    }),
    isError: false,
    view,
  };
}

/** The same checks as a pull request, against a gitlab.com project. */
async function proposeMergeRequest(ctx: Ctx, input: z.infer<typeof prSchema>): Promise<ProposeResult> {
  const gl = await token(ctx, "gitlab");
  if (!gl) return failed("GitLab is not connected. The user can connect it under Connections in Ask Kavo.");
  const readiness = await checkDeployReadiness(ctx, { repo: input.repo, host: "gitlab", forDeploy: false });
  if (readiness.verdict === "blocked") return refusedNotReady(input.repo, readiness);
  const project = await gitlabProject(gl, input.repo, ctx.fetchImpl);
  const base = project.default_branch;
  if (!base) return failed(`${input.repo} has no default branch yet.`);

  const changes: FileChange[] = [];
  const seen = new Set<string>();
  for (const c of input.changes) {
    const path = safeRepoPath(c.path);
    if (!path) return failed(`"${c.path}" is not a valid path in the repository.`);
    if (isSecretFile(path)) return failed(SECRET_FILE);
    if (isPipelineFile(path)) return failed(PIPELINE_FILE);
    if (seen.has(path)) return failed(`${path} appears twice; put all its edits in one change.`);
    seen.add(path);
    const file = await readGitlabFile(gl, project.id, path, base, ctx.fetchImpl);
    if (c.new_content !== undefined) {
      if (file) return failed(`${path} already exists; use edits to change it.`);
      changes.push({ path, reason: c.reason, newContent: c.new_content });
      continue;
    }
    if (!file) return failed(`${path} was not found on ${base}. Read the project first.`);
    const text = decodeGitlabFile(file);
    if (text === null) return failed(`${path} can't be edited through the API (not a text file).`);
    const result = applyEdits(text, c.edits ?? []);
    if (!result.ok) return failed(`${path}: ${result.error} Read the file again and copy the text exactly.`);
    changes.push({ path, reason: c.reason, edits: c.edits });
  }

  const payload: PullRequestPayload = {
    host: "gitlab",
    repo: project.path_with_namespace,
    projectId: project.id,
    baseBranch: base,
    changes,
    readiness: summarizeReadiness(readiness),
  };
  const row = await prisma.askProposal.create({
    data: {
      workspaceId: ctx.workspaceId,
      conversationId: ctx.conversationId,
      kind: "gitlab_merge_request",
      title: input.title,
      summary: input.summary,
      payload: payload as unknown as Prisma.InputJsonValue,
    },
  });
  return {
    content: JSON.stringify({
      proposalId: row.id,
      status: "waiting for the user to approve",
      repo: project.path_with_namespace,
      base,
      files: changes.map((c) => c.path),
      readiness: readinessForResult(readiness),
      note: PROPOSED_NOTE("merge request"),
    }),
    isError: false,
    view: toView(row),
  };
}

async function proposeAction(ctx: Ctx, input: z.infer<typeof actionSchema>): Promise<ProposeResult> {
  const notConnected = (p: Provider) => failed(`${label(p)} is not connected. The user can connect it under Connections in Ask Kavo.`);
  let payload: ActionPayload;
  let kind: ActionKind;
  if (input.action === "cloudflare_purge_cache") {
    const cf = await token(ctx, "cloudflare");
    if (!cf) return notConnected("cloudflare");
    const zone = await findCloudflareZone(cf, input.target, ctx.fetchImpl);
    if (!zone) return failed(await noMatch("cloudflare", { token: cf }, input.target, ctx.fetchImpl));
    payload = { target: zone.name, resourceId: zone.id };
    kind = "cloudflare_purge";
  } else if (input.action === "netlify_redeploy") {
    const nf = await token(ctx, "netlify");
    if (!nf) return notConnected("netlify");
    const site = await findNetlifySite({ workspaceId: ctx.workspaceId, fetchImpl: ctx.fetchImpl, tokens: ctx.tokens }, nf, input.target);
    if (!site) return failed(await noMatch("netlify", { token: nf }, input.target, ctx.fetchImpl));
    payload = { target: site.custom_domain ?? site.name, resourceId: site.id };
    kind = "netlify_redeploy";
  } else if (input.action === "vercel_redeploy") {
    const cred = await credentialOf(ctx, "vercel");
    if (!cred) return notConnected("vercel");
    const project = await findVercelProject(cred, input.target, ctx.fetchImpl);
    if (!project) return failed(await noMatch("vercel", cred, input.target, ctx.fetchImpl));
    const prod = await latestVercelDeployments(cred, project.id, { limit: 1, target: "production" }, ctx.fetchImpl);
    if (!prod[0]) return failed(`${project.name} has no production deployment to redeploy yet.`);
    payload = { target: project.name, resourceId: project.id };
    kind = "vercel_redeploy";
  } else if (input.action === "render_redeploy") {
    const rd = await token(ctx, "render");
    if (!rd) return notConnected("render");
    const service = await findRenderService(rd, input.target, ctx.fetchImpl);
    if (!service) return failed(await noMatch("render", { token: rd }, input.target, ctx.fetchImpl));
    payload = { target: service.name, resourceId: service.id };
    kind = "render_redeploy";
  } else {
    const wf = await token(ctx, "webflow");
    if (!wf) return notConnected("webflow");
    const site = await findWebflowSite(wf, input.target, ctx.fetchImpl);
    if (!site) return failed(await noMatch("webflow", { token: wf }, input.target, ctx.fetchImpl));
    payload = { target: site.displayName ?? site.shortName ?? site.id, resourceId: site.id };
    kind = "webflow_publish";
  }
  const row = await prisma.askProposal.create({
    data: {
      workspaceId: ctx.workspaceId,
      conversationId: ctx.conversationId,
      kind,
      title: actionTitle(kind, payload.target),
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

function actionTitle(kind: ActionKind, target: string): string {
  switch (kind) {
    case "cloudflare_purge":
      return `Purge Cloudflare cache for ${target}`;
    case "netlify_redeploy":
      return `Redeploy ${target} on Netlify`;
    case "vercel_redeploy":
      return `Redeploy ${target} on Vercel`;
    case "render_redeploy":
      return `Redeploy ${target} on Render`;
    case "webflow_publish":
      return `Publish ${target} on Webflow`;
  }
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

/**
 * Squash-merge a pull request, pinned to the head commit the gate checked:
 * if anything was pushed since, GitHub refuses instead of merging unchecked
 * code. Returns the merge commit.
 */
export async function mergePullRequest(
  gh: string,
  repo: string,
  number: number,
  opts: { headSha?: string | null; fetchImpl?: FetchLike } = {},
): Promise<string | null> {
  const res = await providerFetch<{ sha?: string } | undefined>("github", gh, `/repos/${repo}/pulls/${number}/merge`, {
    method: "PUT",
    body: { merge_method: "squash", ...(opts.headSha ? { sha: opts.headSha } : {}) },
    fetchImpl: opts.fetchImpl,
  });
  return res?.sha ?? null;
}

/**
 * Open the merge request for an approved GitLab proposal: one commit with
 * every file on a new branch from the base (the commits API creates the
 * branch), then the merge request. Edits are re-applied to the files as they
 * are now, and each update carries the file's last commit id, so a file that
 * changed since the proposal fails safely instead of overwriting work.
 */
export async function openMergeRequest(
  gl: string,
  proposalId: string,
  title: string,
  summary: string,
  payload: PullRequestPayload,
  fetchImpl?: FetchLike,
): Promise<{ url: string; number: number }> {
  const { baseBranch } = payload;
  const project = encodeURIComponent(String(payload.projectId ?? payload.repo));
  const branch = `mykavo/kavo-fix-${proposalId.slice(-8)}`;
  const actions: { action: "create" | "update"; file_path: string; content: string; last_commit_id?: string }[] = [];
  for (const c of payload.changes) {
    if (c.newContent !== undefined) {
      actions.push({ action: "create", file_path: c.path, content: c.newContent });
      continue;
    }
    const file = await readGitlabFile(gl, payload.projectId ?? payload.repo, c.path, baseBranch, fetchImpl);
    const text = file ? decodeGitlabFile(file) : null;
    if (!file || text === null) throw new ApplyError(`${c.path} could not be read.`);
    const result = applyEdits(text, c.edits ?? []);
    if (!result.ok) throw new ApplyError(`${c.path} changed since Kavo proposed this. ${result.error} Ask Kavo to propose it again.`);
    actions.push({ action: "update", file_path: c.path, content: result.text, last_commit_id: file.last_commit_id });
  }
  const reasons = payload.changes.map((c) => `- ${c.path}: ${c.reason}`).join("\n");
  await providerFetch("gitlab", gl, `/projects/${project}/repository/commits`, {
    method: "POST",
    body: { branch, start_branch: baseBranch, commit_message: `Kavo: ${title.slice(0, 70)}\n\n${reasons}`.slice(0, 4_000), actions },
    fetchImpl,
  });
  const mr = await providerFetch<{ web_url: string; iid: number }>("gitlab", gl, `/projects/${project}/merge_requests`, {
    method: "POST",
    body: {
      source_branch: branch,
      target_branch: baseBranch,
      title,
      description: `${summary}\n\n---\nProposed by Kavo, MyKavo's AI website engineer, and approved in Ask Kavo. Review the deploy preview before merging.`,
      remove_source_branch: true,
    },
    fetchImpl,
  });
  return { url: mr.web_url, number: mr.iid };
}

/**
 * Merge an open GitLab merge request (squashed, source branch removed),
 * pinned to the head commit the gate checked. Returns the commit it made.
 */
export async function mergeMergeRequest(
  gl: string,
  payload: PullRequestPayload,
  iid: number,
  opts: { headSha?: string | null; fetchImpl?: FetchLike } = {},
): Promise<string | null> {
  const project = encodeURIComponent(String(payload.projectId ?? payload.repo));
  const mr = await providerFetch<{ merge_commit_sha?: string | null; squash_commit_sha?: string | null } | undefined>(
    "gitlab",
    gl,
    `/projects/${project}/merge_requests/${iid}/merge`,
    {
      method: "PUT",
      body: { squash: true, should_remove_source_branch: true, ...(opts.headSha ? { sha: opts.headSha } : {}) },
      fetchImpl: opts.fetchImpl,
    },
  );
  return mr?.merge_commit_sha ?? mr?.squash_commit_sha ?? null;
}

/** Run an approved hosting action with the service's credential. */
export async function runHostingAction(
  kind: ActionKind,
  credential: string | Credential,
  payload: ActionPayload,
  fetchImpl?: FetchLike,
): Promise<void> {
  const cred = asCredential(credential);
  const id = encodeURIComponent(payload.resourceId);
  switch (kind) {
    case "cloudflare_purge":
      await providerFetch("cloudflare", cred.token, `/zones/${id}/purge_cache`, { method: "POST", body: { purge_everything: true }, fetchImpl });
      return;
    case "netlify_redeploy":
      await providerFetch("netlify", cred.token, `/sites/${id}/builds`, { method: "POST", body: {}, fetchImpl });
      return;
    case "vercel_redeploy": {
      // The latest production deployment at the moment of approval, rebuilt with its settings.
      const [latest] = await latestVercelDeployments(cred, payload.resourceId, { limit: 1, target: "production" }, fetchImpl);
      if (!latest) throw new ApplyError("There is no production deployment to redeploy.");
      const project = await providerFetch<{ name: string }>("vercel", cred.token, vercelPath(`/v9/projects/${id}`, cred.team), { fetchImpl });
      await providerFetch("vercel", cred.token, vercelPath("/v13/deployments", cred.team), {
        method: "POST",
        body: { name: project.name, deploymentId: latest.uid, target: "production" },
        fetchImpl,
      });
      return;
    }
    case "render_redeploy":
      await providerFetch("render", cred.token, `/services/${id}/deploys`, { method: "POST", body: { clearCache: "do_not_clear" }, fetchImpl });
      return;
    case "webflow_publish": {
      const domains = await webflowDomains(cred.token, payload.resourceId, fetchImpl);
      await providerFetch("webflow", cred.token, `/sites/${id}/publish`, {
        method: "POST",
        body: { customDomains: domains.map((d) => d.id), publishToWebflowSubdomain: true },
        fetchImpl,
      });
      return;
    }
  }
}

// ---------- Shipping safely: the merge gate, the production deploy, rollback ----------

type LiveCtx = Pick<Ctx, "workspaceId" | "fetchImpl" | "tokens">;

export interface PreviewStatus {
  provider: "netlify" | "vercel";
  /** "none": no preview for this pull request yet; "unknown": it could not be read. */
  phase: DeployPhase | "none" | "unknown";
  url: string | null;
  error: string | null;
}

export interface PullRequestLive {
  state: "open" | "merged" | "closed";
  mergeable: "yes" | "no" | "checking";
  blockedBy: "conflicts" | "draft" | "protection" | "behind" | null;
  /** The host's own verdict that everything passed (GitHub "clean"); used when some checks can't be read. */
  hostSaysClean: boolean;
  headSha: string | null;
  headRef: string | null;
  baseRef: string | null;
  checks: ChecksSummary;
  /** null when Kavo can't see where the repository deploys. */
  preview: PreviewStatus | null;
  /** The site builds deploy previews, so merging waits for one. */
  previewsExpected: boolean;
  mergedSha: string | null;
  mergedAt: string | null;
  gate: { ok: boolean; reason: string | null };
}

export interface ProductionLive {
  provider: "netlify" | "vercel" | null;
  siteName: string | null;
  siteUrl: string | null;
  /** "waiting": no deploy for the merge commit yet; "untracked": Kavo can't see where it deploys. */
  phase: DeployPhase | "waiting" | "untracked";
  deployUrl: string | null;
  error: string | null;
}

export interface RollbackLive {
  available: boolean;
  reason: string | null;
  provider: "netlify" | "vercel" | null;
  siteName: string | null;
  to: { id: string; commit: string | null; at: string | null } | null;
}

export interface LiveStatus {
  checkedAt: string;
  pr?: PullRequestLive;
  production?: ProductionLive;
  rollback?: RollbackLive;
  /** Why part of this could not be read. */
  note?: string;
}

interface GhPull {
  state?: string;
  merged?: boolean;
  draft?: boolean;
  mergeable?: boolean | null;
  mergeable_state?: string;
  head?: { sha?: string; ref?: string };
  base?: { ref?: string };
  merge_commit_sha?: string | null;
  merged_at?: string | null;
}

interface GlMergeRequest {
  state?: string;
  draft?: boolean;
  work_in_progress?: boolean;
  has_conflicts?: boolean;
  detailed_merge_status?: string;
  sha?: string;
  source_branch?: string;
  target_branch?: string;
  head_pipeline?: GlPipeline | null;
  merge_commit_sha?: string | null;
  squash_commit_sha?: string | null;
  merged_at?: string | null;
}

type Mergeability = Pick<PullRequestLive, "mergeable" | "blockedBy" | "hostSaysClean">;

export function githubMergeability(pr: GhPull): Mergeability {
  const ms = pr.mergeable_state ?? "unknown";
  if (pr.draft || ms === "draft") return { mergeable: "no", blockedBy: "draft", hostSaysClean: false };
  if (ms === "dirty" || pr.mergeable === false) return { mergeable: "no", blockedBy: "conflicts", hostSaysClean: false };
  if (pr.mergeable === null || pr.mergeable === undefined || ms === "unknown") return { mergeable: "checking", blockedBy: null, hostSaysClean: false };
  if (ms === "blocked") return { mergeable: "no", blockedBy: "protection", hostSaysClean: false };
  if (ms === "behind") return { mergeable: "no", blockedBy: "behind", hostSaysClean: false };
  return { mergeable: "yes", blockedBy: null, hostSaysClean: ms === "clean" };
}

const GL_CHECKING = new Set(["checking", "unchecked", "preparing", "approvals_syncing"]);
const GL_CI = new Set(["mergeable", "ci_must_pass", "ci_still_running"]);

export function gitlabMergeability(mr: GlMergeRequest): Mergeability {
  const st = mr.detailed_merge_status ?? "unchecked";
  if (mr.draft || mr.work_in_progress || st === "draft_status") return { mergeable: "no", blockedBy: "draft", hostSaysClean: false };
  if (mr.has_conflicts || st === "conflict" || st === "broken_status") return { mergeable: "no", blockedBy: "conflicts", hostSaysClean: false };
  if (st === "need_rebase") return { mergeable: "no", blockedBy: "behind", hostSaysClean: false };
  if (GL_CHECKING.has(st)) return { mergeable: "checking", blockedBy: null, hostSaysClean: false };
  // Pipeline states are judged from the pipeline itself; anything else is a rule on GitLab.
  if (GL_CI.has(st)) return { mergeable: "yes", blockedBy: null, hostSaysClean: st === "mergeable" };
  return { mergeable: "no", blockedBy: "protection", hostSaysClean: false };
}

function count(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/**
 * The core safety rule. A merge is allowed only when the pull request is
 * open and mergeable, every check on its head commit has finished and none
 * failed, and, when the site builds deploy previews, the preview of that
 * commit is ready. Otherwise the precise reason. Pure, so every rule is tested.
 */
export function mergeGate(pr: Omit<PullRequestLive, "gate">, host: "github" | "gitlab"): { ok: boolean; reason: string | null } {
  const no = (reason: string) => ({ ok: false, reason });
  const noun = host === "gitlab" ? "merge request" : "pull request";
  const hostLabel = label(host);
  const base = pr.baseRef ?? "the base branch";
  if (pr.state === "merged") return no(`This ${noun} is already merged.`);
  if (pr.state === "closed") return no(`This ${noun} was closed on ${hostLabel}.`);
  if (!pr.headSha) return no(`${hostLabel} did not say which commit this ${noun} is on. Try again in a moment.`);
  if (pr.blockedBy === "conflicts") return no(`This ${noun} conflicts with ${base}. Ask Kavo to propose the fix again.`);
  if (pr.blockedBy === "draft") return no(`This ${noun} is still a draft.`);
  const c = pr.checks;
  if (c.failed > 0) return no(`${count(c.failed, "check")} failed: ${c.failing.join(", ")}.`);
  if (c.pending > 0) return no(`${count(c.pending, "check")} still running${c.running.length ? ` (${c.running.join(", ")})` : ""}.`);
  if (pr.previewsExpected) {
    const p = pr.preview;
    if (!p || p.phase === "none") return no("Waiting for the deploy preview to start.");
    if (p.phase === "unknown") return no(`Kavo can't read the deploy preview on ${label(p.provider)} right now. Try again in a moment.`);
    if (p.phase === "building") return no("The deploy preview is still building.");
    if (p.phase === "failed") return no(`Deploy preview failed${p.error ? `: ${p.error}` : ""}.`);
    if (p.phase === "skipped") return no(`${label(p.provider)} skipped the deploy preview, so the change can't be seen before it goes live.`);
  }
  if (!c.readable && !pr.hostSaysClean) {
    return no(
      host === "github"
        ? "GitHub does not report every check on this pull request as passed yet."
        : "GitLab does not report this merge request as ready to merge yet.",
    );
  }
  if (pr.mergeable === "checking") return no(`${hostLabel} is still working out whether this can merge. Try again in a moment.`);
  if (pr.blockedBy === "behind") return no(`${base} moved on since this ${noun} was opened. Update the branch on ${hostLabel} first.`);
  if (pr.blockedBy === "protection") {
    return no(`A rule on ${base} still blocks the merge, usually a required approving review on ${hostLabel}.`);
  }
  if (pr.mergeable !== "yes") return no(`${hostLabel} says this can't be merged right now.`);
  return { ok: true, reason: null };
}

async function netlifyToken(ctx: LiveCtx): Promise<string> {
  const t = await token(ctx, "netlify");
  if (!t) throw new ApplyError("Netlify is no longer connected.");
  return t;
}

async function vercelCredential(ctx: LiveCtx): Promise<Credential> {
  const c = await credentialOf(ctx, "vercel");
  if (!c) throw new ApplyError("Vercel is no longer connected.");
  return c;
}

function vercelSha(meta: Record<string, string | undefined> | undefined): string | null {
  return meta?.githubCommitSha ?? meta?.gitlabCommitSha ?? meta?.bitbucketCommitSha ?? null;
}

function vercelRef(meta: Record<string, string | undefined> | undefined): string | null {
  return meta?.githubCommitRef ?? meta?.gitlabCommitRef ?? meta?.bitbucketCommitRef ?? null;
}

function newestFirst<T>(list: T[], at: (x: T) => string | number | null | undefined): T[] {
  const time = (x: T) => {
    const v = at(x);
    return typeof v === "number" ? v : v ? Date.parse(v) || 0 : 0;
  };
  return [...list].sort((a, b) => time(b) - time(a));
}

/** Where this repository deploys: the target found when proposed, or (older proposals) found now. */
export async function deployTargetFor(ctx: LiveCtx, payload: PullRequestPayload): Promise<DeployTarget | null> {
  if (payload.readiness) return payload.readiness.target;
  const found = await findDeployTargets(ctx, payload.repo, payload.host ?? "github");
  return found.targets.find((t) => t.productionBranch === payload.baseBranch) ?? found.targets[0] ?? null;
}

/** The deploy preview of a pull request's head commit. */
export async function findPreview(
  ctx: LiveCtx,
  target: DeployTarget,
  pr: { number: number; headRef: string | null; headSha: string | null },
): Promise<PreviewStatus> {
  if (target.provider === "netlify") {
    const nf = await netlifyToken(ctx);
    const deploys = await providerFetch<NfDeploy[]>("netlify", nf, `/sites/${encodeURIComponent(target.id)}/deploys?deploy-previews=true&per_page=30`, {
      fetchImpl: ctx.fetchImpl,
    });
    const mine = newestFirst(
      (Array.isArray(deploys) ? deploys : []).filter(
        (d) => d.context === "deploy-preview" && (d.review_id === pr.number || (pr.headRef !== null && d.branch === pr.headRef)),
      ),
      (d) => d.created_at,
    );
    const exact = mine.find((d) => sameSha(d.commit_ref, pr.headSha));
    // A preview of an older commit means the latest one is still on its way.
    if (!exact) return { provider: "netlify", phase: mine.length > 0 ? "building" : "none", url: null, error: null };
    return {
      provider: "netlify",
      phase: netlifyPhase(exact.state),
      url: exact.deploy_ssl_url ?? exact.links?.permalink ?? null,
      error: clip(exact.error_message ?? "", 200) || null,
    };
  }
  const cred = await vercelCredential(ctx);
  const deployments = await latestVercelDeployments(cred, target.id, { limit: 30 }, ctx.fetchImpl);
  const mine = deployments.filter((d) => d.target !== "production" && pr.headRef !== null && vercelRef(d.meta) === pr.headRef);
  const exact = mine.find((d) => sameSha(vercelSha(d.meta), pr.headSha));
  if (!exact) return { provider: "vercel", phase: mine.length > 0 ? "building" : "none", url: null, error: null };
  return {
    provider: "vercel",
    phase: vercelPhase(exact.state ?? exact.readyState),
    url: exact.url ? `https://${exact.url}` : null,
    error: clip(exact.errorMessage ?? "", 200) || null,
  };
}

/** A pull or merge request as it is now, with its checks, preview and the merge gate. Throws ProviderError or ApplyError. */
export async function pullRequestLive(
  ctx: LiveCtx,
  payload: PullRequestPayload,
  number: number,
  target: DeployTarget | null,
): Promise<PullRequestLive> {
  const host = payload.host ?? "github";
  const cred = await credentialOf(ctx, host);
  if (!cred) throw new ApplyError(`${label(host)} is no longer connected.`);
  let base: Omit<PullRequestLive, "gate" | "preview" | "previewsExpected">;
  if (host === "github") {
    const pr = await providerFetch<GhPull>("github", cred.token, `/repos/${payload.repo}/pulls/${number}`, { fetchImpl: ctx.fetchImpl });
    const headSha = pr.head?.sha ?? null;
    base = {
      state: pr.merged ? "merged" : pr.state === "closed" ? "closed" : "open",
      ...githubMergeability(pr),
      headSha,
      headRef: pr.head?.ref ?? null,
      baseRef: pr.base?.ref ?? payload.baseBranch,
      checks: headSha ? await githubChecks(cred.token, payload.repo, headSha, ctx.fetchImpl) : emptyChecks(false),
      mergedSha: pr.merged ? (pr.merge_commit_sha ?? null) : null,
      mergedAt: pr.merged_at ?? null,
    };
  } else {
    const project = payload.projectId ?? payload.repo;
    const mr = await providerFetch<GlMergeRequest>(
      "gitlab",
      cred.token,
      `/projects/${encodeURIComponent(String(project))}/merge_requests/${number}`,
      { fetchImpl: ctx.fetchImpl },
    );
    const state = mr.state === "merged" ? "merged" : mr.state === "opened" ? "open" : "closed";
    base = {
      state,
      ...gitlabMergeability(mr),
      headSha: mr.sha ?? null,
      headRef: mr.source_branch ?? null,
      baseRef: mr.target_branch ?? payload.baseBranch,
      checks: await gitlabPipelineChecks(cred.token, project, mr.head_pipeline, ctx.fetchImpl),
      mergedSha: state === "merged" ? (mr.merge_commit_sha ?? mr.squash_commit_sha ?? null) : null,
      mergedAt: mr.merged_at ?? null,
    };
  }
  const previewsExpected = target !== null && target.previews === "on" && !target.buildsStopped;
  let preview: PreviewStatus | null = null;
  if (target && base.state === "open") {
    preview = await findPreview(ctx, target, { number, headRef: base.headRef, headSha: base.headSha }).catch(
      (): PreviewStatus => ({ provider: target.provider, phase: "unknown", url: null, error: null }),
    );
  }
  const live = { ...base, preview, previewsExpected };
  return { ...live, gate: mergeGate(live, host) };
}

/** The production deploy live right now: what a rollback would return to. */
export async function currentProduction(ctx: LiveCtx, target: DeployTarget): Promise<{ id: string; commit: string | null } | null> {
  if (target.provider === "netlify") {
    const nf = await netlifyToken(ctx);
    const site = await providerFetch<NfSite>("netlify", nf, `/sites/${encodeURIComponent(target.id)}`, { fetchImpl: ctx.fetchImpl });
    const pd = site.published_deploy;
    return pd?.id ? { id: pd.id, commit: pd.commit_ref ?? null } : null;
  }
  const cred = await vercelCredential(ctx);
  const list = await latestVercelDeployments(cred, target.id, { limit: 10, target: "production" }, ctx.fetchImpl);
  const ready = list.find((d) => vercelPhase(d.state ?? d.readyState) === "ready");
  return ready ? { id: ready.uid, commit: vercelSha(ready.meta) } : null;
}

export type SafeMergeResult =
  | { ok: true; merge: MergeRecord; live: PullRequestLive }
  | { ok: false; reason: string; live: PullRequestLive };

/**
 * Merge a pull or merge request only when the gate is green, pinned to the
 * head commit it checked, and note what was live before (the rollback
 * target). Throws ProviderError or ApplyError when a service fails.
 */
export async function safeMerge(ctx: LiveCtx, payload: PullRequestPayload, number: number, now: Date = new Date()): Promise<SafeMergeResult> {
  const target = await deployTargetFor(ctx, payload);
  const live = await pullRequestLive(ctx, payload, number, target);
  if (!live.gate.ok) return { ok: false, reason: live.gate.reason ?? "This is not ready to merge.", live };
  const previous = target ? await currentProduction(ctx, target).catch(() => null) : null;
  const host = payload.host ?? "github";
  const cred = await credentialOf(ctx, host);
  if (!cred) throw new ApplyError(`${label(host)} is no longer connected.`);
  const sha =
    host === "gitlab"
      ? await mergeMergeRequest(cred.token, payload, number, { headSha: live.headSha, fetchImpl: ctx.fetchImpl })
      : await mergePullRequest(cred.token, payload.repo, number, { headSha: live.headSha, fetchImpl: ctx.fetchImpl });
  return { ok: true, merge: { sha, at: now.toISOString(), headSha: live.headSha, previous }, live };
}

/** One production deploy, as the rollback choice needs it. */
export interface DeployRecord {
  id: string;
  phase: DeployPhase;
  commit: string | null;
  createdAt: string | null;
  production: boolean;
}

async function productionHistory(ctx: LiveCtx, target: DeployTarget): Promise<DeployRecord[]> {
  if (target.provider === "netlify") {
    const nf = await netlifyToken(ctx);
    const deploys = await providerFetch<NfDeploy[]>("netlify", nf, `/sites/${encodeURIComponent(target.id)}/deploys?production=true&per_page=30`, {
      fetchImpl: ctx.fetchImpl,
    });
    return (Array.isArray(deploys) ? deploys : []).map((d) => ({
      id: d.id,
      phase: netlifyPhase(d.state),
      commit: d.commit_ref ?? null,
      createdAt: d.created_at ?? null,
      production: d.context === undefined || d.context === "production",
    }));
  }
  const cred = await vercelCredential(ctx);
  const list = await latestVercelDeployments(cred, target.id, { limit: 30, target: "production" }, ctx.fetchImpl);
  return list.map((d) => {
    const created = d.created ?? d.createdAt;
    return {
      id: d.uid,
      phase: vercelPhase(d.state ?? d.readyState),
      commit: vercelSha(d.meta),
      createdAt: created ? new Date(created).toISOString() : null,
      production: (d.target ?? "production") === "production",
    };
  });
}

/**
 * The production deploy to roll back to: the one that was live just before
 * the merge when it was recorded, otherwise the newest ready production
 * deploy made before the merge. Never a deploy of the merged commit. Pure.
 */
export function pickRollbackDeploy(
  deploys: DeployRecord[],
  opts: { mergeSha: string | null; mergedAt: string; previous?: { id: string; commit: string | null } | null },
): DeployRecord | null {
  const notMerged = (commit: string | null) => !sameSha(commit, opts.mergeSha);
  const ok = deploys.filter((d) => d.production && d.phase === "ready" && notMerged(d.commit));
  const prev = opts.previous;
  if (prev && notMerged(prev.commit)) {
    const listed = deploys.find((d) => d.id === prev.id);
    if (listed) {
      if (ok.includes(listed)) return listed;
    } else {
      // Older than the page Kavo read, but it was live at the merge, so it built.
      return { id: prev.id, phase: "ready", commit: prev.commit, createdAt: null, production: true };
    }
  }
  const cutoff = Date.parse(opts.mergedAt);
  const before = ok.filter((d) => {
    const t = d.createdAt ? Date.parse(d.createdAt) : NaN;
    return Number.isNaN(cutoff) || Number.isNaN(t) ? false : t <= cutoff;
  });
  return newestFirst(before, (d) => d.createdAt)[0] ?? null;
}

/** The production deploy of the merge commit, as it is now. */
export async function productionLive(ctx: LiveCtx, target: DeployTarget | null, mergeSha: string | null): Promise<ProductionLive> {
  const untracked: ProductionLive = {
    provider: target?.provider ?? null,
    siteName: target?.name ?? null,
    siteUrl: target?.url ?? null,
    phase: "untracked",
    deployUrl: null,
    error: null,
  };
  if (!target || !mergeSha) return untracked;
  if (target.provider === "netlify") {
    const nf = await netlifyToken(ctx);
    const deploys = await providerFetch<NfDeploy[]>("netlify", nf, `/sites/${encodeURIComponent(target.id)}/deploys?production=true&per_page=20`, {
      fetchImpl: ctx.fetchImpl,
    });
    const mine = newestFirst(
      (Array.isArray(deploys) ? deploys : []).filter((d) => (d.context === undefined || d.context === "production") && sameSha(d.commit_ref, mergeSha)),
      (d) => d.created_at,
    )[0];
    if (!mine) return { ...untracked, phase: "waiting" };
    const phase = netlifyPhase(mine.state);
    if (phase === "ready" && target.autoPublish === "off" && !mine.published_at) {
      // Built, but a locked site only goes live when someone publishes it.
      return {
        ...untracked,
        phase: "waiting",
        deployUrl: mine.deploy_ssl_url ?? mine.links?.permalink ?? null,
        error: `Built, but auto publishing is off for ${target.name} on Netlify. Publish this deploy there to put it live.`,
      };
    }
    return {
      ...untracked,
      phase,
      deployUrl: mine.deploy_ssl_url ?? mine.links?.permalink ?? null,
      error: clip(mine.error_message ?? "", 300) || null,
    };
  }
  const cred = await vercelCredential(ctx);
  const list = await latestVercelDeployments(cred, target.id, { limit: 20, target: "production" }, ctx.fetchImpl);
  const mine = list.find((d) => sameSha(vercelSha(d.meta), mergeSha));
  if (!mine) return { ...untracked, phase: "waiting" };
  return {
    ...untracked,
    phase: vercelPhase(mine.state ?? mine.readyState),
    deployUrl: mine.inspectorUrl ?? (mine.url ? `https://${mine.url}` : null),
    error: clip(mine.errorMessage ?? "", 300) || null,
  };
}

/** The deploy a rollback would restore, or why there is none. */
export async function rollbackLive(ctx: LiveCtx, target: DeployTarget | null, merge: MergeRecord | undefined): Promise<RollbackLive> {
  const none = (reason: string): RollbackLive => ({
    available: false,
    reason,
    provider: target?.provider ?? null,
    siteName: target?.name ?? null,
    to: null,
  });
  if (!target) return none("Kavo can't see where this deploys, so it can't roll it back. Use your host's dashboard.");
  if (!merge) return none("Kavo has no record of this merge.");
  const pick = pickRollbackDeploy(await productionHistory(ctx, target), { mergeSha: merge.sha, mergedAt: merge.at, previous: merge.previous });
  if (!pick) return none(`Kavo can't find an earlier ready production deploy on ${label(target.provider)} to go back to.`);
  return { available: true, reason: null, provider: target.provider, siteName: target.name, to: { id: pick.id, commit: pick.commit, at: pick.createdAt } };
}

/**
 * Put the chosen production deploy live again: Netlify restores it, Vercel
 * rolls its production domains back to it. The code stays merged.
 */
export async function runRollback(ctx: LiveCtx, target: DeployTarget, deployId: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{3,100}$/.test(deployId)) throw new ApplyError("That is not a deploy Kavo can restore.");
  if (target.provider === "netlify") {
    const nf = await netlifyToken(ctx);
    await providerFetch("netlify", nf, `/sites/${encodeURIComponent(target.id)}/deploys/${encodeURIComponent(deployId)}/restore`, {
      method: "POST",
      fetchImpl: ctx.fetchImpl,
    });
    return;
  }
  const cred = await vercelCredential(ctx);
  await providerFetch("vercel", cred.token, vercelPath(`/v1/projects/${encodeURIComponent(target.id)}/rollback/${encodeURIComponent(deployId)}`, cred.team), {
    method: "POST",
    fetchImpl: ctx.fetchImpl,
  });
}

/**
 * Everything the card needs to show live, read now with the workspace's
 * connections: for an open pull request its checks, preview and the merge
 * gate; after a merge the production deploy and the rollback option.
 * Never throws: a part that can't be read becomes a note.
 */
export async function liveStatus(
  ctx: LiveCtx,
  row: { kind: string; status: string; resultNumber: number | null; payload: unknown },
): Promise<LiveStatus | null> {
  if (!isCodeKind(row.kind)) return null;
  const payload = parsePrPayload(row.payload);
  if (!payload) return null;
  const out: LiveStatus = { checkedAt: new Date().toISOString() };
  const explain = (err: unknown) =>
    err instanceof ApplyError ? err.message : err instanceof ProviderError ? `${label(err.provider)}: ${err.message}` : "Kavo could not read this right now.";
  try {
    const target = await deployTargetFor(ctx, payload);
    if (row.status === "applied" && row.resultNumber) {
      out.pr = await pullRequestLive(ctx, payload, row.resultNumber, target);
    } else if ((AFTER_MERGE as readonly string[]).includes(row.status)) {
      let sha = payload.merge?.sha ?? null;
      if (!sha && row.resultNumber) {
        // A merge that returned no commit id: the pull request knows it.
        sha = (await pullRequestLive(ctx, payload, row.resultNumber, null).catch(() => null))?.mergedSha ?? null;
      }
      const [production, rollback] = await Promise.all([
        productionLive(ctx, target, sha).catch((err: unknown) => {
          out.note = explain(err);
          return undefined;
        }),
        rollbackLive(ctx, target, payload.merge).catch(
          (err: unknown): RollbackLive => ({ available: false, reason: explain(err), provider: target?.provider ?? null, siteName: target?.name ?? null, to: null }),
        ),
      ]);
      if (production) out.production = production;
      out.rollback = rollback;
    }
  } catch (err) {
    out.note = explain(err);
  }
  return out;
}

/** Store the payload back after recording a merge or rollback. */
export function payloadJson(payload: PullRequestPayload): Prisma.InputJsonValue {
  return payload as unknown as Prisma.InputJsonValue;
}
