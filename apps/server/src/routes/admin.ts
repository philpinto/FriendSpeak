import type { FastifyPluginAsync } from "fastify";
import { Prisma } from "@prisma/client";
import { createInviteCodeSchema } from "@camp/shared";
import { requireAdmin } from "../auth/admin.js";
import { authenticate } from "../auth/session.js";
import { prisma } from "../db/client.js";
import { createInviteCode, inviteCodeInclude, revokeInviteCode, toInviteCodeSummary } from "../services/invites.js";

export const adminRoutes: FastifyPluginAsync = async (app) => {
  app.get("/admin/invite-codes", { preHandler: authenticate }, async (request) => {
    await requireAdmin(request);
    const inviteCodes = await prisma.inviteCode.findMany({
      include: inviteCodeInclude,
      orderBy: { createdAt: "desc" }
    });

    return { inviteCodes: inviteCodes.map((inviteCode) => toInviteCodeSummary(inviteCode, app)) };
  });

  app.post("/admin/invite-codes", { preHandler: authenticate }, async (request) => {
    const authUser = await requireAdmin(request);
    const body = createInviteCodeSchema.parse(request.body);

    try {
      const inviteCode = await createInviteCode({
        code: body.code,
        createdById: authUser.id,
        maxUses: body.maxUses,
        expiresAt: body.expiresAt
      });

      return { inviteCode: toInviteCodeSummary(inviteCode, app) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw app.httpErrors.conflict("Invite code already exists");
      }
      throw error;
    }
  });

  app.post("/admin/invite-codes/:inviteCodeId/revoke", { preHandler: authenticate }, async (request) => {
    await requireAdmin(request);
    const { inviteCodeId } = request.params as { inviteCodeId: string };

    try {
      const inviteCode = await revokeInviteCode(inviteCodeId);
      return { inviteCode: toInviteCodeSummary(inviteCode, app) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw app.httpErrors.notFound("Invite code not found");
      }
      throw error;
    }
  });
};
