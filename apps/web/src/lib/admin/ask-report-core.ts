/**
 * The Ask Kavo report: who tried it, who came back, whether answers helped,
 * what it cost and who pays. Pure, so the counting is tested without a
 * database. Built from counts only; no question or answer text exists here.
 */

const DAY = 86_400_000;

export interface AskReportInput {
  now: Date;
  workspaces: {
    id: string;
    ownerName: string;
    ownerEmail: string;
    /** Where the owner came from, or null when it was not recorded. */
    source: string | null;
    /** A real, active payment. Plans switched on by hand do not count. */
    paying: boolean;
    /** Their free Pro month, when they were given one. */
    freeProEndsAt: Date | null;
  }[];
  /** Questions per workspace and UTC day ("2026-12-26"). */
  days: { workspaceId: string; day: string; questions: number }[];
  ratings: { workspaceId: string; helpful: boolean; count: number }[];
  /** Fixes the person approved and that went through. */
  fixes: { workspaceId: string; count: number }[];
  costs: { workspaceId: string; microUsd: number }[];
}

/** "waiting" while the window is still open and they have not come back yet. */
export type CameBack = "yes" | "no" | "waiting";

export interface AskReportRow {
  id: string;
  name: string;
  email: string;
  source: string | null;
  firstQuestion: string | null;
  lastQuestion: string | null;
  questions: number;
  daysUsed: number;
  back7: CameBack | null;
  back30: CameBack | null;
  up: number;
  down: number;
  fixes: number;
  costUsd: number;
  paying: boolean;
  freeProEndsAt: Date | null;
}

export interface AskReport {
  rows: AskReportRow[];
  totals: {
    asked: number;
    questions: number;
    up: number;
    down: number;
    fixes: number;
    costUsd: number;
    paying: number;
    /** Only people whose window is over: counting early returns would flatter the rate. */
    back7: { yes: number; of: number };
    back30: { yes: number; of: number };
  };
}

const at = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** The last day of the window counts in full. */
const windowOver = (first: string, window: number, now: Date) => now.getTime() >= at(first) + (window + 1) * DAY;

/** Asked again on a later day, within `window` days of the first. */
export function cameBack(days: readonly string[], window: number, now: Date): CameBack | null {
  const first = days[0];
  if (!first) return null;
  const end = at(first) + window * DAY;
  if (days.some((d) => d !== first && at(d) <= end)) return "yes";
  return windowOver(first, window, now) ? "no" : "waiting";
}

export function buildAskReport(input: AskReportInput): AskReport {
  const rows = input.workspaces.map((w): AskReportRow => {
    const mine = input.days.filter((d) => d.workspaceId === w.id && d.questions > 0).sort((a, b) => a.day.localeCompare(b.day));
    const days = mine.map((d) => d.day);
    const rated = (helpful: boolean) =>
      input.ratings.filter((r) => r.workspaceId === w.id && r.helpful === helpful).reduce((n, r) => n + r.count, 0);
    return {
      id: w.id,
      name: w.ownerName,
      email: w.ownerEmail,
      source: w.source,
      firstQuestion: days[0] ?? null,
      lastQuestion: days.at(-1) ?? null,
      questions: mine.reduce((n, d) => n + d.questions, 0),
      daysUsed: days.length,
      back7: cameBack(days, 7, input.now),
      back30: cameBack(days, 30, input.now),
      up: rated(true),
      down: rated(false),
      fixes: input.fixes.filter((f) => f.workspaceId === w.id).reduce((n, f) => n + f.count, 0),
      costUsd: input.costs.filter((c) => c.workspaceId === w.id).reduce((n, c) => n + c.microUsd, 0) / 1_000_000,
      paying: w.paying,
      freeProEndsAt: w.freeProEndsAt,
    };
  });
  // Latest question first; people who were given Pro and never asked go last.
  rows.sort((a, b) => (b.lastQuestion ?? "").localeCompare(a.lastQuestion ?? "") || b.questions - a.questions);

  const asked = rows.filter((r) => r.questions > 0);
  const sum = (pick: (r: AskReportRow) => number) => rows.reduce((n, r) => n + pick(r), 0);
  const back = (key: "back7" | "back30", window: number) => {
    const done = asked.filter((r) => r.firstQuestion !== null && windowOver(r.firstQuestion, window, input.now));
    return { yes: done.filter((r) => r[key] === "yes").length, of: done.length };
  };
  return {
    rows,
    totals: {
      asked: asked.length,
      questions: sum((r) => r.questions),
      up: sum((r) => r.up),
      down: sum((r) => r.down),
      fixes: sum((r) => r.fixes),
      costUsd: sum((r) => r.costUsd),
      paying: asked.filter((r) => r.paying).length,
      back7: back("back7", 7),
      back30: back("back30", 30),
    },
  };
}

/** The clearest single name for where someone came from. */
export function sourceLabel(a: { utmSource: string | null; referrer: string; landing: string } | null | undefined): string | null {
  if (!a) return null;
  if (a.utmSource) return a.utmSource;
  if (a.referrer) return a.referrer.replace(/^www\./, "");
  return `Direct, ${a.landing}`;
}
