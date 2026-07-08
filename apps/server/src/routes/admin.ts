import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { createInviteCodeSchema } from "@camp/shared";
import { requireAdmin } from "../auth/admin.js";
import { hashPassword } from "../auth/password.js";
import { authenticate } from "../auth/session.js";
import { prisma } from "../db/client.js";
import { createInviteCode, inviteCodeInclude, revokeInviteCode, toInviteCodeSummary } from "../services/invites.js";
import { toAdminUserSummary } from "../services/serializers.js";

export const adminRoutes: FastifyPluginAsync = async (app) => {
  app.get("/admin/users", { preHandler: authenticate }, async (request) => {
    await requireAdmin(request);
    const users = await prisma.user.findMany({
      orderBy: [{ createdAt: "asc" }, { username: "asc" }]
    });

    return {
      users: users.map((user) => toAdminUserSummary(user, app.presence.get(user.id)))
    };
  });

  app.post("/admin/users/:userId/disable", { preHandler: authenticate }, async (request) => {
    const authUser = await requireAdmin(request);
    const { userId } = request.params as { userId: string };
    if (userId === authUser.id) {
      throw app.httpErrors.badRequest("You cannot disable your own account");
    }

    const user = await updateAdminUser(app, userId, { disabledAt: new Date() });

    return { user: toAdminUserSummary(user, app.presence.get(user.id)) };
  });

  app.post("/admin/users/:userId/enable", { preHandler: authenticate }, async (request) => {
    await requireAdmin(request);
    const { userId } = request.params as { userId: string };
    const user = await updateAdminUser(app, userId, { disabledAt: null });

    return { user: toAdminUserSummary(user, app.presence.get(user.id)) };
  });

  app.post("/admin/users/:userId/reset-password", { preHandler: authenticate }, async (request) => {
    await requireAdmin(request);
    const { userId } = request.params as { userId: string };
    const temporaryPassword = `camp-${randomBytes(6).toString("base64url")}`;
    const user = await updateAdminUser(app, userId, { passwordHash: await hashPassword(temporaryPassword) });

    return {
      temporaryPassword,
      user: toAdminUserSummary(user, app.presence.get(user.id))
    };
  });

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

async function updateAdminUser(app: FastifyInstance, userId: string, data: Prisma.UserUpdateInput) {
  try {
    return await prisma.user.update({ where: { id: userId }, data });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw app.httpErrors.notFound("User not found");
    }
    throw error;
  }
}
