import { prisma } from "@mykavo/database";
import { parseServerHealth, SERVER_HEALTH_SETTING, type ServerHealth } from "@mykavo/shared/server-health";

/** The worker's newest reading of its own server; null until it has made one. */
export async function loadServerHealth(): Promise<ServerHealth | null> {
  const row = await prisma.appSetting
    .findUnique({ where: { key: SERVER_HEALTH_SETTING }, select: { value: true } })
    .catch(() => null);
  return parseServerHealth(row?.value);
}
