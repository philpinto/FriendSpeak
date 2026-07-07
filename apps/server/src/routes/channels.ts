import type { FastifyPluginAsync } from "fastify";
import { sendMessageSchema } from "@garagenet/shared";
import { authenticate, requireAuth } from "../auth/session.js";
import { prisma } from "../db/client.js";
import { createChannelMessage } from "../services/messages.js";
import { requireDefaultServerForUser } from "../services/server-access.js";
import { toChannelSummary, toChatMessage } from "../services/serializers.js";

export const channelRoutes: FastifyPluginAsync = async (app) => {
  app.get("/channels", { preHandler: authenticate }, async (request) => {
    const authUser = requireAuth(request);
    const server = await requireDefaultServerForUser(authUser.id);
    const channels = await prisma.channel.findMany({
      where: { serverId: server.id },
      orderBy: [{ type: "asc" }, { position: "asc" }]
    });

    return { channels: channels.map(toChannelSummary) };
  });

  app.get("/channels/:channelId/messages", { preHandler: authenticate }, async (request) => {
    const authUser = requireAuth(request);
    const { channelId } = request.params as { channelId: string };

    const channel = await prisma.channel.findFirst({
      where: {
        id: channelId,
        type: "text",
        server: { members: { some: { userId: authUser.id } } }
      }
    });

    if (!channel) {
      throw app.httpErrors.notFound("Text channel not found");
    }

    const messages = await prisma.message.findMany({
      where: { channelId },
      include: { author: true },
      orderBy: { createdAt: "asc" },
      take: 100
    });

    return { messages: messages.map((message) => toChatMessage(message, app.presence.get(message.authorId))) };
  });

  app.post("/channels/:channelId/messages", { preHandler: authenticate }, async (request) => {
    const authUser = requireAuth(request);
    const { channelId } = request.params as { channelId: string };
    const body = sendMessageSchema.parse(request.body);
    const message = await createChannelMessage({ userId: authUser.id, channelId, content: body.content });

    app.io.to(`channel:${channelId}`).emit("message:new", message);

    return { message };
  });
};
