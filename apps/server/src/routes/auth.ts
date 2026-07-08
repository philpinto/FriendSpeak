import type { FastifyPluginAsync } from "fastify";
import { Prisma } from "@prisma/client";
import { changePasswordSchema, loginSchema, registerSchema, updateProfileSchema } from "@camp/shared";
import { prisma } from "../db/client.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { authenticate, clearSessionCookie, requireAuth, setSessionCookie, signAccessToken } from "../auth/session.js";
import { assertInviteUsable, normalizeInviteCode } from "../services/invites.js";
import { toPublicUser } from "../services/serializers.js";

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.post("/auth/register", async (request, reply) => {
    const body = registerSchema.parse(request.body);
    const inviteCode = normalizeInviteCode(body.inviteCode ?? "");
    if (!inviteCode) {
      throw app.httpErrors.badRequest("Invite code is required");
    }
    const passwordHash = await hashPassword(body.password);

    try {
      const user = await prisma.$transaction(
        async (tx) => {
          const invite = await tx.inviteCode.findUnique({ where: { code: inviteCode } });
          assertInviteUsable(app, invite);
          const server = await tx.server.findFirst({ orderBy: { createdAt: "asc" } });

          const createdUser = await tx.user.create({
            data: {
              username: body.username,
              displayName: body.displayName || body.username,
              passwordHash
            }
          });

          await tx.inviteCode.update({
            where: { id: invite.id },
            data: { uses: { increment: 1 } }
          });
          await tx.inviteRedemption.create({
            data: {
              inviteCodeId: invite.id,
              userId: createdUser.id
            }
          });

          if (server) {
            await tx.serverMember.create({
              data: {
                userId: createdUser.id,
                serverId: server.id
              }
            });
          }

          return createdUser;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );

      const accessToken = signAccessToken(app, user);
      setSessionCookie(reply, accessToken);

      return {
        accessToken,
        user: toPublicUser(user, { status: "online" })
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw app.httpErrors.conflict("That account name is already taken");
      }
      throw error;
    }
  });

  app.post("/auth/login", async (request, reply) => {
    const body = loginSchema.parse(request.body);
    const user = await prisma.user.findUnique({ where: { username: body.username } });

    if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
      throw app.httpErrors.unauthorized("Invalid username or password");
    }
    if (user.disabledAt) {
      throw app.httpErrors.forbidden("This account is disabled");
    }

    const accessToken = signAccessToken(app, user);
    setSessionCookie(reply, accessToken);

    return {
      accessToken,
      user: toPublicUser(user, { status: "online" })
    };
  });

  app.post("/auth/logout", { preHandler: authenticate }, async (_request, reply) => {
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.get("/me", { preHandler: authenticate }, async (request) => {
    const authUser = requireAuth(request);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: authUser.id } });

    return {
      user: toPublicUser(user, app.presence?.get(authUser.id))
    };
  });

  app.patch("/me/profile", { preHandler: authenticate }, async (request, reply) => {
    const authUser = requireAuth(request);
    const body = updateProfileSchema.parse(request.body);

    try {
      const user = await prisma.user.update({
        where: { id: authUser.id },
        data: {
          username: body.username,
          displayName: body.displayName,
          avatarUrl: body.avatarUrl === undefined ? undefined : body.avatarUrl || null
        }
      });
      const accessToken = signAccessToken(app, user);
      const publicUser = toPublicUser(user, app.presence?.get(authUser.id));
      setSessionCookie(reply, accessToken);
      app.io.emit("user:updated", publicUser);

      return {
        accessToken,
        user: publicUser
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw app.httpErrors.conflict("That account name is already taken");
      }
      throw error;
    }
  });

  app.post("/me/password", { preHandler: authenticate }, async (request) => {
    const authUser = requireAuth(request);
    const body = changePasswordSchema.parse(request.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: authUser.id } });

    if (!(await verifyPassword(body.currentPassword, user.passwordHash))) {
      throw app.httpErrors.unauthorized("Current password is incorrect");
    }

    await prisma.user.update({
      where: { id: authUser.id },
      data: { passwordHash: await hashPassword(body.newPassword) }
    });

    return { ok: true };
  });
};
