import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { prisma } from "../db/client.js";

const cookieName = "access_token";
const maxAgeSeconds = 60 * 60 * 24 * 7;

export interface AccessTokenPayload {
  sub: string;
  username: string;
}

export function signAccessToken(app: FastifyInstance, user: { id: string; username: string }) {
  return app.jwt.sign(
    {
      sub: user.id,
      username: user.username
    },
    {
      expiresIn: "7d"
    }
  );
}

export function setSessionCookie(reply: FastifyReply, token: string) {
  reply.setCookie(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds
  });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(cookieName, { path: "/" });
}

export async function authenticate(request: FastifyRequest, reply: FastifyReply) {
  const authorization = request.headers.authorization;
  const bearerToken = authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : undefined;
  const token = bearerToken ?? request.cookies[cookieName];

  if (!token) {
    throw request.server.httpErrors.unauthorized("Missing authentication token");
  }

  try {
    const payload = request.server.jwt.verify<AccessTokenPayload>(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, username: true, disabledAt: true }
    });
    if (!user || user.disabledAt) {
      throw request.server.httpErrors.forbidden("This account is disabled");
    }

    request.authUser = {
      id: user.id,
      username: user.username
    };
  } catch (error) {
    if (error instanceof Error && error.message === "This account is disabled") {
      throw error;
    }
    throw request.server.httpErrors.unauthorized("Invalid authentication token");
  }
}

export function requireAuth(request: FastifyRequest) {
  if (!request.authUser) {
    throw request.server.httpErrors.unauthorized("Missing authenticated user");
  }

  return request.authUser;
}
