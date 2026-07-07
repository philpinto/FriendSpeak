import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { liveKitTokenSchema } from "@garagenet/shared";
import { authenticate, requireAuth } from "../auth/session.js";
import { prisma } from "../db/client.js";
import { env } from "../lib/env.js";
import { createLiveKitToken } from "../livekit/tokens.js";

export const liveKitRoutes: FastifyPluginAsync = async (app) => {
  app.post("/livekit/token", { preHandler: authenticate }, async (request) => {
    const authUser = requireAuth(request);
    const body = liveKitTokenSchema.parse(request.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: authUser.id } });

    await validateRoomAccess(app, authUser.id, body.roomName);

    const token = await createLiveKitToken({
      identity: authUser.id,
      name: user.displayName ?? user.username,
      roomName: body.roomName
    });

    return {
      token,
      url: env.LIVEKIT_URL,
      roomName: body.roomName
    };
  });
};

async function validateRoomAccess(app: FastifyInstance, userId: string, roomName: string) {
  const [kind, id] = roomName.split(":");

  if (!kind || !id) {
    throw app.httpErrors.badRequest("Invalid LiveKit room name");
  }

  if (kind === "voice") {
    const channel = await prisma.channel.findFirst({
      where: {
        id,
        type: "voice",
        server: { members: { some: { userId } } }
      }
    });

    if (!channel) {
      throw app.httpErrors.forbidden("You do not have access to this voice channel");
    }

    return;
  }

  if (kind === "dmcall") {
    const thread = await prisma.dmThread.findFirst({
      where: {
        id,
        participants: { some: { userId } }
      }
    });

    if (!thread) {
      throw app.httpErrors.forbidden("You do not have access to this DM call");
    }

    return;
  }

  if (kind === "party") {
    if (!app.parties.canJoin(id, userId)) {
      throw app.httpErrors.forbidden("You are not invited to this party");
    }

    return;
  }

  throw app.httpErrors.badRequest("Unsupported LiveKit room kind");
}
