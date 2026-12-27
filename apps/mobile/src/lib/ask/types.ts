/**
 * Ask Kavo's wire contract, mirrored from the web app
 * (apps/web/src/lib/ask/proposals.ts ProposalView and friends, and the
 * NDJSON lines written by apps/web/src/lib/ask/server.ts). If a shape changes
 * there, change it here. Optional where a shipped app can meet an older or
 * newer server.
 */

export type AnswerFeedback = "up" | "down";

export interface ModelOption {
  id: string;
  name: string;
  blurb: string;
  /** The cheapest plan that unlocks it: "free", "starter", "pro" or "agency". */
  minPlan?: string;
}

export interface ModelInfo {
  all: ModelOption[];
  allowed: string[];
  default: string;
}

export type AskQuota = { kind: "lifetime"; questions: number } | { kind: "daily"; questions: number };

/** AI credits left, on servers that count them (each answer uses what its AI work cost). */
export interface AskCredits {
  kind: "lifetime" | "monthly";
  total: number;
  left: number;
}

/** GET /api/ask/conversations */
export interface AskMeta {
  storageKey: string;
  plan: string;
  quota: AskQuota;
  questionsLeft: number;
  credits: AskCredits | null;
  models: ModelInfo;
}

/* -------------------------------- proposals ------------------------------- */

export type ProposalStatus =
  | "pending"
  | "applying"
  | "applied"
  | "merging"
  | "merged"
  | "live"
  | "deploy_failed"
  | "rolling_back"
  | "rolled_back"
  | "dismissed"
  | "failed";

export interface DeployTarget {
  provider: "netlify" | "vercel";
  id: string;
  name: string;
  url: string | null;
  productionBranch: string | null;
  previews: "on" | "off" | "unknown";
  autoPublish?: "on" | "off" | "unknown";
  buildsStopped?: boolean;
}

export interface ReadinessSummary {
  verdict: "ready" | "caution" | "blocked";
  checkedAt: string;
  defaultBranch: string | null;
  blockers: string[];
  cautions: string[];
  notes: string[];
  ci: "present" | "absent" | "unknown";
  target: DeployTarget | null;
}

export interface ChecksSummary {
  total: number;
  pending: number;
  failed: number;
  failing: string[];
  /** False when some checks could not be read. */
  readable: boolean;
}

export interface PreviewStatus {
  provider: "netlify" | "vercel";
  phase: "building" | "ready" | "failed" | "skipped" | "none" | "unknown";
  url: string | null;
  error: string | null;
}

export interface PullRequestLive {
  state: "open" | "merged" | "closed";
  mergeable: "yes" | "no" | "checking";
  blockedBy: "conflicts" | "draft" | "protection" | "behind" | null;
  hostSaysClean: boolean;
  headSha: string | null;
  headRef: string | null;
  baseRef: string | null;
  checks: ChecksSummary;
  preview: PreviewStatus | null;
  previewsExpected: boolean;
  mergedSha: string | null;
  mergedAt: string | null;
  /** The server's merge gate. Merge is offered ONLY when this is ok. */
  gate: { ok: boolean; reason: string | null };
}

export interface ProductionLive {
  provider: "netlify" | "vercel" | null;
  siteName: string | null;
  siteUrl: string | null;
  phase: "building" | "ready" | "failed" | "skipped" | "waiting" | "untracked";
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
  note?: string;
}

export interface ProposalView {
  id: string;
  kind: string;
  title: string;
  summary: string;
  status: ProposalStatus;
  resultUrl: string | null;
  error: string | null;
  files?: { path: string; reason: string; isNew: boolean; inBuild?: boolean; preview: { before: string; after: string }[] }[];
  target?: string;
  host?: "github" | "gitlab";
  readiness?: ReadinessSummary;
  merge?: { sha: string | null; at: string; outside: boolean };
  rollback?: { provider: "netlify" | "vercel"; commit: string | null; at: string };
  live?: LiveStatus;
}

/* --------------------------------- thread --------------------------------- */

export interface AskErrorView {
  code: string;
  message: string;
}

export interface AssistantView {
  role: "assistant";
  text: string;
  checks: string[];
  proposals?: ProposalView[];
  /** The step Kavo is on; undefined once the answer is settled. */
  status?: string;
  error?: AskErrorView | null;
  feedback?: AnswerFeedback;
  stopped?: boolean;
}

export interface UserView {
  role: "user";
  text: string;
}

export type ChatMessage = UserView | AssistantView;

/** A message as kept on the device: no in-progress status, no errors. */
export type LocalMessage =
  | { role: "user"; text: string }
  | {
      role: "assistant";
      text: string;
      checks: string[];
      proposals?: ProposalView[];
      feedback?: AnswerFeedback;
      stopped?: boolean;
    };

/** A saved conversation's entry in the device index (its messages are stored separately). */
export interface LocalConversationMeta {
  id: string;
  title: string;
  model: string | null;
  updatedAt: number;
  pinned?: boolean;
  /** True once the person renamed it, so later saves keep their title. */
  renamed?: boolean;
}

/** One NDJSON line of /api/ask/chat and /api/ask/continue. */
export type StreamLine =
  | { type: "conversation"; id: string; title: string }
  | { type: "status"; text: string }
  | { type: "text"; text: string }
  | { type: "proposal"; proposal: ProposalView }
  | { type: "done" }
  | { type: "rewind"; chars: number }
  | { type: "continue"; slow?: boolean }
  | { type: "error"; code: string; message: string };

/** GET /api/ask/connections (only what the app shows). */
export interface ConnectionsResponse {
  canManage: boolean;
  providers: {
    provider: string;
    name: string;
    connection: { accountLabel: string | null; connectedAt: string } | null;
  }[];
}
