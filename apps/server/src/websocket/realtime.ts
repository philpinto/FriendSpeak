import type { FastifyInstance } from "fastify";
import { Server } from "socket.io";
import { parse as parseCookie } from "cookie";
import { partyInviteSchema, presenceUpdateSchema, sendMessageSchema } from "@camp/shared";
import { prisma } from "../db/client.js";
import { createChannelMessage, createDmMessage } from "../services/messages.js";
import { PartyStore } from "./party-store.js";
import { PresenceStore } from "./presence-store.js";

interface SocketAuth {
  id: string;
  username: string;
}

export function registerRealtime(app: FastifyInstance) {
  const io = new Server(app.server, {
    cors: {
      origin: true,
      credentials: true
    }
  });

  const presence = new PresenceStore();
  const parties = new PartyStore();

  app.decorate("io", io);
  app.decorate("presence", presence);
  app.decorate("parties", parties);

  io.use(async (socket, next) => {
    const token =
      typeof socket.handshake.auth.token === "string"
        ? socket.handshake.auth.token
        : parseCookie(socket.handshake.headers.cookie ?? "").access_token;

    if (!token) {
      next(new Error("Missing authentication token"));
      return;
    }

    try {
      const payload = app.jwt.verify<{ sub: string; username: string }>(token);
      const dbUser = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, username: true, disabledAt: true }
      });
      if (!dbUser || dbUser.disabledAt) {
        next(new Error("This account is disabled"));
        return;
      }
      socket.data.user = { id: dbUser.id, username: dbUser.username } satisfies SocketAuth;
      next();
    } catch {
      next(new Error("Invalid authentication token"));
    }
  });

  io.on("connection", (socket) => {
    const user = socket.data.user as SocketAuth;
    const onlineState = presence.set(user.id, { status: "online" });
    io.emit("presence:changed", onlineState);

    socket.on("channel:join", (channelId: string) => {
      socket.join(`channel:${channelId}`);
    });

    socket.on("channel:leave", (channelId: string) => {
      socket.leave(`channel:${channelId}`);
    });

    socket.on("dm:join", (dmThreadId: string) => {
      socket.join(`dm:${dmThreadId}`);
    });

    socket.on("message:send", async (payload: { channelId: string; content: string }, ack?: (value: unknown) => void) => {
      try {
        const body = sendMessageSchema.parse(payload);
        const message = await createChannelMessage({
          userId: user.id,
          channelId: payload.channelId,
          content: body.content
        });
        io.to(`channel:${payload.channelId}`).emit("message:new", message);
        ack?.({ ok: true, message });
      } catch (error) {
        ack?.({ ok: false, error: error instanceof Error ? error.message : "Unable to send message" });
      }
    });

    socket.on("dm:send", async (payload: { dmThreadId: string; content: string }, ack?: (value: unknown) => void) => {
      try {
        const body = sendMessageSchema.parse(payload);
        const message = await createDmMessage({
          userId: user.id,
          dmThreadId: payload.dmThreadId,
          content: body.content
        });
        io.to(`dm:${payload.dmThreadId}`).emit("dm:new", message);
        ack?.({ ok: true, message });
      } catch (error) {
        ack?.({ ok: false, error: error instanceof Error ? error.message : "Unable to send DM" });
      }
    });

    socket.on("presence:update", (payload) => {
      const body = presenceUpdateSchema.parse(payload ?? {});
      const next = presence.set(user.id, body);
      io.emit("presence:changed", next);
      io.emit("voice:stateChanged", next);
    });

    socket.on("typing:start", (payload: { channelId?: string; dmThreadId?: string }) => {
      emitTyping(io, payload, user.id, true);
    });

    socket.on("typing:stop", (payload: { channelId?: string; dmThreadId?: string }) => {
      emitTyping(io, payload, user.id, false);
    });

    socket.on("party:create", (payload: unknown, ack?: (value: unknown) => void) => {
      const body = partyInviteSchema.parse(payload);
      const party = parties.create(user.id, body.userIds);
      socket.join(`party:${party.id}`);
      io.emit("party:created", party);
      for (const invitedUserId of party.invitedUserIds) {
        io.emit("party:invited", { party, userId: invitedUserId });
      }
      ack?.({ ok: true, party });
    });

    socket.on("party:invite", (payload: { partyId: string; userIds: string[] }, ack?: (value: unknown) => void) => {
      const body = partyInviteSchema.parse({ userIds: payload.userIds });
      const party = parties.invite(payload.partyId, body.userIds);
      if (!party) {
        ack?.({ ok: false, error: "Party not found" });
        return;
      }

      io.emit("party:invited", { party, userIds: body.userIds });
      ack?.({ ok: true, party });
    });

    socket.on("party:join", (payload: { partyId: string }, ack?: (value: unknown) => void) => {
      const party = parties.join(payload.partyId, user.id);
      if (!party) {
        ack?.({ ok: false, error: "Party not found or not invited" });
        return;
      }

      socket.join(`party:${party.id}`);
      presence.set(user.id, { inParty: true, partyId: party.id });
      io.to(`party:${party.id}`).emit("party:joined", { party, userId: user.id });
      io.emit("presence:changed", presence.get(user.id));
      ack?.({ ok: true, party });
    });

    socket.on("party:leave", (payload: { partyId: string }, ack?: (value: unknown) => void) => {
      const party = parties.leave(payload.partyId, user.id);
      socket.leave(`party:${payload.partyId}`);
      presence.set(user.id, { inParty: false, partyId: null });
      io.emit("party:left", { partyId: payload.partyId, party, userId: user.id });
      io.emit("presence:changed", presence.get(user.id));
      ack?.({ ok: true, party });
    });

    socket.on("disconnect", () => {
      const offlineState = presence.remove(user.id);
      io.emit("presence:changed", offlineState);
      void prisma.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
    });
  });
}

function emitTyping(
  io: Server,
  payload: { channelId?: string; dmThreadId?: string },
  userId: string,
  isTyping: boolean
) {
  const event = { userId, isTyping, channelId: payload.channelId, dmThreadId: payload.dmThreadId };

  if (payload.channelId) {
    io.to(`channel:${payload.channelId}`).emit("typing:changed", event);
  }

  if (payload.dmThreadId) {
    io.to(`dm:${payload.dmThreadId}`).emit("typing:changed", event);
  }
}
