import { describe, expect, it } from "vitest";

import { parseMessages } from "./local-store-core";
import {
  FALLBACK_MODELS,
  UNKNOWN_STATUS_NOTE,
  normalizeConnections,
  normalizeMessages,
  normalizeMeta,
  normalizeProposal,
} from "./normalize";
import { parseLine } from "./stream";

describe("normalizeMeta", () => {
  it("keeps a complete answer as it is", () => {
    const raw = {
      storageKey: "k1",
      plan: "pro",
      quota: { kind: "daily", questions: 50 },
      questionsLeft: 12,
      credits: { kind: "monthly", total: 800, left: 412.5 },
      models: {
        all: [
          { id: "a", name: "A", blurb: "Quick", minPlan: "free" },
          { id: "b", name: "B", blurb: "Deep", minPlan: "pro" },
        ],
        allowed: ["a", "b"],
        default: "b",
      },
    };
    expect(normalizeMeta(raw)).toEqual(raw);
  });

  it("is null without a storage key (nothing can be stored for that person)", () => {
    expect(normalizeMeta(null)).toBeNull();
    expect(normalizeMeta("nope")).toBeNull();
    expect(normalizeMeta({ plan: "free" })).toBeNull();
    expect(normalizeMeta({ storageKey: "" })).toBeNull();
  });

  it("fills every missing field so the screen never reads undefined", () => {
    const meta = normalizeMeta({ storageKey: "k" });
    expect(meta).toEqual({
      storageKey: "k",
      plan: "free",
      quota: { kind: "lifetime", questions: 0 },
      questionsLeft: 0,
      credits: null,
      models: FALLBACK_MODELS,
    });
  });

  it("repairs a models block with holes in it", () => {
    const meta = normalizeMeta({
      storageKey: "k",
      questionsLeft: Number.NaN,
      models: {
        all: [{ id: "a" }, { name: "no id" }, { id: "a", name: "duplicate" }, { id: "b", blurb: 5 }],
        allowed: ["b", "ghost", 7],
        default: "ghost",
      },
    });
    expect(meta?.questionsLeft).toBe(0);
    expect(meta?.models).toEqual({
      all: [
        { id: "a", name: "a", blurb: "" },
        { id: "b", name: "b", blurb: "" },
      ],
      allowed: ["b"],
      default: "b",
    });
  });

  it("always allows the default when the server allows nothing it lists", () => {
    const meta = normalizeMeta({ storageKey: "k", models: { all: [{ id: "x", name: "X" }], allowed: [] } });
    expect(meta?.models.allowed).toEqual(["x"]);
    expect(meta?.models.default).toBe("x");
  });
});

describe("normalizeProposal", () => {
  it("is null without an id", () => {
    expect(normalizeProposal(undefined)).toBeNull();
    expect(normalizeProposal({ title: "x" })).toBeNull();
  });

  it("fills a minimal proposal (an old saved one) with safe defaults", () => {
    expect(normalizeProposal({ id: "p1", status: "pending" })).toEqual({
      id: "p1",
      kind: "",
      title: "Proposed change",
      summary: "",
      status: "pending",
      resultUrl: null,
      error: null,
    });
  });

  it("never offers actions for a status this build does not know", () => {
    const p = normalizeProposal({ id: "p2", title: "Fix", summary: "s", status: "quantum_merged" });
    expect(p?.status).toBe("failed");
    expect(p?.error).toBe(UNKNOWN_STATUS_NOTE);
  });

  it("keeps merge locked unless the server's gate is explicitly ok", () => {
    const p = normalizeProposal({
      id: "p3",
      title: "t",
      summary: "s",
      status: "applied",
      kind: "pull_request",
      live: { pr: { state: "open", gate: { ok: "yes" } } },
    });
    expect(p?.live?.pr?.gate).toEqual({ ok: false, reason: null });
    expect(p?.live?.pr?.checks).toEqual({ total: 0, pending: 0, failed: 0, failing: [], readable: false });
    expect(p?.live?.pr?.preview).toBeNull();
  });

  it("repairs readiness, files, live production and rollback", () => {
    const p = normalizeProposal({
      id: "p4",
      title: "t",
      summary: "s",
      status: "merged",
      readiness: { verdict: "weird", target: { provider: "heroku" } },
      files: [{ path: "a.html", preview: [{ after: "<b>" }, null] }, { reason: "no path" }],
      live: {
        production: { phase: "teleporting" },
        rollback: { available: true, to: { commit: "abc" } },
      },
    });
    expect(p?.readiness).toEqual({
      verdict: "caution",
      checkedAt: "",
      defaultBranch: null,
      blockers: [],
      cautions: [],
      notes: [],
      ci: "unknown",
      target: null,
    });
    expect(p?.files).toEqual([{ path: "a.html", reason: "", isNew: false, preview: [{ before: "", after: "<b>" }] }]);
    expect(p?.live?.production?.phase).toBe("waiting");
    // A rollback with no deploy to go back to cannot be offered.
    expect(p?.live?.rollback?.to).toBeNull();
  });
});

describe("normalizeMessages", () => {
  it("keeps good messages and drops malformed ones", () => {
    expect(
      normalizeMessages([
        { role: "user", text: "hi" },
        { role: "assistant", text: "hello" },
        { role: "assistant" },
        { role: "system", text: "x" },
        null,
        { role: "assistant", text: "a", checks: ["Checking", 4], proposals: [{ id: "p", status: "live" }, { nope: 1 }], feedback: "meh" },
      ]),
    ).toEqual([
      { role: "user", text: "hi" },
      { role: "assistant", text: "hello", checks: [] },
      {
        role: "assistant",
        text: "a",
        checks: ["Checking"],
        proposals: [{ id: "p", kind: "", title: "Proposed change", summary: "", status: "live", resultUrl: null, error: null }],
      },
    ]);
  });

  it("is empty for anything that is not a list", () => {
    expect(normalizeMessages(undefined)).toEqual([]);
    expect(normalizeMessages({ messages: [] })).toEqual([]);
  });

  it("is what conversations saved by an earlier version are read through", () => {
    const stored = JSON.stringify([{ role: "assistant", text: "x", proposals: [{ id: "old", title: "T", status: "pending" }] }]);
    const [m] = parseMessages(stored);
    expect(m.role === "assistant" && m.proposals?.[0].summary).toBe("");
  });
});

describe("streamed proposals", () => {
  it("arrive normalised", () => {
    const line = parseLine(JSON.stringify({ type: "proposal", proposal: { id: "p9", status: "pending" } }));
    expect(line?.type === "proposal" && line.proposal.summary).toBe("");
    expect(parseLine(JSON.stringify({ type: "proposal", proposal: { title: "no id" } }))).toBeNull();
  });
});

describe("normalizeConnections", () => {
  it("survives a missing or odd body", () => {
    expect(normalizeConnections(null)).toEqual({ canManage: true, providers: [] });
    expect(normalizeConnections({ canManage: false, providers: "x" })).toEqual({ canManage: false, providers: [] });
  });

  it("keeps providers with a name and a connection", () => {
    expect(
      normalizeConnections({
        providers: [
          { provider: "github", name: "GitHub", connection: { accountLabel: "me", connectedAt: "2026-01-01" } },
          { provider: "netlify", connection: null },
          { name: "no provider" },
        ],
      }).providers,
    ).toEqual([
      { provider: "github", name: "GitHub", connection: { accountLabel: "me", connectedAt: "2026-01-01" } },
      { provider: "netlify", name: "netlify", connection: null },
    ]);
  });
});
