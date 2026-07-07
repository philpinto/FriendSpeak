import type { FastifyPluginAsync } from "fastify";
import { loginSchema, registerSchema } from "@garagenet/shared";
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
};
