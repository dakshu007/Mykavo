import { prisma } from "@mykavo/database";
import { screenshotPrefix } from "@mykavo/shared";
import { CUSTOMER_CHECK_KIND, parseCustomerCheck } from "@mykavo/shared/customer-check";
import { getDefaultStorage } from "@mykavo/scanner/storage";
import { getAskViewer, jsonError } from "@/lib/ask/server";

type Params = { params: Promise<{ id: string }> };

/** The screenshot of a check's latest run, for members of its workspace. Kept about two days. */
export async function GET(_request: Request, { params }: Params) {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in.", 401, "signin");
  const { id } = await params;
  const row = await prisma.askProposal.findFirst({
    where: { id, workspaceId: viewer.workspaceId, kind: CUSTOMER_CHECK_KIND },
    select: { payload: true },
  });
  const key = row && parseCustomerCheck(row.payload)?.screenshotKey;
  // Only ever this workspace's own files.
  if (!key || !key.startsWith(`${screenshotPrefix(viewer.workspaceId)}/`)) return jsonError("Not found.", 404, "not_found");
  const data = await getDefaultStorage().get(key);
  if (!data) return jsonError("This screenshot is no longer kept.", 404, "not_found");
  return new Response(new Uint8Array(data), {
    headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" },
  });
}
