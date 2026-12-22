import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma, type Workspace, type WorkspaceRole } from "@mykavo/database";
import { auth } from "@/lib/auth";
import { resolveWorkspaceSelection, WORKSPACE_COOKIE } from "@/lib/team";

/**
 * Server-side session helpers. All dashboard pages and APIs resolve
 * authorization here - never from client-provided state (spec §59).
 */

export const getSession = cache(async () => {
  return auth.api.getSession({ headers: await headers() });
});

/** The session token named by the request's cookie. A claim, not proof: see below. */
async function claimedToken(): Promise<string | null> {
  const jar = await cookies();
  const raw =
    jar.get("__Secure-better-auth.session_token")?.value ?? jar.get("better-auth.session_token")?.value;
  // "<token>.<signature>": only Better Auth checks the signature.
  return raw ? raw.slice(0, raw.lastIndexOf(".")) || null : null;
}

/**
 * Memberships looked up from the cookie's token at the same time as the
 * session itself, instead of after it. Better Auth verifies the session in
 * two database round trips and only then is the user known, so every page
 * waited for four lookups in a row before loading anything of its own.
 *
 * Nothing here is trusted: listMemberships uses it only when the VERIFIED
 * session turns out to belong to the same user, and otherwise throws it away
 * and asks again by user id.
 */
const membershipsByCookie = cache(async () => {
  const token = await claimedToken();
  if (!token) return null;
  return prisma.session
    .findUnique({
      where: { token },
      select: {
        userId: true,
        user: {
          select: { memberships: { include: { workspace: true }, orderBy: { createdAt: "asc" } } },
        },
      },
    })
    .catch(() => null);
});

/** Redirects to /login when unauthenticated. */
export async function requireSession() {
  // Under way already by the time the session is confirmed.
  void membershipsByCookie();
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

export interface CurrentMembership {
  workspace: Workspace;
  role: WorkspaceRole;
}

/** The user's memberships with their workspaces, oldest first. Read once per request. */
export const listMemberships = cache(async (userId: string) => {
  const early = await membershipsByCookie();
  if (early?.userId === userId) return early.user.memberships;
  return prisma.workspaceMember.findMany({
    where: { userId },
    include: { workspace: true },
    orderBy: { createdAt: "asc" },
  });
});

/**
 * Resolves which of the user's memberships is "current": the one named by the
 * httpOnly workspace cookie when it matches a verified membership row, else
 * the oldest membership. The cookie is a hint, never an authority.
 * Returns null for users with no memberships at all.
 */
export async function resolveCurrentMembership(
  userId: string,
): Promise<CurrentMembership | null> {
  const memberships = await listMemberships(userId);
  const cookieStore = await cookies();
  const selected = resolveWorkspaceSelection(
    cookieStore.get(WORKSPACE_COOKIE)?.value,
    memberships,
  );
  if (!selected) return null;
  return { workspace: selected.workspace, role: selected.role };
}

/**
 * Resolves the user's current workspace + role via membership. Self-heals
 * accounts created before the auto-create hook by creating the personal
 * workspace on first dashboard access.
 */
export const getCurrentMembership = cache(
  async (userId: string, userName: string): Promise<CurrentMembership> => {
    const current = await resolveCurrentMembership(userId);
    if (current) return current;

    const firstName = userName.trim().split(/\s+/)[0] || "My";
    const workspace = await prisma.workspace.create({
      data: {
        name: `${firstName}'s Workspace`,
        ownerId: userId,
        members: { create: { userId, role: "OWNER" } },
      },
    });
    return { workspace, role: "OWNER" };
  },
);

/** Back-compat convenience: just the current workspace. */
export const getCurrentWorkspace = cache(
  async (userId: string, userName: string): Promise<Workspace> => {
    const { workspace } = await getCurrentMembership(userId, userName);
    return workspace;
  },
);
