import type { FastifyPluginAsync } from "fastify";
import { Prisma } from "@prisma/client";
import { changePasswordSchema, loginSchema, registerSchema, updateProfileSchema } from "@camp/shared";
import { prisma } from "../db/client.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { authenticate, clearSessionCookie, requireAuth, setSessionCookie, signAccessToken } from "../auth/session.js";
import { ensureDefaultServerMembership } from "../services/server-access.js";
import { toPublicUser } from "../services/serializers.js";

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.post("/auth/register", async (request, reply) => {
    const body = registerSchema.parse(request.body);
    const passwordHash = await hashPassword(body.password);

    const user = await prisma.user.create({
      data: {
        username: body.username,
        displayName: body.displayName || body.username,
        passwordHash
      }
    });

    await ensureDefaultServerMembership(user.id);

    const accessToken = signAccessToken(app, user);
    setSessionCookie(reply, accessToken);

    return {
      accessToken,
      user: toPublicUser(user, { status: "online" })
    };
  });

  app.post("/auth/login", async (request, reply) => {
    const body = loginSchema.parse(request.body);
    const user = await prisma.user.findUnique({ where: { username: body.username } });

    if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
      throw app.httpErrors.unauthorized("Invalid username or password");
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
      setSessionCookie(reply, accessToken);

      return {
        accessToken,
        user: toPublicUser(user, app.presence?.get(authUser.id))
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
