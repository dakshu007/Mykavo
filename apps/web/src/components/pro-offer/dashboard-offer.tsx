import { normalizePilotEmail, prisma } from "@mykavo/database";
import { FloatingProOffer } from "./floating-offer";

/** The floating Kavo inside the dashboard: only for a Free account's owner who has not applied yet. */
export async function DashboardProOffer({ name, email }: { name: string; email: string }) {
  const applied = await prisma.pilotApplication
    .findUnique({ where: { email: normalizePilotEmail(email) }, select: { id: true } })
    .catch(() => ({ id: "unknown" }));
  return applied ? null : <FloatingProOffer person={{ name, email }} />;
}
