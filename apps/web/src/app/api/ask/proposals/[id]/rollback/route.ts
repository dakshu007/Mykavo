import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@mykavo/database";
import { claim, authorizeProposal } from "@/lib/ask/proposal-server";
import {
  AFTER_MERGE,
  ApplyError,
  deployTargetFor,
  isCodeKind,
  parsePrPayload,
  payloadJson,
  rollbackLive,
  runRollback,
  toView,
} from "@/lib/ask/proposals";
import { ProviderError, label } from "@/lib/ask/providers";
import { jsonError } from "@/lib/ask/server";
import { logger } from "@/lib/logger";

type Params = { params: Promise<{ id: string }> };

export const maxDuration = 60;

/** The deploy the person saw in the confirm step; it must still be the one Kavo would restore. */
const bodySchema = z.object({ deployId: z.string().trim().regex(/^[A-Za-z0-9_-]{3,100}$/).optional() });

/**
 * Roll a merged fix back: put the production deploy that was live before the
 * merge live again (Netlify restore, Vercel rollback). Owner or admin only,
 * always approved by a person, never automatic. The code stays merged.
 */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const auth = await authorizeProposal(id);
  if (!auth.ok) return auth.response;
  const { viewer, proposal } = auth;
  const payload = parsePrPayload(proposal.payload);
  if (!isCodeKind(proposal.kind) || !payload?.merge) return jsonError("There is no merged change to roll back.", 400, "invalid");
  if (!(AFTER_MERGE as readonly string[]).includes(proposal.status)) {
    return jsonError("This can't be rolled back right now.", 409, "conflict");
  }
  const body = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!body.success) return jsonError("Invalid request.", 400, "invalid");

  const from = proposal.status;
  if (!(await claim(id, from, "rolling_back"))) return jsonError("This is already being rolled back.", 409, "conflict");
  const ctx = { workspaceId: viewer.workspaceId };
  try {
    const target = await deployTargetFor(ctx, payload);
    const option = await rollbackLive(ctx, target, payload.merge);
    if (!target || !option.available || !option.to) {
      await prisma.askProposal.update({ where: { id }, data: { status: from } });
      return jsonError(option.reason ?? "There is nothing to roll back to.", 409, "unavailable");
    }
    if (body.data.deployId && body.data.deployId !== option.to.id) {
      await prisma.askProposal.update({ where: { id }, data: { status: from } });
      return jsonError("The previous version changed since you looked. Check the card again before rolling back.", 409, "changed");
    }
    await runRollback(ctx, target, option.to.id);
    await prisma.askProposal.update({
      where: { id },
      data: {
        status: "rolled_back",
        error: null,
        payload: payloadJson({
          ...payload,
          rollback: { provider: target.provider, deployId: option.to.id, commit: option.to.commit, at: new Date().toISOString() },
        }),
      },
    });
  } catch (err) {
    const message =
      err instanceof ApplyError
        ? err.message
        : err instanceof ProviderError
          ? `${label(err.provider)}: ${err.message} Nothing was rolled back; you can also roll back from the ${label(err.provider)} dashboard.`
          : "The rollback failed. Nothing was changed.";
    if (!(err instanceof ApplyError) && !(err instanceof ProviderError)) {
      logger.error("ask: rollback failed", { proposalId: id, error: err instanceof Error ? err.message : String(err) });
    }
    await prisma.askProposal.update({ where: { id }, data: { status: from, error: message.slice(0, 500) } });
  }
  const row = await prisma.askProposal.findUniqueOrThrow({ where: { id } });
  return NextResponse.json({ proposal: toView(row) });
}
