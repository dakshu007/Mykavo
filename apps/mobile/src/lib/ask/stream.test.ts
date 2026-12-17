import { describe, expect, it } from "vitest";

import {
  applyLine,
  continueBody,
  emptyEnd,
  GIVE_UP_DROPPED,
  GIVE_UP_TOO_LONG,
  LineSplitter,
  MAX_CONTINUES,
  MAX_DROPS,
  nextStep,
  parseLine,
  RECONNECT_MS,
  startLoop,
  trackLine,
  trimText,
  type LoopState,
  type StreamEnd,
} from "./stream";
import type { AssistantView, StreamLine } from "./types";

const blank = (): AssistantView => ({ role: "assistant", text: "", checks: [], status: "Thinking" });

function run(lines: StreamLine[], from: AssistantView = blank()): { m: AssistantView; end: StreamEnd } {
  let m = from;
  let end = emptyEnd();
  for (const line of lines) {
    end = trackLine(end, line);
    m = applyLine(m, line);
  }
  return { m, end };
}

describe("parseLine", () => {
  it("reads every line type the server writes", () => {
    expect(parseLine('{"type":"conversation","id":"c1","title":"Hi"}')).toEqual({ type: "conversation", id: "c1", title: "Hi" });
    expect(parseLine('{"type":"status","text":"Auditing x.com"}')).toEqual({ type: "status", text: "Auditing x.com" });
    expect(parseLine('{"type":"text","text":"Hello"}')).toEqual({ type: "text", text: "Hello" });
    expect(parseLine('{"type":"rewind","chars":5}')).toEqual({ type: "rewind", chars: 5 });
    expect(parseLine('{"type":"continue","slow":true}')).toEqual({ type: "continue", slow: true });
    expect(parseLine('{"type":"continue"}')).toEqual({ type: "continue" });
    expect(parseLine('{"type":"done"}')).toEqual({ type: "done" });
    expect(parseLine('{"type":"error","code":"quota","message":"No questions left"}')).toEqual({
      type: "error",
      code: "quota",
      message: "No questions left",
    });
  });

  it("keeps a proposal only when it has an id", () => {
    expect(parseLine('{"type":"proposal","proposal":{"id":"p1","title":"Fix"}}')?.type).toBe("proposal");
    expect(parseLine('{"type":"proposal","proposal":{"title":"Fix"}}')).toBeNull();
  });

  it("ignores blank, malformed and unknown lines instead of throwing", () => {
    expect(parseLine("")).toBeNull();
    expect(parseLine("   ")).toBeNull();
    expect(parseLine("{not json")).toBeNull();
    expect(parseLine('{"type":"mystery"}')).toBeNull();
    expect(parseLine('{"type":"text"}')).toBeNull();
    expect(parseLine("null")).toBeNull();
  });

  it("gives an error line a message even when the server sent none", () => {
    const line = parseLine('{"type":"error"}');
    expect(line).toMatchObject({ type: "error", code: "failed" });
    expect(line && line.type === "error" ? line.message.length : 0).toBeGreaterThan(0);
  });
});

describe("LineSplitter", () => {
  it("holds a line cut across chunks until its newline arrives", () => {
    const s = new LineSplitter();
    expect(s.push('{"type":"te')).toEqual([]);
    expect(s.push('xt","text":"Hel')).toEqual([]);
    expect(s.push('lo"}\n{"type":"done"}\n')).toEqual([{ type: "text", text: "Hello" }, { type: "done" }]);
  });

  it("returns several lines from one chunk, in order", () => {
    const s = new LineSplitter();
    const lines = s.push('{"type":"status","text":"A"}\n\n{"type":"text","text":"b"}\n');
    expect(lines.map((l) => l.type)).toEqual(["status", "text"]);
  });

  it("counts a final line that never got its newline", () => {
    const s = new LineSplitter();
    expect(s.push('{"type":"done"}')).toEqual([]);
    expect(s.flush()).toEqual([{ type: "done" }]);
    expect(s.flush()).toEqual([]);
  });
});

describe("applyLine", () => {
  it("appends text and records checks Kavo ran, once each", () => {
    const { m } = run([
      { type: "status", text: "Auditing example.com" },
      { type: "status", text: "Auditing example.com" },
      { type: "status", text: "Writing the answer" },
      { type: "text", text: "Hello " },
      { type: "text", text: "world" },
    ]);
    expect(m.text).toBe("Hello world");
    expect(m.checks).toEqual(["Auditing example.com"]);
    expect(m.status).toBe("Writing the answer");
  });

  it("rewinds a redone round's text", () => {
    const { m } = run([{ type: "text", text: "Keep this. Drop this" }, { type: "rewind", chars: 9 }]);
    expect(m.text).toBe("Keep this. ");
  });

  it("never rewinds past the start", () => {
    expect(trimText({ ...blank(), text: "abc" }, 50).text).toBe("");
    expect(trimText({ ...blank(), text: "abc" }, 0).text).toBe("abc");
  });

  it("clears the status when the answer is done", () => {
    expect(run([{ type: "text", text: "x" }, { type: "done" }]).m.status).toBeUndefined();
  });

  it("clears the status and shows the error when it fails", () => {
    const { m } = run([{ type: "error", code: "quota", message: "Out of questions" }]);
    expect(m.status).toBeUndefined();
    expect(m.error).toEqual({ code: "quota", message: "Out of questions" });
  });

  it("collects proposals", () => {
    const proposal = { id: "p1", kind: "pull_request", title: "Fix", summary: "", status: "pending" as const, resultUrl: null, error: null };
    expect(run([{ type: "proposal", proposal }]).m.proposals).toEqual([proposal]);
  });
});

describe("trackLine: how a response ended", () => {
  it("is settled on done and on error", () => {
    expect(run([{ type: "done" }]).end.settled).toBe(true);
    expect(run([{ type: "error", code: "x", message: "y" }]).end.settled).toBe(true);
  });

  it("asks for more on continue, remembering a slow round", () => {
    expect(run([{ type: "continue" }]).end).toMatchObject({ more: true, slow: false, settled: false });
    expect(run([{ type: "continue", slow: true }]).end).toMatchObject({ more: true, slow: true });
  });

  it("is a drop when neither arrived", () => {
    expect(run([{ type: "text", text: "half" }]).end).toMatchObject({ settled: false, more: false });
  });

  it("measures the tail: text since the last status line", () => {
    const { end } = run([
      { type: "text", text: "Finished step. " },
      { type: "status", text: "Checking robots.txt" },
      { type: "text", text: "Unfinis" },
    ]);
    expect(end.tail).toBe("Unfinis".length);
  });

  it("picks up the conversation id", () => {
    expect(run([{ type: "conversation", id: "abc", title: "t" }]).end.id).toBe("abc");
  });
});

describe("the continue loop", () => {
  const settled: StreamEnd = { id: "c", more: false, slow: false, settled: true, tail: 0 };
  const more: StreamEnd = { id: "c", more: true, slow: false, settled: false, tail: 0 };
  const slow: StreamEnd = { id: "c", more: true, slow: true, settled: false, tail: 0 };
  const dropped: StreamEnd = { id: "c", more: false, slow: false, settled: false, tail: 7 };

  it("starts counting from how the first response ended", () => {
    expect(startLoop()).toEqual({ slowRun: 0, drops: 0, requests: 0 });
    expect(startLoop({ slow: true, settled: false })).toEqual({ slowRun: 1, drops: 0, requests: 0 });
    // A first response that simply dropped waits before the first continue.
    expect(startLoop({ slow: false, settled: false })).toEqual({ slowRun: 0, drops: 1, requests: 0 });
  });

  it("stops as soon as the answer settles", () => {
    expect(nextStep(startLoop(), settled)).toEqual({ kind: "finished" });
  });

  it("keeps going while the server asks for more, and resets drops", () => {
    const step = nextStep({ slowRun: 0, drops: 2, requests: 1 }, more);
    expect(step).toEqual({ kind: "continue", state: { slowRun: 0, drops: 0, requests: 2 } });
  });

  it("counts slow rounds in a row and sends the count", () => {
    let state: LoopState = startLoop({ slow: true, settled: false });
    const step = nextStep(state, slow);
    expect(step.kind).toBe("continue");
    if (step.kind === "continue") state = step.state;
    expect(state.slowRun).toBe(2);
    expect(continueBody("c", state)).toEqual({ conversationId: "c", slow: 2 });
    expect(continueBody("c", startLoop())).toEqual({ conversationId: "c" });
  });

  it("reconnects after a drop: trims the unfinished step and waits longer each time", () => {
    const first = nextStep(startLoop(), dropped);
    expect(first).toEqual({ kind: "reconnect", state: { slowRun: 0, drops: 1, requests: 1 }, trim: 7, waitMs: RECONNECT_MS });
    if (first.kind !== "reconnect") return;
    const second = nextStep(first.state, dropped);
    expect(second.kind === "reconnect" ? second.waitMs : 0).toBe(RECONNECT_MS * 2);
  });

  it("gives up after too many drops in a row, with a message, never hanging", () => {
    let state = startLoop();
    let step = nextStep(state, dropped);
    for (let i = 0; i < MAX_DROPS; i++) {
      if (step.kind !== "reconnect") break;
      state = step.state;
      step = nextStep(state, dropped);
    }
    expect(step).toEqual({ kind: "give-up", message: GIVE_UP_DROPPED });
  });

  it("gives up on an answer that needs too many requests", () => {
    let state = startLoop();
    let step = nextStep(state, more);
    let guard = 0;
    while (step.kind === "continue" && guard++ < 100) {
      state = step.state;
      step = nextStep(state, more);
    }
    expect(step).toEqual({ kind: "give-up", message: GIVE_UP_TOO_LONG });
    expect(state.requests).toBeLessThan(MAX_CONTINUES);
  });
});
