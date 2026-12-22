import { getAgentRollout, prisma, type AgentRollout } from "@mykavo/database";

const TTL_MS = 60_000;
let cached: { at: number; value: Promise<AgentRollout> } | null = null;

/**
 * The AI Keywords rollout for the dashboard navigation, remembered for a
 * minute. It is one site-wide setting that an admin changes rarely, and it
 * was read from the database on every dashboard page. Only decides whether a
 * menu entry shows: the pages and APIs behind it read the live setting.
 */
export function rolloutForNav(now: number = Date.now()): Promise<AgentRollout> {
  if (!cached || now - cached.at > TTL_MS) cached = { at: now, value: getAgentRollout(prisma) };
  return cached.value;
}
