import type { FastifyPluginAsync } from "fastify";
import { authenticate, requireAuth } from "../auth/session.js";
import { prisma } from "../db/client.js";
import { requireDefaultServerForUser } from "../services/server-access.js";
import { toPublicUser } from "../services/serializers.js";

export const userRoutes: FastifyPluginAsync = async (app) => {
  app.get("/users", { preHandler: authenticate }, async (request) => {
    const authUser = requireAuth(request);
    const server = await requireDefaultServerForUser(authUser.id);
    const members = await prisma.serverMember.findMany({
      where: { serverId: server.id },
      include: { user: true },
      orderBy: { createdAt: "asc" }
    });

    return {
      users: members.map((member) => toPublicUser(member.user, app.presence.get(member.userId)))
    };
  });
};
