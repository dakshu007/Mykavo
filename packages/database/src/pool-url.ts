/**
 * The database URL a serverless web function should use.
 *
 * The web app connects through a transaction pooler (`pgbouncer=true`), and
 * its URL carries `connection_limit=1`. In that mode Prisma wraps every query
 * in its own short transaction, about five network round trips, and with one
 * connection a `Promise.all` of eight queries still runs them one after the
 * other: a dashboard page took over a second of pure waiting. A few
 * connections let parallel queries be parallel. They are opened only when
 * needed, and the pooler shares them, so the database itself sees no more.
 *
 * Only a pooled URL limited to exactly 1 is changed. Any other value was
 * chosen on purpose (the worker's session-mode URL included) and is kept.
 */
export const POOLED_CONNECTIONS = 5;

export function withParallelQueries(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.searchParams.get("pgbouncer") !== "true") return undefined;
    if (url.searchParams.get("connection_limit") !== "1") return undefined;
    // Edited as text: re-serialising the URL could re-encode the password.
    return raw.replace(/([?&]connection_limit=)1(?=&|$)/, `$1${POOLED_CONNECTIONS}`);
  } catch {
    return undefined;
  }
}
