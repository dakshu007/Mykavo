/**
 * A ceiling for endpoints anyone can call without signing in. The per-visitor
 * limits in rate-limit.ts are kept by each server copy separately and a caller
 * can change address, so this counts what was really stored in the last 24
 * hours, for everyone together. Far above normal use: it only stops a flood.
 */
export const DAILY_CAPS = { serviceRequests: 50, crashReports: 1_000, oauthClients: 500 } as const;

export async function overDailyCap(cap: number, countSince: (since: Date) => Promise<number>, now = new Date()): Promise<boolean> {
  return (await countSince(new Date(now.getTime() - 24 * 60 * 60 * 1000))) >= cap;
}
