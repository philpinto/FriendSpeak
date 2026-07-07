import type { FastifyPluginAsync } from "fastify";
import { authenticate, requireAuth } from "../auth/session.js";
import { prisma } from "../db/client.js";
import { requireDefaultServerForUser } from "../services/server-access.js";
import { toChannelSummary, toPublicUser } from "../services/serializers.js";

export const serverRoutes: FastifyPluginAsync = async (app) => {
  app.get("/server", { preHandler: authenticate }, async (request) => {
    const authUser = requireAuth(request);
    const server = await requireDefaultServerForUser(authUser.id);

    const fullServer = await prisma.server.findUniqueOrThrow({
      where: { id: server.id },
      include: {
        channels: { orderBy: [{ type: "asc" }, { position: "asc" }] },
        members: { include: { user: true }, orderBy: { createdAt: "asc" } }
      }
    });

    return {
      id: fullServer.id,
      name: fullServer.name,
      channels: fullServer.channels.map(toChannelSummary),
      members: fullServer.members.map((member) => toPublicUser(member.user, app.presence.get(member.userId)))
    };
  });
};
