/**
 * Ask Kavo payloads, made safe to render.
 *
 * Everything the chat draws comes from somewhere the app does not control:
 * the server (which may be older or newer than this build), or a
 * conversation saved on the phone by an earlier version. A field that is
 * missing or has the wrong type must never reach a `.map`, `.slice` or
 * `.includes` in a component, where it would take the whole app down. So
 * every payload passes through here first and comes out in exactly the
 * shape lib/ask/types.ts promises, with quiet defaults for anything absent.
 *
 * Pure (no React, no react-native), so it is unit-tested.
 */

import type {
  AskCredits,
  AskMeta,
  AskQuota,
  ChecksSummary,
  ConnectionsResponse,
  DeployTarget,
  LiveStatus,
  LocalMessage,
  ModelInfo,
  ModelOption,
  PreviewStatus,
  ProductionLive,
  ProposalStatus,
  ProposalView,
  PullRequestLive,
  ReadinessSummary,
  RollbackLive,
} from "./types";

/** Before the plan is known: Haiku, the others shown locked (the web's fallback). */
export const FALLBACK_MODELS: ModelInfo = {
  all: [
    { id: "claude-haiku-5-5", name: "Haiku 5.5", blurb: "Quickest answers", minPlan: "free" },
    { id: "claude-sonnet-5-5", name: "Sonnet 5.5", blurb: "Fast and sharp", minPlan: "pro" },
    { id: "claude-opus-5-5", name: "Opus 5.5", blurb: "Deepest analysis", minPlan: "pro" },
  ],
  allowed: ["claude-haiku-5-5"],
  default: "claude-haiku-5-5",
};

/* --------------------------------- basics --------------------------------- */

type Obj = Record<string, unknown>;

function obj(v: unknown): Obj | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null;
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function strOrNull(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

function oneOfOrNull<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : null;
}

const HOSTS = ["netlify", "vercel"] as const;

/* ---------------------------------- meta ---------------------------------- */

function normalizeModels(raw: unknown): ModelInfo {
  const m = obj(raw);
  if (!m) return FALLBACK_MODELS;
  const all: ModelOption[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(m.all) ? m.all : []) {
    const o = obj(item);
    const id = o ? str(o.id) : "";
    if (!o || !id || seen.has(id)) continue;
    seen.add(id);
    const minPlan = strOrNull(o.minPlan);
    all.push({ id, name: str(o.name, id) || id, blurb: str(o.blurb), ...(minPlan ? { minPlan } : {}) });
  }
  if (all.length === 0) return FALLBACK_MODELS;
  const allowed = strings(m.allowed).filter((id) => seen.has(id));
  const wanted = str(m.default);
  const fallbackDefault = allowed[0] ?? all[0].id;
  const def = wanted && seen.has(wanted) ? wanted : fallbackDefault;
  return { all, allowed: allowed.length > 0 ? allowed : [def], default: def };
}

function normalizeQuota(raw: unknown): AskQuota {
  const q = obj(raw);
  return { kind: q?.kind === "daily" ? "daily" : "lifetime", questions: num(q?.questions) };
}

function normalizeCredits(raw: unknown): AskCredits | null {
  const c = obj(raw);
  if (!c || typeof c.left !== "number" || !Number.isFinite(c.left)) return null;
  return { kind: c.kind === "monthly" ? "monthly" : "lifetime", total: num(c.total), left: Math.max(0, c.left) };
}

/** GET /api/ask/conversations. Null when it is not a usable answer at all (no storage key). */
export function normalizeMeta(raw: unknown): AskMeta | null {
  const m = obj(raw);
  const storageKey = m ? str(m.storageKey) : "";
  if (!m || !storageKey) return null;
  return {
    storageKey,
    plan: str(m.plan, "free"),
    quota: normalizeQuota(m.quota),
    questionsLeft: num(m.questionsLeft),
    credits: normalizeCredits(m.credits),
    models: normalizeModels(m.models),
  };
}

/* -------------------------------- proposals ------------------------------- */

const STATUSES: readonly ProposalStatus[] = [
  "pending",
  "applying",
  "applied",
  "merging",
  "merged",
  "live",
  "deploy_failed",
  "rolling_back",
  "rolled_back",
  "dismissed",
  "failed",
];

/** Shown when a newer server reports a step this build does not know. */
export const UNKNOWN_STATUS_NOTE = "Open this on mykavo.app to see where it stands.";

function normalizeTarget(raw: unknown): DeployTarget | null {
  const t = obj(raw);
  const provider = t ? oneOfOrNull(t.provider, HOSTS) : null;
  if (!t || !provider) return null;
  const autoPublish = oneOfOrNull(t.autoPublish, ["on", "off", "unknown"] as const);
  return {
    provider,
    id: str(t.id),
    name: str(t.name, "your site"),
    url: strOrNull(t.url),
    productionBranch: strOrNull(t.productionBranch),
    previews: oneOf(t.previews, ["on", "off", "unknown"] as const, "unknown"),
    ...(autoPublish ? { autoPublish } : {}),
    ...(t.buildsStopped === true ? { buildsStopped: true } : {}),
  };
}

function normalizeReadiness(raw: unknown): ReadinessSummary | undefined {
  const r = obj(raw);
  if (!r) return undefined;
  return {
    verdict: oneOf(r.verdict, ["ready", "caution", "blocked"] as const, "caution"),
    checkedAt: str(r.checkedAt),
    defaultBranch: strOrNull(r.defaultBranch),
    blockers: strings(r.blockers),
    cautions: strings(r.cautions),
    notes: strings(r.notes),
    ci: oneOf(r.ci, ["present", "absent", "unknown"] as const, "unknown"),
    target: normalizeTarget(r.target),
  };
}

function normalizeChecks(raw: unknown): ChecksSummary {
  const c = obj(raw);
  return {
    total: num(c?.total),
    pending: num(c?.pending),
    failed: num(c?.failed),
    failing: strings(c?.failing),
    readable: c?.readable === true,
  };
}

function normalizePreview(raw: unknown): PreviewStatus | null {
  const p = obj(raw);
  if (!p) return null;
  return {
    provider: oneOf(p.provider, HOSTS, "netlify"),
    phase: oneOf(p.phase, ["building", "ready", "failed", "skipped", "none", "unknown"] as const, "unknown"),
    url: strOrNull(p.url),
    error: strOrNull(p.error),
  };
}

function normalizePr(raw: unknown): PullRequestLive | undefined {
  const p = obj(raw);
  if (!p) return undefined;
  const gate = obj(p.gate);
  return {
    state: oneOf(p.state, ["open", "merged", "closed"] as const, "open"),
    mergeable: oneOf(p.mergeable, ["yes", "no", "checking"] as const, "checking"),
    blockedBy: oneOfOrNull(p.blockedBy, ["conflicts", "draft", "protection", "behind"] as const),
    hostSaysClean: p.hostSaysClean === true,
    headSha: strOrNull(p.headSha),
    headRef: strOrNull(p.headRef),
    baseRef: strOrNull(p.baseRef),
    checks: normalizeChecks(p.checks),
    preview: normalizePreview(p.preview),
    previewsExpected: p.previewsExpected === true,
    mergedSha: strOrNull(p.mergedSha),
    mergedAt: strOrNull(p.mergedAt),
    // The server's merge gate: anything but an explicit ok keeps merge locked.
    gate: { ok: gate?.ok === true, reason: strOrNull(gate?.reason) },
  };
}

function normalizeProduction(raw: unknown): ProductionLive | undefined {
  const p = obj(raw);
  if (!p) return undefined;
  return {
    provider: oneOfOrNull(p.provider, HOSTS),
    siteName: strOrNull(p.siteName),
    siteUrl: strOrNull(p.siteUrl),
    phase: oneOf(p.phase, ["building", "ready", "failed", "skipped", "waiting", "untracked"] as const, "waiting"),
    deployUrl: strOrNull(p.deployUrl),
    error: strOrNull(p.error),
  };
}

function normalizeRollback(raw: unknown): RollbackLive | undefined {
  const r = obj(raw);
  if (!r) return undefined;
  const to = obj(r.to);
  const toId = to ? str(to.id) : "";
  return {
    available: r.available === true,
    reason: strOrNull(r.reason),
    provider: oneOfOrNull(r.provider, HOSTS),
    siteName: strOrNull(r.siteName),
    to: to && toId ? { id: toId, commit: strOrNull(to.commit), at: strOrNull(to.at) } : null,
  };
}

function normalizeLive(raw: unknown): LiveStatus | undefined {
  const l = obj(raw);
  if (!l) return undefined;
  const pr = normalizePr(l.pr);
  const production = normalizeProduction(l.production);
  const rollback = normalizeRollback(l.rollback);
  const note = strOrNull(l.note);
  return {
    checkedAt: str(l.checkedAt),
    ...(pr ? { pr } : {}),
    ...(production ? { production } : {}),
    ...(rollback ? { rollback } : {}),
    ...(note ? { note } : {}),
  };
}

type ProposalFile = NonNullable<ProposalView["files"]>[number];

function normalizeFiles(raw: unknown): ProposalFile[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const files: ProposalFile[] = [];
  for (const item of raw) {
    const f = obj(item);
    const path = f ? str(f.path) : "";
    if (!f || !path) continue;
    const preview: ProposalFile["preview"] = [];
    for (const p of Array.isArray(f.preview) ? f.preview : []) {
      const o = obj(p);
      if (o) preview.push({ before: str(o.before), after: str(o.after) });
    }
    files.push({ path, reason: str(f.reason), isNew: f.isNew === true, preview });
  }
  return files;
}

/** One proposal from the server or from storage. Null when it has no id (it cannot be acted on). */
export function normalizeProposal(raw: unknown): ProposalView | null {
  const p = obj(raw);
  const id = p ? str(p.id) : "";
  if (!p || !id) return null;
  const known = typeof p.status === "string" && (STATUSES as readonly string[]).includes(p.status);
  const files = normalizeFiles(p.files);
  const target = strOrNull(p.target);
  const host = oneOfOrNull(p.host, ["github", "gitlab"] as const);
  const readiness = normalizeReadiness(p.readiness);
  const live = normalizeLive(p.live);
  const merge = obj(p.merge);
  const rollback = obj(p.rollback);
  const rollbackProvider = rollback ? oneOfOrNull(rollback.provider, HOSTS) : null;
  return {
    id,
    kind: str(p.kind),
    title: str(p.title) || "Proposed change",
    summary: str(p.summary),
    // An unknown step offers no buttons: nothing is approved by accident.
    status: known ? (p.status as ProposalStatus) : "failed",
    resultUrl: strOrNull(p.resultUrl),
    error: known ? strOrNull(p.error) : UNKNOWN_STATUS_NOTE,
    ...(files ? { files } : {}),
    ...(target ? { target } : {}),
    ...(host ? { host } : {}),
    ...(readiness ? { readiness } : {}),
    ...(merge ? { merge: { sha: strOrNull(merge.sha), at: str(merge.at), outside: merge.outside === true } } : {}),
    ...(rollback && rollbackProvider
      ? { rollback: { provider: rollbackProvider, commit: strOrNull(rollback.commit), at: str(rollback.at) } }
      : {}),
    ...(live ? { live } : {}),
  };
}

export function normalizeProposals(raw: unknown): ProposalView[] {
  if (!Array.isArray(raw)) return [];
  const out: ProposalView[] = [];
  for (const item of raw) {
    const p = normalizeProposal(item);
    if (p) out.push(p);
  }
  return out;
}

/* -------------------------------- messages -------------------------------- */

/** A list of stored or server messages, dropping anything malformed. */
export function normalizeMessages(raw: unknown): LocalMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: LocalMessage[] = [];
  for (const item of raw) {
    const m = obj(item);
    if (!m || typeof m.text !== "string") continue;
    if (m.role === "user") {
      out.push({ role: "user", text: m.text });
    } else if (m.role === "assistant") {
      const proposals = normalizeProposals(m.proposals);
      out.push({
        role: "assistant",
        text: m.text,
        checks: strings(m.checks),
        ...(proposals.length ? { proposals } : {}),
        ...(m.feedback === "up" || m.feedback === "down" ? { feedback: m.feedback } : {}),
        ...(m.stopped === true ? { stopped: true } : {}),
      });
    }
  }
  return out;
}

/* ------------------------------- connections ------------------------------ */

export function normalizeConnections(raw: unknown): ConnectionsResponse {
  const r = obj(raw);
  const providers: ConnectionsResponse["providers"] = [];
  const list = r?.providers;
  for (const item of Array.isArray(list) ? list : []) {
    const p = obj(item);
    const provider = p ? str(p.provider) : "";
    if (!p || !provider) continue;
    const c = obj(p.connection);
    providers.push({
      provider,
      name: str(p.name) || provider,
      connection: c ? { accountLabel: strOrNull(c.accountLabel), connectedAt: str(c.connectedAt) } : null,
    });
  }
  return { canManage: r?.canManage !== false, providers };
}
