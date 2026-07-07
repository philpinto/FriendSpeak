import type { FastifyPluginAsync } from "fastify";
import { sendMessageSchema } from "@garagenet/shared";
import { authenticate, requireAuth } from "../auth/session.js";
import { prisma } from "../db/client.js";
import { createDmMessage } from "../services/messages.js";
import { toChatMessage, toPublicUser } from "../services/serializers.js";

export const dmRoutes: FastifyPluginAsync = async (app) => {
  app.get("/dms", { preHandler: authenticate }, async (request) => {
    const authUser = requireAuth(request);
    const threads = await prisma.dmThread.findMany({
      where: { participants: { some: { userId: authUser.id } } },
      include: {
        participants: { include: { user: true } },
        messages: {
          include: { author: true },
          orderBy: { createdAt: "desc" },
          take: 1
        }
      },
      orderBy: { updatedAt: "desc" }
    });

    return {
      threads: threads.map((thread) => ({
        id: thread.id,
        participants: thread.participants.map((participant) =>
          toPublicUser(participant.user, app.presence.get(participant.userId))
        ),
        updatedAt: thread.updatedAt.toISOString(),
        lastMessage: thread.messages[0] ? toChatMessage(thread.messages[0]) : null
      }))
    };
  });

  app.post("/dms/:userId", { preHandler: authenticate }, async (request) => {
    const authUser = requireAuth(request);
    const { userId } = request.params as { userId: string };

    if (userId === authUser.id) {
      throw app.httpErrors.badRequest("Cannot create a DM with yourself");
    }

    const otherUser = await prisma.user.findUnique({ where: { id: userId } });
    if (!otherUser) {
      throw app.httpErrors.notFound("User not found");
    }

    const existing = await prisma.dmThread.findFirst({
      where: {
        AND: [
          { participants: { some: { userId: authUser.id } } },
          { participants: { some: { userId } } }
        ]
      },
      include: { participants: { include: { user: true } } }
    });

    const thread =
      existing ??
      (await prisma.dmThread.create({
        data: {
          participants: {
            create: [{ userId: authUser.id }, { userId }]
          }
        },
        include: { participants: { include: { user: true } } }
      }));

    return {
      thread: {
        id: thread.id,
        participants: thread.participants.map((participant) =>
          toPublicUser(participant.user, app.presence.get(participant.userId))
        ),
        updatedAt: thread.updatedAt.toISOString()
      }
    };
  });

  app.get("/dms/:dmThreadId/messages", { preHandler: authenticate }, async (request) => {
    const authUser = requireAuth(request);
    const { dmThreadId } = request.params as { dmThreadId: string };

    const thread = await prisma.dmThread.findFirst({
      where: { id: dmThreadId, participants: { some: { userId: authUser.id } } }
    });

    if (!thread) {
      throw app.httpErrors.notFound("DM thread not found");
    }

    const messages = await prisma.message.findMany({
      where: { dmThreadId },
      include: { author: true },
      orderBy: { createdAt: "asc" },
      take: 100
    });

    return { messages: messages.map((message) => toChatMessage(message, app.presence.get(message.authorId))) };
  });

  app.post("/dms/:dmThreadId/messages", { preHandler: authenticate }, async (request) => {
    const authUser = requireAuth(request);
    const { dmThreadId } = request.params as { dmThreadId: string };
    const body = sendMessageSchema.parse(request.body);
    const message = await createDmMessage({ userId: authUser.id, dmThreadId, content: body.content });

    app.io.to(`dm:${dmThreadId}`).emit("dm:new", message);

    return { message };
  });
};
